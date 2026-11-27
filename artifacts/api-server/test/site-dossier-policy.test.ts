import assert from "node:assert/strict";
import { test } from "node:test";
import { DossierError, hasFileSignature, nextCostStatus, validateDocumentName } from "../src/lib/siteDossierPolicy";

test("only draft or rejected costs may be submitted", () => {
  assert.equal(nextCostStatus("draft", "submit", false), "submitted");
  assert.equal(nextCostStatus("rejected", "submit", false), "submitted");
  for (const state of ["submitted", "approved", "uploading"]) {
    assert.throws(() => nextCostStatus(state, "submit", true), (e: unknown) => e instanceof DossierError && e.status === 409);
  }
});
test("review is admin-only and requires a current submitted record", () => {
  assert.throws(() => nextCostStatus("submitted", "approve", false), (e: unknown) => e instanceof DossierError && e.status === 403);
  assert.equal(nextCostStatus("submitted", "approve", true), "approved");
  assert.equal(nextCostStatus("submitted", "reject", true, "Thiếu báo giá"), "rejected");
  assert.throws(() => nextCostStatus("submitted", "reject", true, "  "), (e: unknown) => e instanceof DossierError && e.status === 400);
  assert.throws(() => nextCostStatus("approved", "reject", true, "Retry"), (e: unknown) => e instanceof DossierError && e.status === 409);
  assert.throws(() => nextCostStatus("submitted", "delete", true));
});
test("file names cannot inject paths, headers or executable types", () => {
  validateDocumentName("Hồ sơ công trình.pdf", "application/pdf");
  validateDocumentName("khảo sát.JPEG", "image/jpeg");
  validateDocumentName("bản vẽ.png", "image/png");
  for (const name of ["../permit.pdf", "foo\\permit.pdf", "a\r\n.pdf", "a.html", "image.svg", "file.pdf.exe"]) {
    assert.throws(() => validateDocumentName(name, "application/pdf"));
  }
});
test("file content must match PDF, PNG or JPEG magic bytes", () => {
  assert.equal(hasFileSignature(Buffer.from("%PDF-1.7"), "application/pdf"), true);
  assert.equal(hasFileSignature(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), "image/jpeg"), true);
  assert.equal(hasFileSignature(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "image/png"), true);
  assert.equal(hasFileSignature(Buffer.from("<script>"), "application/pdf"), false);
  assert.equal(hasFileSignature(Buffer.from("%PDF-1.7"), "image/png"), false);
  assert.equal(hasFileSignature(new Uint8Array(), "image/jpeg"), false);
});
