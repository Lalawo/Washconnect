import assert from "node:assert/strict";
import test from "node:test";
import {
  masterRecordHref,
  partnerStationReturnPath,
  readPartnerStationReturnPath,
  readPositiveQueryId,
} from "../src/lib/masterRecordNavigation";

test("station history links keep the exact master-record IDs", () => {
  const returnTo = partnerStationReturnPath(
    "a6fe6957-1d84-4d7f-a238-6ed827cb2d77",
    "b97df469-a9e4-4d52-ae6a-90db26a11d49",
  );
  const customerUrl = new URL(
    masterRecordHref("customer", 4381, returnTo),
    "https://washconnect.local",
  );
  const vehicleUrl = new URL(
    masterRecordHref("vehicle", 9274, returnTo),
    "https://washconnect.local",
  );

  assert.equal(customerUrl.pathname, "/customers/360");
  assert.equal(customerUrl.searchParams.get("customerId"), "4381");
  assert.equal(vehicleUrl.pathname, "/vehicles/360");
  assert.equal(vehicleUrl.searchParams.get("vehicleId"), "9274");
  assert.equal(customerUrl.searchParams.get("returnTo"), returnTo);
  assert.equal(vehicleUrl.searchParams.get("returnTo"), returnTo);
});

test("profile return path restores the originating partner station", () => {
  const sourcePath = partnerStationReturnPath("partner-id", "station-id");
  const profileHref = masterRecordHref("customer", 12, sourcePath);

  assert.equal(
    readPartnerStationReturnPath(new URL(profileHref, "https://washconnect.local").search),
    sourcePath,
  );
  assert.equal(
    new URL(sourcePath, "https://washconnect.local").searchParams.get("locationId"),
    "station-id",
  );
});

test("query IDs reject invalid, unsafe, and non-positive values", () => {
  assert.equal(readPositiveQueryId("?customerId=4381", "customerId"), 4381);
  assert.equal(readPositiveQueryId("?vehicleId=0", "vehicleId"), null);
  assert.equal(readPositiveQueryId("?vehicleId=1.5", "vehicleId"), null);
  assert.equal(readPositiveQueryId("?vehicleId=9007199254740992", "vehicleId"), null);
});

test("return paths only allow internal partner station routes", () => {
  assert.equal(readPartnerStationReturnPath("?returnTo=https%3A%2F%2Fevil.test"), null);
  assert.equal(readPartnerStationReturnPath("?returnTo=%2F%2Fevil.test%2Fpartners%2Fx"), null);
  assert.equal(readPartnerStationReturnPath("?returnTo=%2Fcustomers%2F360"), null);
});
