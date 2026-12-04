import type { ErrorRequestHandler } from "express";

const missingSchemaCodes = new Set(["42P01", "42703", "3F000"]);

export function isDatabaseSchemaNotReady(error: unknown): boolean {
  const pending: unknown[] = [error];
  const visited = new Set<object>();
  while (pending.length) {
    const current = pending.pop();
    if (!current || typeof current !== "object" || visited.has(current)) continue;
    visited.add(current);
    const record = current as Record<string, unknown>;
    if (typeof record.code === "string" && missingSchemaCodes.has(record.code)) return true;
    for (const key of ["cause", "originalError", "driverError"]) {
      const nested = record[key];
      if (nested && typeof nested === "object") pending.push(nested);
    }
  }
  return false;
}

export const schemaReadinessErrorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent || !isDatabaseSchemaNotReady(error)) {
    next(error);
    return;
  }
  res.status(503).json({
    code: "schema_not_ready",
    error: "Cấu trúc database chưa được cập nhật đầy đủ cho chức năng này. Dữ liệu hiện có không bị xóa.",
    action: "Liên hệ quản trị hệ thống để áp dụng các migration database đang chờ, sau đó nhấn Thử tải lại.",
  });
};
