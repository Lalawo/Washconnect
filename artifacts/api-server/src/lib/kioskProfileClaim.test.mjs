import assert from "node:assert/strict";
import test from "node:test";
import { kioskProfileClaim, localPhone } from "./kioskProfileClaim.ts";

const profile = { phone: "0901234567", email: null, clerkUserId: null, mergedIntoCustomerId: null, role: "customer" };

test("Vietnamese numbers are stored one way, other numbers are left alone", () => {
  for (const value of ["+84 901 234 567", "0084901234567", "84901234567", "0901.234.567"]) assert.equal(localPhone(value), "0901234567");
  assert.equal(localPhone(" +1 212 555 0100 "), "+1 212 555 0100");
});

test("a kiosk profile is linked only to someone who verified its phone", () => {
  assert.equal(kioskProfileClaim(profile, ["+84901234567"]), "link");
  assert.equal(kioskProfileClaim(profile, []), "verify");
  assert.equal(kioskProfileClaim(profile, ["+84901234568"]), "verify");
});

test("profiles that belong to an account, an email or a staff member are never claimed", () => {
  assert.equal(kioskProfileClaim(undefined, ["0901234567"]), "none");
  for (const taken of [{ clerkUserId: "user_1" }, { email: "a@example.test" }, { mergedIntoCustomerId: 9 }, { role: "staff" }]) {
    assert.equal(kioskProfileClaim({ ...profile, ...taken }, ["0901234567"]), "none");
  }
});
