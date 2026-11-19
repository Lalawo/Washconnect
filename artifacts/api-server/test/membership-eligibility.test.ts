import assert from "node:assert/strict";
import { test } from "node:test";
import { membershipEligibilityError } from "../src/lib/membership-eligibility";

const eligibleMembership = {
  status: "active",
  expiryDate: null,
  coveredVehicleTypes: ["car", "motorcycle"],
  coveredModes: ["manual", "automatic"],
};

test("allows covered vehicle and wash mode combinations", () => {
  assert.equal(
    membershipEligibilityError(eligibleMembership, "car", "manual"),
    null,
  );
});

test("rejects a vehicle category outside the package coverage", () => {
  assert.equal(
    membershipEligibilityError(eligibleMembership, "commercial", "manual"),
    "vehicle",
  );
});

test("rejects a wash mode outside the package coverage", () => {
  assert.equal(
    membershipEligibilityError(eligibleMembership, "car", "self"),
    "mode",
  );
});

test("rejects suspended and expired memberships", () => {
  assert.equal(
    membershipEligibilityError({ ...eligibleMembership, status: "suspended" }, "car", "manual"),
    "inactive",
  );
  assert.equal(
    membershipEligibilityError(
      { ...eligibleMembership, expiryDate: new Date("2020-01-01T00:00:00Z") },
      "car",
      "manual",
      new Date("2026-01-01T00:00:00Z"),
    ),
    "inactive",
  );
});
