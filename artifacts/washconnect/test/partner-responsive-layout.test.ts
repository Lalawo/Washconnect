import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";

const readPage = (fileName: string) =>
  readFileSync(
    fileURLToPath(new URL(`../src/pages/portal/${fileName}`, import.meta.url)),
    "utf8",
  );

function openingTagFor(source: string, marker: string) {
  const markerIndex = source.indexOf(marker);
  assert.notEqual(markerIndex, -1, `Expected responsive element marker: ${marker}`);
  const start = source.lastIndexOf("<", markerIndex);
  const end = source.indexOf(">", markerIndex);
  assert.ok(start >= 0 && end > start, `Expected opening tag for: ${marker}`);
  return source.slice(start, end + 1);
}

function assertWraps(source: string, marker: string, wrapClass: "break-words" | "break-all") {
  const openingTag = openingTagFor(source, marker);
  const classes = openingTag.match(/className="([^"]*)"/)?.[1] ?? "";
  assert.ok(classes.split(/\s+/).includes(wrapClass), `${marker} should use ${wrapClass}`);
  assert.ok(!classes.split(/\s+/).includes("truncate"), `${marker} should not be truncated`);
}

test("partner profile cards keep long names, codes, and contact details readable", () => {
  const profile = readPage("PartnerProfilePage.tsx");

  for (const [marker, wrapping] of [
    ["text-profile-partner-name-", "break-words"],
    ["text-profile-partner-code-", "break-all"],
    ["text-profile-organization-", "break-words"],
    ["text-profile-contact-", "break-words"],
    ["text-profile-email-", "break-all"],
    ["text-profile-phone-", "break-all"],
  ] as const) {
    assertWraps(profile, marker, wrapping);
  }
  assert.match(profile, /button-edit-partner-profile-/);
});

test("partner directory keeps long mobile and desktop values reachable with usable actions", () => {
  const partners = readPage("PartnersPage.tsx");

  assert.match(partners, /className="divide-y[^"]*md:hidden"[^>]*data-testid="partners-mobile-list"/);
  assert.match(partners, /className="hidden overflow-x-auto md:block"/);
  for (const [marker, wrapping] of [
    ["text-partner-name-mobile-", "break-all"],
    ["text-partner-code-mobile-", "break-all"],
    ["text-partner-organization-mobile-", "break-words"],
    ["text-partner-contact-mobile-", "break-words"],
    ["text-partner-email-mobile-", "break-all"],
    ["text-partner-phone-mobile-", "break-all"],
  ] as const) {
    assertWraps(partners, marker, wrapping);
  }
  assertWraps(partners, "text-partner-name-", "break-all");

  for (const marker of [
    "link-view-partner-360-mobile-",
    "button-edit-partner-mobile-",
    "link-view-partner-360-",
    "button-edit-partner-",
  ]) {
    const tag = openingTagFor(partners, marker);
    assert.match(tag, /min-h-9/, `${marker} should have a usable touch target`);
  }
});

test("Partner 360 history wraps customer, vehicle, plate, and code details without hiding links", () => {
  const partner360 = readPage("Partner360Page.tsx");

  assert.match(partner360, /className="divide-y[^"]*md:hidden"[^>]*data-testid="history-mobile-list"/);
  assert.match(partner360, /className="hidden overflow-x-auto md:block"/);
  for (const [marker, wrapping] of [
    ["history-customer-", "break-words"],
    ["history-customer-id-", "break-all"],
    ["history-plate-", "break-all"],
    ["history-public-id-", "break-all"],
    ["history-mobile-customer-", "break-words"],
    ["history-mobile-customer-id-", "break-all"],
    ["history-mobile-plate-", "break-all"],
    ["history-mobile-vehicle-", "break-words"],
    ["history-mobile-public-id-", "break-all"],
  ] as const) {
    assertWraps(partner360, marker, wrapping);
  }

  for (const marker of [
    "link-history-customer-",
    "link-history-vehicle-",
    "link-history-customer-mobile-",
    "link-history-vehicle-mobile-",
  ]) {
    const tag = openingTagFor(partner360, marker);
    assert.match(tag, /^<Link\b/, `${marker} should remain a navigable link`);
    assert.match(tag, /href=\{masterRecordHref/);
  }
});

test("partner customer and vehicle history stays scoped and usable on mobile", () => {
  const page = readPage("PartnerCustomerVehiclePage.tsx");

  assert.match(page, /useListLocations/);
  assert.match(page, /useListPartnerServiceHistory/);
  assert.match(page, /partnerId: activeLocation\?\.partnerId/);
  assert.match(page, /locationId: activeLocation\?\.id/);
  assert.match(page, /partner-customer-vehicle-scope/);
  assert.match(page, /partner-customer-vehicle-history-mobile/);
  assert.match(page, /input-partner-customer-vehicle-search/);
  assert.match(page, /select-partner-history-location/);
  assert.doesNotMatch(page, /masterRecordHref/);
  assert.doesNotMatch(page, /href=.*customers|href=.*vehicles/);
});
