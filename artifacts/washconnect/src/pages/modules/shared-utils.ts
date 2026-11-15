export function formatMoney(value: number) {
  return new Intl.NumberFormat("vi-VN").format(value) + " ₫";
}

export function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export function csvDownload(filename: string, rows: (string | number | null | undefined)[][]) {
  const content = "\uFEFF" + rows.map((row) =>
    row.map((value) => `"${String(value ?? "").replace(/"/g, '""')}"`).join(","),
  ).join("\r\n");
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function getApiError(error: unknown) {
  return error instanceof Error
    ? error.message.replace(/^HTTP \d+ [^:]+:\s*/, "")
    : "Không thể tải dữ liệu. Vui lòng thử lại.";
}
