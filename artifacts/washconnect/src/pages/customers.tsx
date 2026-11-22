import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetCustomerQueryKey,
  getGetVehicleQueryKey,
  getGetMeQueryKey,
  getListCustomersQueryKey,
  getListLocationsQueryKey,
  getListPartnersQueryKey,
  getListProvincesQueryKey,
  getListServicePackagesQueryKey,
  useAdjustCustomerPackage,
  useAdjustCustomerWallet,
  useCreateCustomerAddress,
  useCreateCustomer,
  useDeleteCustomerAddress,
  useCreateVehicle,
  useRecordCustomerConsent,
  useWithdrawCustomerConsent,
  useGetCustomer,
  useGetVehicle,
  useIssueCustomerPackage,
  useGetMe,
  useListCustomers,
  useListLocations,
  useListPartners,
  useListProvinces,
  useListServicePackages,
  useUpdateCustomer,
  useUpdateCustomerAddress,
  useUpdateVehicle,
  exportCustomers as fetchCustomerExport,
  type CustomerAddress,
  type CustomerAddressInput,
  type CustomerAddressUpdate,
  type CustomerConsent,
  type CustomerConsentInput,
  type CustomerDetail,
  type CustomerInput,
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
const emptyCustomerAddress = (): CustomerAddressInput => ({
  addressType: "home",
  label: "",
  recipientName: "",
  recipientPhone: "",
  addressLine: "",
  ward: "",
  district: "",
  province: "",
  postalCode: "",
  country: "Việt Nam",
  isDefault: false,
});

function tierClass(tier: string) {
  return {
    bronze: "bg-orange-50 text-orange-800 border-orange-200",
    silver: "bg-slate-100 text-slate-600 border-slate-300",
    gold: "bg-amber-100 text-amber-800 border-amber-300",
    platinum: "bg-slate-800 text-white border-slate-700",
  }[tier] ?? "bg-slate-100 text-slate-700";
}

function addressTypeLabel(type: CustomerAddress["addressType"]) {
  return {
    home: "Nhà riêng",
    billing: "Xuất hóa đơn",
    work: "Nơi làm việc",
    other: "Khác",
  }[type];
}

function consentDecisionLabel(decision: CustomerConsent["decision"]) {
  return {
    granted: "Đồng ý",
    denied: "Không đồng ý",
    withdrawn: "Đã rút lại",
  }[decision];
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message.replace(/^HTTP \d+ [^:]+:\s*/, "") : "Không thể lưu dữ liệu.";
}

function requestKey() {
  return globalThis.crypto?.randomUUID?.() ?? `req-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function readCustomerProfileContext(currentLocation: string) {
  const query = currentLocation.includes("?") ? currentLocation.slice(currentLocation.indexOf("?") + 1) : "";
  const params = new URLSearchParams(query);
  const requestedId = Number(params.get("customerId"));
  const returnTo = params.get("returnTo");
  return {
    customerId: Number.isSafeInteger(requestedId) && requestedId > 0 ? requestedId : null,
    returnTo: returnTo?.startsWith("/partners/") ? returnTo : null,
    view: params.get("view") === "360" ? "360" as const : "list" as const,
  };
}

export default function Customers() {
  const [location, setLocation] = useLocation();
  const profileContext = readCustomerProfileContext(location);
  const cache = useQueryClient();
  const [searchQuery, setSearchQuery] = useState("");
  const [tierFilter, setTierFilter] = useState("all");
  const [customerTypeFilter, setCustomerTypeFilter] = useState("all");
  const [partnerFilter, setPartnerFilter] = useState("");
  const [provinceFilter, setProvinceFilter] = useState("");
  const [branchFilter, setBranchFilter] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(profileContext.customerId);
  const [createOpen, setCreateOpen] = useState(false);
  const [draft, setDraft] = useState<CustomerInput>(emptyCustomer);
  const [createError, setCreateError] = useState("");
  const [createNotice, setCreateNotice] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const createCustomer = useCreateCustomer();
  const accessQuery = useGetMe({ query: { queryKey: getGetMeQueryKey(), retry: false } });
  const isSuperAdmin = accessQuery.data?.roles.some((role) => role.portalType === "super_admin") ?? false;
  const partnersQuery = useListPartners({ query: { queryKey: getListPartnersQueryKey(), enabled: isSuperAdmin } });
  const provincesQuery = useListProvinces(undefined, { query: { queryKey: getListProvincesQueryKey(), enabled: isSuperAdmin } });
  const locationsQuery = useListLocations({ query: { queryKey: getListLocationsQueryKey(), enabled: isSuperAdmin } });

  const params = {
    q: searchQuery.trim() || undefined,
    tier: tierFilter === "all" ? undefined : tierFilter,
    customerType: customerTypeFilter === "all" ? undefined : customerTypeFilter as "individual" | "business",
    partnerId: partnerFilter || undefined,
    provinceId: provinceFilter || undefined,
    branchId: branchFilter ? Number(branchFilter) : undefined,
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
  const visibleCustomers = customers;
  const availableLocations = (locationsQuery.data ?? []).filter((item) =>
    (!partnerFilter || item.partnerId === partnerFilter)
    && (!provinceFilter || item.provinceId === provinceFilter)
    && item.legacyBranchId != null,
  );

  useEffect(() => {
    setSelectedCustomerId(profileContext.customerId);
  }, [profileContext.customerId, location]);

  function openCustomer(customerId: number) {
    setSelectedCustomerId(customerId);
    const mode = profileContext.view === "360" ? "&view=360" : "";
    setLocation(`/customers?customerId=${customerId}${mode}`);
  }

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

  async function exportCustomers() {
    setExportError("");
    setExporting(true);
    try {
      const exported = await fetchCustomerExport({
        q: params.q,
        tier: params.tier,
        customerType: params.customerType,
        partnerId: params.partnerId,
        provinceId: params.provinceId,
        branchId: params.branchId,
      });
      const scoped = exported;
      const rows: (string | number)[][] = [
        ["Khách hàng", "Loại", "Điện thoại", "Email", "Hạng", "Điểm", "Số xe", "Số lượt", "Ví (VND)", "Ngày đăng ký", "Địa chỉ", "Lịch sử đồng ý"],
        ...scoped.map((customer) => [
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
          customer.addresses.map((address) =>
            `${address.addressType}${address.isDefault ? " (mặc định)" : ""}: ${[
              address.addressLine, address.ward, address.district, address.province, address.country,
            ].filter(Boolean).join(", ")}`,
          ).join(" | "),
          customer.consentHistory.map((consent) =>
            `${consent.purpose} · ${consent.policyVersion} · ${consent.decision} · ${consent.source} · ${formatDateTime(consent.occurredAt)}`,
          ).join(" | "),
        ]),
      ];
      csvDownload("washconnect-khach-hang.csv", rows);
    } catch (error) {
      setExportError(errorMessage(error));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <ModuleHeader
        eyebrow={profileContext.view === "360" ? "Customer 360 · hồ sơ toàn mạng lưới" : "Master data · Customer"}
        title={profileContext.view === "360" ? "Tra cứu hồ sơ khách hàng" : "Danh sách khách hàng"}
        description={profileContext.view === "360"
          ? "Tìm khách hàng để mở hồ sơ 360 gồm phương tiện, lịch sử dịch vụ, gói, ví và giao dịch."
          : "Tra cứu hồ sơ khách hàng toàn mạng lưới theo đối tác, tỉnh thành và trạm đã phục vụ."}
        actions={
          <>
            {profileContext.view !== "360" && <Button variant="outline" onClick={() => void exportCustomers()} disabled={!visibleCustomers.length || exporting}>
              <Download className="mr-2 h-4 w-4" />{exporting ? "Đang xuất…" : "Xuất CSV"}
            </Button>}
            {profileContext.view !== "360" && isSuperAdmin && <Button variant="outline" onClick={() => setImportOpen(true)}>
              <Upload className="mr-2 h-4 w-4" />Nhập CSV
            </Button>}
            {profileContext.view !== "360" && <Button onClick={() => { setCreateError(""); setCreateNotice(""); setCreateOpen(true); }}>
              <Plus className="mr-2 h-4 w-4" />Thêm khách hàng
            </Button>}
          </>
        }
      />
      {profileContext.returnTo && selectedCustomerId === null && (
        <Link
          href={profileContext.returnTo}
          className="inline-flex items-center gap-2 rounded-lg border border-[#cbdad7] bg-white px-3 py-2 text-sm font-semibold text-[#31575a] hover:bg-[#eff7f4]"
          data-testid="link-return-to-partner-history"
        >
          Quay lại lịch sử dịch vụ tại trạm
        </Link>
      )}
      {exportError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{exportError}</p>}
      {profileContext.view !== "360" && <MasterDataImportDialog
        kind="customers"
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={() => {
          void cache.invalidateQueries({ queryKey: getListCustomersQueryKey() });
          setCreateNotice("Đã hoàn tất nhập danh sách khách hàng; vui lòng xem số dòng hợp lệ và lỗi trong kết quả.");
        }}
      />}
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
          <select value={partnerFilter} onChange={(event) => { setPartnerFilter(event.target.value); setBranchFilter(""); }} className="h-10 rounded-md border border-input bg-background px-3 text-sm" aria-label="Lọc theo đối tác">
            <option value="">Tất cả đối tác</option>
            {(partnersQuery.data ?? []).map((partner) => <option key={partner.id} value={partner.id}>{partner.partnerName}</option>)}
          </select>
          <select value={provinceFilter} onChange={(event) => { setProvinceFilter(event.target.value); setBranchFilter(""); }} className="h-10 rounded-md border border-input bg-background px-3 text-sm" aria-label="Lọc theo tỉnh thành">
            <option value="">Tất cả tỉnh/thành</option>
            {(provincesQuery.data ?? []).map((province) => <option key={province.id} value={province.id}>{province.provinceName}</option>)}
          </select>
          <select value={branchFilter} onChange={(event) => setBranchFilter(event.target.value)} className="h-10 rounded-md border border-input bg-background px-3 text-sm" aria-label="Lọc theo trạm">
            <option value="">Tất cả trạm</option>
            {availableLocations.map((site) => <option key={site.id} value={site.legacyBranchId!}>{site.locationName}</option>)}
          </select>
        </div>
        {customersQuery.isError ? (
          <div role="alert" className="p-6 text-sm text-rose-700">{getApiError(customersQuery.error)}</div>
        ) : customersQuery.isLoading ? (
          <div className="p-8 text-center text-sm text-slate-500">Đang tải danh sách khách hàng…</div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>Mã / Khách hàng</TableHead><TableHead>Điện thoại</TableHead><TableHead>Loại / Hạng</TableHead><TableHead className="text-right">Xe</TableHead><TableHead className="text-right">Lượt</TableHead><TableHead className="text-right">Chi tiêu</TableHead><TableHead>Lần ghé gần nhất</TableHead><TableHead>Trạm ưu tiên</TableHead><TableHead>Đối tác</TableHead><TableHead>Trạng thái</TableHead><TableHead className="w-12" /></TableRow></TableHeader>
              <TableBody>
                {visibleCustomers.map((customer) => (
                  <TableRow key={customer.id} className="cursor-pointer hover:bg-slate-50" onClick={() => openCustomer(customer.id)}>
                    <TableCell className="font-semibold"><span className="mr-2 font-mono text-xs text-slate-400">CUS-{customer.id}</span>{customer.name}{customer.businessNames?.[0] && <p className="mt-1 text-xs font-normal text-slate-500">{customer.businessNames.join(", ")}</p>}</TableCell>
                    <TableCell>{customer.phone}</TableCell>
                    <TableCell><span className="block text-xs">{customer.customerType === "business" ? "Doanh nghiệp" : "Cá nhân"}</span><Badge variant="outline" className={`mt-1 capitalize ${tierClass(customer.membershipTier)}`}>{customer.membershipTier}</Badge></TableCell>
                    <TableCell className="text-right">{customer.vehicleCount}</TableCell>
                    <TableCell className="text-right">{customer.totalVisits}</TableCell>
                    <TableCell className="text-right font-medium">{formatMoney(customer.totalSpend ?? 0)}</TableCell>
                    <TableCell className="text-slate-500">{customer.lastVisit ? formatDateTime(customer.lastVisit) : "Chưa có lượt rửa"}</TableCell>
                    <TableCell>{customer.preferredSite || "—"}</TableCell>
                    <TableCell>{customer.partnerName || "—"}</TableCell>
                    <TableCell><Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700">{customer.status === "inactive" ? "Ngưng hoạt động" : "Đang hoạt động"}</Badge></TableCell>
                    <TableCell><Button variant="ghost" size="icon" aria-label={`Xem ${customer.name}`}><Eye className="h-4 w-4 text-slate-500" /></Button></TableCell>
                  </TableRow>
                ))}
                {!visibleCustomers.length && <TableRow><TableCell colSpan={11} className="h-28 text-center text-slate-500">Không có khách hàng phù hợp với bộ lọc.</TableCell></TableRow>}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>

      <Dialog open={profileContext.view !== "360" && createOpen} onOpenChange={(open) => { setCreateOpen(open); if (!open) setDraft(emptyCustomer()); }}>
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

      <Dialog open={selectedCustomerId !== null} onOpenChange={(open) => { if (!open) { setSelectedCustomerId(null); setLocation(profileContext.view === "360" ? "/customers?view=360" : "/customers"); } }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-5xl">
          <DialogHeader><DialogTitle>Customer 360</DialogTitle><DialogDescription>Hồ sơ, phương tiện, quyền lợi và lịch sử giao dịch của khách hàng.</DialogDescription></DialogHeader>
          {profileContext.returnTo && (
            <Link
              href={profileContext.returnTo}
              className="inline-flex w-fit items-center gap-2 rounded-lg border border-[#cbdad7] px-3 py-2 text-sm font-semibold text-[#31575a] hover:bg-[#eff7f4]"
              data-testid="link-return-to-partner-history-dialog"
            >
              Quay lại lịch sử dịch vụ tại trạm
            </Link>
          )}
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
  const [activeTab, setActiveTab] = useState("overview");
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
  const [addressDraft, setAddressDraft] = useState<CustomerAddressInput>(emptyCustomerAddress);
  const [addressFormOpen, setAddressFormOpen] = useState(false);
  const [addressEditingId, setAddressEditingId] = useState<number | null>(null);
  const [addressEditDraft, setAddressEditDraft] = useState<CustomerAddressUpdate>({});
  const [addressError, setAddressError] = useState("");
  const [addressNotice, setAddressNotice] = useState("");
  const [consentDraft, setConsentDraft] = useState<CustomerConsentInput>({
    purpose: "service_updates",
    policyVersion: "1.0",
    decision: "granted",
    source: "staff",
  });
  const [consentError, setConsentError] = useState("");
  const [consentNotice, setConsentNotice] = useState("");
  const updateCustomer = useUpdateCustomer();
  const createAddress = useCreateCustomerAddress();
  const updateAddress = useUpdateCustomerAddress();
  const deleteAddress = useDeleteCustomerAddress();
  const recordConsent = useRecordCustomerConsent();
  const withdrawConsent = useWithdrawCustomerConsent();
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

  const submitAddress = async (event: FormEvent) => {
    event.preventDefault();
    setAddressError("");
    setAddressNotice("");
    try {
      await createAddress.mutateAsync({
        id: detail.id,
        data: { ...addressDraft, addressLine: addressDraft.addressLine.trim() },
      });
      setAddressDraft(emptyCustomerAddress());
      setAddressFormOpen(false);
      setAddressNotice("Đã thêm địa chỉ vào hồ sơ.");
      await cache.invalidateQueries({ queryKey: getGetCustomerQueryKey(detail.id) });
      onSaved();
    } catch (error) { setAddressError(errorMessage(error)); }
  };

  const saveAddress = async (event: FormEvent, addressId: number) => {
    event.preventDefault();
    setAddressError("");
    try {
      await updateAddress.mutateAsync({
        id: detail.id,
        addressId,
        data: addressEditDraft,
      });
      setAddressEditingId(null);
      setAddressNotice("Đã cập nhật địa chỉ.");
      await cache.invalidateQueries({ queryKey: getGetCustomerQueryKey(detail.id) });
      onSaved();
    } catch (error) { setAddressError(errorMessage(error)); }
  };

  const removeAddress = async (addressId: number) => {
    setAddressError("");
    setAddressNotice("");
    try {
      await deleteAddress.mutateAsync({ id: detail.id, addressId });
      setAddressNotice("Đã xóa địa chỉ.");
      await cache.invalidateQueries({ queryKey: getGetCustomerQueryKey(detail.id) });
      onSaved();
    } catch (error) { setAddressError(errorMessage(error)); }
  };

  const submitConsent = async (event: FormEvent) => {
    event.preventDefault();
    setConsentError("");
    setConsentNotice("");
    try {
      await recordConsent.mutateAsync({
        id: detail.id,
        data: consentDraft,
      });
      setConsentNotice("Đã ghi nhận quyết định đồng ý vào lịch sử.");
      await cache.invalidateQueries({ queryKey: getGetCustomerQueryKey(detail.id) });
      onSaved();
    } catch (error) { setConsentError(errorMessage(error)); }
  };

  const retractConsent = async (consent: CustomerConsent) => {
    setConsentError("");
    setConsentNotice("");
    try {
      await withdrawConsent.mutateAsync({
        id: detail.id,
        consentId: consent.id,
        data: { source: "staff" },
      });
      setConsentNotice("Đã rút lại đồng ý và thêm sự kiện mới vào lịch sử.");
      await cache.invalidateQueries({ queryKey: getGetCustomerQueryKey(detail.id) });
      onSaved();
    } catch (error) { setConsentError(errorMessage(error)); }
  };

  const currentConsentByPurpose = new Map<string, CustomerConsent>();
  for (const consent of detail.consentHistory ?? []) {
    if (!currentConsentByPurpose.has(consent.purpose)) {
      currentConsentByPurpose.set(consent.purpose, consent);
    }
  }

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
      <nav className="flex gap-2 overflow-x-auto border-b pb-2" aria-label="Customer 360 sections">
        {[
          ["overview", "Tổng quan"],
          ["vehicles", "Phương tiện"],
          ["history", "Lịch sử dịch vụ"],
          ["orders", "Đơn rửa"],
          ["booking", "Đặt lịch"],
          ["programs", "Gói & chương trình"],
          ["wallet", "Ví"],
          ["transactions", "Giao dịch"],
          ["favorites", "Trạm yêu thích"],
          ["activity", "Hoạt động"],
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setActiveTab(key)}
            aria-current={activeTab === key ? "page" : undefined}
            className={`shrink-0 rounded-md px-3 py-2 text-sm font-medium ${activeTab === key ? "bg-[#0f766e] text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
          >
            {label}
          </button>
        ))}
      </nav>
      {activeTab === "overview" && <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Số dư ví" value={formatMoney(detail.walletBalance)} note="VND" />
        <MetricCard label="Điểm tích lũy" value={detail.points.toLocaleString("vi-VN")} note="Điểm thành viên" color="amber" />
        <MetricCard label="Tổng chi tiêu" value={formatMoney(detail.totalSpend)} note="Phiên và lượt hoàn tất" color="green" />
        <MetricCard label="Gói còn lượt" value={(detail.packageBalances ?? []).reduce((sum, item) => sum + item.remainingUses, 0)} note="Lượt chưa sử dụng" color="blue" />
      </div>
      {(detail.businessLinks?.length ?? 0) > 0 && <section className="rounded-lg border p-4"><h4 className="mb-2 text-sm font-semibold text-slate-800">Doanh nghiệp liên kết</h4><div className="flex flex-wrap gap-2">{detail.businessLinks?.map((business) => <div key={`${business.businessId}-${business.role}`} className="rounded-md bg-slate-50 px-3 py-2 text-sm"><span className="font-medium">{business.legalName}</span><span className="ml-2 text-xs text-slate-500">{business.taxCode || "Chưa có MST"} · {business.role}</span></div>)}</div></section>}
      {detail.membership && <section className="rounded-lg border p-4"><h4 className="text-sm font-semibold text-slate-800">Hội viên · {detail.membership.tier}</h4><p className="mt-1 text-xs text-slate-500">{detail.membership.points ?? detail.points} điểm · {detail.membership.totalWashes ?? 0} lượt đã dùng{detail.membership.expiryDate ? ` · hết hạn ${new Date(detail.membership.expiryDate).toLocaleDateString("vi-VN")}` : ""}</p><div className="mt-2 flex flex-wrap gap-2">{(detail.membership.benefits ?? []).map((benefit) => <Badge key={benefit} variant="secondary">{benefit}</Badge>)}</div></section>}
      </>}

      {activeTab === "activity" && <>
      <section className="space-y-3 rounded-lg border p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><h4 className="text-sm font-semibold text-slate-800">Địa chỉ ({detail.addresses?.length ?? 0})</h4><p className="mt-1 text-xs text-slate-500">Mỗi loại địa chỉ có thể có một địa chỉ mặc định.</p></div>
          <Button type="button" size="sm" variant="outline" onClick={() => { setAddressFormOpen((open) => !open); setAddressError(""); }}>
            <Plus className="mr-1.5 h-3.5 w-3.5" />Thêm địa chỉ
          </Button>
        </div>
        {addressNotice && <p role="status" className="text-xs text-emerald-700">{addressNotice}</p>}
        {addressError && <p role="alert" className="text-xs text-rose-700">{addressError}</p>}
        {addressFormOpen && <form onSubmit={submitAddress} className="grid gap-2 rounded-lg border border-blue-100 bg-blue-50/40 p-3 sm:grid-cols-2">
          <Field label="Loại địa chỉ"><select value={addressDraft.addressType} onChange={(e) => setAddressDraft({ ...addressDraft, addressType: e.target.value as CustomerAddressInput["addressType"] })} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm"><option value="home">Nhà riêng</option><option value="billing">Xuất hóa đơn</option><option value="work">Nơi làm việc</option><option value="other">Khác</option></select></Field>
          <Field label="Tên gợi nhớ"><Input value={addressDraft.label ?? ""} onChange={(e) => setAddressDraft({ ...addressDraft, label: e.target.value })} placeholder="Ví dụ: Nhà" /></Field>
          <Field label="Người nhận"><Input value={addressDraft.recipientName ?? ""} onChange={(e) => setAddressDraft({ ...addressDraft, recipientName: e.target.value })} /></Field>
          <Field label="Điện thoại người nhận"><Input value={addressDraft.recipientPhone ?? ""} onChange={(e) => setAddressDraft({ ...addressDraft, recipientPhone: e.target.value })} /></Field>
          <Field label="Địa chỉ"><Input required minLength={3} value={addressDraft.addressLine} onChange={(e) => setAddressDraft({ ...addressDraft, addressLine: e.target.value })} /></Field>
          <Field label="Phường / xã"><Input value={addressDraft.ward ?? ""} onChange={(e) => setAddressDraft({ ...addressDraft, ward: e.target.value })} /></Field>
          <Field label="Quận / huyện"><Input value={addressDraft.district ?? ""} onChange={(e) => setAddressDraft({ ...addressDraft, district: e.target.value })} /></Field>
          <Field label="Tỉnh / thành phố"><Input value={addressDraft.province ?? ""} onChange={(e) => setAddressDraft({ ...addressDraft, province: e.target.value })} /></Field>
          <Field label="Mã bưu chính"><Input value={addressDraft.postalCode ?? ""} onChange={(e) => setAddressDraft({ ...addressDraft, postalCode: e.target.value })} /></Field>
          <Field label="Quốc gia"><Input value={addressDraft.country ?? ""} onChange={(e) => setAddressDraft({ ...addressDraft, country: e.target.value })} /></Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={addressDraft.isDefault ?? false} onChange={(e) => setAddressDraft({ ...addressDraft, isDefault: e.target.checked })} />Đặt làm địa chỉ mặc định</label>
          <div className="flex gap-2 sm:col-span-2"><Button type="submit" size="sm" disabled={createAddress.isPending}>{createAddress.isPending ? "Đang lưu…" : "Lưu địa chỉ"}</Button><Button type="button" size="sm" variant="ghost" onClick={() => setAddressFormOpen(false)}>Hủy</Button></div>
        </form>}
        <div className="space-y-2">
          {(detail.addresses ?? []).map((address) => addressEditingId === address.id
            ? <form key={address.id} onSubmit={(event) => void saveAddress(event, address.id)} className="grid gap-2 rounded-lg border bg-slate-50 p-3 sm:grid-cols-2">
                <Field label="Loại địa chỉ"><select value={addressEditDraft.addressType ?? address.addressType} onChange={(e) => setAddressEditDraft({ ...addressEditDraft, addressType: e.target.value as CustomerAddressUpdate["addressType"] })} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm"><option value="home">Nhà riêng</option><option value="billing">Xuất hóa đơn</option><option value="work">Nơi làm việc</option><option value="other">Khác</option></select></Field>
                <Field label="Tên gợi nhớ"><Input value={addressEditDraft.label ?? ""} onChange={(e) => setAddressEditDraft({ ...addressEditDraft, label: e.target.value })} /></Field>
                <Field label="Người nhận"><Input value={addressEditDraft.recipientName ?? ""} onChange={(e) => setAddressEditDraft({ ...addressEditDraft, recipientName: e.target.value })} /></Field>
                <Field label="Điện thoại người nhận"><Input value={addressEditDraft.recipientPhone ?? ""} onChange={(e) => setAddressEditDraft({ ...addressEditDraft, recipientPhone: e.target.value })} /></Field>
                <Field label="Địa chỉ"><Input required minLength={3} value={addressEditDraft.addressLine ?? ""} onChange={(e) => setAddressEditDraft({ ...addressEditDraft, addressLine: e.target.value })} /></Field>
                <Field label="Phường / xã"><Input value={addressEditDraft.ward ?? ""} onChange={(e) => setAddressEditDraft({ ...addressEditDraft, ward: e.target.value })} /></Field>
                <Field label="Quận / huyện"><Input value={addressEditDraft.district ?? ""} onChange={(e) => setAddressEditDraft({ ...addressEditDraft, district: e.target.value })} /></Field>
                <Field label="Tỉnh / thành phố"><Input value={addressEditDraft.province ?? ""} onChange={(e) => setAddressEditDraft({ ...addressEditDraft, province: e.target.value })} /></Field>
                <Field label="Mã bưu chính"><Input value={addressEditDraft.postalCode ?? ""} onChange={(e) => setAddressEditDraft({ ...addressEditDraft, postalCode: e.target.value })} /></Field>
                <Field label="Quốc gia"><Input value={addressEditDraft.country ?? ""} onChange={(e) => setAddressEditDraft({ ...addressEditDraft, country: e.target.value })} /></Field>
                <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={addressEditDraft.isDefault ?? address.isDefault} onChange={(e) => setAddressEditDraft({ ...addressEditDraft, isDefault: e.target.checked })} />Đặt làm địa chỉ mặc định</label>
                <div className="flex gap-2 sm:col-span-2"><Button type="submit" size="sm" disabled={updateAddress.isPending}>{updateAddress.isPending ? "Đang lưu…" : "Lưu thay đổi"}</Button><Button type="button" size="sm" variant="ghost" onClick={() => setAddressEditingId(null)}>Hủy</Button></div>
              </form>
            : <div key={address.id} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-semibold">{address.label || addressTypeLabel(address.addressType)}</span><Badge variant="outline">{addressTypeLabel(address.addressType)}</Badge>{address.isDefault && <Badge className="bg-emerald-100 text-emerald-800">Mặc định</Badge>}</div>
                  <p className="mt-1 text-sm text-slate-700">{[address.addressLine, address.ward, address.district, address.province, address.country].filter(Boolean).join(", ")}</p>
                  {(address.recipientName || address.recipientPhone) && <p className="mt-1 text-xs text-slate-500">{[address.recipientName, address.recipientPhone].filter(Boolean).join(" · ")}</p>}
                </div>
                <div className="flex gap-1"><Button type="button" size="sm" variant="ghost" onClick={() => { setAddressEditingId(address.id); setAddressEditDraft({
                  addressType: address.addressType,
                  label: address.label,
                  recipientName: address.recipientName,
                  recipientPhone: address.recipientPhone,
                  addressLine: address.addressLine,
                  ward: address.ward,
                  district: address.district,
                  province: address.province,
                  postalCode: address.postalCode,
                  country: address.country,
                  isDefault: address.isDefault,
                }); }}>Sửa</Button><Button type="button" size="sm" variant="ghost" onClick={() => void removeAddress(address.id)} disabled={deleteAddress.isPending}>Xóa</Button></div>
              </div>)}
          {!detail.addresses?.length && !addressFormOpen && <p className="rounded-lg border border-dashed p-3 text-sm text-slate-500">Chưa lưu địa chỉ khách hàng.</p>}
        </div>
      </section>

      <section className="space-y-3 rounded-lg border p-4">
        <div><h4 className="text-sm font-semibold text-slate-800">Đồng ý về quyền riêng tư</h4><p className="mt-1 text-xs text-slate-500">Mỗi thay đổi tạo một sự kiện mới; bản ghi cũ không bị sửa hoặc xóa.</p></div>
        {consentNotice && <p role="status" className="text-xs text-emerald-700">{consentNotice}</p>}
        {consentError && <p role="alert" className="text-xs text-rose-700">{consentError}</p>}
        <form onSubmit={submitConsent} className="grid gap-2 rounded-lg border border-blue-100 bg-blue-50/40 p-3 sm:grid-cols-2">
          <Field label="Mục đích"><Input required maxLength={80} value={consentDraft.purpose} onChange={(e) => setConsentDraft({ ...consentDraft, purpose: e.target.value })} placeholder="Ví dụ: service_updates" /></Field>
          <Field label="Phiên bản nội dung"><Input required maxLength={80} value={consentDraft.policyVersion} onChange={(e) => setConsentDraft({ ...consentDraft, policyVersion: e.target.value })} /></Field>
          <Field label="Quyết định"><select value={consentDraft.decision} onChange={(e) => setConsentDraft({ ...consentDraft, decision: e.target.value as CustomerConsentInput["decision"] })} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm"><option value="granted">Đồng ý</option><option value="denied">Không đồng ý</option></select></Field>
          <Field label="Nguồn ghi nhận"><select value={consentDraft.source} onChange={(e) => setConsentDraft({ ...consentDraft, source: e.target.value as CustomerConsentInput["source"] })} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm"><option value="staff">Nhân viên</option><option value="paper">Biểu mẫu giấy</option><option value="import">Nhập dữ liệu</option></select></Field>
          <div className="sm:col-span-2"><Button type="submit" size="sm" disabled={recordConsent.isPending}>{recordConsent.isPending ? "Đang lưu…" : "Ghi nhận quyết định"}</Button></div>
        </form>
        <div className="grid gap-2 sm:grid-cols-2">
          {[...currentConsentByPurpose.values()].map((consent) => <div key={consent.id} className="rounded-lg border bg-slate-50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-semibold">{consent.purpose}</span><Badge variant="outline">{consentDecisionLabel(consent.decision)}</Badge></div>
            <p className="mt-1 text-xs text-slate-500">Phiên bản {consent.policyVersion} · {formatDateTime(consent.occurredAt)}</p>
            {consent.decision === "granted" && <Button type="button" size="sm" variant="outline" className="mt-2" disabled={withdrawConsent.isPending} onClick={() => void retractConsent(consent)}>Rút lại đồng ý</Button>}
          </div>)}
          {!currentConsentByPurpose.size && <p className="text-sm text-slate-500">Chưa ghi nhận quyết định đồng ý nào.</p>}
        </div>
        <details className="rounded-lg border p-3">
          <summary className="cursor-pointer text-sm font-medium">Toàn bộ lịch sử ({detail.consentHistory?.length ?? 0})</summary>
          <div className="mt-2 divide-y">
            {(detail.consentHistory ?? []).map((consent) => <div key={consent.id} className="flex flex-wrap justify-between gap-2 py-2 text-xs">
              <div><p className="font-medium">{consent.purpose} · {consent.policyVersion} · {consentDecisionLabel(consent.decision)}</p><p className="text-slate-500">{consent.source} · Actor {consent.actorId}{consent.previousConsentId ? ` · tham chiếu #${consent.previousConsentId}` : ""}</p></div>
              <span className="text-slate-500">{formatDateTime(consent.occurredAt)}</span>
            </div>)}
            {!detail.consentHistory?.length && <p className="py-2 text-xs text-slate-500">Chưa có lịch sử.</p>}
          </div>
        </details>
      </section>
      <section className="space-y-2 rounded-lg border p-4">
        <h4 className="text-sm font-semibold text-slate-800">Hoạt động khách hàng gần đây</h4>
        <div className="divide-y">
          {(detail.recentVisits ?? []).slice(0, 10).map((visit) => <div key={`activity-visit-${visit.id}`} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><span>Đã sử dụng dịch vụ tại {visit.branchName} · {visit.plateNumber}</span><span className="text-xs text-slate-500">{formatDateTime(visit.arrivedAt)}</span></div>)}
          {(detail.walletTransactions ?? []).slice(0, 10).map((transaction) => <div key={`activity-wallet-${transaction.id}`} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><span>Giao dịch ví · {transaction.description || transaction.type} · {formatMoney(transaction.amount)}</span><span className="text-xs text-slate-500">{formatDateTime(transaction.createdAt)}</span></div>)}
          {(detail.consentHistory ?? []).slice(0, 10).map((consent) => <div key={`activity-consent-${consent.id}`} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><span>Quyền riêng tư · {consent.purpose} · {consentDecisionLabel(consent.decision)}</span><span className="text-xs text-slate-500">{formatDateTime(consent.occurredAt)}</span></div>)}
          {!detail.recentVisits?.length && !detail.walletTransactions?.length && !detail.consentHistory?.length && <p className="py-2 text-sm text-slate-500">Chưa có hoạt động được ghi nhận.</p>}
        </div>
      </section>
      </>}

      {activeTab === "vehicles" && <>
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
      </>}

      {activeTab === "programs" && <>
      {detail.membership && <section className="rounded-lg border p-4"><h4 className="text-sm font-semibold text-slate-800">Hội viên · {detail.membership.tier}</h4><p className="mt-1 text-xs text-slate-500">{detail.membership.points ?? detail.points} điểm · {detail.membership.totalWashes ?? 0} lượt đã dùng{detail.membership.expiryDate ? ` · hết hạn ${new Date(detail.membership.expiryDate).toLocaleDateString("vi-VN")}` : ""}</p><div className="mt-2 flex flex-wrap gap-2">{(detail.membership.benefits ?? []).map((benefit) => <Badge key={benefit} variant="secondary">{benefit}</Badge>)}</div></section>}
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
      </>}

      {activeTab === "wallet" && <>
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
      </>}

      {activeTab === "history" && <>
      <section>
        <h4 className="mb-2 text-sm font-semibold text-slate-800">Lịch sử rửa tại trạm</h4>
        <div className="divide-y rounded-lg border">
          {(detail.recentVisits ?? []).map((visit) => <div key={visit.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"><div><p className="font-medium">{visit.plateNumber} · {visit.branchName}</p><p className="text-xs text-slate-500">{formatDateTime(visit.arrivedAt)} · {visit.status} · {visit.washMode}</p></div><span className="font-mono font-semibold">{formatMoney(visit.totalAmount)}</span></div>)}
          {!detail.recentVisits?.length && !detail.recentSessions.length && <p className="p-3 text-sm text-slate-500">Chưa có lịch sử rửa xe.</p>}
          {detail.recentSessions.map((session) => <div key={`session-${session.id}`} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"><div><p className="font-medium">{session.plateNumber || "Không có biển số"} · {session.boxCode || "Buồng tự phục vụ"}</p><p className="text-xs text-slate-500">{formatDateTime(session.startTime)} · {session.status}</p></div><span className="font-mono font-semibold">{formatMoney(session.totalAmount)}</span></div>)}
        </div>
      </section>
      </>}
      {activeTab === "orders" && <section className="space-y-3 rounded-lg border p-4">
        <div><h4 className="text-sm font-semibold text-slate-800">Đơn rửa tại toàn mạng lưới</h4><p className="mt-1 text-xs text-slate-500">Dữ liệu lấy từ đơn dịch vụ đã ghi nhận tại các trạm.</p></div>
        <div className="divide-y rounded-lg border">
          {(detail.recentVisits ?? []).filter((visit) => visit.orderPublicId).map((visit) => <div key={visit.id} className="flex flex-wrap items-start justify-between gap-3 p-3 text-sm">
            <div><p className="font-medium">{visit.orderPublicId} · {visit.branchName}</p><p className="text-xs text-slate-500">{visit.plateNumber} · {formatDateTime(visit.arrivedAt)} · {visit.paymentStatus || "Chưa có trạng thái thanh toán"}</p><p className="mt-1 text-xs text-slate-600">{(visit.services ?? []).map((service) => service.name).join(", ") || visit.washMode}</p></div>
            <div className="text-right"><p className="font-mono font-semibold">{formatMoney(visit.totalAmount)}</p><p className="text-xs text-slate-500">{visit.paymentMethod || "—"}</p></div>
          </div>)}
          {!(detail.recentVisits ?? []).some((visit) => visit.orderPublicId) && <p className="p-3 text-sm text-slate-500">Chưa có đơn rửa được liên kết với hồ sơ này.</p>}
        </div>
      </section>}
      {activeTab === "booking" && <section className="rounded-lg border border-dashed p-6">
        <h4 className="font-semibold text-slate-800">Đặt lịch</h4>
        <p className="mt-1 text-sm text-slate-500">API hiện tại chưa có nguồn dữ liệu đặt lịch cho khách hàng; mục này sẽ hiển thị khi hệ thống đặt lịch được kết nối.</p>
      </section>}
      {activeTab === "favorites" && <section className="space-y-3 rounded-lg border p-4">
        <div><h4 className="text-sm font-semibold text-slate-800">Trạm được ghé nhiều nhất</h4><p className="mt-1 text-xs text-slate-500">Xếp hạng suy ra từ lịch sử rửa; chưa có thiết lập yêu thích riêng.</p></div>
        {(() => {
          const sites = new Map<string, { visits: number; lastVisit: string }>();
          for (const visit of detail.recentVisits ?? []) {
            const current = sites.get(visit.branchName) ?? { visits: 0, lastVisit: visit.arrivedAt };
            current.visits += 1;
            if (new Date(visit.arrivedAt) > new Date(current.lastVisit)) current.lastVisit = visit.arrivedAt;
            sites.set(visit.branchName, current);
          }
          const sorted = [...sites.entries()].sort((a, b) => b[1].visits - a[1].visits);
          return sorted.length ? <div className="divide-y rounded-lg border">{sorted.map(([name, site]) => <div key={name} className="flex justify-between gap-3 p-3 text-sm"><span className="font-medium">{name}<span className="ml-2 text-xs font-normal text-slate-500">· {site.visits} lượt</span></span><span className="text-xs text-slate-500">{formatDateTime(site.lastVisit)}</span></div>)}</div> : <p className="rounded-lg border border-dashed p-4 text-sm text-slate-500">Chưa có lịch sử để suy ra trạm thường ghé.</p>;
        })()}
      </section>}
      {activeTab === "transactions" && <section className="space-y-3 rounded-lg border p-4">
        <div><h4 className="text-sm font-semibold text-slate-800">Giao dịch khách hàng</h4><p className="mt-1 text-xs text-slate-500">Gồm biến động ví và thanh toán đơn rửa hiện có trong dữ liệu.</p></div>
        <div className="divide-y rounded-lg border">
          {(detail.walletTransactions ?? []).map((transaction) => <div key={`wallet-${transaction.id}`} className="flex flex-wrap justify-between gap-2 p-3 text-sm"><div><p className="font-medium">{transaction.description || transaction.type}</p><p className="text-xs text-slate-500">{formatDateTime(transaction.createdAt)} · Ví · {transaction.type}</p></div><span className="font-mono font-semibold">{formatMoney(transaction.amount)}</span></div>)}
          {(detail.recentVisits ?? []).filter((visit) => visit.orderPublicId).map((visit) => <div key={`order-${visit.id}`} className="flex flex-wrap justify-between gap-2 p-3 text-sm"><div><p className="font-medium">{visit.orderPublicId} · {visit.branchName}</p><p className="text-xs text-slate-500">{formatDateTime(visit.arrivedAt)} · {visit.paymentMethod || "Thanh toán chưa xác định"} · {visit.paymentStatus}</p></div><span className="font-mono font-semibold">{formatMoney(visit.totalAmount)}</span></div>)}
          {!(detail.walletTransactions?.length || (detail.recentVisits ?? []).some((visit) => visit.orderPublicId)) && <p className="p-3 text-sm text-slate-500">Chưa có giao dịch.</p>}
        </div>
      </section>}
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
