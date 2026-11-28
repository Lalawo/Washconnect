import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getListLocationsQueryKey,
  getListPartnersQueryKey,
  getListProvincesQueryKey,
  getGetCustomerQueryKey,
  getGetVehicleQueryKey,
  getGetMeQueryKey,
  getListCustomersQueryKey,
  getListCustomerPackageLedgerQueryKey,
  getListServicePackagesQueryKey,
  useListCustomerPackageLedger,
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
import { Download, Edit3, Eye, Plus, Search, Upload, UsersRound, Wallet, History } from "lucide-react";
import { ModuleHeader, MetricCard } from "./modules/shared";
import { csvDownload, formatDateTime, formatMoney, getApiError } from "./modules/shared-utils";
import { MasterDataImportDialog } from "@/components/MasterDataImportDialog";
import { DuplicateReviewPanel } from "@/components/DuplicateReviewPanel";
import { Link, useSearch } from "wouter";
import { readPartnerStationReturnPath, readPositiveQueryId } from "@/lib/masterRecordNavigation";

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

function hasCustomerActivityInLast90Days(lastVisit: string | Date | null | undefined, now = Date.now()) {
  if (!lastVisit) return false;
  const visitedAt = new Date(lastVisit).getTime();
  const ninetyDaysAgo = now - 90 * 24 * 60 * 60 * 1000;
  return Number.isFinite(visitedAt) && visitedAt >= ninetyDaysAgo && visitedAt <= now;
}

function updateCustomerFilterUrl(key: string, value: string) {
  const params = new URLSearchParams(window.location.search);
  if (value) params.set(key, value);
  else params.delete(key);
  if (key === "segment") params.delete("type");
  const query = params.toString();
  const nextUrl = `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`;
  window.history.replaceState(window.history.state, "", nextUrl);
}

function requestKey() {
  return globalThis.crypto?.randomUUID?.() ?? `req-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export default function Customers() {
  const cache = useQueryClient();
  const routeSearch = useSearch();
  const routeParams = new URLSearchParams(routeSearch);
  const routeType = routeParams.get("type");
  const routeSegment = routeParams.get("segment");
  const routeView = routeParams.get("view");
  const [searchQuery, setSearchQuery] = useState(() => routeParams.get("q") ?? "");
  const [tierFilter, setTierFilter] = useState(() => routeParams.get("tier") ?? "all");
  const [customerTypeFilter, setCustomerTypeFilter] = useState(() =>
    routeSegment === "individual" || routeSegment === "business"
      ? routeSegment
      : routeType === "individual" || routeType === "business" ? routeType : "all",
  );
  const [customerStatusFilter, setCustomerStatusFilter] = useState(() =>
    routeParams.get("status") === "active" || routeParams.get("status") === "inactive"
      ? routeParams.get("status")!
      : routeView === "status" ? "active" : "all",
  );
  const [partnerFilter, setPartnerFilter] = useState(() => routeParams.get("partnerId") ?? "");
  const [provinceFilter, setProvinceFilter] = useState(() => routeParams.get("provinceId") ?? "");
  const [locationFilter, setLocationFilter] = useState(() => routeParams.get("locationId") ?? "");
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [draft, setDraft] = useState<CustomerInput>(emptyCustomer);
  const [createError, setCreateError] = useState("");
  const [createNotice, setCreateNotice] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [importOpen, setImportOpen] = useState(routeView === "import");
  const createCustomer = useCreateCustomer();
  const accessQuery = useGetMe({ query: { queryKey: getGetMeQueryKey(), retry: false } });
  const isSuperAdmin = accessQuery.data?.roles.some((role) => role.portalType === "super_admin") ?? false;
  const canExport = accessQuery.data?.permissions.includes("customers.export") ?? false;
  const partnersQuery = useListPartners({ query: { queryKey: getListPartnersQueryKey() } });
  const provincesQuery = useListProvinces(undefined, { query: { queryKey: getListProvincesQueryKey() } });
  const locationsQuery = useListLocations({ query: { queryKey: getListLocationsQueryKey() } });

  const params = {
    q: searchQuery.trim() || undefined,
    tier: tierFilter === "all" ? undefined : tierFilter,
    customerType: customerTypeFilter === "all" ? undefined : customerTypeFilter as "individual" | "business",
    partnerId: partnerFilter || undefined,
    provinceId: provinceFilter || undefined,
    locationId: locationFilter || undefined,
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
  const visibleCustomers = customers.filter((customer) => {
    if (customerStatusFilter === "all") return true;
    const hasRecentActivity = hasCustomerActivityInLast90Days(customer.lastVisit);
    return customerStatusFilter === "active" ? hasRecentActivity : !hasRecentActivity;
  });
  const filteredLocations = (locationsQuery.data ?? []).filter((location) =>
    (!partnerFilter || location.partnerId === partnerFilter) &&
    (!provinceFilter || location.provinceId === provinceFilter),
  );

  useEffect(() => {
    const nextSegment = routeSegment === "individual" || routeSegment === "business"
      ? routeSegment
      : routeType === "individual" || routeType === "business" ? routeType : "all";
    setCustomerTypeFilter(nextSegment);
    setCustomerStatusFilter(routeParams.get("status") === "active" || routeParams.get("status") === "inactive"
      ? routeParams.get("status")!
      : routeView === "status" ? "active" : "all");
    setSearchQuery(routeParams.get("q") ?? "");
    setTierFilter(routeParams.get("tier") ?? "all");
    setPartnerFilter(routeParams.get("partnerId") ?? "");
    setProvinceFilter(routeParams.get("provinceId") ?? "");
    setLocationFilter(routeParams.get("locationId") ?? "");
    setImportOpen(routeView === "import");
  }, [routeSearch, routeType, routeSegment, routeView]);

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
        ...params,
      });
      const scoped = exported.filter((customer) => {
        if (customerStatusFilter === "all") return true;
        const hasRecentActivity = hasCustomerActivityInLast90Days(customer.lastVisit);
        return customerStatusFilter === "active" ? hasRecentActivity : !hasRecentActivity;
      });
      const rows: (string | number)[][] = [
        ["Khách hàng", "Loại", "Điện thoại", "Email", "Hạng", "Hoạt động 90 ngày", "Điểm", "Số xe", "Số lượt", "Chi tiêu (VND)", "Lần ghé gần nhất", "Trạm thường dùng", "Partner", "Tỉnh / thành", "Ví (VND)", "Ngày đăng ký", "Địa chỉ", "Lịch sử đồng ý"],
        ...scoped.map((customer) => [
          customer.name,
          customer.customerType === "business" ? "Doanh nghiệp" : "Cá nhân",
          customer.phone,
          customer.email ?? "",
          customer.membershipTier,
          hasCustomerActivityInLast90Days(customer.lastVisit) ? "Có hoạt động" : "Chưa hoạt động",
          customer.points,
          customer.vehicleCount,
          customer.totalVisits,
          customer.totalSpend,
          customer.lastVisit ? formatDateTime(customer.lastVisit) : "",
          customer.preferredSite ?? "",
          customer.partnerName ?? "",
          customer.provinceName ?? "",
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
    <div className="wc-module space-y-4 animate-in fade-in duration-300">
      <ModuleHeader
        eyebrow="Khách hàng · Customer 360"
        title="Quản lý khách hàng"
        description="Hồ sơ cá nhân/doanh nghiệp, xe, lịch sử rửa, gói còn lại và sổ ví từ cùng một nguồn dữ liệu."
        actions={
          <>
            {canExport && <Button variant="outline" onClick={() => void exportCustomers()} disabled={!visibleCustomers.length || exporting}>
              <Download className="mr-2 h-4 w-4" />{exporting ? "Đang xuất…" : "Xuất CSV"}
            </Button>}
            {isSuperAdmin && <Button variant="outline" onClick={() => setImportOpen(true)}>
              <Upload className="mr-2 h-4 w-4" />Nhập CSV
            </Button>}
            <Button onClick={() => { setCreateError(""); setCreateNotice(""); setCreateOpen(true); }}>
              <Plus className="mr-2 h-4 w-4" />Thêm khách hàng
            </Button>
          </>
        }
      />
      {isSuperAdmin && <DuplicateReviewPanel kind="customer" />}
      {exportError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{exportError}</p>}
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
      <div className="grid gap-3 sm:grid-cols-3">
        <MetricCard label="Khách hàng" value={visibleCustomers.length} note="Theo bộ lọc hiện tại" />
        <MetricCard label="Tổng lượt ghé" value={visibleCustomers.reduce((sum, customer) => sum + customer.totalVisits, 0)} note="Phiên và lượt tại trạm" color="green" />
        <MetricCard label="Tổng chi tiêu" value={formatMoney(visibleCustomers.reduce((sum, customer) => sum + customer.totalSpend, 0))} note="Theo bộ lọc hiện tại" color="amber" />
      </div>

      <Card className="overflow-hidden rounded-xl border-slate-200">
        <div className="flex flex-wrap items-center gap-2 border-b bg-white p-3">
          <div className="relative min-w-[220px] flex-[1_1_240px]">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <Input placeholder="Tìm tên hoặc số điện thoại…" value={searchQuery} onChange={(event) => {
              setSearchQuery(event.target.value);
              updateCustomerFilterUrl("q", event.target.value.trim());
            }} className="h-9 pl-9 text-xs" aria-label="Tìm khách hàng" />
          </div>
          <select value={customerStatusFilter} onChange={(event) => {
            setCustomerStatusFilter(event.target.value);
            updateCustomerFilterUrl("status", event.target.value === "all" ? "" : event.target.value);
          }} className="h-9 min-w-[165px] rounded-md border border-input bg-background px-2.5 text-xs" aria-label="Lọc theo trạng thái hoạt động" data-testid="select-customer-status">
            <option value="all">Mọi trạng thái hoạt động</option>
            <option value="active">Có hoạt động · 90 ngày</option>
            <option value="inactive">Chưa hoạt động · 90 ngày</option>
          </select>
          <select value={tierFilter} onChange={(event) => {
            setTierFilter(event.target.value);
            updateCustomerFilterUrl("tier", event.target.value === "all" ? "" : event.target.value);
          }} className="h-9 min-w-[135px] rounded-md border border-input bg-background px-2.5 text-xs" aria-label="Lọc theo hạng thành viên" data-testid="select-customer-tier">
            <option value="all">Tất cả hạng thành viên</option>
            {tiers.map((tier) => <option key={tier} value={tier}>{tier}</option>)}
          </select>
          <select value={customerTypeFilter} onChange={(event) => {
            setCustomerTypeFilter(event.target.value);
            updateCustomerFilterUrl("segment", event.target.value === "all" ? "" : event.target.value);
          }} className="h-9 min-w-[150px] rounded-md border border-input bg-background px-2.5 text-xs" aria-label="Lọc theo phân khúc khách hàng" data-testid="select-customer-segment">
            <option value="all">Tất cả phân khúc</option>
            <option value="individual">Cá nhân</option>
            <option value="business">Doanh nghiệp</option>
          </select>
          <select value={partnerFilter} onChange={(event) => {
            setPartnerFilter(event.target.value);
            setLocationFilter("");
            updateCustomerFilterUrl("partnerId", event.target.value);
            updateCustomerFilterUrl("locationId", "");
          }} className="h-9 min-w-[150px] rounded-md border border-input bg-background px-2.5 text-xs" aria-label="Lọc theo đối tác" data-testid="select-customer-partner">
            <option value="">Tất cả đối tác</option>
            {(partnersQuery.data ?? []).map((partner) => <option key={partner.id} value={partner.id}>{partner.partnerName}</option>)}
          </select>
          <select value={provinceFilter} onChange={(event) => {
            setProvinceFilter(event.target.value);
            setLocationFilter("");
            updateCustomerFilterUrl("provinceId", event.target.value);
            updateCustomerFilterUrl("locationId", "");
          }} className="h-9 min-w-[150px] rounded-md border border-input bg-background px-2.5 text-xs" aria-label="Lọc theo tỉnh thành" data-testid="select-customer-province">
            <option value="">Tất cả tỉnh / thành</option>
            {(provincesQuery.data ?? []).map((province) => <option key={province.id} value={province.id}>{province.provinceName}</option>)}
          </select>
          <select value={locationFilter} onChange={(event) => {
            setLocationFilter(event.target.value);
            updateCustomerFilterUrl("locationId", event.target.value);
          }} className="h-9 min-w-[150px] rounded-md border border-input bg-background px-2.5 text-xs" aria-label="Lọc theo trạm" data-testid="select-customer-location">
            <option value="">Tất cả trạm</option>
            {filteredLocations.map((location) => <option key={location.id} value={location.id}>{location.locationName}</option>)}
          </select>
        </div>
        {routeView === "status" && <p className="border-b bg-[#f6faf8] px-4 py-2 text-xs text-slate-600">Trạng thái được xác định từ lượt rửa gần nhất: có hoạt động trong 90 ngày hoặc chưa có hoạt động trong 90 ngày. Đây không phải trạng thái khóa tài khoản.</p>}
        {routeView === "segments" && <p className="border-b bg-[#f6faf8] px-4 py-2 text-xs text-slate-600">Phân khúc dựa trên loại hồ sơ cá nhân/doanh nghiệp và hạng thành viên được lưu trong hồ sơ khách hàng.</p>}
        {customersQuery.isError ? (
          <div role="alert" className="p-6 text-sm text-rose-700">{getApiError(customersQuery.error)}</div>
        ) : customersQuery.isLoading ? (
          <div className="p-8 text-center text-sm text-slate-500">Đang tải danh sách khách hàng…</div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>Khách hàng</TableHead><TableHead>Liên hệ</TableHead><TableHead>Phương tiện & lượt</TableHead><TableHead>Chi tiêu</TableHead><TableHead>Lần ghé / trạm thường dùng</TableHead><TableHead>Partner / tỉnh thành</TableHead><TableHead>Hoạt động 90 ngày</TableHead><TableHead>Hạng</TableHead><TableHead className="w-10" /></TableRow></TableHeader>
              <TableBody>
                {visibleCustomers.map((customer) => (
                  <TableRow key={customer.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setSelectedCustomerId(customer.id)}>
                    <TableCell><span className="font-mono text-[9px] text-slate-400">KH-{String(customer.id).padStart(6, "0")}</span><p className="font-semibold">{customer.name}</p>{customer.businessNames?.[0] && <p className="mt-0.5 text-[10px] text-slate-500">{customer.businessNames.join(", ")}</p>}</TableCell>
                    <TableCell><p>{customer.phone}</p><p className="text-[10px] text-slate-500">{customer.customerType === "business" ? "Doanh nghiệp" : "Cá nhân"}</p></TableCell>
                    <TableCell><p>{customer.vehicleCount} xe</p><p className="text-[10px] text-slate-500">{customer.totalVisits} lượt</p></TableCell>
                    <TableCell><p className="font-semibold">{formatMoney(customer.totalSpend)}</p><p className="text-[10px] text-slate-500">{customer.points.toLocaleString("vi-VN")} điểm</p></TableCell>
                    <TableCell><p>{customer.lastVisit ? new Date(customer.lastVisit).toLocaleDateString("vi-VN") : "Chưa ghé"}</p><p className="max-w-[180px] truncate text-[10px] text-slate-500">{customer.preferredSite || "Chưa có trạm thường dùng"}</p></TableCell>
                    <TableCell><p>{customer.partnerName || "—"}</p><p className="text-[10px] text-slate-500">{customer.provinceName || "Chưa rõ tỉnh thành"}</p></TableCell>
                    <TableCell><Badge variant="outline" className={hasCustomerActivityInLast90Days(customer.lastVisit) ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-slate-50 text-slate-600"}>{hasCustomerActivityInLast90Days(customer.lastVisit) ? "Có lượt rửa" : "Chưa có lượt rửa"}</Badge></TableCell>
                    <TableCell><Badge variant="outline" className={`capitalize ${tierClass(customer.membershipTier)}`}>{customer.membershipTier}</Badge></TableCell>
                    <TableCell><Button variant="ghost" size="icon" aria-label={`Xem ${customer.name}`} className="h-8 w-8"><Eye className="h-3.5 w-3.5 text-slate-500" /></Button></TableCell>
                  </TableRow>
                ))}
                {!visibleCustomers.length && <TableRow><TableCell colSpan={9} className="h-24 text-center text-slate-500">Không có khách hàng phù hợp với bộ lọc.</TableCell></TableRow>}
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

export function Customer360Page() {
  const cache = useQueryClient();
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(() =>
    readPositiveQueryId(window.location.search, "customerId"),
  );
  const returnTo = readPartnerStationReturnPath(window.location.search);
  const queryParams = { q: search.trim() || undefined };
  const customersQuery = useListCustomers(queryParams, {
    query: { queryKey: getListCustomersQueryKey(queryParams), refetchInterval: 30000 },
  });
  const detailQuery = useGetCustomer(selectedId ?? 0, {
    query: {
      queryKey: getGetCustomerQueryKey(selectedId ?? 0),
      enabled: selectedId !== null,
    },
  });
  const customers = customersQuery.data ?? [];

  return (
      <div className="wc-module space-y-4">
      <ModuleHeader
        eyebrow="Customer & Vehicle · Master Data"
        title="Customer 360"
        description="Hồ sơ khách hàng tập trung, tổng hợp xe, hoạt động dịch vụ, giao dịch và quyền lợi từ các đối tác, trạm đã ghi nhận."
        actions={<div className="flex flex-wrap gap-2">
          {returnTo && <Link href={returnTo} className="inline-flex h-10 items-center rounded-md border border-input bg-background px-4 text-sm font-medium hover:bg-accent" data-testid="link-return-to-station">Quay lại trạm</Link>}
          <Link href="/customer-vehicle?view=customers" className="inline-flex h-10 items-center rounded-md border border-input bg-background px-4 text-sm font-medium hover:bg-accent">Customer List</Link>
        </div>}
      />
      <div className="grid gap-3 xl:grid-cols-[280px_minmax(0,1fr)]">
        <Card className="overflow-hidden rounded-xl border-slate-200">
          <div className="border-b p-3">
            <p className="text-xs font-semibold">Tra cứu khách hàng</p>
            <Input value={search} onChange={(event) => setSearch(event.target.value)} className="mt-2 h-9 text-xs" placeholder="Tên hoặc số điện thoại…" aria-label="Tìm hồ sơ Customer 360" data-testid="input-customer-360-search" />
          </div>
          <div className="max-h-[70vh] divide-y overflow-y-auto">
            {customersQuery.isLoading ? <p className="p-5 text-sm text-slate-500">Đang tải danh sách…</p>
              : customersQuery.isError ? <p role="alert" className="p-5 text-sm text-rose-700">{getApiError(customersQuery.error)}</p>
                : customers.map((customer: CustomerListItem) => (
                  <button key={customer.id} type="button" onClick={() => setSelectedId(customer.id)} className={`w-full p-3 text-left transition hover:bg-slate-50 ${selectedId === customer.id ? "bg-emerald-50" : ""}`} data-testid={`button-customer-360-${customer.id}`}>
                    <span className="font-mono text-[10px] text-slate-400">KH-{String(customer.id).padStart(6, "0")}</span>
                    <span className="mt-1 block text-sm font-semibold text-slate-800">{customer.name}</span>
                    <span className="mt-1 block text-xs text-slate-500">{customer.phone} · {customer.totalVisits} lượt · {formatMoney(customer.totalSpend)}</span>
                  </button>
                ))}
            {!customersQuery.isLoading && !customersQuery.isError && !customers.length && <p className="p-5 text-sm text-slate-500">Không tìm thấy hồ sơ phù hợp.</p>}
          </div>
        </Card>
        <Card className="min-h-[440px] rounded-xl border-slate-200 p-3 sm:p-4">
          {selectedId === null ? <div className="flex min-h-[380px] items-center justify-center text-center"><div><UsersRound className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-2 text-xs font-semibold text-slate-700">Chọn một khách hàng</p><p className="mt-1 text-[10px] text-slate-500">Hồ sơ 360 sẽ hiển thị tại đây.</p></div></div>
            : detailQuery.isLoading ? <p className="py-12 text-center text-sm text-slate-500">Đang tải hồ sơ…</p>
              : detailQuery.isError ? <p role="alert" className="py-8 text-sm text-rose-700">{getApiError(detailQuery.error)}</p>
                : detailQuery.data ? <CustomerDetailPanel detail={detailQuery.data} onSaved={() => {
                  void cache.invalidateQueries({ queryKey: getGetCustomerQueryKey(selectedId) });
                  void cache.invalidateQueries({ queryKey: getListCustomersQueryKey() });
                }} /> : null}
        </Card>
      </div>
    </div>
  );
}

function CustomerDetailPanel({ detail, onSaved }: { detail: CustomerDetail; onSaved: () => void }) {
  const cache = useQueryClient();
  const routeTab = new URLSearchParams(useSearch()).get("tab");
  const customerTabs = ["overview", "vehicles", "service-history", "wash-orders", "booking", "programs", "wallet", "transactions", "favorite-sites", "activity"];
  const [activeTab, setActiveTab] = useState(() => routeTab && customerTabs.includes(routeTab) ? routeTab : "overview");
  useEffect(() => {
    setActiveTab(routeTab && customerTabs.includes(routeTab) ? routeTab : "overview");
  }, [routeTab]);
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
    <div className="wc-module space-y-4">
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
      <nav aria-label="Customer 360 sections" className="-mx-1 flex gap-1 overflow-x-auto border-b pb-2">
        {[
          ["overview", "Tổng quan"], ["vehicles", "Phương tiện"], ["service-history", "Lịch sử dịch vụ"],
          ["wash-orders", "Đơn rửa"], ["booking", "Đặt lịch"], ["programs", "Chương trình & gói"],
          ["wallet", "Ví"], ["transactions", "Giao dịch"], ["favorite-sites", "Trạm yêu thích"], ["activity", "Hoạt động"],
        ].map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={activeTab === value} onClick={() => setActiveTab(value)} className={`shrink-0 rounded-md px-3 py-2 text-xs font-medium ${activeTab === value ? "bg-emerald-50 text-emerald-800" : "text-slate-500 hover:bg-slate-100"}`}>{label}</button>)}
      </nav>
      <div hidden={activeTab !== "overview"} className="space-y-4">
        {(detail.businessLinks?.length ?? 0) > 0 && <section className="rounded-lg border p-4"><h4 className="mb-2 text-sm font-semibold text-slate-800">Doanh nghiệp liên kết</h4><div className="flex flex-wrap gap-2">{detail.businessLinks?.map((business) => <div key={`${business.businessId}-${business.role}`} className="rounded-md bg-slate-50 px-3 py-2 text-sm"><span className="font-medium">{business.legalName}</span><span className="ml-2 text-xs text-slate-500">{business.taxCode || "Chưa có MST"} · {business.role}</span></div>)}</div></section>}
        <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">Hồ sơ tạo ngày {new Date(detail.createdAt).toLocaleDateString("vi-VN")} · dữ liệu khách hàng và phương tiện dùng chung toàn mạng lưới.</p>
      </div>
      <div hidden={activeTab !== "programs"} className="space-y-4">
        {detail.membership && <section className="rounded-lg border p-4"><h4 className="text-sm font-semibold text-slate-800">Hội viên · {detail.membership.tier}</h4><p className="mt-1 text-xs text-slate-500">{detail.membership.points ?? detail.points} điểm · {detail.membership.totalWashes ?? 0} lượt đã dùng{detail.membership.expiryDate ? ` · hết hạn ${new Date(detail.membership.expiryDate).toLocaleDateString("vi-VN")}` : ""}</p><div className="mt-2 flex flex-wrap gap-2">{(detail.membership.benefits ?? []).map((benefit) => <Badge key={benefit} variant="secondary">{benefit}</Badge>)}</div></section>}
      </div>

      <section hidden={activeTab !== "overview"} className="space-y-3 rounded-lg border p-4">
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

      <section hidden={activeTab !== "activity"} className="space-y-3 rounded-lg border p-4">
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

      <section hidden={activeTab !== "vehicles"}>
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

      <section hidden={activeTab !== "programs"} className="space-y-3">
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

      <section hidden={activeTab !== "wallet" && activeTab !== "transactions"} className="rounded-lg border p-4">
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

      <section hidden={activeTab !== "service-history"}>
        <h4 className="mb-2 text-sm font-semibold text-slate-800">Lịch sử rửa tại trạm</h4>
        <div className="divide-y rounded-lg border">
          {(detail.recentVisits ?? []).map((visit) => <div key={visit.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"><div><p className="font-medium">{visit.plateNumber} · {visit.branchName}</p><p className="text-xs text-slate-500">{formatDateTime(visit.arrivedAt)} · {visit.status} · {visit.washMode}</p></div><span className="font-mono font-semibold">{formatMoney(visit.totalAmount)}</span></div>)}
          {!detail.recentVisits?.length && !detail.recentSessions.length && <p className="p-3 text-sm text-slate-500">Chưa có lịch sử rửa xe.</p>}
          {detail.recentSessions.map((session) => <div key={`session-${session.id}`} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"><div><p className="font-medium">{session.plateNumber || "Không có biển số"} · {session.boxCode || "Buồng tự phục vụ"}</p><p className="text-xs text-slate-500">{formatDateTime(session.startTime)} · {session.status}</p></div><span className="font-mono font-semibold">{formatMoney(session.totalAmount)}</span></div>)}
        </div>
      </section>
      <section hidden={activeTab !== "wash-orders" && activeTab !== "transactions"} className="rounded-lg border p-4">
        <h4 className="mb-3 text-sm font-semibold text-slate-800">Đơn rửa và thanh toán</h4>
        <div className="divide-y rounded-lg border">
          {(detail.washOrders ?? []).map((order) => <div key={order.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
            <div><p className="font-medium">{order.publicId} · {order.siteName}</p><p className="mt-1 text-xs text-slate-500">{formatDateTime(order.createdAt)} · {order.services.join(", ") || "Không có snapshot dịch vụ"} · {order.paymentMethod} / {order.paymentStatus}</p></div>
            <span className="font-mono font-semibold">{formatMoney(order.totalAmount)}</span>
          </div>)}
          {!detail.washOrders?.length && <p className="p-4 text-sm text-slate-500">Chưa có đơn rửa gắn với hồ sơ này.</p>}
        </div>
      </section>
      <section hidden={activeTab !== "booking"} className="rounded-lg border border-dashed p-6">
        <h4 className="text-sm font-semibold text-slate-800">Lịch đặt</h4>
        <p className="mt-2 text-sm text-slate-500">Hệ thống hiện chưa có nguồn lưu đặt lịch khách hàng. Mục này chỉ hiển thị dữ liệu khi chức năng booking được kết nối; không tạo dữ liệu mẫu.</p>
      </section>
      <section hidden={activeTab !== "favorite-sites"} className="rounded-lg border p-4">
        <h4 className="mb-3 text-sm font-semibold text-slate-800">Trạm khách hàng thường ghé</h4>
        <div className="divide-y rounded-lg border">
          {(detail.favoriteSites ?? []).map((site) => <div key={site.locationId ?? site.name} className="flex flex-wrap justify-between gap-3 p-3 text-sm"><div><p className="font-medium">{site.name}</p><p className="mt-1 text-xs text-slate-500">{site.partnerName || "Chưa gắn partner"} · {site.provinceName || "Chưa rõ tỉnh thành"}</p></div><div className="text-right text-xs text-slate-500"><p>{site.visitCount} lượt</p><p>Gần nhất {formatDateTime(site.lastVisit)}</p></div></div>)}
          {!detail.favoriteSites?.length && <p className="p-4 text-sm text-slate-500">Chưa có lượt rửa tại trạm trong dữ liệu Customer 360.</p>}
        </div>
      </section>
      <section hidden={activeTab !== "activity"} className="rounded-lg border p-4">
        <h4 className="mb-3 text-sm font-semibold text-slate-800">Dòng thời gian hoạt động</h4>
        <div className="divide-y">
          <div className="py-2 text-xs"><span className="font-medium">Tạo hồ sơ</span><span className="ml-2 text-slate-500">{formatDateTime(detail.createdAt)}</span></div>
          {(detail.recentVisits ?? []).slice(0, 20).map((visit) => <div key={`visit-${visit.id}`} className="py-2 text-xs"><span className="font-medium">Rửa xe · {visit.plateNumber} · {visit.branchName}</span><span className="ml-2 text-slate-500">{formatDateTime(visit.arrivedAt)}</span></div>)}
          {(detail.walletTransactions ?? []).slice(0, 20).map((transaction) => <div key={`wallet-${transaction.id}`} className="py-2 text-xs"><span className="font-medium">Ví · {transaction.description || transaction.type} · {formatMoney(transaction.amount)}</span><span className="ml-2 text-slate-500">{formatDateTime(transaction.createdAt)}</span></div>)}
          {(detail.consentHistory ?? []).slice(0, 20).map((consent) => <div key={`consent-${consent.id}`} className="py-2 text-xs"><span className="font-medium">Quyền riêng tư · {consent.purpose} · {consentDecisionLabel(consent.decision)}</span><span className="ml-2 text-slate-500">{formatDateTime(consent.occurredAt)}</span></div>)}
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
  const [showLedger, setShowLedger] = useState(false);
  const ledgerQuery = useListCustomerPackageLedger(item.id, {
    query: {
      queryKey: getListCustomerPackageLedgerQueryKey(item.id),
      enabled: showLedger,
    },
  });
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
      await cache.invalidateQueries({ queryKey: getListCustomerPackageLedgerQueryKey(item.id) });
      onSaved();
    } catch (caught) { setError(errorMessage(caught)); }
  };
  return (
    <div className="rounded-lg border p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><p className="font-semibold text-slate-800">{item.packageName} <span className="font-mono text-xs text-slate-500">({item.packageCode})</span></p><p className="mt-1 text-xs text-slate-500">{item.remainingUses} lượt còn lại · {item.reservedUses} lượt đang giữ · {item.totalUses} lượt ban đầu</p><p className="mt-1 text-[10px] text-slate-400">{item.branchIds.length ? `Áp dụng tại ${item.branchIds.length} cơ sở` : "Áp dụng toàn mạng lưới"} · hết hạn {item.expiresAt ? new Date(item.expiresAt).toLocaleDateString("vi-VN") : "không giới hạn"}{item.voucherCode ? ` · voucher ${item.voucherCode}` : ""}</p></div>
        <Badge variant="outline">{item.status}</Badge>
      </div>
      <button type="button" onClick={() => setShowLedger((visible) => !visible)} className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#176c70] hover:underline" aria-expanded={showLedger}>
        <History className="h-3.5 w-3.5" />{showLedger ? "Ẩn lịch sử gói" : "Xem lịch sử bán, giữ lượt và đổi lượt"}
      </button>
      {showLedger && <div className="mt-2 rounded-lg border bg-slate-50/70">
        {ledgerQuery.isLoading ? <p className="p-3 text-xs text-slate-500">Đang tải sổ quyền lợi…</p> :
          ledgerQuery.isError ? <button type="button" onClick={() => void ledgerQuery.refetch()} className="p-3 text-xs text-rose-700">Không tải được sổ gói. Thử lại</button> :
            !ledgerQuery.data?.length ? <p className="p-3 text-xs text-slate-500">Chưa phát sinh giao dịch quyền lợi.</p> :
              <div className="divide-y">{ledgerQuery.data.map((entry) => <div key={entry.id} className="flex flex-wrap justify-between gap-2 px-3 py-2 text-xs">
                <div><p className="font-medium text-slate-700">{entry.action} · {new Date(entry.createdAt).toLocaleString("vi-VN")}</p><p className="mt-0.5 text-[10px] text-slate-500">{entry.reason || "Không có ghi chú"}{entry.visitId ? ` · lượt rửa #${entry.visitId}` : ""}{entry.branchId ? ` · cơ sở #${entry.branchId}` : ""}</p></div>
                <div className="text-right"><p className="font-semibold text-slate-700">{entry.remainingDelta > 0 ? "+" : ""}{entry.remainingDelta} lượt · còn {entry.remainingAfter}</p><p className="text-[10px] text-slate-500">Đang giữ: {entry.reservedAfter}</p></div>
              </div>)}</div>}
      </div>}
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
