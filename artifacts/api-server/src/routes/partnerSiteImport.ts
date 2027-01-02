import { randomUUID } from "node:crypto";
import { Router, type IRouter, type Response } from "express";
import { and, eq, sql } from "drizzle-orm";
import {
  auditLogsTable,
  countriesTable,
  db,
  locationBaysTable,
  locationOperatingHoursTable,
  locationStatusHistoriesTable,
  locationsTable,
  locationWashModelsTable,
  locationZonesTable,
  organizationsTable,
  partnersTable,
  partnerWashModelPermissionsTable,
  platformWashModelsTable,
  provincesTable,
  regionsTable,
  siteSetupProgressTable,
  washModelsTable,
} from "@workspace/db";
import {
  CommitPartnerImportBody,
  CommitPartnerImportResponse,
  CommitSiteImportBody,
  CommitSiteImportResponse,
  PreviewPartnerImportBody,
  PreviewPartnerImportResponse,
  PreviewSiteImportBody,
  PreviewSiteImportResponse,
  type MasterDataImportResult,
  type MasterDataImportSourceRow,
} from "@workspace/api-zod";
import { requirePermission, type AccessContext } from "../lib/access-control";
import { isValidContactEmail } from "../lib/siteMasterPolicy";
import { findVietnamProvince, plainKey, provinceKey, VIETNAM_REGIONS } from "../lib/vietnamProvinces";
import { provisionOperationalBranch } from "./tenancy";

// Bulk creation of partners and stations from a CSV list (Super Admin only).
// It only adds records. Partners arrive as onboarding drafts and stations
// arrive unopened: approval and launch stay separate, human decisions.

const router: IRouter = Router();
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Kind = "partners" | "sites";
type ImportRow = MasterDataImportResult["rows"][number];
type ProvinceRow = typeof provincesTable.$inferSelect;

type PartnerData = {
  code: string; name: string; taxCode: string | null; representative: string;
  email: string; phone: string; address: string;
};
type SiteData = {
  code: string; name: string; partnerId: string; partnerCode: string; address: string; province: string;
  models: string[]; bayCount: number; opensAt: string | null; closesAt: string | null;
  phone: string; latitude: number | null; longitude: number | null;
};
type Prepared<T> = { result: ImportRow; data?: T };

const CODE = /^[A-Z0-9][A-Z0-9_-]{1,29}$/;
const MODEL_BY_KEY: Record<string, string> = {
  turua: "SELF_WASH", ruatuphucvu: "SELF_WASH", tuphucvu: "SELF_WASH", selfwash: "SELF_WASH",
  ruatudong: "AUTOMATIC_WASH", tudong: "AUTOMATIC_WASH", automaticwash: "AUTOMATIC_WASH",
};
const BAY_TYPE: Record<string, string> = { SELF_WASH: "SELF_SERVICE_BAY", AUTOMATIC_WASH: "AUTOMATIC_BAY" };

function cell(row: MasterDataImportSourceRow, key: string) {
  return row.values[key]?.trim() ?? "";
}

/** Excel drops the leading 0 of a phone number; put it back. */
function phoneOf(value: string) {
  const digits = value.replace(/[\s.()-]/g, "");
  return /^[1-9]\d{8}$/.test(digits) ? `0${digits}` : digits;
}

function timeOf(value: string) {
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(value);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return null;
  return `${match[1]!.padStart(2, "0")}:${match[2]}`;
}

function repeated(keys: string[]) {
  const seen = new Set<string>();
  return new Set(keys.filter((key) => key && (seen.has(key) || !seen.add(key))));
}

function commonErrors(name: string, code: string, email: string, phone: string) {
  const errors: string[] = [];
  if (name.length < 2 || name.length > 160) errors.push("Tên cần có từ 2 đến 160 ký tự.");
  if (code && !CODE.test(code)) errors.push("Mã chỉ gồm chữ không dấu, số, gạch ngang; từ 2 đến 30 ký tự.");
  if (email && !isValidContactEmail(email)) errors.push("Email không hợp lệ.");
  if (phone && !/^\+?\d{8,15}$/.test(phone)) errors.push("Số điện thoại không hợp lệ.");
  return errors;
}

function checkProvince(value: string, known: Map<string, ProvinceRow>) {
  const existing = known.get(provinceKey(value));
  if (existing) return existing.status === "active" ? null : `Tỉnh/thành "${value}" đang tạm ngưng trong danh mục.`;
  return findVietnamProvince(value) ? null : `Không nhận ra tỉnh/thành "${value}".`;
}

async function knownProvinces(tx: Tx) {
  const rows = await tx.select().from(provincesTable);
  return new Map(rows.map((row) => [provinceKey(row.provinceName), row]));
}

async function preparePartners(tx: Tx, rows: MasterDataImportSourceRow[]): Promise<Prepared<PartnerData>[]> {
  const partners = await tx.select({ code: partnersTable.partnerCode, name: partnersTable.partnerName, taxCode: partnersTable.taxCode }).from(partnersTable);
  const organizations = await tx.select({ code: organizationsTable.organizationCode }).from(organizationsTable);
  const provinces = await knownProvinces(tx);
  const usedCodes = new Set([...partners, ...organizations].map(({ code }) => code.toUpperCase()));
  const usedNames = new Set(partners.map(({ name }) => plainKey(name)));
  const usedTaxCodes = new Set(partners.flatMap(({ taxCode }) => taxCode ? [taxCode] : []));
  const codeOf = (row: MasterDataImportSourceRow) => cell(row, "ma_doi_tac").toUpperCase();
  const nameOf = (row: MasterDataImportSourceRow) => plainKey(cell(row, "ten_doi_tac"));
  const repeatedCodes = repeated(rows.map(codeOf));
  const repeatedNames = repeated(rows.map(nameOf));
  const repeatedTaxCodes = repeated(rows.map((row) => cell(row, "ma_so_thue")));
  const reserved = new Set([...usedCodes, ...rows.map(codeOf)]);
  let sequence = 0;
  const nextCode = () => {
    let code: string;
    do { sequence += 1; code = `DT-${String(sequence).padStart(3, "0")}`; } while (reserved.has(code));
    return code;
  };

  return rows.map((row) => {
    const code = codeOf(row);
    const name = cell(row, "ten_doi_tac");
    const taxCode = cell(row, "ma_so_thue");
    const email = cell(row, "email_partner_admin");
    const phone = phoneOf(cell(row, "so_dien_thoai"));
    const province = cell(row, "tinh_thanh");
    const errors = commonErrors(name, code, email, phone);
    if (taxCode && !/^\d{10}$/.test(taxCode)) errors.push("Mã số thuế cần đủ 10 chữ số (Excel có thể đã bỏ số 0 ở đầu).");
    if (code && usedCodes.has(code)) errors.push("Mã đối tác đã tồn tại; không ghi đè.");
    if (code && repeatedCodes.has(code)) errors.push("Mã đối tác bị lặp trong tệp.");
    if (usedNames.has(nameOf(row))) errors.push("Tên đối tác đã tồn tại; không ghi đè.");
    if (repeatedNames.has(nameOf(row))) errors.push("Tên đối tác bị lặp trong tệp.");
    if (taxCode && usedTaxCodes.has(taxCode)) errors.push("Mã số thuế đã thuộc một đối tác khác.");
    if (taxCode && repeatedTaxCodes.has(taxCode)) errors.push("Mã số thuế bị lặp trong tệp.");
    const provinceError = province ? checkProvince(province, provinces) : null;
    if (provinceError) errors.push(provinceError);
    const result: ImportRow = { line: row.line, values: row.values, errors, imported: false };
    if (errors.length) return { result };
    return {
      result,
      data: {
        code: code || nextCode(), name, taxCode: taxCode || null, representative: cell(row, "nguoi_dai_dien"),
        email, phone, address: [cell(row, "dia_chi"), province].filter(Boolean).join(", "),
      },
    };
  });
}

async function prepareSites(tx: Tx, rows: MasterDataImportSourceRow[]): Promise<Prepared<SiteData>[]> {
  const partners = await tx.select({ id: partnersTable.id, code: partnersTable.partnerCode, name: partnersTable.partnerName, status: partnersTable.status }).from(partnersTable);
  const sites = await tx.select({ partnerId: locationsTable.partnerId, code: locationsTable.locationCode, name: locationsTable.locationName }).from(locationsTable);
  const provinces = await knownProvinces(tx);
  const platformModels = await tx.select().from(platformWashModelsTable);
  const usableModels = new Set(platformModels
    .filter((model) => model.status === "active" && model.approvalStatus === "approved").map((model) => model.modelCode));
  const usedCodes = new Set(sites.map((site) => `${site.partnerId}:${site.code.toUpperCase()}`));
  const usedNames = new Set(sites.map((site) => `${site.partnerId}:${plainKey(site.name)}`));
  const partnerOf = (row: MasterDataImportSourceRow) => {
    const reference = cell(row, "ma_hoac_ten_doi_tac");
    const byCode = partners.filter((partner) => partner.code.toUpperCase() === reference.toUpperCase());
    return byCode.length ? byCode : partners.filter((partner) => reference && plainKey(partner.name) === plainKey(reference));
  };
  const codeKey = (row: MasterDataImportSourceRow) => {
    const code = cell(row, "ma_tram").toUpperCase();
    return code ? `${partnerOf(row)[0]?.id}:${code}` : "";
  };
  const nameKey = (row: MasterDataImportSourceRow) => `${partnerOf(row)[0]?.id}:${plainKey(cell(row, "ten_tram"))}`;
  const repeatedCodes = repeated(rows.map(codeKey));
  const repeatedNames = repeated(rows.map(nameKey));
  const reserved = new Set([...usedCodes, ...rows.map(codeKey)]);
  const nextCode = (partner: { id: string; code: string }) => {
    for (let sequence = 1; ; sequence += 1) {
      const code = `${partner.code}-${String(sequence).padStart(3, "0")}`;
      const key = `${partner.id}:${code.toUpperCase()}`;
      if (!reserved.has(key)) { reserved.add(key); return code; }
    }
  };

  return rows.map((row) => {
    const code = cell(row, "ma_tram").toUpperCase();
    const name = cell(row, "ten_tram");
    const phone = phoneOf(cell(row, "so_dien_thoai"));
    const street = cell(row, "dia_chi");
    const province = cell(row, "tinh_thanh");
    const errors = commonErrors(name, code, "", phone);
    const matches = partnerOf(row);
    const partner = matches[0];
    if (!partner) errors.push(`Không tìm thấy đối tác "${cell(row, "ma_hoac_ten_doi_tac")}". Hãy nhập danh sách đối tác trước.`);
    else if (matches.length > 1) errors.push("Có nhiều đối tác trùng tên này; hãy dùng mã đối tác.");
    else if (partner.status !== "active") errors.push("Đối tác đang tạm ngưng.");
    if (partner) {
      if (code && usedCodes.has(codeKey(row))) errors.push("Mã trạm đã tồn tại ở đối tác này; không ghi đè.");
      if (code && repeatedCodes.has(codeKey(row))) errors.push("Mã trạm bị lặp trong tệp.");
      if (usedNames.has(nameKey(row))) errors.push("Đối tác này đã có trạm trùng tên; không ghi đè.");
      if (repeatedNames.has(nameKey(row))) errors.push("Tên trạm bị lặp trong tệp.");
    }
    if (!street) errors.push("Thiếu địa chỉ.");
    const provinceError = province ? checkProvince(province, provinces) : "Thiếu tỉnh/thành.";
    if (provinceError) errors.push(provinceError);

    const models = new Set<string>();
    for (const label of cell(row, "mo_hinh_rua").split(/[;,+/|]/).map((item) => item.trim()).filter(Boolean)) {
      const model = MODEL_BY_KEY[plainKey(label)];
      if (!model) errors.push(`Không nhận ra mô hình "${label}"; dùng "Tự rửa" hoặc "Rửa tự động".`);
      else if (!usableModels.has(model)) errors.push(`Mô hình "${label}" chưa hoạt động trên nền tảng.`);
      else models.add(model);
    }
    const bays = cell(row, "so_khoang");
    const bayCount = bays ? Number(bays) : 0;
    if (!Number.isInteger(bayCount) || bayCount < 0 || bayCount > 50) errors.push("Số khoang cần là số nguyên từ 0 đến 50.");
    else if (bayCount > 0 && !models.size) errors.push("Có số khoang thì cần có mô hình rửa.");
    else if (bayCount > 0 && bayCount < models.size) errors.push("Số khoang ít hơn số mô hình rửa.");

    const opens = cell(row, "gio_mo_cua");
    const closes = cell(row, "gio_dong_cua");
    const opensAt = timeOf(opens);
    const closesAt = timeOf(closes);
    if ((opens || closes) && (!opensAt || !closesAt || opensAt === closesAt)) {
      errors.push("Giờ mở và giờ đóng cửa cần đủ cả hai, khác nhau, dạng 06:00.");
    }
    const coordinate = (key: string) => {
      const value = cell(row, key).replace(",", ".");
      return value ? Number(value) : null;
    };
    const latitude = coordinate("vi_do");
    const longitude = coordinate("kinh_do");
    if ((latitude === null) !== (longitude === null)) errors.push("Cần nhập cả vĩ độ và kinh độ.");
    else if (latitude !== null && !(Math.abs(latitude) <= 90 && Math.abs(longitude!) <= 180)) errors.push("Vĩ độ hoặc kinh độ không hợp lệ.");

    const result: ImportRow = { line: row.line, values: row.values, errors, imported: false };
    if (errors.length || !partner) return { result };
    return {
      result,
      data: {
        code: code || nextCode(partner), name, partnerId: partner.id, partnerCode: partner.code,
        address: [street, cell(row, "phuong_xa")].filter(Boolean).join(", "), province,
        models: [...models], bayCount, opensAt, closesAt, phone, latitude, longitude,
      },
    };
  });
}

async function ensureProvince(tx: Tx, value: string, cache: Map<string, ProvinceRow>) {
  const existing = cache.get(provinceKey(value));
  if (existing) return existing.id;
  const standard = findVietnamProvince(value)!;
  const renamed = cache.get(provinceKey(standard.name));
  if (renamed) return renamed.id;
  const [country] = await tx.select({ id: countriesTable.id }).from(countriesTable).where(eq(countriesTable.countryCode, "VN"));
  if (!country) throw new Error("Country VN is missing from the geography master.");
  await tx.insert(regionsTable)
    .values({ regionCode: standard.region, regionName: VIETNAM_REGIONS[standard.region] }).onConflictDoNothing();
  const [region] = await tx.select({ id: regionsTable.id }).from(regionsTable).where(eq(regionsTable.regionCode, standard.region));
  const [created] = await tx.insert(provincesTable).values({
    countryId: country.id, regionId: region!.id, provinceCode: `VN-${standard.code}`, provinceName: standard.name,
  }).returning();
  cache.set(provinceKey(standard.name), created!);
  return created!.id;
}

/** The station-level model record of a platform model; a new database has none yet. */
async function ensureWashModel(tx: Tx, platformCode: string, cache: Map<string, string>) {
  const cached = cache.get(platformCode);
  if (cached) return cached;
  const candidates = await tx.select().from(washModelsTable).where(eq(washModelsTable.platformModelCode, platformCode));
  let id = candidates.find((model) => model.status === "active")?.id;
  if (!id) {
    const [platform] = await tx.select().from(platformWashModelsTable).where(eq(platformWashModelsTable.modelCode, platformCode));
    const taken = candidates.some((model) => model.modelCode === platformCode);
    const [created] = await tx.insert(washModelsTable).values({
      modelCode: taken ? `${platformCode}-SITE` : platformCode,
      platformModelCode: platformCode, modelName: platform!.modelName, description: platform!.description,
    }).returning({ id: washModelsTable.id });
    id = created!.id;
  }
  cache.set(platformCode, id);
  return id;
}

async function insertPartner(tx: Tx, data: PartnerData) {
  const [organization] = await tx.insert(organizationsTable)
    .values({ organizationCode: data.code, organizationName: data.name }).returning({ id: organizationsTable.id });
  const [partner] = await tx.insert(partnersTable).values({
    organizationId: organization!.id, partnerTypeCode: "FRANCHISE", partnerCode: data.code, partnerName: data.name,
    legalEntityName: data.name, taxCode: data.taxCode, businessRegistrationNumber: data.taxCode ?? "", registeredAddress: data.address,
    representativeName: data.representative, contactName: data.representative, contactEmail: data.email,
    contactPhone: data.phone, onboardingStatus: "draft",
  }).returning({ id: partnersTable.id });
  return partner!.id;
}

async function insertSite(tx: Tx, data: SiteData, provinceId: string, modelIds: Map<string, string>, actorId: string) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
  const [site] = await tx.insert(locationsTable).values({
    partnerId: data.partnerId, provinceId, locationCode: data.code, locationName: data.name, address: data.address,
    contactPhone: data.phone, latitude: data.latitude, longitude: data.longitude,
    googleMapsUrl: data.latitude === null ? "" : `https://www.google.com/maps?q=${data.latitude},${data.longitude}`,
    plannedBayCount: data.bayCount || null, status: "unassigned",
  }).returning();
  const locationId = site!.id;
  await provisionOperationalBranch(tx, site!);
  await tx.insert(siteSetupProgressTable).values({ locationId, currentStep: 1, updatedBy: actorId });
  await tx.insert(locationStatusHistoriesTable).values({
    locationId, previousStatus: null, nextStatus: "unassigned", reason: "Nhập từ danh sách CSV", changedBy: actorId,
  });
  if (data.models.length) {
    await tx.insert(locationWashModelsTable).values(data.models.map((model) => ({
      locationId, washModelId: modelIds.get(model)!, enabled: true, effectiveFrom: today, createdBy: actorId,
    })));
  }
  // The platform administrator who imports the list approves the models in it for this partner.
  const permitted = new Set((await tx.select({ code: partnerWashModelPermissionsTable.platformModelCode }).from(partnerWashModelPermissionsTable)
    .where(and(eq(partnerWashModelPermissionsTable.partnerId, data.partnerId), eq(partnerWashModelPermissionsTable.permissionStatus, "active")))).map((row) => row.code));
  const missing = data.models.filter((model) => !permitted.has(model));
  if (missing.length) {
    await tx.insert(partnerWashModelPermissionsTable).values(missing.map((platformModelCode) => ({
      partnerId: data.partnerId, platformModelCode, approvedBy: actorId, approvedAt: new Date(), createdBy: actorId,
    })));
  }
  if (data.opensAt) {
    await tx.insert(locationOperatingHoursTable).values(Array.from({ length: 7 }, (_, dayOfWeek) => ({
      locationId, dayOfWeek, opensAt: data.opensAt, closesAt: data.closesAt, effectiveFrom: today,
    })));
  }
  if (data.bayCount) {
    const [zone] = await tx.insert(locationZonesTable)
      .values({ locationId, zoneCode: "RUA", zoneName: "Khu rửa xe", zoneType: "wash" }).returning({ id: locationZonesTable.id });
    await tx.insert(locationBaysTable).values(Array.from({ length: data.bayCount }, (_, index) => {
      const model = data.models[index % data.models.length]!;
      return {
        locationId, zoneId: zone!.id, bayCode: `B${index + 1}`, bayName: `Khoang ${index + 1}`,
        bayType: BAY_TYPE[model]!, washModelId: modelIds.get(model)!,
      };
    }));
  }
  return locationId;
}

function summarize(rows: ImportRow[], committed: boolean): MasterDataImportResult {
  const validCount = rows.filter(({ errors }) => !errors.length).length;
  const importedCount = rows.filter(({ imported }) => imported).length;
  return { totalCount: rows.length, validCount, importedCount, rejectedCount: rows.length - (committed ? importedCount : validCount), rows };
}

async function preview(kind: Kind, rows: MasterDataImportSourceRow[]) {
  return db.transaction(async (tx) => {
    const prepared = kind === "partners" ? await preparePartners(tx, rows) : await prepareSites(tx, rows);
    return summarize(prepared.map(({ result }) => result), false);
  });
}

async function commit(kind: Kind, rows: MasterDataImportSourceRow[], actorId: string) {
  return db.transaction(async (tx) => {
    // One list at a time, so two imports cannot hand out the same codes.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('partner-site-import'))`);
    const created: Array<{ entityType: string; entityId: string; code: string }> = [];
    let results: ImportRow[];
    if (kind === "partners") {
      const prepared = await preparePartners(tx, rows);
      for (const { result, data } of prepared) {
        if (!data) continue;
        created.push({ entityType: "partner", entityId: await insertPartner(tx, data), code: data.code });
        result.imported = true;
      }
      results = prepared.map(({ result }) => result);
    } else {
      const prepared = await prepareSites(tx, rows);
      const provinces = await knownProvinces(tx);
      const modelIds = new Map<string, string>();
      for (const { result, data } of prepared) {
        if (!data) continue;
        const provinceId = await ensureProvince(tx, data.province, provinces);
        for (const model of data.models) await ensureWashModel(tx, model, modelIds);
        created.push({ entityType: "location", entityId: await insertSite(tx, data, provinceId, modelIds, actorId), code: data.code });
        result.imported = true;
      }
      results = prepared.map(({ result }) => result);
    }
    const summary = summarize(results, true);
    const batchId = randomUUID();
    const audit = { userId: actorId, portalType: "super_admin", module: "tenancy" };
    await tx.insert(auditLogsTable).values([
      ...created.map(({ entityType, entityId, code }) => ({ ...audit, action: "create", entityType, entityId, afterData: { code, importBatchId: batchId } })),
      {
        ...audit, action: "bulk_imported", entityType: `${kind}_import_batch`, entityId: batchId,
        afterData: { totalCount: summary.totalCount, importedCount: summary.importedCount, rejectedCount: summary.rejectedCount },
      },
    ]);
    return summary;
  });
}

function actorId(res: Response) {
  return (res.locals.accessContext as AccessContext).user.id;
}

const superAdmin = requirePermission("tenancy.write", { platformOnly: true });

router.post("/v1/tenancy/partners/import/preview", superAdmin, async (req, res): Promise<void> => {
  const parsed = PreviewPartnerImportBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  res.json(PreviewPartnerImportResponse.parse(await preview("partners", parsed.data.rows)));
});

router.post("/v1/tenancy/partners/import/commit", superAdmin, async (req, res): Promise<void> => {
  const parsed = CommitPartnerImportBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  res.json(CommitPartnerImportResponse.parse(await commit("partners", parsed.data.rows, actorId(res))));
});

router.post("/v1/tenancy/locations/import/preview", superAdmin, async (req, res): Promise<void> => {
  const parsed = PreviewSiteImportBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  res.json(PreviewSiteImportResponse.parse(await preview("sites", parsed.data.rows)));
});

router.post("/v1/tenancy/locations/import/commit", superAdmin, async (req, res): Promise<void> => {
  const parsed = CommitSiteImportBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  res.json(CommitSiteImportResponse.parse(await commit("sites", parsed.data.rows, actorId(res))));
});

export default router;
