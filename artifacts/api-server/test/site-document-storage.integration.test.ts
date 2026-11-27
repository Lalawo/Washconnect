import assert from "node:assert/strict";
import { test } from "node:test";
import { ObjectStorageService } from "../src/lib/objectStorage";
import { siteDocumentStorage } from "../src/lib/siteDocumentStorage";

test("private storage seals an immutable copy even if the staging upload is replaced", async t => {
  if (!process.env.PRIVATE_OBJECT_DIR) { t.skip("App Storage development configuration is required."); return; }
  if (process.env.NODE_ENV === "production" || process.env.REPLIT_DEPLOYMENT) throw new Error("Development/test storage only.");
  const id = crypto.randomUUID();
  const source = Buffer.from("%PDF-1.7\nTEST original dossier\n%%EOF");
  const replacement = Buffer.from("%PDF-1.7\nTEST changed upload\n%%EOF");
  const reservation = await siteDocumentStorage.reserve();
  const objects = new ObjectStorageService();
  let sealed: string | undefined;
  try {
    const put = await fetch(reservation.uploadURL, { method: "PUT", headers: { "Content-Type": "application/pdf" }, body: source });
    assert.ok(put.ok, `Upload returned ${put.status}`);
    // Read once without the workflow's friendly error translation to expose integration failures.
    await objects.getObjectEntityFile(reservation.objectPath);
    await assert.rejects(siteDocumentStorage.seal({ id, objectPath: reservation.objectPath, contentType: "application/pdf", size: source.length + 1, ownerId: "TEST storage verification" }));
    sealed = await siteDocumentStorage.seal({ id, objectPath: reservation.objectPath, contentType: "application/pdf", size: source.length, ownerId: "TEST storage verification" });
    const overwrite = await fetch(reservation.uploadURL, { method: "PUT", headers: { "Content-Type": "application/pdf" }, body: replacement });
    assert.ok(overwrite.ok);
    const stream = await siteDocumentStorage.read(sealed);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    assert.deepEqual(Buffer.concat(chunks), source);
    const file = await objects.getObjectEntityFile(sealed);
    const [metadata] = await file.getMetadata();
    assert.ok(String(metadata.metadata?.customAclPolicy ?? metadata.metadata?.["custom:aclPolicy"] ?? JSON.stringify(metadata.metadata)).includes("private"));
  } finally {
    for (const path of [reservation.objectPath, sealed].filter((p): p is string => Boolean(p))) {
      const file = await objects.getObjectEntityFile(path).catch(() => null);
      if (file) await file.delete({ ignoreNotFound: true });
    }
  }
});
