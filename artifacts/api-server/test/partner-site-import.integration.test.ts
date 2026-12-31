import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { count, eq, inArray, like } from "drizzle-orm";
import {
  branchesTable, db, devicesTable, locationBaysTable, locationOperatingHoursTable, locationsTable, locationStatusHistoriesTable,
  locationWashModelsTable, locationZonesTable, organizationsTable, partnersTable, pool, provincesTable, siteSetupProgressTable,
} from "@workspace/db";
import { parseMasterDataCsv } from "../../washconnect/src/lib/masterDataCsv";
import { syncBuiltInAccessControl } from "../src/routes/auth";
import partnerSiteDeleteRouter from "../src/routes/partnerSiteDelete";
import partnerSiteImportRouter from "../src/routes/partnerSiteImport";

// Runs the two demo lists in docs/sample-data through the real import.
const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(partnerSiteDeleteRouter);
app.use(partnerSiteImportRouter);
let server: ReturnType<typeof app.listen>;
let baseUrl = "";
const sample = (name: string) => readFileSync(`${process.cwd()}/../../docs/sample-data/${name}`, "utf8");

type Result = { validCount: number; importedCount: number; rejectedCount: number; rows: Array<{ errors: string[]; imported: boolean }> };
async function post(path: string, rows: unknown, portal = "super_admin") {
  const response = await fetch(`${baseUrl}/v1/tenancy/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-washconnect-dev-portal": portal },
    body: JSON.stringify({ rows }),
  });
  return { status: response.status, body: await response.json() as Result };
}

async function cleanUp() {
  const partners = await db.select({ id: partnersTable.id }).from(partnersTable).where(like(partnersTable.partnerCode, "DEMO-DT%"));
  if (!partners.length) return;
  const sites = await db.select().from(locationsTable).where(inArray(locationsTable.partnerId, partners.map(({ id }) => id)));
  const ids = sites.map(({ id }) => id);
  if (ids.length) {
    for (const table of [locationBaysTable, locationZonesTable, locationOperatingHoursTable, locationWashModelsTable, locationStatusHistoriesTable, siteSetupProgressTable]) {
      await db.delete(table).where(inArray(table.locationId, ids));
    }
    await db.delete(locationsTable).where(inArray(locationsTable.id, ids));
    await db.delete(branchesTable).where(inArray(branchesTable.id, sites.flatMap(({ legacyBranchId }) => legacyBranchId ?? [])));
  }
  await db.delete(partnersTable).where(like(partnersTable.partnerCode, "DEMO-DT%"));
  await db.delete(organizationsTable).where(like(organizationsTable.organizationCode, "DEMO-DT%"));
}

before(async () => {
  await syncBuiltInAccessControl();
  await cleanUp();
  server = app.listen(0);
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  await cleanUp();
  server.close();
  await pool.end();
});

test("the demo lists create 10 partners and 100 unopened stations, once", async () => {
  const partnerRows = parseMasterDataCsv(sample("doi-tac-demo.csv"), ["ten_doi_tac"]);
  const siteRows = parseMasterDataCsv(sample("tram-demo.csv"), ["ten_tram"]);

  const early = await post("locations/import/preview", siteRows);
  assert.equal(early.body.validCount, 0, "stations need their partner first");

  const checked = await post("partners/import/preview", partnerRows);
  assert.deepEqual([checked.status, checked.body.validCount], [200, 10]);
  assert.equal((await db.select().from(partnersTable).where(like(partnersTable.partnerCode, "DEMO-DT%"))).length, 0, "preview writes nothing");

  assert.equal((await post("partners/import/commit", partnerRows)).body.importedCount, 10);
  const partners = await db.select().from(partnersTable).where(like(partnersTable.partnerCode, "DEMO-DT%"));
  assert.ok(partners.every(({ onboardingStatus }) => onboardingStatus === "draft"));

  assert.equal((await post("locations/import/commit", siteRows)).body.importedCount, 100);
  const sites = await db.select({ site: locationsTable, province: provincesTable.provinceName }).from(locationsTable)
    .innerJoin(provincesTable, eq(provincesTable.id, locationsTable.provinceId))
    .where(inArray(locationsTable.partnerId, partners.map(({ id }) => id)));
  assert.equal(sites.length, 100);
  assert.ok(sites.every(({ site }) => site.status === "unassigned" && site.legacyBranchId));
  assert.equal(new Set(sites.map(({ province }) => province)).size, 10);

  const both = sites.find(({ site }) => site.locationCode === "DEMO-T003")!.site;
  const bays = await db.select().from(locationBaysTable).where(eq(locationBaysTable.locationId, both.id));
  assert.deepEqual([bays.length, new Set(bays.map(({ bayType }) => bayType)).size], [6, 2]);
  assert.equal((await db.select().from(locationOperatingHoursTable).where(eq(locationOperatingHoursTable.locationId, both.id))).length, 7);

  const again = await post("locations/import/commit", siteRows);
  assert.deepEqual([again.body.importedCount, again.body.rejectedCount], [0, 100]);
  assert.equal((await post("partners/import/commit", partnerRows)).body.importedCount, 0);
});

test("a bad row is reported and does not stop the good ones", async () => {
  const site = (line: number, values: Record<string, string>) => ({
    line, values: { ma_hoac_ten_doi_tac: "[demo] rửa xe sông hồng", dia_chi: "1 Đường Mẫu", tinh_thanh: "Bình Dương", ...values },
  });
  const { body } = await post("locations/import/commit", [
    site(2, { ten_tram: "Trạm tự sinh mã", so_dien_thoai: "901234567", gio_mo_cua: "6:00", gio_dong_cua: "22:00" }),
    site(3, { ten_tram: "Trạm sai tỉnh", tinh_thanh: "Atlantis" }),
    site(4, { ten_tram: "Trạm sai mô hình", mo_hinh_rua: "Rửa tay", so_khoang: "2" }),
    site(5, { ten_tram: "Trạm lạ", ma_hoac_ten_doi_tac: "Không có" }),
  ]);
  assert.deepEqual(body.rows.map(({ imported }) => imported), [true, false, false, false]);
  const [created] = await db.select({ site: locationsTable, province: provincesTable.provinceName }).from(locationsTable)
    .innerJoin(provincesTable, eq(provincesTable.id, locationsTable.provinceId)).where(eq(locationsTable.locationName, "Trạm tự sinh mã"));
  assert.deepEqual([created?.site.locationCode, created?.site.contactPhone, created?.province], ["DEMO-DT01-001", "0901234567", "TP Hồ Chí Minh"]);
});

test("partner accounts cannot import", async () => {
  assert.equal((await post("partners/import/commit", [{ line: 2, values: { ten_doi_tac: "X Y" } }], "partner")).status, 403);
});

test("semicolon files from Excel are read, broken encodings are refused", () => {
  assert.equal(parseMasterDataCsv('ten_tram;mo_hinh_rua\nA;"Tự rửa;Rửa tự động"', ["ten_tram"])[0]!.values.mo_hinh_rua, "Tự rửa;Rửa tự động");
  assert.throws(() => parseMasterDataCsv("ten\nTr\ufffdm", ["ten"]), /UTF-8/);
});

async function remove(path: string, ids: string[], portal = "super_admin") {
  const response = await fetch(`${baseUrl}/v1/tenancy/${path}/delete`, {
    method: "POST", headers: { "content-type": "application/json", "x-washconnect-dev-portal": portal }, body: JSON.stringify({ ids }),
  });
  return { status: response.status, body: await response.json() as { deletedCount: number; results: Array<{ id: string; deleted: boolean; error: string | null }> } };
}

test("unused records are deleted; opened stations, devices and partners with stations are kept", async () => {
  const partners = await db.select().from(partnersTable).where(like(partnersTable.partnerCode, "DEMO-DT%"));
  const partnerIds = partners.map(({ id }) => id);
  const sites = await db.select().from(locationsTable).where(inArray(locationsTable.partnerId, partnerIds));
  const [opened, equipped, ...unused] = sites;
  await db.update(locationsTable).set({ status: "active" }).where(eq(locationsTable.id, opened!.id));
  const [device] = await db.insert(devicesTable).values({ branchId: equipped!.legacyBranchId!, deviceType: "washer", iotTopic: "test/washer" }).returning();
  const branchCount = async () => (await db.select({ total: count() }).from(branchesTable))[0]!.total;
  const branchesBefore = await branchCount();

  assert.equal((await remove("locations", [unused[0]!.id], "partner")).status, 403);
  assert.equal((await remove("partners", partnerIds)).body.deletedCount, 0, "partners still have stations");

  const { body } = await remove("locations", [opened!.id, equipped!.id, ...unused.slice(0, 98).map(({ id }) => id)]);
  assert.equal(body.deletedCount, 98);
  assert.match(body.results.find(({ id }) => id === opened!.id)!.error!, /hoạt động/);
  assert.match(body.results.find(({ id }) => id === equipped!.id)!.error!, /thiết bị/);
  assert.equal(await branchCount(), branchesBefore - 98);
  assert.equal((await db.select().from(locationBaysTable).where(eq(locationBaysTable.locationId, equipped!.id))).length > 0, true, "a kept station keeps its setup");

  await db.delete(devicesTable).where(eq(devicesTable.id, device!.id));
  await db.update(locationsTable).set({ status: "unassigned" }).where(eq(locationsTable.id, opened!.id));
  const rest = await remove("locations", [opened!.id, equipped!.id, ...unused.slice(98).map(({ id }) => id)]);
  assert.equal(rest.body.deletedCount, sites.length - 98);

  assert.equal((await remove("partners", partnerIds)).body.deletedCount, 10);
  assert.equal((await db.select().from(organizationsTable).where(like(organizationsTable.organizationCode, "DEMO-DT%"))).length, 0);
});
