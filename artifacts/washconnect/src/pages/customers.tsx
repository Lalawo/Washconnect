import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetCustomerQueryKey,
  getGetVehicleQueryKey,
  getGetMeQueryKey,
  getListCustomersQueryKey,
  getListServicePackagesQueryKey,
  useAdjustCustomerPackage,
  useAdjustCustomerWallet,
  useCreateCustomer,
  useCreateVehicle,
  useGetCustomer,
  useGetVehicle,
  useIssueCustomerPackage,
  useGetMe,
  useListCustomers,
  useListServicePackages,
  useUpdateCustomer,
  useUpdateVehicle,
  type CustomerDetail,
  type CustomerInput,
  type CustomerListItem,
  type CustomerUpdate,
  type PackageAdjustmentInput,
  type VehicleInput,
  type VehicleListItem,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Download, Edit3, Eye, Plus, Search, Upload, Wallet } from "lucide-react";
import { ModuleHeader, MetricCard } from "./modules/shared";
import { csvDownload, formatDateTime, formatMoney, getApiError } from "./modules/shared-utils";
import { MasterDataImportDialog } from "@/components/MasterDataImportDialog";

const tiers = ["bronze", "silver", "gold", "platinum"] as const;
const emptyCustomer = (): CustomerInput => ({
  name: "",
  phone: "",
  email: "",
  customerType: "individual",
  businessName: "",
  taxCode: "",
  businessRole: "owner",
});

function tierClass(tier: string) {
  return {
    bronze: "bg-orange-50 text-orange-800 border-orange-200",
    silver: "bg-slate-100 text-slate-600 border-slate-300",
    gold: "bg-amber-100 text-amber-800 border-amber-300",
    platinum: "bg-slate-800 text-white border-slate-700",
  }[tier] ?? "bg-slate-100 text-slate-700";
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message.replace(/^HTTP \d+ [^:]+:\s*/, "") : "Không thể lưu dữ liệu.";
}

function requestKey() {
  return globalThis.crypto?.randomUUID?.() ?? `req-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export default function Customers() {
  const cache = useQueryClient();
  const [searchQuery, setSearchQuery] = useState("");
  const [tierFilter, setTierFilter] = useState("all");
  const [customerTypeFilter, setCustomerTypeFilter] = useState("all");
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [draft, setDraft] = useState<CustomerInput>(emptyCustomer);
  const [createError, setCreateError] = useState("");
  const [createNotice, setCreateNotice] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const createCustomer = useCreateCustomer();
  const accessQuery = useGetMe({ query: { queryKey: getGetMeQueryKey(), retry: false } });
  const isSuperAdmin = accessQuery.data?.roles.some((role) => role.portalType === "super_admin") ?? false;

  const params = {
    q: searchQuery.trim() || undefined,
    tier: tierFilter === "all" ? undefined : tierFilter,
  };
  const customersQuery = useListCustomers(params, {
    query: { queryKey: getListCustomersQueryKey(params), refetchInterval: 30000 },
  });
  const detailQuery = useGetCustomer(selectedCustomerId ?? 0, {
    query: {
      queryKey: getGetCustomerQueryKey(selectedCustomerId ?? 0),
      enabled: selectedCustomerId !== null,
    },
  });
  const customers = customersQuery.data ?? [];
  const visibleCustomers = customers.filter((customer) =>
    customerTypeFilter === "all" || customer.customerType === customerTypeFilter,
  );

  async function submitCustomer(event: FormEvent) {
    event.preventDefault();
    setCreateError("");
    setCreateNotice("");
    if (draft.customerType === "business" && !draft.businessName?.trim()) {
      setCreateError("Nhập tên doanh nghiệp để tạo liên kết.");
      return;
    }
    try {
      await createCustomer.mutateAsync({ data: {
        ...draft,
        name: draft.name.trim(),
        phone: draft.phone.trim(),
        email: draft.email?.trim() || null,
        businessName: draft.customerType === "business" ? draft.businessName?.trim() : null,
        taxCode: draft.customerType === "business" ? draft.taxCode?.trim() || null : null,
      } });
      await cache.invalidateQueries({ queryKey: getListCustomersQueryKey() });
      setDraft(emptyCustomer());
      setCreateOpen(false);
      setCreateNotice("Đã tạo hồ sơ khách hàng.");
    } catch (error) {
      setCreateError(errorMessage(error));
    }
  }

  function exportCustomers() {
    const rows: (string | number)[][] = [
      ["Khách hàng", "Loại", "Điện thoại", "Email", "Hạng", "Điểm", "Số xe", "Số lượt", "Ví (VND)", "Ngày đăng ký"],
      ...visibleCustomers.map((customer: CustomerListItem) => [
        customer.name,
        customer.customerType === "business" ? "Doanh nghiệp" : "Cá nhân",
        customer.phone,
        customer.email ?? "",
        customer.membershipTier,
        customer.points,
        customer.vehicleCount,
        customer.totalVisits,
        customer.walletBalance,
        new Date(customer.createdAt).toLocaleDateString("vi-VN"),
      ]),
    ];
    csvDownload("washconnect-khach-hang.csv", rows);
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <ModuleHeader
        eyebrow="Khách hàng · Customer 360"
        title="Quản lý khách hàng"
        description="Hồ sơ cá nhân/doanh nghiệp, xe, lịch sử rửa, gói còn lại và sổ ví từ cùng một nguồn dữ liệu."
        actions={
          <>
            <Button variant="outline" onClick={exportCustomers} disabled={!visibleCustomers.length}>
              <Download className="mr-2 h-4 w-4" />Xuất CSV
            </Button>
            {isSuperAdmin && <Button variant="outline" onClick={() => setImportOpen(true)}>
              <Upload className="mr-2 h-4 w-4" />Nhập CSV
            </Button>}
            <Button onClick={() => { setCreateError(""); setCreateNotice(""); setCreateOpen(true); }}>
              <Plus className="mr-2 h-4 w-4" />Thêm khách hàng
            </Button>
          </>
        }
      />
      <MasterDataImportDialog
        kind="customers"
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={() => {
          void cache.invalidateQueries({ queryKey: getListCustomersQueryKey() });
          setCreateNotice("Đã hoàn tất nhập danh sách khách hàng; vui lòng xem số dòng hợp lệ và lỗi trong kết quả.");
        }}
      />
      {createNotice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{createNotice}</p>}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <MetricCard label="Khách hàng" value={visibleCustomers.length} note="Theo bộ lọc hiện tại" />
        <MetricCard label="Tổng lượt ghé" value={visibleCustomers.reduce((sum, customer) => sum + customer.totalVisits, 0)} note="Phiên và lượt tại trạm" color="green" />
        <MetricCard label="Tổng điểm hiện có" value={visibleCustomers.reduce((sum, customer) => sum + customer.points, 0).toLocaleString("vi-VN")} note="Trong danh sách đang xem" color="amber" />
      </div>

      <Card className="overflow-hidden rounded-xl border-slate-200">
        <div className="flex flex-col gap-3 border-b bg-white p-4 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input placeholder="Tìm theo tên hoặc số điện thoại..." value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} className="pl-9" aria-label="Tìm khách hàng" />
          </div>
          <select value={tierFilter} onChange={(event) => setTierFilter(event.target.value)} className="h-10 rounded-md border border-input bg-background px-3 text-sm" aria-label="Lọc theo hạng thành viên">
            <option value="all">Tất cả hạng thành viên</option>
            {tiers.map((tier) => <option key={tier} value={tier}>{tier}</option>)}
          </select>
          <select value={customerTypeFilter} onChange={(event) => setCustomerTypeFilter(event.target.value)} className="h-10 rounded-md border border-input bg-background px-3 text-sm" aria-label="Lọc theo loại khách hàng" data-testid="select-customer-type">
            <option value="all">Tất cả loại khách</option>
            <option value="individual">Cá nhân</option>
            <option value="business">Doanh nghiệp</option>
          </select>
        </div>
        {customersQuery.isError ? (
          <div role="alert" className="p-6 text-sm text-rose-700">{getApiError(customersQuery.error)}</div>
        ) : customersQuery.isLoading ? (
          <div className="p-8 text-center text-sm text-slate-500">Đang tải danh sách khách hàng…</div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>Khách hàng</TableHead><TableHead>Điện thoại</TableHead><TableHead>Hạng</TableHead><TableHead className="text-right">Lượt</TableHead><TableHead className="text-right">Điểm</TableHead><TableHead className="text-right">Số dư ví</TableHead><TableHead>Ngày đăng ký</TableHead><TableHead className="w-12" /></TableRow></TableHeader>
              <TableBody>
                {visibleCustomers.map((customer) => (
                  <TableRow key={customer.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setSelectedCustomerId(customer.id)}>
                    <TableCell className="font-semibold">{customer.name}<span className="ml-2 text-[10px] font-normal uppercase text-slate-400">{customer.customerType === "business" ? "Doanh nghiệp" : "Cá nhân"}</span>{customer.businessNames?.[0] && <p className="mt-1 text-xs font-normal text-slate-500">{customer.businessNames.join(", ")}</p>}</TableCell>
                    <TableCell>{customer.phone}</TableCell>
                    <TableCell><Badge variant="outline" className={`capitalize ${tierClass(customer.membershipTier)}`}>{customer.membershipTier}</Badge></TableCell>
                    <TableCell className="text-right">{customer.totalVisits}</TableCell>
                    <TableCell className="text-right">{customer.points.toLocaleString("vi-VN")}</TableCell>
                    <TableCell className="text-right font-medium">{formatMoney(customer.walletBalance)}</TableCell>
                    <TableCell className="text-slate-500">{new Date(customer.createdAt).toLocaleDateString("vi-VN")}</TableCell>
                    <TableCell><Button variant="ghost" size="icon" aria-label={`Xem ${customer.name}`}><Eye className="h-4 w-4 text-slate-500" /></Button></TableCell>
                  </TableRow>
                ))}
                {!visibleCustomers.length && <TableRow><TableCell colSpan={8} className="h-28 text-center text-slate-500">Không có khách hàng phù hợp với bộ lọc.</TableCell></TableRow>}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>

      <Dialog open={createOpen} onOpenChange={(open) => { setCreateOpen(open); if (!open) setDraft(emptyCustomer()); }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader><DialogTitle>Tạo hồ sơ khách hàng</DialogTitle><DialogDescription>Hồ sơ có mã riêng; biển số không được dùng làm định danh khách hàng hoặc xe.</DialogDescription></DialogHeader>
          <form onSubmit={submitCustomer} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Tên liên hệ"><Input required minLength={2} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
              <Field label="Điện thoại"><Input required minLength={8} value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} /></Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Email"><Input type="email" value={draft.email ?? ""} onChange={(e) => setDraft({ ...draft, email: e.target.value })} /></Field>
              <Field label="Loại khách"><select value={draft.customerType} onChange={(e) => setDraft({ ...draft, customerType: e.target.value as CustomerInput["customerType"] })} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm"><option value="individual">Cá nhân</option><option value="business">Doanh nghiệp</option></select></Field>
            </div>
            {draft.customerType === "business" && (
              <>
                <div className="grid gap-3 sm:grid-cols-2"><Field label="Tên doanh nghiệp"><Input required value={draft.businessName ?? ""} onChange={(e) => setDraft({ ...draft, businessName: e.target.value })} /></Field><Field label="Mã số thuế"><Input value={draft.taxCode ?? ""} onChange={(e) => setDraft({ ...draft, taxCode: e.target.value })} /></Field></div>
                <Field label="Vai trò liên hệ"><select value={draft.businessRole ?? "owner"} onChange={(e) => setDraft({ ...draft, businessRole: e.target.value as CustomerInput["businessRole"] })} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm"><option value="owner">Chủ doanh nghiệp</option><option value="administrator">Quản trị</option><option value="driver">Tài xế</option></select></Field>
              </>
            )}
            {createError && <p role="alert" className="text-sm text-rose-700">{createError}</p>}
            <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Hủy</Button><Button type="submit" disabled={createCustomer.isPending}>{createCustomer.isPending ? "Đang lưu…" : "Tạo khách hàng"}</Button></div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={selectedCustomerId !== null} onOpenChange={(open) => { if (!open) setSelectedCustomerId(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-5xl">
          <DialogHeader><DialogTitle>Customer 360</DialogTitle><DialogDescription>Hồ sơ, phương tiện, quyền lợi và lịch sử giao dịch của khách hàng.</DialogDescription></DialogHeader>
          {detailQuery.isLoading ? <p className="py-8 text-center text-sm text-slate-500">Đang tải hồ sơ…</p>
            : detailQuery.isError ? <p role="alert" className="py-4 text-sm text-rose-700">{getApiError(detailQuery.error)}</p>
              : detailQuery.data ? <CustomerDetailPanel detail={detailQuery.data} onSaved={() => {
                void cache.invalidateQueries({ queryKey: getGetCustomerQueryKey(detailQuery.data!.id) });
                void cache.invalidateQueries({ queryKey: getListCustomersQueryKey() });
              }} /> : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CustomerDetailPanel({ detail, onSaved }: { detail: CustomerDetail; onSaved: () => void }) {
  const cache = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [editError, setEditError] = useState("");
  const [editDraft, setEditDraft] = useState<CustomerUpdate>({});
  const [walletDelta, setWalletDelta] = useState("");
  const [walletReason, setWalletReason] = useState("");
  const [walletFeedback, setWalletFeedback] = useState("");
  const [walletError, setWalletError] = useState("");
  const [packageId, setPackageId] = useState("");
  const [issueReason, setIssueReason] = useState("");
  const [packageFeedback, setPackageFeedback] = useState("");
  const [packageError, setPackageError] = useState("");
  const [vehicleOpen, setVehicleOpen] = useState(false);
  const [vehicleDraft, setVehicleDraft] = useState<Omit<VehicleInput, "customerId">>({
    plateNumber: "",
    vehicleType: "car",
    brand: "",
    model: "",
    color: "",
    notes: "",
    relationshipType: "owner",
  });
  const [vehicleError, setVehicleError] = useState("");
  const [vehicleNotice, setVehicleNotice] = useState("");
  const updateCustomer = useUpdateCustomer();
  const createVehicle = useCreateVehicle();
  const adjustWallet = useAdjustCustomerWallet();
  const issuePackage = useIssueCustomerPackage();
  const activePackagesQuery = useListServicePackages(
    { status: "active" },
    { query: { queryKey: getListServicePackagesQueryKey({ status: "active" }) } },
  );

  useEffect(() => {
    setEditDraft({
      name: detail.name,
      phone: detail.phone,
      email: detail.email ?? null,
      customerType: detail.customerType ?? "individual",
      businessName: detail.businessLinks?.[0]?.legalName ?? null,
      taxCode: detail.businessLinks?.[0]?.taxCode ?? null,
      businessRole: (detail.businessLinks?.[0]?.role as CustomerUpdate["businessRole"]) ?? "owner",
    });
    setEditing(false);
  }, [detail]);

  const saveCustomer = async (event: FormEvent) => {
    event.preventDefault();
    setEditError("");
    try {
      await updateCustomer.mutateAsync({ id: detail.id, data: editDraft });
      await cache.invalidateQueries({ queryKey: getGetCustomerQueryKey(detail.id) });
      onSaved();
      setEditing(false);
    } catch (error) { setEditError(errorMessage(error)); }
  };

  const saveWallet = async (event: FormEvent) => {
    event.preventDefault();
    setWalletError("");
    setWalletFeedback("");
    const amount = Number(walletDelta);
    if (!Number.isSafeInteger(amount) || amount === 0 || !walletReason.trim()) {
      setWalletError("Nhập số tiền nguyên VND khác 0 và lý do điều chỉnh.");
      return;
    }
    try {
      await adjustWallet.mutateAsync({
        id: detail.id,
        data: { amount, reason: walletReason.trim(), idempotencyKey: requestKey() },
      });
      setWalletDelta("");
      setWalletReason("");
      setWalletFeedback("Đã cập nhật ví và ghi sổ giao dịch.");
      await cache.invalidateQueries({ queryKey: getGetCustomerQueryKey(detail.id) });
      onSaved();
    } catch (error) { setWalletError(errorMessage(error)); }
  };

  const issueCustomerPackage = async (event: FormEvent) => {
    event.preventDefault();
    setPackageError("");
    setPackageFeedback("");
    if (!packageId) {
      setPackageError("Chọn gói cần cấp.");
      return;
    }
    try {
      await issuePackage.mutateAsync({
        id: detail.id,
        data: { packageId: Number(packageId), idempotencyKey: requestKey(), reason: issueReason.trim() || "Cấp gói từ Customer 360" },
      });
      setPackageId("");
      setIssueReason("");
      setPackageFeedback("Đã cấp gói và ghi nhận số lượt ban đầu.");
      await cache.invalidateQueries({ queryKey: getGetCustomerQueryKey(detail.id) });
      onSaved();
    } catch (error) { setPackageError(errorMessage(error)); }
  };

  const createCustomerVehicle = async (event: FormEvent) => {
    event.preventDefault();
    setVehicleError("");
    setVehicleNotice("");
    try {
      await createVehicle.mutateAsync({
        data: {
          ...vehicleDraft,
          plateNumber: vehicleDraft.plateNumber.trim().toUpperCase(),
          customerId: detail.id,
        },
      });
      setVehicleDraft({ plateNumber: "", vehicleType: "car", brand: "", model: "", color: "", notes: "", relationshipType: "owner" });
      setVehicleOpen(false);
      setVehicleNotice("Đã liên kết phương tiện và ghi nhận biển số hiện tại.");
      await cache.invalidateQueries({ queryKey: getGetCustomerQueryKey(detail.id) });
      onSaved();
    } catch (error) { setVehicleError(errorMessage(error)); }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h3 className="text-xl font-bold text-slate-900">{detail.name}</h3><p className="text-sm text-slate-500">{detail.phone}{detail.email ? ` · ${detail.email}` : ""}</p><p className="mt-1 text-xs uppercase tracking-wide text-slate-400">{detail.customerType === "business" ? "Tài khoản doanh nghiệp" : "Khách hàng cá nhân"}</p></div>
        <div className="flex items-center gap-2"><Badge variant="outline" className={`capitalize ${tierClass(detail.membershipTier)}`}>{detail.membershipTier}</Badge><Button size="sm" variant="outline" onClick={() => setEditing((current) => !current)}><Edit3 className="mr-1.5 h-3.5 w-3.5" />{editing ? "Đóng sửa" : "Sửa hồ sơ"}</Button></div>
      </div>
      {editing && (
        <form onSubmit={saveCustomer} className="grid gap-3 rounded-xl border bg-slate-50 p-4 sm:grid-cols-2">
          <Field label="Tên"><Input required value={editDraft.name ?? ""} onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })} /></Field>
          <Field label="Điện thoại"><Input required value={editDraft.phone ?? ""} onChange={(e) => setEditDraft({ ...editDraft, phone: e.target.value })} /></Field>
          <Field label="Email"><Input type="email" value={editDraft.email ?? ""} onChange={(e) => setEditDraft({ ...editDraft, email: e.target.value || null })} /></Field>
          <Field label="Loại hồ sơ"><select value={editDraft.customerType ?? "individual"} onChange={(e) => setEditDraft({ ...editDraft, customerType: e.target.value as CustomerUpdate["customerType"] })} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm"><option value="individual">Cá nhân</option><option value="business">Doanh nghiệp</option></select></Field>
          {editDraft.customerType === "business" && <><Field label="Tên doanh nghiệp"><Input value={editDraft.businessName ?? ""} onChange={(e) => setEditDraft({ ...editDraft, businessName: e.target.value })} /></Field><Field label="Mã số thuế"><Input value={editDraft.taxCode ?? ""} onChange={(e) => setEditDraft({ ...editDraft, taxCode: e.target.value })} /></Field></>}
          {editDraft.customerType === "business" && <Field label="Vai trò liên hệ"><select data-testid="select-edit-customer-business-role" value={editDraft.businessRole ?? "owner"} onChange={(e) => setEditDraft({ ...editDraft, businessRole: e.target.value as CustomerUpdate["businessRole"] })} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm"><option value="owner">Chủ doanh nghiệp</option><option value="administrator">Quản trị</option><option value="driver">Tài xế</option></select></Field>}
          {editError && <p role="alert" className="text-sm text-rose-700 sm:col-span-2">{editError}</p>}
          <div className="sm:col-span-2"><Button type="submit" disabled={updateCustomer.isPending}>{updateCustomer.isPending ? "Đang lưu…" : "Lưu hồ sơ"}</Button></div>
        </form>
      )}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Số dư ví" value={formatMoney(detail.walletBalance)} note="VND" />
        <MetricCard label="Điểm tích lũy" value={detail.points.toLocaleString("vi-VN")} note="Điểm thành viên" color="amber" />
        <MetricCard label="Tổng chi tiêu" value={formatMoney(detail.totalSpend)} note="Phiên và lượt hoàn tất" color="green" />
        <MetricCard label="Gói còn lượt" value={(detail.packageBalances ?? []).reduce((sum, item) => sum + item.remainingUses, 0)} note="Lượt chưa sử dụng" color="blue" />
      </div>
      {(detail.businessLinks?.length ?? 0) > 0 && <section className="rounded-lg border p-4"><h4 className="mb-2 text-sm font-semibold text-slate-800">Doanh nghiệp liên kết</h4><div className="flex flex-wrap gap-2">{detail.businessLinks?.map((business) => <div key={`${business.businessId}-${business.role}`} className="rounded-md bg-slate-50 px-3 py-2 text-sm"><span className="font-medium">{business.legalName}</span><span className="ml-2 text-xs text-slate-500">{business.taxCode || "Chưa có MST"} · {business.role}</span></div>)}</div></section>}
      {detail.membership && <section className="rounded-lg border p-4"><h4 className="text-sm font-semibold text-slate-800">Hội viên · {detail.membership.tier}</h4><p className="mt-1 text-xs text-slate-500">{detail.membership.points ?? detail.points} điểm · {detail.membership.totalWashes ?? 0} lượt đã dùng{detail.membership.expiryDate ? ` · hết hạn ${new Date(detail.membership.expiryDate).toLocaleDateString("vi-VN")}` : ""}</p><div className="mt-2 flex flex-wrap gap-2">{(detail.membership.benefits ?? []).map((benefit) => <Badge key={benefit} variant="secondary">{benefit}</Badge>)}</div></section>}

      <section>
        <div className="mb-2 flex items-center justify-between gap-2"><h4 className="text-sm font-semibold text-slate-800">Xe và lịch sử biển số ({detail.vehicles.length})</h4><Button type="button" size="sm" variant="outline" onClick={() => { setVehicleOpen((open) => !open); setVehicleError(""); }}><Plus className="mr-1.5 h-3.5 w-3.5" />Thêm xe</Button></div>
        {vehicleOpen && <form onSubmit={createCustomerVehicle} className="mb-3 grid gap-2 rounded-lg border border-blue-100 bg-blue-50/40 p-3 sm:grid-cols-3">
          <Field label="Biển số"><Input required minLength={3} maxLength={20} value={vehicleDraft.plateNumber} onChange={(e) => setVehicleDraft({ ...vehicleDraft, plateNumber: e.target.value.toUpperCase() })} /></Field>
          <Field label="Loại xe"><select value={vehicleDraft.vehicleType} onChange={(e) => setVehicleDraft({ ...vehicleDraft, vehicleType: e.target.value as VehicleInput["vehicleType"] })} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm"><option value="car">Ô tô</option><option value="motorcycle">Xe máy</option><option value="commercial">Xe thương mại</option></select></Field>
          <Field label="Quan hệ với xe"><select value={vehicleDraft.relationshipType ?? "owner"} onChange={(e) => setVehicleDraft({ ...vehicleDraft, relationshipType: e.target.value as VehicleInput["relationshipType"] })} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm"><option value="owner">Chủ xe</option><option value="user">Người sử dụng</option><option value="driver">Tài xế</option></select></Field>
          <Field label="Hãng"><Input value={vehicleDraft.brand ?? ""} onChange={(e) => setVehicleDraft({ ...vehicleDraft, brand: e.target.value })} /></Field>
          <Field label="Mẫu xe"><Input value={vehicleDraft.model ?? ""} onChange={(e) => setVehicleDraft({ ...vehicleDraft, model: e.target.value })} /></Field>
          <Field label="Màu xe"><Input value={vehicleDraft.color ?? ""} onChange={(e) => setVehicleDraft({ ...vehicleDraft, color: e.target.value })} /></Field>
          {vehicleError && <p role="alert" className="text-xs text-rose-700 sm:col-span-3">{vehicleError}</p>}
          <div className="flex gap-2 sm:col-span-3"><Button type="submit" size="sm" disabled={createVehicle.isPending}>{createVehicle.isPending ? "Đang lưu…" : "Liên kết xe"}</Button><Button type="button" size="sm" variant="ghost" onClick={() => setVehicleOpen(false)}>Hủy</Button></div>
        </form>}
        {vehicleNotice && <p role="status" className="mb-2 text-xs text-emerald-700">{vehicleNotice}</p>}
        <div className="divide-y rounded-lg border">
          {detail.vehicles.map((vehicle) => <VehicleRecord key={vehicle.id} vehicle={vehicle} onSaved={() => {
            void cache.invalidateQueries({ queryKey: getGetCustomerQueryKey(detail.id) });
            onSaved();
          }} />)}
          {!detail.vehicles.length && <p className="p-3 text-sm text-slate-500">Chưa có xe đăng ký.</p>}
        </div>
      </section>

      <section className="space-y-3">
        <div><h4 className="text-sm font-semibold text-slate-800">Gói dịch vụ và số dư lượt</h4><p className="mt-1 text-xs text-slate-500">Lượt được giữ khi xác nhận đơn; ghi nhận sử dụng khi bắt đầu rửa.</p></div>
        <form onSubmit={issueCustomerPackage} className="grid gap-2 rounded-lg border border-blue-100 bg-blue-50/50 p-3 sm:grid-cols-[1fr_1fr_auto]">
          <select value={packageId} onChange={(e) => setPackageId(e.target.value)} className="h-10 rounded-md border border-input bg-white px-3 text-sm"><option value="">Chọn gói để cấp</option>{(activePackagesQuery.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.packageName} · {item.includedUses} lượt · {formatMoney(item.price)}</option>)}</select>
          <Input value={issueReason} onChange={(e) => setIssueReason(e.target.value)} placeholder="Lý do cấp gói" />
          <Button type="submit" disabled={issuePackage.isPending || activePackagesQuery.isLoading}><Plus className="mr-1 h-4 w-4" />{issuePackage.isPending ? "Đang cấp…" : "Cấp gói"}</Button>
          {packageError && <p role="alert" className="text-xs text-rose-700 sm:col-span-3">{packageError}</p>}
          {packageFeedback && <p role="status" className="text-xs text-emerald-700 sm:col-span-3">{packageFeedback}</p>}
        </form>
        <div className="space-y-2">
          {(detail.packageBalances ?? []).map((item) => <PackageBalanceRow key={item.id} customerId={detail.id} item={item} onSaved={onSaved} />)}
          {!detail.packageBalances?.length && <p className="rounded-lg border border-dashed p-4 text-sm text-slate-500">Khách hàng chưa có gói đã cấp.</p>}
        </div>
      </section>

      <section className="rounded-lg border p-4">
        <div className="flex items-center gap-2"><Wallet className="h-4 w-4 text-slate-500" /><h4 className="text-sm font-semibold text-slate-800">Điều chỉnh ví</h4></div>
        <form onSubmit={saveWallet} className="mt-3 grid gap-2 sm:grid-cols-[.7fr_1.3fr_auto]">
          <Input type="number" step="1" value={walletDelta} onChange={(e) => setWalletDelta(e.target.value)} placeholder="VD: 50000 hoặc -20000" aria-label="Số tiền điều chỉnh ví" />
          <Input value={walletReason} onChange={(e) => setWalletReason(e.target.value)} placeholder="Lý do bắt buộc để kiểm toán" aria-label="Lý do điều chỉnh ví" />
          <Button type="submit" disabled={adjustWallet.isPending}>{adjustWallet.isPending ? "Đang lưu…" : "Ghi điều chỉnh"}</Button>
          {walletError && <p role="alert" className="text-xs text-rose-700 sm:col-span-3">{walletError}</p>}
          {walletFeedback && <p role="status" className="text-xs text-emerald-700 sm:col-span-3">{walletFeedback}</p>}
        </form>
        <div className="mt-4 divide-y rounded-lg border">
          {(detail.walletTransactions ?? []).map((transaction) => <div key={transaction.id} className="flex flex-wrap justify-between gap-2 p-2.5 text-xs"><div><p className="font-medium">{transaction.description || transaction.type}</p><p className="mt-0.5 text-slate-500">{formatDateTime(transaction.createdAt)} · {transaction.type}</p></div><div className="text-right"><p className="font-mono font-semibold">{formatMoney(transaction.amount)}</p><p className="text-slate-500">Sau giao dịch: {transaction.balanceAfter == null ? "—" : formatMoney(transaction.balanceAfter)}</p></div></div>)}
          {!detail.walletTransactions?.length && <p className="p-3 text-xs text-slate-500">Chưa có giao dịch ví.</p>}
        </div>
      </section>

      <section>
        <h4 className="mb-2 text-sm font-semibold text-slate-800">Lịch sử rửa tại trạm</h4>
        <div className="divide-y rounded-lg border">
          {(detail.recentVisits ?? []).map((visit) => <div key={visit.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"><div><p className="font-medium">{visit.plateNumber} · {visit.branchName}</p><p className="text-xs text-slate-500">{formatDateTime(visit.arrivedAt)} · {visit.status} · {visit.washMode}</p></div><span className="font-mono font-semibold">{formatMoney(visit.totalAmount)}</span></div>)}
          {!detail.recentVisits?.length && !detail.recentSessions.length && <p className="p-3 text-sm text-slate-500">Chưa có lịch sử rửa xe.</p>}
          {detail.recentSessions.map((session) => <div key={`session-${session.id}`} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"><div><p className="font-medium">{session.plateNumber || "Không có biển số"} · {session.boxCode || "Buồng tự phục vụ"}</p><p className="text-xs text-slate-500">{formatDateTime(session.startTime)} · {session.status}</p></div><span className="font-mono font-semibold">{formatMoney(session.totalAmount)}</span></div>)}
        </div>
      </section>
    </div>
  );
}

function VehicleRecord({ vehicle, onSaved }: { vehicle: VehicleListItem; onSaved: () => void }) {
  const cache = useQueryClient();
  const updateVehicle = useUpdateVehicle();
  const detailQuery = useGetVehicle(vehicle.id, {
    query: { queryKey: getGetVehicleQueryKey(vehicle.id) },
  });
  const [editing, setEditing] = useState(false);
  const [plate, setPlate] = useState(vehicle.plateNumber);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [relationOpen, setRelationOpen] = useState(false);
  const [relationSearch, setRelationSearch] = useState("");
  const [relationCustomerId, setRelationCustomerId] = useState("");
  const [relationType, setRelationType] = useState<"user" | "driver">("driver");
  const [relationError, setRelationError] = useState("");
  const [relationNotice, setRelationNotice] = useState("");
  const relationCustomersQuery = useListCustomers(
    { q: relationSearch.trim() },
    {
      query: {
        queryKey: getListCustomersQueryKey({ q: relationSearch.trim() }),
        enabled: relationOpen && relationSearch.trim().length >= 2,
      },
    },
  );
  const savePlate = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setNotice("");
    try {
      await updateVehicle.mutateAsync({ id: vehicle.id, data: { plateNumber: plate.trim().toUpperCase() } });
      setEditing(false);
      setNotice("Biển số đã đổi; biển số cũ vẫn được lưu trong lịch sử.");
      onSaved();
    } catch (caught) { setError(errorMessage(caught)); }
  };
  const addVehicleRelation = async (event: FormEvent) => {
    event.preventDefault();
    setRelationError("");
    setRelationNotice("");
    if (!relationCustomerId) {
      setRelationError("Tìm và chọn khách hàng trước khi liên kết.");
      return;
    }
    try {
      await updateVehicle.mutateAsync({
        id: vehicle.id,
        data: { customerId: Number(relationCustomerId), relationshipType: relationType },
      });
      setRelationCustomerId("");
      setRelationSearch("");
      setRelationNotice("Đã thêm người sử dụng phương tiện.");
      await cache.invalidateQueries({ queryKey: getGetVehicleQueryKey(vehicle.id) });
      onSaved();
    } catch (caught) { setRelationError(errorMessage(caught)); }
  };
  return (
    <div className="p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-mono font-semibold">{vehicle.plateNumber}</span>
        <span className="text-slate-500">{[vehicle.brand, vehicle.model, vehicle.vehicleType].filter(Boolean).join(" · ") || "Chưa có thông tin"}</span>
        <div className="flex gap-1"><Button type="button" size="sm" variant="ghost" onClick={() => { setEditing((value) => !value); setPlate(vehicle.plateNumber); setError(""); }}><Edit3 className="mr-1 h-3.5 w-3.5" />Đổi biển số</Button><Button type="button" size="sm" variant="ghost" onClick={() => { setRelationOpen((value) => !value); setRelationError(""); }}><Plus className="mr-1 h-3.5 w-3.5" />Thêm người dùng</Button></div>
      </div>
      {editing && <form onSubmit={savePlate} className="mt-2 flex flex-wrap gap-2"><Input required minLength={3} maxLength={20} value={plate} onChange={(e) => setPlate(e.target.value.toUpperCase())} className="max-w-xs font-mono" aria-label="Biển số mới" /><Button type="submit" size="sm" disabled={updateVehicle.isPending}>{updateVehicle.isPending ? "Đang lưu…" : "Lưu biển số"}</Button></form>}
      {error && <p role="alert" className="mt-1 text-xs text-rose-700">{error}</p>}
      {notice && <p role="status" className="mt-1 text-xs text-emerald-700">{notice}</p>}
      {(detailQuery.data?.customerRelations?.length ?? 0) > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{detailQuery.data?.customerRelations?.filter((relation) => relation.status === "active").map((relation) => <span key={`${relation.customerId}-${relation.relationshipType}`} className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] text-emerald-800">{relation.customerName} · {relation.relationshipType === "owner" ? "chủ xe" : relation.relationshipType === "user" ? "người sử dụng" : "tài xế"}</span>)}</div>}
      {relationOpen && <form onSubmit={addVehicleRelation} className="mt-2 grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-[1fr_.7fr_.8fr_auto]">
        <div><Input value={relationSearch} onChange={(e) => { setRelationSearch(e.target.value); setRelationCustomerId(""); }} placeholder="Tìm tên hoặc số điện thoại" aria-label="Tìm người dùng phương tiện" /><select value={relationCustomerId} onChange={(e) => setRelationCustomerId(e.target.value)} className="mt-1 h-9 w-full rounded-md border border-input bg-white px-2 text-xs"><option value="">{relationSearch.trim().length < 2 ? "Nhập ít nhất 2 ký tự" : relationCustomersQuery.isLoading ? "Đang tìm..." : "Chọn khách hàng"}</option>{(relationCustomersQuery.data ?? []).filter((customer) => customer.id !== vehicle.customerId).map((customer) => <option key={customer.id} value={customer.id}>{customer.name} · {customer.phone}</option>)}</select></div>
        <select value={relationType} onChange={(e) => setRelationType(e.target.value as typeof relationType)} className="h-10 rounded-md border border-input bg-white px-2 text-sm"><option value="driver">Tài xế</option><option value="user">Người sử dụng</option></select>
        <p className="self-center text-[10px] leading-4 text-slate-500">Không đổi chủ xe. Lịch sử rửa vẫn gắn với phương tiện.</p>
        <Button type="submit" size="sm" disabled={updateVehicle.isPending || relationCustomersQuery.isLoading}>{updateVehicle.isPending ? "Đang lưu…" : "Liên kết"}</Button>
        {relationError && <p role="alert" className="text-xs text-rose-700 sm:col-span-4">{relationError}</p>}
        {relationNotice && <p role="status" className="text-xs text-emerald-700 sm:col-span-4">{relationNotice}</p>}
      </form>}
      {(vehicle.plateHistory?.length ?? 0) > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{vehicle.plateHistory?.map((plateRecord) => <span key={`${vehicle.id}-${plateRecord.plateNumber}-${plateRecord.effectiveFrom}`} className="rounded bg-slate-50 px-2 py-1 font-mono text-[10px] text-slate-600">{plateRecord.plateNumber} · {formatDateTime(plateRecord.effectiveFrom)}{plateRecord.effectiveTo ? ` – ${formatDateTime(plateRecord.effectiveTo)}` : " · hiện tại"}</span>)}</div>}
    </div>
  );
}

function PackageBalanceRow({ customerId, item, onSaved }: {
  customerId: number;
  item: NonNullable<CustomerDetail["packageBalances"]>[number];
  onSaved: () => void;
}) {
  const cache = useQueryClient();
  const adjust = useAdjustCustomerPackage();
  const [delta, setDelta] = useState("");
  const [reason, setReason] = useState("");
  const [action, setAction] = useState<PackageAdjustmentInput["action"]>("adjustment");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setNotice("");
    const amount = Number(delta);
    if (!Number.isSafeInteger(amount) || amount === 0 || !reason.trim() || (action === "refund" && amount < 0)) {
      setError("Nhập số lượt nguyên khác 0, lý do và chỉ hoàn số lượt dương.");
      return;
    }
    try {
      await adjust.mutateAsync({
        id: item.id,
        data: { delta: amount, action, reason: reason.trim(), idempotencyKey: requestKey() },
      });
      setDelta("");
      setReason("");
      setNotice("Đã ghi điều chỉnh vào sổ gói.");
      await cache.invalidateQueries({ queryKey: getGetCustomerQueryKey(customerId) });
      onSaved();
    } catch (caught) { setError(errorMessage(caught)); }
  };
  return (
    <div className="rounded-lg border p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><p className="font-semibold text-slate-800">{item.packageName} <span className="font-mono text-xs text-slate-500">({item.packageCode})</span></p><p className="mt-1 text-xs text-slate-500">{item.remainingUses} lượt còn lại · {item.reservedUses} lượt đang giữ · {item.totalUses} lượt ban đầu</p><p className="mt-1 text-[10px] text-slate-400">{item.branchIds.length ? `Áp dụng tại ${item.branchIds.length} cơ sở` : "Áp dụng toàn mạng lưới"} · hết hạn {item.expiresAt ? new Date(item.expiresAt).toLocaleDateString("vi-VN") : "không giới hạn"}{item.voucherCode ? ` · voucher ${item.voucherCode}` : ""}</p></div>
        <Badge variant="outline">{item.status}</Badge>
      </div>
      <form onSubmit={submit} className="mt-3 grid gap-2 sm:grid-cols-[.45fr_.65fr_1.4fr_auto]">
        <Input type="number" step="1" value={delta} onChange={(e) => setDelta(e.target.value)} placeholder="+1 / -1" aria-label="Số lượt điều chỉnh" />
        <select value={action} onChange={(e) => setAction(e.target.value as PackageAdjustmentInput["action"])} className="h-10 rounded-md border border-input bg-white px-3 text-sm"><option value="adjustment">Điều chỉnh</option><option value="refund">Hoàn lượt</option></select>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Lý do bắt buộc" aria-label="Lý do điều chỉnh gói" />
        <Button type="submit" variant="outline" disabled={adjust.isPending}>{adjust.isPending ? "Đang lưu…" : "Ghi sổ"}</Button>
        {error && <p role="alert" className="text-xs text-rose-700 sm:col-span-4">{error}</p>}
        {notice && <p role="status" className="text-xs text-emerald-700 sm:col-span-4">{notice}</p>}
      </form>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block space-y-1"><span className="text-xs font-semibold text-slate-600">{label}</span>{children}</label>;
}
