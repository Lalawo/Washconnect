import { ObjectStorageService, objectStorageClient } from "./objectStorage";
import { DossierError, hasFileSignature } from "./siteDossierPolicy";
import type { Readable } from "node:stream";

export interface SiteDocumentStorage {
  reserve(): Promise<{ uploadURL: string; objectPath: string }>;
  seal(input: { id: string; objectPath: string; size: number; contentType: string; ownerId: string }): Promise<string>;
  read(objectPath: string): Promise<Readable>;
}

const objects = new ObjectStorageService();
export const siteDocumentStorage: SiteDocumentStorage = {
  async reserve() {
    const uploadURL = await objects.getObjectEntityUploadURL();
    return { uploadURL, objectPath: objects.normalizeObjectEntityPath(uploadURL) };
  },
  async seal(input) {
    let file;
    try { file = await objects.getObjectEntityFile(input.objectPath); }
    catch { throw new DossierError(409, "Chưa nhận được tệp. Hãy tải lại tệp trước khi hoàn tất."); }
    const [metadata] = await file.getMetadata();
    if (Number(metadata.size) !== input.size || metadata.contentType?.split(";")[0] !== input.contentType) {
      throw new DossierError(400, "Kích thước hoặc định dạng tệp không khớp thông tin đăng ký.");
    }
    // Pin the source generation: a still-valid upload URL cannot change the reviewed bytes.
    const source = file.bucket.file(file.name, { generation: metadata.generation });
    const [prefix] = await source.download({ start: 0, end: 15 });
    if (!hasFileSignature(prefix, input.contentType)) throw new DossierError(400, "Nội dung tệp không đúng định dạng đã khai báo.");
    const destinationPath = `/objects/site-documents/${input.id}`;
    const privateDir = objects.getPrivateObjectDir().replace(/^\/|\/$/g, "");
    const [bucket, ...dir] = privateDir.split("/");
    const destination = objectStorageClient.bucket(bucket!).file(`${dir.join("/")}/site-documents/${input.id}`);
    try {
      await source.copy(destination, { preconditionOpts: { ifGenerationMatch: 0 } });
    } catch (error) {
      if ((error as { code?: number }).code !== 412) throw error;
      // A previous attempt can have completed the copy before its database transaction rolled back.
      const [existing] = await destination.getMetadata();
      if (existing.md5Hash !== metadata.md5Hash || existing.size !== metadata.size) {
        throw new DossierError(409, "Bản tệp đã lưu không trùng với lần tải này. Hãy tạo phiên tải mới.");
      }
    }
    await objects.trySetObjectEntityAclPolicy(destinationPath, { owner: input.ownerId, visibility: "private" });
    return destinationPath;
  },
  async read(objectPath) {
    const file = await objects.getObjectEntityFile(objectPath);
    return file.createReadStream();
  },
};
