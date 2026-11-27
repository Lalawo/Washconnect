export class DossierError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function nextCostStatus(status: string, action: string, canReview: boolean, note = "") {
  if (action === "submit") {
    if (!["draft", "rejected"].includes(status)) throw new DossierError(409, "Chỉ được gửi dự toán nháp hoặc đã bị từ chối.");
    return "submitted";
  }
  if (!canReview) throw new DossierError(403, "Chỉ Super Admin được xét duyệt hồ sơ.");
  if (status !== "submitted") throw new DossierError(409, "Hồ sơ không còn ở trạng thái chờ duyệt.");
  if (action === "reject" && note.trim().length < 3) throw new DossierError(400, "Cần ghi rõ lý do từ chối (ít nhất 3 ký tự).");
  if (action !== "approve" && action !== "reject") throw new DossierError(400, "Thao tác không hợp lệ.");
  return action === "approve" ? "approved" : "rejected";
}

export function validateDocumentName(name: string, contentType: string) {
  const expected: Record<string, RegExp> = {
    "application/pdf": /\.pdf$/i, "image/jpeg": /\.jpe?g$/i, "image/png": /\.png$/i,
  };
  if (/[/\\\u0000-\u001f\u007f]/.test(name) || !expected[contentType]?.test(name)) {
    throw new DossierError(400, "Tên tệp cần đúng định dạng PDF, JPG hoặc PNG và không chứa ký tự đường dẫn.");
  }
}

export function hasFileSignature(bytes: Uint8Array, type: string) {
  const starts = (...values: number[]) => values.every((value, i) => bytes[i] === value);
  return type === "application/pdf" ? starts(0x25, 0x50, 0x44, 0x46, 0x2d)
    : type === "image/png" ? starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
    : type === "image/jpeg" ? starts(0xff, 0xd8, 0xff) : false;
}
