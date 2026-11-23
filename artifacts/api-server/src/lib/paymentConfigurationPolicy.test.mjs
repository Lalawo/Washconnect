import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateLocationPaymentMethod,
  paymentProviderSummary,
  paymentScopeAllows,
  paymentScopesAllow,
} from "./paymentConfigurationPolicy.ts";

test("platform method must be granted to the partner before a site can enable it", () => {
  const result = evaluateLocationPaymentMethod({
    platformEnabled: true,
    partnerEnabled: false,
    hasPartner: true,
    providerAvailable: true,
    siteEnabled: true,
  });
  assert.equal(result.canEnable, false);
  assert.equal(result.enabled, false);
  assert.match(result.blockedReason ?? "", /chưa được cấp/);
});

test("a site configuration cannot override a suspended platform method or provider", () => {
  const methodSuspended = evaluateLocationPaymentMethod({
    platformEnabled: false,
    partnerEnabled: true,
    hasPartner: true,
    providerAvailable: true,
    siteEnabled: true,
  });
  const providerUnavailable = evaluateLocationPaymentMethod({
    platformEnabled: true,
    partnerEnabled: true,
    hasPartner: true,
    providerAvailable: false,
    siteEnabled: true,
  });
  assert.equal(methodSuspended.enabled, false);
  assert.equal(providerUnavailable.enabled, false);
});

test("view scope cannot write, while MANAGE can configure an assigned partner", () => {
  const view = { scopeType: "PARTNER", scopeId: "partner-1", accessLevel: "VIEW" };
  const manage = { scopeType: "PARTNER", scopeId: "partner-1", accessLevel: "MANAGE" };
  assert.equal(paymentScopeAllows(view, false), true);
  assert.equal(paymentScopeAllows(view, true), false);
  assert.equal(paymentScopesAllow([view], (scope) => scope.scopeId === "partner-1", true), false);
  assert.equal(paymentScopesAllow([manage], (scope) => scope.scopeId === "partner-1", true), true);
  assert.equal(paymentScopesAllow([manage], (scope) => scope.scopeId === "partner-2", true), false);
});

test("partner and site provider summaries never expose credential references", () => {
  const summary = paymentProviderSummary({
    id: "provider-1",
    providerCode: "sample",
    providerName: "Sample Provider",
    environment: "sandbox",
    status: "active",
    credentialSecretRef: "PAYMENT_KEY_NAME",
  });
  assert.equal("credentialSecretRef" in summary, false);
});
