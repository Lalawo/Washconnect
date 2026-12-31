import { useState, type ChangeEvent } from "react";
import {
  commitCustomerImport,
  commitPartnerImport,
  commitSiteImport,
  commitVehicleImport,
  previewCustomerImport,
  previewPartnerImport,
  previewSiteImport,
  previewVehicleImport,
  type MasterDataImportResult,
  type MasterDataImportSourceRow,
} from "@workspace/api-client-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { parseMasterDataCsv } from "@/lib/masterDataCsv";
import { csvDownload, getApiError } from "@/pages/modules/shared-utils";
import { AlertTriangle, Download, FileUp, LoaderCircle, Upload } from "lucide-react";

const templates = {
  customers: {
    title: "Nhập khách hàng",
    filename: "mau-nhap-khach-hang.csv",
    headers: ["name", "phone", "email", "customerType", "businessName", "taxCode", "businessRole"],
    requiredHeaders: ["name", "phone"],
    help: "customerType: individual hoặc business; businessRole: owner, administrator hoặc driver.",
  },
  vehicles: {
    title: "Nhập phương tiện",
    filename: "mau-nhap-phuong-tien.csv",
    headers: ["plateNumber", "vehicleType", "customerPhone", "brand", "model", "color", "notes", "relationshipType"],
    requiredHeaders: ["plateNumber", "vehicleType", "customerPhone"],
    help: "vehicleType: motorcycle, car hoặc commercial; relationshipType: owner, user hoặc driver.",
  },
  partners: {
    title: "Nhập danh sách đối tác",
    filename: "mau-nhap-doi-tac.csv",
    headers: ["ma_doi_tac", "ten_doi_tac", "ma_so_thue", "nguoi_dai_dien", "email_partner_admin", "so_dien_thoai", "dia_chi", "tinh_thanh"],
    requiredHeaders: ["ten_doi_tac"],
    help: "Để trống mã thì hệ thống tự sinh. Đối tác được tạo ở trạng thái hồ sơ nháp; tài khoản đăng nhập của đối tác cấp riêng.",
  },
  sites: {
    title: "Nhập danh sách trạm",
    filename: "mau-nhap-tram.csv",
    headers: ["ma_tram", "ten_tram", "ma_hoac_ten_doi_tac", "dia_chi", "phuong_xa", "tinh_thanh", "mo_hinh_rua", "so_khoang", "gio_mo_cua", "gio_dong_cua", "so_dien_thoai", "vi_do", "kinh_do"],
    requiredHeaders: ["ten_tram", "ma_hoac_ten_doi_tac", "dia_chi", "tinh_thanh"],
    help: "Nhập đối tác trước. mo_hinh_rua: Tự rửa, Rửa tự động hoặc cả hai, cách nhau bằng dấu chấm phẩy. Trạm được tạo ở trạng thái chưa khai trương.",
  },
} as const;

type ImportKind = keyof typeof templates;

const requests = {
  customers: { preview: previewCustomerImport, commit: commitCustomerImport },
  vehicles: { preview: previewVehicleImport, commit: commitVehicleImport },
  partners: { preview: previewPartnerImport, commit: commitPartnerImport },
  sites: { preview: previewSiteImport, commit: commitSiteImport },
} as const;

export function MasterDataImportDialog({
  kind,
  open,
  onOpenChange,
  onImported,
}: {
  kind: ImportKind;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: () => void;
}) {
  const template = templates[kind];
  const [rows, setRows] = useState<MasterDataImportSourceRow[]>([]);
  const [fileName, setFileName] = useState("");
  const [result, setResult] = useState<MasterDataImportResult | null>(null);
  const [error, setError] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setRows([]);
    setFileName("");
    setResult(null);
    setError("");
    setConfirmOpen(false);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && busy) return;
    onOpenChange(nextOpen);
    if (!nextOpen) reset();
  };

  const selectFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    setResult(null);
    setRows([]);
    setError("");
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".csv")) {
      setError("Vui lòng chọn tệp CSV.");
      return;
    }
    if (file.size > 64 * 1024) {
      setError("Tệp vượt quá 64 KB. Hãy chia thành các tệp nhỏ hơn.");
      return;
    }
    try {
      const parsedRows = parseMasterDataCsv(await file.text(), [...template.requiredHeaders]);
      setRows(parsedRows);
      setFileName(file.name);
    } catch (parseError) {
      setError(parseError instanceof Error ? parseError.message : "Không thể đọc tệp CSV.");
    }
  };

  const runPreview = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await requests[kind].preview({ rows });
      setResult(response);
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setBusy(false);
    }
  };

  const runImport = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await requests[kind].commit({ rows });
      setResult(response);
      onImported();
      setConfirmOpen(false);
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setBusy(false);
    }
  };

  const downloadErrors = () => {
    if (!result) return;
    const failedRows = result.rows.filter((row) => row.errors.length);
    csvDownload(
      template.filename.replace("mau-nhap", "dong-loi"),
      [
        [...template.headers, "errors"],
        ...failedRows.map((row) => [
          ...template.headers.map((header) => row.values[header] ?? ""),
          row.errors.join(" | "),
        ]),
      ],
    );
  };

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>{template.title}</DialogTitle>
            <DialogDescription>
              Tải mẫu, chọn CSV và xem lỗi từng dòng trước khi nhập. Tệp chỉ tạo hồ sơ mới; không sửa, gộp hay ghi đè hồ sơ đã có.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" onClick={() => csvDownload(template.filename, [[...template.headers]])}>
                <Download className="h-4 w-4" />Tải mẫu CSV
              </Button>
              <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-md border px-4 py-2 text-sm font-medium hover:bg-slate-50">
                <FileUp className="h-4 w-4" />Chọn tệp CSV
                <input type="file" accept=".csv,text/csv" className="sr-only" onChange={selectFile} />
              </label>
              {fileName && <span className="text-sm text-slate-600">{fileName} · {rows.length} dòng</span>}
            </div>
            <p className="text-xs text-slate-500">{template.help} Tối đa 100 dòng, tệp 64 KB.</p>
            {kind === "vehicles" && <p className="text-xs text-slate-500">Số điện thoại trong CSV xe phải khớp chính xác với khách hàng đã có.</p>}

            {error && <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}

            {rows.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-slate-50 p-3">
                <p className="text-sm text-slate-700">
                  {result
                  ? `Kiểm tra: ${result.validCount} dòng hợp lệ, ${result.rejectedCount} dòng lỗi.`
                    : "Chưa ghi dữ liệu. Hãy kiểm tra các dòng trước."}
                </p>
                <div className="flex gap-2">
                  {result && result.rejectedCount > 0 && (
                    <Button type="button" size="sm" variant="outline" onClick={downloadErrors}>
                      <Download className="h-4 w-4" />Tải dòng lỗi
                    </Button>
                  )}
                  {!result && (
                    <Button type="button" size="sm" onClick={() => void runPreview()} disabled={busy}>
                      {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                      Kiểm tra dữ liệu
                    </Button>
                  )}
                  {result && result.validCount > 0 && !result.rows.some((row) => row.imported) && (
                    <Button type="button" size="sm" onClick={() => setConfirmOpen(true)}>
                      Nhập {result.validCount} hồ sơ hợp lệ
                    </Button>
                  )}
                  {result && result.importedCount > 0 && result.rows.some((row) => row.imported) && (
                    <span role="status" className="text-sm font-medium text-emerald-800">
                      Đã nhập {result.importedCount} hồ sơ.
                    </span>
                  )}
                </div>
              </div>
            )}

            {result && (
              <div className="max-h-[42vh] overflow-auto rounded-lg border">
                <table className="w-full min-w-[620px] text-left text-xs">
                  <thead className="sticky top-0 bg-slate-100 text-slate-600">
                    <tr><th className="px-3 py-2">Dòng</th><th className="px-3 py-2">Dữ liệu</th><th className="px-3 py-2">Kết quả</th></tr>
                  </thead>
                  <tbody>
                    {result.rows.map((row) => (
                      <tr key={row.line} className="border-t align-top">
                        <td className="px-3 py-2 font-mono">{row.line}</td>
                        <td className="max-w-[460px] whitespace-normal px-3 py-2 text-slate-600">
                          {template.headers.map((header) => row.values[header] ? `${header}: ${row.values[header]}` : "").filter(Boolean).join(" · ") || "—"}
                        </td>
                        <td className={`px-3 py-2 ${row.errors.length ? "text-rose-700" : "text-emerald-700"}`}>
                          {row.errors.length ? <span className="inline-flex gap-1"><AlertTriangle className="h-3.5 w-3.5 shrink-0" />{row.errors.join(" ")}</span> : row.imported ? "Đã nhập" : "Sẵn sàng"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xác nhận nhập hồ sơ mới</AlertDialogTitle>
            <AlertDialogDescription>
              Máy chủ sẽ kiểm tra lại và chỉ tạo những dòng còn hợp lệ. Hồ sơ hiện có sẽ không bị thay đổi; các dòng trùng sẽ thành lỗi để tải xuống.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Quay lại</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={(event) => { event.preventDefault(); void runImport(); }}>
              {busy ? "Đang nhập…" : "Xác nhận nhập"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
