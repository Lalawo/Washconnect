export type ParsedCsvRow = { line: number; values: Record<string, string> };

export function parseMasterDataCsv(text: string, requiredHeaders: string[], maxRows = 100): ParsedCsvRow[] {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  if (source.includes("\ufffd")) throw new Error("Tệp không ở mã UTF-8. Trong Excel hãy chọn Lưu dưới dạng \"CSV UTF-8\".");
  // Excel with Vietnamese regional settings separates columns with semicolons.
  const headerLine = source.split(/[\r\n]/, 1)[0]!;
  const separator = !headerLine.includes(",") && headerLine.includes(";") ? ";" : ",";
  const records: { line: number; fields: string[] }[] = [];
  let fields: string[] = [];
  let field = "";
  let quoted = false;
  let line = 1;
  let recordLine = 1;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index]!;
    if (quoted) {
      if (character === '"' && source[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
        if (character === "\n") line += 1;
      }
      continue;
    }
    if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === separator) {
      fields.push(field);
      field = "";
    } else if (character === "\r" || character === "\n") {
      fields.push(field);
      records.push({ line: recordLine, fields });
      fields = [];
      field = "";
      if (character === "\r" && source[index + 1] === "\n") index += 1;
      line += 1;
      recordLine = line;
    } else {
      field += character;
    }
  }
  if (quoted) throw new Error("Tệp CSV có dấu ngoặc kép chưa được đóng.");
  if (field.length || fields.length) {
    fields.push(field);
    records.push({ line: recordLine, fields });
  }
  if (!records.length) throw new Error("Tệp CSV đang trống.");

  const headers = records[0]!.fields.map((header) => header.trim());
  if (headers.some((header) => !header)) throw new Error("Tên cột trong dòng đầu không được để trống.");
  if (new Set(headers).size !== headers.length) throw new Error("Tệp CSV có tên cột bị lặp.");
  const missingHeaders = requiredHeaders.filter((header) => !headers.includes(header));
  if (missingHeaders.length) throw new Error(`Thiếu cột bắt buộc: ${missingHeaders.join(", ")}.`);
  const dataRows = records.slice(1).filter(({ fields: row }) => row.some((value) => value.trim()));
  if (!dataRows.length) throw new Error("Tệp CSV chưa có dòng dữ liệu.");
  if (!Number.isInteger(maxRows) || maxRows < 1 || maxRows > 100_000) {
    throw new Error("Giới hạn số dòng CSV không hợp lệ.");
  }
  if (dataRows.length > maxRows) throw new Error(`Tệp có ${dataRows.length} dòng; giới hạn cho lần nhập này là ${maxRows.toLocaleString("vi-VN")}.`);

  return dataRows.map(({ line: rowLine, fields: row }) => {
    if (row.length > headers.length) {
      throw new Error(`Dòng ${rowLine} có nhiều ô hơn số cột trong tiêu đề.`);
    }
    return {
      line: rowLine,
      values: Object.fromEntries(headers.map((header, index) => [header, row[index]?.trim() ?? ""])),
    };
  });
}
