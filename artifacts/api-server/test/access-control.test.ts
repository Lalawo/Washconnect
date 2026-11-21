import assert from "node:assert/strict";
import { test } from "node:test";
import {
  hasBranchAccess,
  hasBranchPermission,
  isDevelopmentPortalRequest,
  hasPermissionInScope,
} from "../src/lib/access-control";

test("development portal entry requires both the development runtime and opt-in header", () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const requestForRole = (role: string) => ({
    header: (name: string) => name === "x-washconnect-dev-portal" ? role : undefined,
  });
  try {
    process.env.NODE_ENV = "development";
    for (const role of ["super_admin", "partner", "staff", "customer", "business"]) {
      assert.equal(isDevelopmentPortalRequest(requestForRole(role)), true);
    }
    assert.equal(isDevelopmentPortalRequest(requestForRole("unknown")), false);
    assert.equal(
      isDevelopmentPortalRequest({ header: () => undefined }),
      false,
    );
    process.env.NODE_ENV = "production";
    for (const role of ["super_admin", "partner", "staff", "customer", "business"]) {
      assert.equal(isDevelopmentPortalRequest(requestForRole(role)), false);
    }
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
});

test("platform administrators can access branches across the network", () => {
  assert.equal(
    hasBranchAccess({ isPlatformAdmin: true, allowedBranchIds: [] }, 37),
    true,
  );
});

test("location access is limited to explicitly assigned branches", () => {
  const context = { isPlatformAdmin: false, allowedBranchIds: [4, 9] };
  assert.equal(hasBranchAccess(context, 4), true);
  assert.equal(hasBranchAccess(context, 9), true);
  assert.equal(hasBranchAccess(context, 10), false);
});

test("partner users with no linked legacy locations see no branch data", () => {
  assert.equal(
    hasBranchAccess({ isPlatformAdmin: false, allowedBranchIds: [] }, 4),
    false,
  );
});

test("scope access levels limit writes even when the role includes that permission", () => {
  const context = {
    isPlatformAdmin: false,
    permissions: ["operations.read", "operations.write"],
    scopes: [{ scopeType: "LOCATION", scopeId: "location-1", accessLevel: "VIEW" }],
  };
  assert.equal(hasPermissionInScope(context, "operations.read"), true);
  assert.equal(hasPermissionInScope(context, "operations.write"), false);
  assert.equal(
    hasPermissionInScope({ ...context, scopes: [{ ...context.scopes[0], accessLevel: "MANAGE" }] }, "operations.write"),
    true,
  );
});

test("a write scope for one location cannot raise access at another location", () => {
  const context = {
    isPlatformAdmin: false,
    permissions: ["operations.write"],
    allowedBranchAccessLevels: new Map([[4, "VIEW"], [9, "MANAGE"]]),
  };
  assert.equal(hasBranchPermission(context, 4, "operations.write"), false);
  assert.equal(hasBranchPermission(context, 9, "operations.write"), true);
  assert.equal(hasBranchPermission(context, 10, "operations.write"), false);
});
