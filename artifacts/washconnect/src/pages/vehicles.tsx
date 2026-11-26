import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  getGetVehicleQueryKey,
  getGetMeQueryKey,
  getListLocationsQueryKey,
  getListPartnersQueryKey,
  getListProvincesQueryKey,
  getListCustomersQueryKey,
  getListVehiclesQueryKey,
  useCreateVehicle,
  useGetMe,
  useGetVehicle,
  useListCustomers,
  useListLocations,
  useListPartners,
  useListProvinces,
  useListVehicles,
  useUpdateVehicle,
  type CustomerListItem,
  type VehicleDetail,
  type VehicleInput,
  type ListVehiclesParams,
  type VehicleListItem,
  type VehicleUpdate,
} from "@workspace/api-client-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Download, Eye, Plus, Search, Upload, UsersRound } from "lucide-react";
import { ModuleHeader, MetricCard } from "./modules/shared";
import { csvDownload, formatDateTime, formatMoney, getApiError } from "./modules/shared-utils";
import { MasterDataImportDialog } from "@/components/MasterDataImportDialog";
import { DuplicateReviewPanel } from "@/components/DuplicateReviewPanel";
import { Link, useSearch } from "wouter";
import { readPartnerStationReturnPath, readPositiveQueryId } from "@/lib/masterRecordNavigation";

const vehicleTypes = ["motorcycle", "car", "commercial"] as const;
const relationshipTypes = ["owner", "user", "driver"] as const;

const vehicleFormSchema = z.object({
  plateNumber: z.string().trim().min(3, "Biển số cần ít nhất 3 ký tự.").max(20, "Biển số tối đa 20 ký tự."),
  vehicleType: z.enum(vehicleTypes),
  brand: z.string().max(100).optional(),
  model: z.string().max(100).optional(),
  color: z.string().max(60).optional(),
  notes: z.string().max(500).optional(),
  customerId: z.number().int().positive("Chọn khách hàng để liên kết xe."),
  relationshipType: z.enum(relationshipTypes),
});

const vehicleUpdateSchema = vehicleFormSchema.omit({ customerId: true, relationshipType: true });
const relationFormSchema = z.object({
  customerId: z.number().int().positive("Chọn khách hàng."),
  relationshipType: z.enum(relationshipTypes),
});

type VehicleFormValues = z.infer<typeof vehicleFormSchema>;
type VehicleUpdateValues = z.infer<typeof vehicleUpdateSchema>;
type RelationshipValues = z.infer<typeof relationFormSchema>;

const blankVehicle: VehicleFormValues = {
  plateNumber: "",
  vehicleType: "car",
  brand: "",
  model: "",
  color: "",
  notes: "",
  customerId: 0,
  relationshipType: "owner",
};

function vehicleTypeLabel(type: string) {
  return type === "motorcycle" ? "Xe máy" : type === "commercial" ? "Xe thương mại" : "Ô tô";
}

function relationshipLabel(type: string) {
  return type === "owner" ? "Chủ sở hữu" : type === "driver" ? "Tài xế" : "Người sử dụng";
}

function CustomerLookup({
  enabled,
  selected,
  onSelect,
  onClear,
  testId,
}: {
  enabled: boolean;
  selected: CustomerListItem | null;
  onSelect: (customer: CustomerListItem) => void;
  onClear: () => void;
  testId: string;
}) {
  const [search, setSearch] = useState("");
  const queryValue = search.trim();
  const params = { q: queryValue || undefined };
  const customersQuery = useListCustomers(params, {
    query: {
      queryKey: getListCustomersQueryKey(params),
      enabled: enabled && queryValue.length >= 2 && selected === null,
    },
  });

  useEffect(() => {
    if (selected) setSearch("");
  }, [selected]);

  return (
    <div className="space-y-2">
      {selected ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-[#cbe4d9] bg-[#f0f8f4] px-3 py-2.5" data-testid={`${testId}-selected`}>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-[#294447]">{selected.name}</p>
            <p className="text-xs text-[#6b817b]">{selected.phone}{selected.customerType === "business" ? " · Doanh nghiệp" : ""}</p>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={onClear} data-testid={`${testId}-change`}>Đổi khách</Button>
        </div>
      ) : (
        <>
          <Input
            id={`${testId}-input`}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Tìm theo tên hoặc số điện thoại (ít nhất 2 ký tự)"
            aria-label="Tìm khách hàng để liên kết phương tiện"
            data-testid={`${testId}-search`}
          />
          {queryValue.length >= 2 && customersQuery.isLoading && <p className="text-xs text-slate-500">Đang tìm khách hàng…</p>}
          {customersQuery.isError && <p role="alert" className="text-xs text-rose-700">{getApiError(customersQuery.error)}</p>}
          {queryValue.length >= 2 && !customersQuery.isLoading && !customersQuery.isError && (
            <div className="max-h-40 divide-y overflow-y-auto rounded-lg border bg-white">
              {(customersQuery.data ?? []).slice(0, 8).map((customer) => (
                <button
                  key={customer.id}
                  type="button"
                  onClick={() => onSelect(customer)}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50"
                  data-testid={`${testId}-result-${customer.id}`}
                >
                  <span className="font-medium">{customer.name}</span>
                  <span className="text-xs text-slate-500">{customer.phone}</span>
                </button>
              ))}
              {!customersQuery.data?.length && <p className="px-3 py-3 text-xs text-slate-500">Không tìm thấy khách hàng.</p>}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function VehiclesPage() {
  const cache = useQueryClient();
  const routeSearch = useSearch();
  const routeParams = new URLSearchParams(routeSearch);
  const routeType = routeParams.get("type");
  const routeView = routeParams.get("view");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState(() =>
    routeType === "motorcycle" || routeType === "car" || routeType === "commercial" ? routeType : "all",
  );
  const [partnerFilter, setPartnerFilter] = useState("");
  const [provinceFilter, setProvinceFilter] = useState("");
  const [locationFilter, setLocationFilter] = useState("");
  const [selectedVehicle, setSelectedVehicle] = useState<VehicleListItem | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [importOpen, setImportOpen] = useState(routeView === "import");
  const accessQuery = useGetMe({ query: { queryKey: getGetMeQueryKey(), retry: false } });
  const isSuperAdmin = accessQuery.data?.roles.some((role) => role.portalType === "super_admin") ?? false;
  const partnersQuery = useListPartners({ query: { queryKey: getListPartnersQueryKey() } });
  const provincesQuery = useListProvinces(undefined, { query: { queryKey: getListProvincesQueryKey() } });
  const locationsQuery = useListLocations({ query: { queryKey: getListLocationsQueryKey() } });
  const params: ListVehiclesParams = {
    q: search.trim() || undefined,
    type: typeFilter === "all" ? undefined : typeFilter as ListVehiclesParams["type"],
    partnerId: partnerFilter || undefined,
    provinceId: provinceFilter || undefined,
    locationId: locationFilter || undefined,
  };
  const vehiclesQuery = useListVehicles(params, {
    query: { queryKey: getListVehiclesQueryKey(params), refetchInterval: 30000 },
  });
  const vehicles = vehiclesQuery.data ?? [];
  const filteredLocations = (locationsQuery.data ?? []).filter((location) =>
    (!partnerFilter || location.partnerId === partnerFilter) &&
    (!provinceFilter || location.provinceId === provinceFilter),
  );

  const exportVehicles = () => {
    const rows: (string | number)[][] = [
      ["Mã xe", "Biển số", "Loại xe", "Hãng", "Mẫu", "Màu", "Chủ sở hữu", "Điện thoại", "Tỉnh thành", "Partner", "Trạm gần nhất", "Lượt rửa", "Chi tiêu", "Lần rửa gần nhất"],
      ...vehicles.map((vehicle) => [
        `XE-${String(vehicle.id).padStart(6, "0")}`,
        vehicle.plateNumber,
        vehicleTypeLabel(vehicle.vehicleType),
        vehicle.brand ?? "",
        vehicle.model ?? "",
        vehicle.color ?? "",
        vehicle.ownerName,
        vehicle.ownerPhone,
        vehicle.provinceName ?? "",
        vehicle.partnerName ?? "",
        vehicle.lastSite ?? "",
        vehicle.totalVisits,
        vehicle.totalSpend,
        vehicle.lastWash ? new Date(vehicle.lastWash).toLocaleString("vi-VN") : "",
      ]),
    ];
    csvDownload("washconnect-phuong-tien.csv", rows);
  };

  const invalidateVehicles = async (id?: number) => {
    await cache.invalidateQueries({ queryKey: getListVehiclesQueryKey() });
    if (id) await cache.invalidateQueries({ queryKey: getGetVehicleQueryKey(id) });
  };

  useEffect(() => {
    setTypeFilter(routeType === "motorcycle" || routeType === "car" || routeType === "commercial" ? routeType : "all");
    setImportOpen(routeView === "import");
  }, [routeType, routeView]);

  return (
    <div className="wc-module space-y-4 animate-in fade-in duration-300">
      <ModuleHeader
        eyebrow="Danh mục · Vehicle master"
        title="Quản lý phương tiện"
        description="Tra cứu biển số, quản lý hồ sơ xe, chủ sở hữu, người sử dụng và lịch sử phương tiện từ dữ liệu hệ thống."
        actions={
          <>
            <Link href="/customer-vehicle?view=vehicle360" className="inline-flex h-10 items-center rounded-md border border-input bg-background px-4 text-sm font-medium hover:bg-accent">Vehicle 360</Link>
            <Button variant="outline" onClick={exportVehicles} disabled={!vehicles.length} data-testid="button-export-vehicles">
              <Download className="mr-2 h-4 w-4" />Xuất CSV
            </Button>
            {isSuperAdmin && <Button variant="outline" onClick={() => setImportOpen(true)} data-testid="button-import-vehicles">
              <Upload className="mr-2 h-4 w-4" />Nhập CSV
            </Button>}
            <Button onClick={() => { setNotice(""); setCreateOpen(true); }} data-testid="button-create-vehicle">
              <Plus className="mr-2 h-4 w-4" />Thêm phương tiện
            </Button>
          </>
        }
      />
      {isSuperAdmin && <DuplicateReviewPanel kind="vehicle" />}
      {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" data-testid="status-vehicle-update">{notice}</p>}

      <div className="grid gap-3 sm:grid-cols-3">
        <MetricCard label="Phương tiện" value={vehicles.length} note="Theo kết quả tra cứu" />
        <MetricCard label="Tổng lượt rửa" value={vehicles.reduce((sum, vehicle) => sum + vehicle.totalVisits, 0).toLocaleString("vi-VN")} note="Lịch sử đã ghi nhận" color="green" />
        <MetricCard label="Ô tô & xe thương mại" value={vehicles.filter((vehicle) => vehicle.vehicleType !== "motorcycle").length} note="Trong danh sách đang xem" color="blue" />
      </div>

      <Card className="overflow-hidden rounded-xl border-slate-200">
        <div className="flex flex-wrap items-center gap-2 border-b bg-white p-3">
          <div className="relative min-w-[220px] flex-[1_1_240px]">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm biển số, tên hoặc điện thoại…" className="h-9 pl-9 text-xs" aria-label="Tìm phương tiện" data-testid="input-search-vehicles" />
          </div>
          <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} className="h-9 min-w-[130px] rounded-md border border-input bg-background px-2.5 text-xs" aria-label="Lọc loại phương tiện" data-testid="select-vehicle-type">
            <option value="all">Tất cả loại xe</option>
            <option value="car">Ô tô</option>
            <option value="motorcycle">Xe máy</option>
            <option value="commercial">Xe thương mại</option>
          </select>
          <select value={partnerFilter} onChange={(event) => { setPartnerFilter(event.target.value); setLocationFilter(""); }} className="h-9 min-w-[150px] rounded-md border border-input bg-background px-2.5 text-xs" aria-label="Lọc xe theo đối tác" data-testid="select-vehicle-partner">
            <option value="">Tất cả đối tác</option>
            {(partnersQuery.data ?? []).map((partner) => <option key={partner.id} value={partner.id}>{partner.partnerName}</option>)}
          </select>
          <select value={provinceFilter} onChange={(event) => { setProvinceFilter(event.target.value); setLocationFilter(""); }} className="h-9 min-w-[150px] rounded-md border border-input bg-background px-2.5 text-xs" aria-label="Lọc xe theo tỉnh thành" data-testid="select-vehicle-province">
            <option value="">Tất cả tỉnh / thành</option>
            {(provincesQuery.data ?? []).map((province) => <option key={province.id} value={province.id}>{province.provinceName}</option>)}
          </select>
          <select value={locationFilter} onChange={(event) => setLocationFilter(event.target.value)} className="h-9 min-w-[150px] rounded-md border border-input bg-background px-2.5 text-xs" aria-label="Lọc xe theo trạm" data-testid="select-vehicle-location">
            <option value="">Tất cả trạm</option>
            {filteredLocations.map((location) => <option key={location.id} value={location.id}>{location.locationName}</option>)}
          </select>
        </div>
        {vehiclesQuery.isError ? (
          <div role="alert" className="p-6 text-sm text-rose-700">{getApiError(vehiclesQuery.error)}</div>
        ) : vehiclesQuery.isLoading ? (
          <div className="p-8 text-center text-sm text-slate-500">Đang tải danh sách phương tiện…</div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>Phương tiện</TableHead><TableHead>Chủ sở hữu</TableHead><TableHead>Địa bàn / trạm</TableHead><TableHead>Lịch sử</TableHead><TableHead>Chi tiêu</TableHead><TableHead>Lần rửa gần nhất</TableHead><TableHead className="w-10" /></TableRow></TableHeader>
              <TableBody>
                {vehicles.map((vehicle) => (
                  <TableRow key={vehicle.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setSelectedVehicle(vehicle)} data-testid={`row-vehicle-${vehicle.id}`}>
                    <TableCell>
                      <p className="font-mono text-[10px] text-slate-400">XE-{String(vehicle.id).padStart(6, "0")}</p><p className="font-mono text-sm font-bold tracking-wide">{vehicle.plateNumber}</p>
                      <p className="mt-1 text-xs text-slate-500">{[vehicle.brand, vehicle.model, vehicle.color, vehicleTypeLabel(vehicle.vehicleType)].filter(Boolean).join(" · ")}</p>
                    </TableCell>
                    <TableCell><p className="font-medium">{vehicle.ownerName}</p><p className="text-xs text-slate-500">{vehicle.ownerPhone}</p></TableCell>
                    <TableCell><p>{vehicle.provinceName || "Chưa rõ tỉnh thành"}</p><p className="max-w-[170px] truncate text-[10px] text-slate-500">{vehicle.partnerName || "Chưa gắn partner"} · {vehicle.lastSite || "Chưa ghi nhận trạm"}</p></TableCell>
                    <TableCell><Badge variant="secondary">{vehicle.totalVisits} lượt rửa</Badge><p className="mt-1 text-[11px] text-slate-500">{vehicle.plateHistory?.length ?? 0} biển số đã ghi nhận</p></TableCell>
                    <TableCell className="font-medium">{formatMoney(vehicle.totalSpend)}</TableCell>
                    <TableCell className="text-sm text-slate-600">{vehicle.lastWash ? formatDateTime(vehicle.lastWash) : "Chưa có dữ liệu"}</TableCell>
                    <TableCell><Button type="button" variant="ghost" size="icon" aria-label={`Mở ${vehicle.plateNumber}`} onClick={(event) => { event.stopPropagation(); setSelectedVehicle(vehicle); }} data-testid={`button-view-vehicle-${vehicle.id}`}><Eye className="h-4 w-4 text-slate-500" /></Button></TableCell>
                  </TableRow>
                ))}
                {!vehicles.length && <TableRow><TableCell colSpan={7} className="h-24 text-center text-slate-500">Không tìm thấy phương tiện phù hợp.</TableCell></TableRow>}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>

      <CreateVehicleDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={async (vehicle) => {
          await invalidateVehicles(vehicle.id);
          setNotice(`Đã tạo phương tiện ${vehicle.plateNumber} và lưu biển số ban đầu.`);
        }}
      />
      <MasterDataImportDialog
        kind="vehicles"
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={() => {
          void invalidateVehicles();
          setNotice("Đã hoàn tất nhập danh sách phương tiện; vui lòng xem số dòng hợp lệ và lỗi trong kết quả.");
        }}
      />
      <Dialog open={selectedVehicle !== null} onOpenChange={(open) => { if (!open) setSelectedVehicle(null); }}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader><DialogTitle>Hồ sơ phương tiện</DialogTitle><DialogDescription>Thông tin phương tiện, quan hệ khách hàng, biển số và các lượt rửa gần đây.</DialogDescription></DialogHeader>
          {selectedVehicle && <VehicleDetailPanel vehicle={selectedVehicle} onSaved={invalidateVehicles} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function Vehicle360Page() {
  const cache = useQueryClient();
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<VehicleListItem | null>(null);
  const [linkedVehicleId] = useState(() =>
    readPositiveQueryId(window.location.search, "vehicleId"),
  );
  const returnTo = readPartnerStationReturnPath(window.location.search);
  const queryParams: ListVehiclesParams = { q: search.trim() || undefined };
  const vehiclesQuery = useListVehicles(queryParams, {
    query: { queryKey: getListVehiclesQueryKey(queryParams), refetchInterval: 30000 },
  });
  const linkedVehicleQuery = useGetVehicle(linkedVehicleId ?? 0, {
    query: {
      queryKey: getGetVehicleQueryKey(linkedVehicleId ?? 0),
      enabled: linkedVehicleId !== null && selected === null,
    },
  });
  const vehicles = vehiclesQuery.data ?? [];

  const refresh = async (id?: number) => {
    await cache.invalidateQueries({ queryKey: getListVehiclesQueryKey() });
    if (id) await cache.invalidateQueries({ queryKey: getGetVehicleQueryKey(id) });
    if (id && selected?.id === id) {
      const updated = vehicles.find((item) => item.id === id);
      if (updated) setSelected(updated);
    }
  };

  return (
    <div className="wc-module space-y-4">
      <ModuleHeader
        eyebrow="Customer & Vehicle · Master Data"
        title="Vehicle 360"
        description="Tra cứu hồ sơ xe trên toàn mạng lưới: chủ xe, biển số cũ, lượt rửa, giao dịch, trạm và sự kiện ANPR được ghi nhận."
        actions={<div className="flex flex-wrap gap-2">
          {returnTo && <Link href={returnTo} className="inline-flex h-10 items-center rounded-md border border-input bg-background px-4 text-sm font-medium hover:bg-accent" data-testid="link-return-to-station">Quay lại trạm</Link>}
          <Link href="/customer-vehicle?view=vehicles" className="inline-flex h-10 items-center rounded-md border border-input bg-background px-4 text-sm font-medium hover:bg-accent">Vehicle List</Link>
        </div>}
      />
      <div className="grid gap-3 xl:grid-cols-[280px_minmax(0,1fr)]">
        <Card className="overflow-hidden rounded-xl border-slate-200">
          <div className="border-b p-3">
            <p className="text-xs font-semibold">Tra cứu phương tiện</p>
            <Input value={search} onChange={(event) => setSearch(event.target.value)} className="mt-2 h-9 text-xs" placeholder="Biển số, tên hoặc điện thoại…" aria-label="Tìm hồ sơ Vehicle 360" data-testid="input-vehicle-360-search" />
          </div>
          <div className="max-h-[70vh] divide-y overflow-y-auto">
            {vehiclesQuery.isLoading ? <p className="p-5 text-sm text-slate-500">Đang tải phương tiện…</p>
              : vehiclesQuery.isError ? <p role="alert" className="p-5 text-sm text-rose-700">{getApiError(vehiclesQuery.error)}</p>
                : vehicles.map((vehicle) => <button key={vehicle.id} type="button" onClick={() => setSelected(vehicle)} className={`w-full p-3 text-left transition hover:bg-slate-50 ${selected?.id === vehicle.id ? "bg-emerald-50" : ""}`} data-testid={`button-vehicle-360-${vehicle.id}`}>
                  <span className="font-mono text-[10px] text-slate-400">XE-{String(vehicle.id).padStart(6, "0")}</span>
                  <span className="mt-1 block font-mono text-sm font-bold">{vehicle.plateNumber}</span>
                  <span className="mt-1 block text-xs text-slate-500">{vehicle.ownerName} · {vehicle.totalVisits} lượt · {formatMoney(vehicle.totalSpend)}</span>
                </button>)}
            {!vehiclesQuery.isLoading && !vehiclesQuery.isError && !vehicles.length && <p className="p-5 text-sm text-slate-500">Không tìm thấy phương tiện phù hợp.</p>}
          </div>
        </Card>
        <Card className="min-h-[440px] rounded-xl border-slate-200 p-3 sm:p-4">
          {selected ? <VehicleDetailPanel vehicle={selected} onSaved={refresh} />
            : linkedVehicleId !== null && linkedVehicleQuery.isLoading ? <p className="py-12 text-center text-sm text-slate-500">Đang tải hồ sơ phương tiện…</p>
              : linkedVehicleId !== null && linkedVehicleQuery.isError ? <p role="alert" className="py-8 text-sm text-rose-700">{getApiError(linkedVehicleQuery.error)}</p>
                : linkedVehicleQuery.data ? <VehicleDetailPanel vehicle={linkedVehicleQuery.data} onSaved={refresh} />
            : <div className="flex min-h-[420px] items-center justify-center text-center"><div><UsersRound className="mx-auto h-9 w-9 text-slate-300" /><p className="mt-3 text-sm font-semibold text-slate-700">Chọn một phương tiện</p><p className="mt-1 text-xs text-slate-500">Hồ sơ 360 sẽ hiển thị tại đây.</p></div></div>}
        </Card>
      </div>
    </div>
  );
}

function CreateVehicleDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (vehicle: VehicleDetail) => Promise<void>;
}) {
  const createVehicle = useCreateVehicle();
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerListItem | null>(null);
  const [serverError, setServerError] = useState("");
  const form = useForm<VehicleFormValues>({
    resolver: zodResolver(vehicleFormSchema),
    defaultValues: blankVehicle,
  });

  useEffect(() => {
    if (open) {
      form.reset(blankVehicle);
      setSelectedCustomer(null);
      setServerError("");
    }
  }, [form, open]);

  const submit = async (values: VehicleFormValues) => {
    setServerError("");
    const data: VehicleInput = {
      ...values,
      plateNumber: values.plateNumber.trim().toUpperCase(),
      brand: values.brand?.trim() || null,
      model: values.model?.trim() || null,
      color: values.color?.trim() || null,
      notes: values.notes?.trim() || null,
    };
    try {
      const vehicle = await createVehicle.mutateAsync({ data });
      await onCreated(vehicle);
      onOpenChange(false);
    } catch (error) {
      setServerError(getApiError(error));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Thêm phương tiện</DialogTitle><DialogDescription>Mỗi xe dùng một hồ sơ riêng; biển số cũ được lưu trong lịch sử khi thay đổi.</DialogDescription></DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(submit)} className="space-y-4">
            <div>
              <label htmlFor="create-vehicle-customer-input" className="text-sm font-medium">Khách hàng liên kết</label>
              <div className="mt-2">
                <CustomerLookup
                  enabled={open}
                  selected={selectedCustomer}
                  onSelect={(customer) => {
                    setSelectedCustomer(customer);
                    form.setValue("customerId", customer.id, { shouldValidate: true });
                  }}
                  onClear={() => {
                    setSelectedCustomer(null);
                    form.setValue("customerId", 0, { shouldValidate: true });
                  }}
                  testId="create-vehicle-customer"
                />
              </div>
              {form.formState.errors.customerId && <p role="alert" className="mt-1 text-xs text-rose-700">{form.formState.errors.customerId.message}</p>}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField control={form.control} name="plateNumber" render={({ field }) => <FormItem><FormLabel>Biển số</FormLabel><FormControl><Input {...field} maxLength={20} placeholder="51A-123.45" data-testid="input-vehicle-plate" /></FormControl><FormMessage /></FormItem>} />
              <FormField control={form.control} name="vehicleType" render={({ field }) => <FormItem><FormLabel>Loại xe</FormLabel><FormControl><select {...field} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm" data-testid="select-create-vehicle-type"><option value="car">Ô tô</option><option value="motorcycle">Xe máy</option><option value="commercial">Xe thương mại</option></select></FormControl><FormMessage /></FormItem>} />
              <FormField control={form.control} name="brand" render={({ field }) => <FormItem><FormLabel>Hãng xe</FormLabel><FormControl><Input {...field} maxLength={100} placeholder="Toyota" data-testid="input-vehicle-brand" /></FormControl><FormMessage /></FormItem>} />
              <FormField control={form.control} name="model" render={({ field }) => <FormItem><FormLabel>Mẫu xe</FormLabel><FormControl><Input {...field} maxLength={100} placeholder="Vios" data-testid="input-vehicle-model" /></FormControl><FormMessage /></FormItem>} />
              <FormField control={form.control} name="color" render={({ field }) => <FormItem><FormLabel>Màu xe</FormLabel><FormControl><Input {...field} maxLength={60} data-testid="input-vehicle-color" /></FormControl><FormMessage /></FormItem>} />
              <FormField control={form.control} name="relationshipType" render={({ field }) => <FormItem><FormLabel>Quan hệ với khách hàng</FormLabel><FormControl><select {...field} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm" data-testid="select-create-vehicle-relation"><option value="owner">Chủ sở hữu</option><option value="user">Người sử dụng</option><option value="driver">Tài xế</option></select></FormControl><FormMessage /></FormItem>} />
            </div>
            <FormField control={form.control} name="notes" render={({ field }) => <FormItem><FormLabel>Ghi chú</FormLabel><FormControl><Input {...field} maxLength={500} data-testid="input-vehicle-notes" /></FormControl><FormMessage /></FormItem>} />
            {serverError && <p role="alert" className="text-sm text-rose-700">{serverError}</p>}
            <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => onOpenChange(false)} data-testid="button-cancel-create-vehicle">Hủy</Button><Button type="submit" disabled={createVehicle.isPending} data-testid="button-save-vehicle">{createVehicle.isPending ? "Đang lưu…" : "Tạo phương tiện"}</Button></div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

function VehicleDetailPanel({
  vehicle,
  onSaved,
}: {
  vehicle: Pick<VehicleListItem, "id" | "plateNumber" | "vehicleType" | "brand" | "model" | "color" | "customerId">;
  onSaved: (id?: number) => Promise<void>;
}) {
  const routeTab = new URLSearchParams(useSearch()).get("tab");
  const vehicleTabs = ["overview", "vehicle-information", "owner", "service-history", "wash-orders", "sites", "programs", "transactions", "anpr", "activity"];
  const [activeTab, setActiveTab] = useState(() => routeTab && vehicleTabs.includes(routeTab) ? routeTab : "overview");
  useEffect(() => {
    setActiveTab(routeTab && vehicleTabs.includes(routeTab) ? routeTab : "overview");
  }, [routeTab]);
  const updateVehicle = useUpdateVehicle();
  const detailQuery = useGetVehicle(vehicle.id, {
    query: { queryKey: getGetVehicleQueryKey(vehicle.id) },
  });
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerListItem | null>(null);
  const [pendingOwnerTransfer, setPendingOwnerTransfer] = useState<{
    customer: CustomerListItem;
    values: RelationshipValues;
  } | null>(null);
  const [serverError, setServerError] = useState("");
  const [notice, setNotice] = useState("");
  const editForm = useForm<VehicleUpdateValues>({
    resolver: zodResolver(vehicleUpdateSchema),
    defaultValues: {
      plateNumber: vehicle.plateNumber,
      vehicleType: vehicle.vehicleType as VehicleUpdateValues["vehicleType"],
      brand: vehicle.brand ?? "",
      model: vehicle.model ?? "",
      color: vehicle.color ?? "",
      notes: "",
    },
  });
  const relationForm = useForm<RelationshipValues>({
    resolver: zodResolver(relationFormSchema),
    defaultValues: { customerId: 0, relationshipType: "driver" },
  });

  useEffect(() => {
    const detail = detailQuery.data;
    if (!detail) return;
    editForm.reset({
      plateNumber: detail.plateNumber,
      vehicleType: detail.vehicleType as VehicleUpdateValues["vehicleType"],
      brand: detail.brand ?? "",
      model: detail.model ?? "",
      color: detail.color ?? "",
      notes: detail.notes ?? "",
    });
  }, [detailQuery.data, editForm]);

  const saveVehicle = async (values: VehicleUpdateValues) => {
    setServerError("");
    setNotice("");
    const data: VehicleUpdate = {
      ...values,
      plateNumber: values.plateNumber.trim().toUpperCase(),
      brand: values.brand?.trim() || null,
      model: values.model?.trim() || null,
      color: values.color?.trim() || null,
      notes: values.notes?.trim() || null,
    };
    try {
      await updateVehicle.mutateAsync({ id: vehicle.id, data });
      await onSaved(vehicle.id);
      setNotice("Đã lưu hồ sơ. Biển số cũ được giữ trong lịch sử.");
    } catch (error) {
      setServerError(getApiError(error));
    }
  };

  const applyRelation = async (values: RelationshipValues) => {
    setServerError("");
    setNotice("");
    try {
      await updateVehicle.mutateAsync({
        id: vehicle.id,
        data: {
          customerId: values.customerId,
          relationshipType: values.relationshipType,
        },
      });
      relationForm.reset({ customerId: 0, relationshipType: "driver" });
      setSelectedCustomer(null);
      await onSaved(vehicle.id);
      setNotice(values.relationshipType === "owner" ? "Đã chuyển chủ sở hữu; liên kết trước đó được lưu." : "Đã thêm người liên kết với phương tiện.");
    } catch (error) {
      setServerError(getApiError(error));
    }
  };

  const addRelation = async (values: RelationshipValues) => {
    if (values.relationshipType === "owner") {
      if (values.customerId === (detailQuery.data?.customerId ?? vehicle.customerId)) {
        setServerError("Khách hàng này đang là chủ sở hữu hiện tại.");
        return;
      }
      if (selectedCustomer) setPendingOwnerTransfer({ customer: selectedCustomer, values });
      return;
    }
    await applyRelation(values);
  };

  const relationTypeValue = relationForm.watch("relationshipType");

  const detail: VehicleDetail | undefined = detailQuery.data;
  const visibleRelations = (detail?.customerRelations ?? []).filter((relation) =>
    !(relation.customerId === detail?.customerId && relation.relationshipType === "owner" && relation.status === "active"),
  );
  if (detailQuery.isLoading) return <p className="py-8 text-center text-sm text-slate-500">Đang tải hồ sơ phương tiện…</p>;
  if (detailQuery.isError) return <p role="alert" className="py-5 text-sm text-rose-700">{getApiError(detailQuery.error)}</p>;
  if (!detail) return <p className="py-5 text-sm text-slate-500">Không tìm thấy hồ sơ phương tiện.</p>;
  const activityEntries = [
    { at: detail.createdAt, title: "Tạo hồ sơ phương tiện", detail: detail.plateNumber },
    ...(detail.plateHistory ?? []).map((plate) => ({ at: plate.effectiveFrom, title: "Ghi nhận biển số", detail: `${plate.plateNumber} · ${plate.source}` })),
    ...(detail.customerRelations ?? []).map((relation) => ({ at: relation.effectiveFrom, title: `${relationshipLabel(relation.relationshipType)} · ${relation.customerName}`, detail: relation.status })),
    ...(detail.serviceHistory ?? []).map((visit) => ({ at: visit.arrivedAt, title: `Rửa xe · ${visit.branchName}`, detail: `${visit.plateNumber} · ${formatMoney(visit.totalAmount)}` })),
    ...(detail.anprHistory ?? []).map((event) => ({ at: event.capturedAt, title: `ANPR · ${event.locationName}`, detail: `${event.rawPlate} · ${event.processingStatus}` })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  return (
    <div className="wc-module space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border bg-slate-50 p-4">
        <div><p className="font-mono text-xl font-bold tracking-wide">{detail.plateNumber}</p><p className="mt-1 text-sm text-slate-600">{vehicleTypeLabel(detail.vehicleType)} · {detail.brand || "Chưa rõ hãng"} {detail.model ?? ""}</p></div>
        <Badge variant="outline" className="capitalize">{detail.ownerTier}</Badge>
        <div className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm"><UsersRound className="h-4 w-4 text-[#257c73]" /><span>{detail.ownerName} · {detail.ownerPhone}</span></div>
      </div>
      {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
      {serverError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{serverError}</p>}
      <div className="grid gap-3 sm:grid-cols-3">
        <MetricCard label="Tổng lượt rửa" value={detail.totalVisits} note="Lượt dịch vụ và phiên đã ghi nhận" color="green" />
        <MetricCard label="Tổng chi tiêu" value={formatMoney(detail.totalSpend)} note="Đơn rửa và phiên hoàn tất" />
        <MetricCard label="Lần rửa gần nhất" value={detail.lastWash ? formatDateTime(detail.lastWash) : "Chưa có"} note="Theo dữ liệu mạng lưới" color="blue" />
      </div>
      <nav aria-label="Vehicle 360 sections" className="-mx-1 flex gap-1 overflow-x-auto border-b pb-2">
        {[
          ["overview", "Tổng quan"], ["vehicle-information", "Thông tin xe"], ["owner", "Chủ xe / khách hàng"],
          ["service-history", "Lịch sử dịch vụ"], ["wash-orders", "Đơn rửa"], ["sites", "Trạm đã ghé"],
          ["programs", "Chương trình & gói"], ["transactions", "Giao dịch"], ["anpr", "Lịch sử ANPR"], ["activity", "Dòng thời gian"],
        ].map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={activeTab === value} onClick={() => setActiveTab(value)} className={`shrink-0 rounded-md px-3 py-2 text-xs font-medium ${activeTab === value ? "bg-emerald-50 text-emerald-800" : "text-slate-500 hover:bg-slate-100"}`}>{label}</button>)}
      </nav>
      <section hidden={activeTab !== "overview"} className="rounded-lg border p-4">
        <h3 className="text-sm font-semibold text-slate-800">Tổng quan phương tiện</h3>
        <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
          <p><span className="text-slate-500">Mã xe:</span> <span className="font-mono">XE-{String(detail.id).padStart(6, "0")}</span></p>
          <p><span className="text-slate-500">Chủ sở hữu:</span> {detail.ownerName} · {detail.ownerPhone}</p>
          <p><span className="text-slate-500">Loại:</span> {vehicleTypeLabel(detail.vehicleType)}</p>
          <p><span className="text-slate-500">Tạo lúc:</span> {formatDateTime(detail.createdAt)}</p>
        </div>
      </section>

      <section hidden={activeTab !== "vehicle-information"} className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-800">Thông tin phương tiện</h3>
        <Form {...editForm}>
          <form onSubmit={editForm.handleSubmit(saveVehicle)} className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2">
            <FormField control={editForm.control} name="plateNumber" render={({ field }) => <FormItem><FormLabel>Biển số hiện tại</FormLabel><FormControl><Input {...field} maxLength={20} data-testid="input-edit-vehicle-plate" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={editForm.control} name="vehicleType" render={({ field }) => <FormItem><FormLabel>Loại xe</FormLabel><FormControl><select {...field} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm" data-testid="select-edit-vehicle-type"><option value="car">Ô tô</option><option value="motorcycle">Xe máy</option><option value="commercial">Xe thương mại</option></select></FormControl><FormMessage /></FormItem>} />
            <FormField control={editForm.control} name="brand" render={({ field }) => <FormItem><FormLabel>Hãng xe</FormLabel><FormControl><Input {...field} maxLength={100} data-testid="input-edit-vehicle-brand" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={editForm.control} name="model" render={({ field }) => <FormItem><FormLabel>Mẫu xe</FormLabel><FormControl><Input {...field} maxLength={100} data-testid="input-edit-vehicle-model" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={editForm.control} name="color" render={({ field }) => <FormItem><FormLabel>Màu xe</FormLabel><FormControl><Input {...field} maxLength={60} data-testid="input-edit-vehicle-color" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={editForm.control} name="notes" render={({ field }) => <FormItem><FormLabel>Ghi chú</FormLabel><FormControl><Input {...field} maxLength={500} data-testid="input-edit-vehicle-notes" /></FormControl><FormMessage /></FormItem>} />
            <div className="sm:col-span-2"><Button type="submit" disabled={updateVehicle.isPending} data-testid="button-save-vehicle-profile">{updateVehicle.isPending ? "Đang lưu…" : "Lưu hồ sơ xe"}</Button></div>
          </form>
        </Form>
      </section>

      <section hidden={activeTab !== "owner"} className="space-y-3">
        <div><h3 className="text-sm font-semibold text-slate-800">Chủ sở hữu và người sử dụng</h3><p className="mt-1 text-xs text-slate-500">Chọn “Chủ sở hữu” để chuyển chủ; các vai trò khác chỉ thêm người liên kết.</p></div>
        <div className="divide-y rounded-lg border">
          <div className="flex flex-wrap justify-between gap-2 p-3 text-sm"><span className="font-medium">{detail.ownerName} · {detail.ownerPhone}</span><Badge variant="secondary">Chủ sở hữu hiện tại</Badge></div>
          {visibleRelations.map((relation) => <div key={`${relation.customerId}-${relation.relationshipType}-${relation.effectiveFrom}`} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"><div><p>{relation.customerName} · {relation.customerPhone}</p><p className="mt-1 text-[11px] text-slate-500">{formatDateTime(relation.effectiveFrom)}{relation.effectiveTo ? ` — ${formatDateTime(relation.effectiveTo)}` : " — hiện tại"}</p></div><Badge variant={relation.status === "active" ? "secondary" : "outline"}>{relationshipLabel(relation.relationshipType)} · {relation.status === "active" ? "Đang hiệu lực" : "Đã kết thúc"}</Badge></div>)}
          {!visibleRelations.length && <p className="p-3 text-xs text-slate-500">Chưa có người sử dụng bổ sung hoặc lịch sử liên kết.</p>}
        </div>
        <Form {...relationForm}>
          <form onSubmit={relationForm.handleSubmit(addRelation)} className="grid gap-3 rounded-xl border border-[#dceae4] bg-[#f7fbf9] p-4 sm:grid-cols-[1fr_220px_auto] sm:items-end">
            <div>
              <label htmlFor="relation-vehicle-customer-input" className="text-sm font-medium">Khách hàng cần liên kết</label>
              <div className="mt-2">
                <CustomerLookup
                  enabled
                  selected={selectedCustomer}
                  onSelect={(customer) => {
                    setSelectedCustomer(customer);
                    relationForm.setValue("customerId", customer.id, { shouldValidate: true });
                  }}
                  onClear={() => {
                    setSelectedCustomer(null);
                    relationForm.setValue("customerId", 0, { shouldValidate: true });
                  }}
                  testId="relation-vehicle-customer"
                />
              </div>
              {relationForm.formState.errors.customerId && <p role="alert" className="mt-1 text-xs text-rose-700">{relationForm.formState.errors.customerId.message}</p>}
            </div>
            <FormField control={relationForm.control} name="relationshipType" render={({ field }) => <FormItem><FormLabel>Vai trò</FormLabel><FormControl><select {...field} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm" data-testid="select-vehicle-relation"><option value="owner">Chủ sở hữu mới</option><option value="user">Người sử dụng</option><option value="driver">Tài xế</option></select></FormControl><FormMessage /></FormItem>} />
            <Button type="submit" variant="outline" disabled={updateVehicle.isPending} data-testid="button-add-vehicle-relation"><Plus className="mr-1.5 h-4 w-4" />{updateVehicle.isPending ? "Đang lưu…" : relationTypeValue === "owner" ? "Chuyển chủ" : "Liên kết"}</Button>
          </form>
        </Form>
      </section>

      <section hidden={activeTab !== "vehicle-information"}>
        <h3 className="mb-2 text-sm font-semibold text-slate-800">Lịch sử biển số</h3>
        <div className="divide-y rounded-lg border">
          {(detail.plateHistory ?? []).map((plate) => <div key={`${plate.plateNumber}-${plate.effectiveFrom}`} className="flex flex-wrap justify-between gap-2 p-3 text-sm"><span className="font-mono font-semibold">{plate.plateNumber}</span><span className="text-xs text-slate-500">{formatDateTime(plate.effectiveFrom)}{plate.effectiveTo ? ` — ${formatDateTime(plate.effectiveTo)}` : " — hiện tại"} · {plate.source}</span></div>)}
          {!detail.plateHistory?.length && <p className="p-3 text-sm text-slate-500">Chưa có lịch sử biển số.</p>}
        </div>
      </section>

      <section hidden={activeTab !== "service-history"}>
        <h3 className="mb-2 text-sm font-semibold text-slate-800">Lượt rửa gần đây</h3>
        <div className="divide-y rounded-lg border">
          {(detail.serviceHistory ?? []).map((visit) => <div key={`visit-${visit.id}`} className="flex flex-wrap justify-between gap-2 p-3 text-sm"><div><p className="font-medium">{visit.plateNumber} · {visit.branchName}</p><p className="text-xs text-slate-500">{formatDateTime(visit.arrivedAt)} · {visit.status} · {visit.washMode}</p></div><span className="font-mono font-semibold">{formatMoney(visit.totalAmount)}</span></div>)}
          {detail.recentSessions.map((session) => <div key={session.id} className="flex flex-wrap justify-between gap-2 p-3 text-sm"><div><p className="font-medium">{session.boxCode || "Trạm rửa"} · {session.status}</p><p className="text-xs text-slate-500">{formatDateTime(session.startTime)}</p></div><span className="font-mono font-semibold">{formatMoney(session.totalAmount)}</span></div>)}
          {!detail.recentSessions.length && !detail.serviceHistory?.length && <p className="p-3 text-sm text-slate-500">Chưa có lượt rửa được liên kết.</p>}
        </div>
      </section>
      <section hidden={activeTab !== "wash-orders" && activeTab !== "transactions"} className="rounded-lg border p-4">
        <h3 className="mb-3 text-sm font-semibold text-slate-800">Đơn rửa và thanh toán</h3>
        <div className="divide-y rounded-lg border">
          {(detail.washOrders ?? []).map((order) => <div key={order.id} className="flex flex-wrap justify-between gap-3 p-3 text-sm"><div><p className="font-medium">{order.publicId} · {order.siteName}</p><p className="mt-1 text-xs text-slate-500">{formatDateTime(order.createdAt)} · {order.services.join(", ") || "Không có snapshot dịch vụ"} · {order.paymentMethod} / {order.paymentStatus}</p></div><span className="font-mono font-semibold">{formatMoney(order.totalAmount)}</span></div>)}
          {!detail.washOrders?.length && <p className="p-4 text-sm text-slate-500">Chưa có đơn rửa được ghi nhận.</p>}
        </div>
      </section>
      <section hidden={activeTab !== "sites"} className="rounded-lg border p-4">
        <h3 className="mb-3 text-sm font-semibold text-slate-800">Trạm đã ghé</h3>
        <div className="divide-y rounded-lg border">
          {(detail.favoriteSites ?? []).map((site) => <div key={site.locationId ?? site.name} className="flex flex-wrap justify-between gap-3 p-3 text-sm"><div><p className="font-medium">{site.name}</p><p className="mt-1 text-xs text-slate-500">{site.partnerName || "Chưa gắn partner"} · {site.provinceName || "Chưa rõ tỉnh thành"}</p></div><div className="text-right text-xs text-slate-500"><p>{site.visitCount} lượt</p><p>Gần nhất {formatDateTime(site.lastVisit)}</p></div></div>)}
          {!detail.favoriteSites?.length && <p className="p-4 text-sm text-slate-500">Chưa có trạm dịch vụ trong lịch sử xe.</p>}
        </div>
      </section>
      <section hidden={activeTab !== "programs"} className="rounded-lg border p-4">
        <h3 className="mb-3 text-sm font-semibold text-slate-800">Gói và quyền lợi của chủ xe</h3>
        <p className="mb-3 text-xs text-slate-500">Hiển thị quyền lợi thuộc chủ xe hoặc được gắn trực tiếp với phương tiện; tính hợp lệ theo loại xe được lưu trong gói.</p>
        <div className="divide-y rounded-lg border">
          {(detail.packageBalances ?? []).filter((item) => !item.coveredVehicleTypes.length || item.coveredVehicleTypes.includes(detail.vehicleType as "motorcycle" | "car" | "commercial")).map((item) => <div key={item.id} className="flex flex-wrap justify-between gap-3 p-3 text-sm"><div><p className="font-medium">{item.packageName} · {item.packageCode}</p><p className="mt-1 text-xs text-slate-500">{item.status} · {item.remainingUses}/{item.totalUses} lượt · hiệu lực từ {formatDateTime(item.validFrom)}</p></div><span className="text-xs text-slate-500">{item.expiresAt ? `Hết hạn ${formatDateTime(item.expiresAt)}` : "Không thời hạn"}</span></div>)}
          {!detail.packageBalances?.length && <p className="p-4 text-sm text-slate-500">Chủ xe chưa có gói quyền lợi được ghi nhận.</p>}
        </div>
      </section>
      <section hidden={activeTab !== "anpr"} className="rounded-lg border p-4">
        <h3 className="mb-3 text-sm font-semibold text-slate-800">Sự kiện nhận diện biển số</h3>
        <div className="divide-y rounded-lg border">
          {(detail.anprHistory ?? []).map((event) => <div key={event.id} className="flex flex-wrap justify-between gap-3 p-3 text-sm"><div><p className="font-medium">{event.rawPlate} · {event.locationName}</p><p className="mt-1 text-xs text-slate-500">{formatDateTime(event.capturedAt)} · {event.source} · {event.processingStatus}</p></div><span className="text-xs text-slate-600">{event.recognizedPlate || "Chưa có biển số kết quả"}{event.confidence !== null ? ` · ${event.confidence}%` : ""}</span></div>)}
          {!detail.anprHistory?.length && <p className="p-4 text-sm text-slate-500">Chưa có sự kiện ANPR liên kết với xe. Dữ liệu chỉ xuất hiện khi trạm có gửi sự kiện nhận diện.</p>}
        </div>
      </section>
      <section hidden={activeTab !== "activity"} className="rounded-lg border p-4">
        <h3 className="mb-3 text-sm font-semibold text-slate-800">Dòng thời gian phương tiện</h3>
        <div className="divide-y">{activityEntries.map((entry, index) => <div key={`${entry.at}-${index}`} className="py-2 text-xs"><span className="font-medium">{entry.title}</span><span className="ml-2 text-slate-500">{entry.detail} · {formatDateTime(entry.at)}</span></div>)}</div>
      </section>

      <AlertDialog open={pendingOwnerTransfer !== null} onOpenChange={(open) => { if (!open) setPendingOwnerTransfer(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Chuyển chủ sở hữu phương tiện?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingOwnerTransfer
                ? `${detail.ownerName} sẽ được thay bằng ${pendingOwnerTransfer.customer.name} làm chủ sở hữu chính.`
                : "Chủ sở hữu hiện tại sẽ được thay đổi."}
              {" "}Liên kết chủ cũ được kết thúc; lịch sử biển số và lượt rửa không bị xóa.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-owner-transfer">Hủy</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                if (pendingOwnerTransfer) void applyRelation(pendingOwnerTransfer.values).then(() => setPendingOwnerTransfer(null));
              }}
              disabled={updateVehicle.isPending}
              data-testid="button-confirm-owner-transfer"
            >
              Chuyển chủ
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
