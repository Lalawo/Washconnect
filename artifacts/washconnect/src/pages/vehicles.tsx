import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  getGetVehicleQueryKey,
  getGetMeQueryKey,
  getListCustomersQueryKey,
  getListLocationsQueryKey,
  getListPartnersQueryKey,
  getListProvincesQueryKey,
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

function readVehicleProfileContext(currentLocation: string) {
  const query = currentLocation.includes("?") ? currentLocation.slice(currentLocation.indexOf("?") + 1) : "";
  const params = new URLSearchParams(query);
  const requestedId = Number(params.get("vehicleId"));
  const returnTo = params.get("returnTo");
  return {
    vehicleId: Number.isSafeInteger(requestedId) && requestedId > 0 ? requestedId : null,
    returnTo: returnTo?.startsWith("/partners/") ? returnTo : null,
    view: params.get("view") === "360" ? "360" as const : "list" as const,
  };
}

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
  const [location, setLocation] = useLocation();
  const profileContext = readVehicleProfileContext(location);
  const cache = useQueryClient();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [partnerFilter, setPartnerFilter] = useState("");
  const [provinceFilter, setProvinceFilter] = useState("");
  const [branchFilter, setBranchFilter] = useState("");
  const [selectedVehicle, setSelectedVehicle] = useState<Pick<
    VehicleListItem,
    "id" | "plateNumber" | "vehicleType" | "brand" | "model" | "color" | "customerId"
  > | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const accessQuery = useGetMe({ query: { queryKey: getGetMeQueryKey(), retry: false } });
  const isSuperAdmin = accessQuery.data?.roles.some((role) => role.portalType === "super_admin") ?? false;
  const partnersQuery = useListPartners({ query: { queryKey: getListPartnersQueryKey(), enabled: isSuperAdmin } });
  const provincesQuery = useListProvinces(undefined, { query: { queryKey: getListProvincesQueryKey(), enabled: isSuperAdmin } });
  const locationsQuery = useListLocations({ query: { queryKey: getListLocationsQueryKey(), enabled: isSuperAdmin } });
  const params = {
    q: search.trim() || undefined,
    type: typeFilter === "all" ? undefined : typeFilter as "motorcycle" | "car" | "commercial",
    partnerId: partnerFilter || undefined,
    provinceId: provinceFilter || undefined,
    branchId: branchFilter ? Number(branchFilter) : undefined,
  };
  const vehiclesQuery = useListVehicles(params, {
    query: { queryKey: getListVehiclesQueryKey(params), refetchInterval: 30000 },
  });
  const vehicles = vehiclesQuery.data ?? [];
  const profileVehicleQuery = useGetVehicle(profileContext.vehicleId ?? 0, {
    query: {
      queryKey: getGetVehicleQueryKey(profileContext.vehicleId ?? 0),
      enabled: profileContext.vehicleId !== null,
    },
  });

  useEffect(() => {
    if (profileVehicleQuery.data) setSelectedVehicle(profileVehicleQuery.data);
  }, [profileVehicleQuery.data]);
  const availableLocations = (locationsQuery.data ?? []).filter((item) =>
    (!partnerFilter || item.partnerId === partnerFilter)
    && (!provinceFilter || item.provinceId === provinceFilter)
    && item.legacyBranchId != null,
  );

  function openVehicle(vehicle: VehicleListItem) {
    setSelectedVehicle(vehicle);
    const mode = profileContext.view === "360" ? "&view=360" : "";
    setLocation(`/vehicles?vehicleId=${vehicle.id}${mode}`);
  }

  const exportVehicles = () => {
    const rows: (string | number)[][] = [
      ["Mã xe", "Biển số", "Loại xe", "Hãng", "Mẫu", "Màu", "Chủ sở hữu", "Điện thoại", "Trạm thường ghé", "Đối tác", "Tỉnh/thành", "Lượt rửa", "Lần rửa gần nhất"],
      ...vehicles.map((vehicle) => [
        `VEH-${vehicle.id}`,
        vehicle.plateNumber,
        vehicleTypeLabel(vehicle.vehicleType),
        vehicle.brand ?? "",
        vehicle.model ?? "",
        vehicle.color ?? "",
        vehicle.ownerName,
        vehicle.ownerPhone,
        vehicle.preferredSite ?? "",
        vehicle.partnerName ?? "",
        vehicle.provinceName ?? "",
        vehicle.totalVisits,
        vehicle.lastWash ? new Date(vehicle.lastWash).toLocaleString("vi-VN") : "",
      ]),
    ];
    csvDownload("washconnect-phuong-tien.csv", rows);
  };

  const invalidateVehicles = async (id?: number) => {
    await cache.invalidateQueries({ queryKey: getListVehiclesQueryKey() });
    if (id) await cache.invalidateQueries({ queryKey: getGetVehicleQueryKey(id) });
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <ModuleHeader
        eyebrow={profileContext.view === "360" ? "Vehicle 360 · hồ sơ toàn mạng lưới" : "Master data · Vehicle"}
        title={profileContext.view === "360" ? "Tra cứu hồ sơ phương tiện" : "Danh sách phương tiện"}
        description={profileContext.view === "360"
          ? "Tìm phương tiện để xem chủ sở hữu, lịch sử ghé trạm, gói, giao dịch và dữ liệu nhận diện biển số."
          : "Tra cứu xe theo biển số, chủ sở hữu, đối tác, tỉnh thành và trạm đã phục vụ."}
        actions={
          <>
            {profileContext.view !== "360" && <Button variant="outline" onClick={exportVehicles} disabled={!vehicles.length} data-testid="button-export-vehicles">
              <Download className="mr-2 h-4 w-4" />Xuất CSV
            </Button>}
            {profileContext.view !== "360" && isSuperAdmin && <Button variant="outline" onClick={() => setImportOpen(true)} data-testid="button-import-vehicles">
              <Upload className="mr-2 h-4 w-4" />Nhập CSV
            </Button>}
            {profileContext.view !== "360" && <Button onClick={() => { setNotice(""); setCreateOpen(true); }} data-testid="button-create-vehicle">
              <Plus className="mr-2 h-4 w-4" />Thêm phương tiện
            </Button>}
          </>
        }
      />
      {profileContext.returnTo && selectedVehicle === null && (
        <Link
          href={profileContext.returnTo}
          className="inline-flex items-center gap-2 rounded-lg border border-[#cbdad7] bg-white px-3 py-2 text-sm font-semibold text-[#31575a] hover:bg-[#eff7f4]"
          data-testid="link-return-to-partner-history"
        >
          Quay lại lịch sử dịch vụ tại trạm
        </Link>
      )}
      {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" data-testid="status-vehicle-update">{notice}</p>}

      <div className="grid gap-4 sm:grid-cols-3">
        <MetricCard label="Phương tiện" value={vehicles.length} note="Theo kết quả tra cứu" />
        <MetricCard label="Tổng lượt rửa" value={vehicles.reduce((sum, vehicle) => sum + vehicle.totalVisits, 0).toLocaleString("vi-VN")} note="Lịch sử đã ghi nhận" color="green" />
        <MetricCard label="Ô tô & xe thương mại" value={vehicles.filter((vehicle) => vehicle.vehicleType !== "motorcycle").length} note="Trong danh sách đang xem" color="blue" />
      </div>

      <Card className="overflow-hidden rounded-xl border-slate-200">
        <div className="flex flex-col gap-3 border-b bg-white p-4 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm biển số, tên hoặc số điện thoại chủ xe…" className="pl-9" aria-label="Tìm phương tiện" data-testid="input-search-vehicles" />
          </div>
          <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} className="h-10 rounded-md border border-input bg-background px-3 text-sm" aria-label="Lọc loại phương tiện" data-testid="select-vehicle-type">
            <option value="all">Tất cả loại xe</option>
            <option value="car">Ô tô</option>
            <option value="motorcycle">Xe máy</option>
            <option value="commercial">Xe thương mại</option>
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
        {vehiclesQuery.isError ? (
          <div role="alert" className="p-6 text-sm text-rose-700">{getApiError(vehiclesQuery.error)}</div>
        ) : vehiclesQuery.isLoading ? (
          <div className="p-8 text-center text-sm text-slate-500">Đang tải danh sách phương tiện…</div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>Mã / Phương tiện</TableHead><TableHead>Chủ sở hữu</TableHead><TableHead>Trạm / đối tác</TableHead><TableHead>Tỉnh thành</TableHead><TableHead className="text-right">Tổng lượt rửa</TableHead><TableHead>Lần rửa gần nhất</TableHead><TableHead className="w-12" /></TableRow></TableHeader>
              <TableBody>
                {vehicles.map((vehicle) => (
                  <TableRow key={vehicle.id} className="cursor-pointer hover:bg-slate-50" onClick={() => openVehicle(vehicle)} data-testid={`row-vehicle-${vehicle.id}`}>
                    <TableCell>
                      <p className="text-[10px] text-slate-400">VEH-{vehicle.id}</p><p className="font-mono text-sm font-bold tracking-wide">{vehicle.plateNumber}</p>
                      <p className="mt-1 text-xs text-slate-500">{[vehicle.brand, vehicle.model, vehicle.color, vehicleTypeLabel(vehicle.vehicleType)].filter(Boolean).join(" · ")}</p>
                    </TableCell>
                    <TableCell><p className="font-medium">{vehicle.ownerName}</p><p className="text-xs text-slate-500">{vehicle.ownerPhone}</p></TableCell>
                    <TableCell><p>{vehicle.preferredSite || "—"}</p><p className="text-xs text-slate-500">{vehicle.partnerName || "Chưa xác định đối tác"}</p></TableCell>
                    <TableCell>{vehicle.provinceName || "—"}</TableCell>
                    <TableCell className="text-right"><Badge variant="secondary">{vehicle.totalVisits} lượt</Badge><p className="mt-1 text-[11px] text-slate-500">{vehicle.plateHistory?.length ?? 0} biển số</p></TableCell>
                    <TableCell className="text-sm text-slate-600">{vehicle.lastWash ? formatDateTime(vehicle.lastWash) : "Chưa có dữ liệu"}</TableCell>
                    <TableCell><Button type="button" variant="ghost" size="icon" aria-label={`Mở ${vehicle.plateNumber}`} onClick={(event) => { event.stopPropagation(); openVehicle(vehicle); }} data-testid={`button-view-vehicle-${vehicle.id}`}><Eye className="h-4 w-4 text-slate-500" /></Button></TableCell>
                  </TableRow>
                ))}
                {!vehicles.length && <TableRow><TableCell colSpan={7} className="h-28 text-center text-slate-500">Không tìm thấy phương tiện phù hợp.</TableCell></TableRow>}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>

      {profileContext.view !== "360" && <CreateVehicleDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={async (vehicle) => {
          await invalidateVehicles(vehicle.id);
          setNotice(`Đã tạo phương tiện ${vehicle.plateNumber} và lưu biển số ban đầu.`);
        }}
      />}
      {profileContext.view !== "360" && <MasterDataImportDialog
        kind="vehicles"
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={() => {
          void invalidateVehicles();
          setNotice("Đã hoàn tất nhập danh sách phương tiện; vui lòng xem số dòng hợp lệ và lỗi trong kết quả.");
        }}
      />}
      <Dialog open={selectedVehicle !== null} onOpenChange={(open) => { if (!open) { setSelectedVehicle(null); setLocation(profileContext.view === "360" ? "/vehicles?view=360" : "/vehicles"); } }}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader><DialogTitle>Hồ sơ phương tiện</DialogTitle><DialogDescription>Thông tin phương tiện, quan hệ khách hàng, biển số và các lượt rửa gần đây.</DialogDescription></DialogHeader>
          {profileContext.returnTo && (
            <Link
              href={profileContext.returnTo}
              className="inline-flex w-fit items-center gap-2 rounded-lg border border-[#cbdad7] px-3 py-2 text-sm font-semibold text-[#31575a] hover:bg-[#eff7f4]"
              data-testid="link-return-to-partner-history-dialog"
            >
              Quay lại lịch sử dịch vụ tại trạm
            </Link>
          )}
          {profileVehicleQuery.isError && !selectedVehicle && (
            <p role="alert" className="text-sm text-rose-700">{getApiError(profileVehicleQuery.error)}</p>
          )}
          {selectedVehicle && <VehicleDetailPanel vehicle={selectedVehicle} onSaved={invalidateVehicles} />}
        </DialogContent>
      </Dialog>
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
  vehicle: Pick<
    VehicleListItem,
    "id" | "plateNumber" | "vehicleType" | "brand" | "model" | "color" | "customerId"
  >;
  onSaved: (id?: number) => Promise<void>;
}) {
  const [activeTab, setActiveTab] = useState("overview");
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border bg-slate-50 p-4">
        <div><p className="font-mono text-xl font-bold tracking-wide">{detail.plateNumber}</p><p className="mt-1 text-sm text-slate-600">{vehicleTypeLabel(detail.vehicleType)} · {detail.brand || "Chưa rõ hãng"} {detail.model ?? ""}</p></div>
        <Badge variant="outline" className="capitalize">{detail.ownerTier}</Badge>
        <div className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm"><UsersRound className="h-4 w-4 text-[#257c73]" /><span>{detail.ownerName} · {detail.ownerPhone}</span></div>
      </div>
      {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
      {serverError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{serverError}</p>}

      <div className="grid gap-3 sm:grid-cols-3">
        <MetricCard label="Tổng lượt rửa" value={(detail.totalVisits ?? 0).toLocaleString("vi-VN")} note="Toàn mạng lưới" color="green" />
        <MetricCard label="Tổng chi tiêu" value={formatMoney(detail.totalSpend ?? 0)} note="Đơn rửa và phiên hoàn tất" />
        <MetricCard label="Trạm đã ghé" value={(detail.sitesVisited ?? []).length} note="Theo lịch sử lượt rửa" color="blue" />
      </div>
      <nav className="flex gap-2 overflow-x-auto border-b pb-2" aria-label="Vehicle 360 sections">
        {[
          ["overview", "Tổng quan"],
          ["vehicle", "Thông tin xe"],
          ["owner", "Khách hàng / chủ xe"],
          ["history", "Lịch sử dịch vụ"],
          ["orders", "Đơn rửa"],
          ["sites", "Trạm đã ghé"],
          ["packages", "Gói & chương trình"],
          ["transactions", "Giao dịch"],
          ["anpr", "Lịch sử ANPR"],
          ["activity", "Dòng thời gian"],
        ].map(([key, label]) => <button
          key={key}
          type="button"
          onClick={() => setActiveTab(key)}
          aria-current={activeTab === key ? "page" : undefined}
          className={`shrink-0 rounded-md px-3 py-2 text-sm font-medium ${activeTab === key ? "bg-[#0f766e] text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
        >{label}</button>)}
      </nav>
      {activeTab === "overview" && <section className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2">
        <div><p className="text-xs text-slate-500">Mã phương tiện</p><p className="font-mono font-semibold">VEH-{detail.id}</p></div>
        <div><p className="text-xs text-slate-500">Chủ xe hiện tại</p><p className="font-medium">{detail.ownerName} · {detail.ownerPhone}</p></div>
        <div><p className="text-xs text-slate-500">Hãng / mẫu / màu</p><p>{[detail.brand, detail.model, detail.color].filter(Boolean).join(" · ") || "Chưa cập nhật"}</p></div>
        <div><p className="text-xs text-slate-500">Ngày tạo hồ sơ</p><p>{formatDateTime(detail.createdAt)}</p></div>
      </section>}
      {activeTab === "vehicle" && <>
      <section className="space-y-3">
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
      </>}

      {activeTab === "owner" && <>
      <section className="space-y-3">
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
      </>}

      {activeTab === "activity" && <>
      <section>
        <h3 className="mb-2 text-sm font-semibold text-slate-800">Lịch sử biển số</h3>
        <div className="divide-y rounded-lg border">
          {(detail.plateHistory ?? []).map((plate) => <div key={`${plate.plateNumber}-${plate.effectiveFrom}`} className="flex flex-wrap justify-between gap-2 p-3 text-sm"><span className="font-mono font-semibold">{plate.plateNumber}</span><span className="text-xs text-slate-500">{formatDateTime(plate.effectiveFrom)}{plate.effectiveTo ? ` — ${formatDateTime(plate.effectiveTo)}` : " — hiện tại"} · {plate.source}</span></div>)}
          {!detail.plateHistory?.length && <p className="p-3 text-sm text-slate-500">Chưa có lịch sử biển số.</p>}
        </div>
      </section>
      <section className="space-y-2 rounded-lg border p-4">
        <h3 className="text-sm font-semibold text-slate-800">Lịch sử liên kết chủ xe</h3>
        <div className="divide-y">{(detail.customerRelations ?? []).map((relation, index) => <div key={`${relation.customerId}-${relation.effectiveFrom}-${index}`} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><span>{relationshipLabel(relation.relationshipType)} · {relation.customerName} · {relation.status === "active" ? "Đang hiệu lực" : "Đã kết thúc"}</span><span className="text-xs text-slate-500">{formatDateTime(relation.effectiveFrom)}{relation.effectiveTo ? ` — ${formatDateTime(relation.effectiveTo)}` : ""}</span></div>)}
          {!detail.customerRelations?.length && <p className="py-2 text-sm text-slate-500">Chưa có thay đổi chủ xe hoặc liên kết.</p>}</div>
      </section>
      <section className="space-y-2 rounded-lg border p-4">
        <h3 className="text-sm font-semibold text-slate-800">Sự kiện nhận diện</h3>
        <div className="divide-y">{(detail.anprHistory ?? []).slice(0, 20).map((event) => <div key={event.eventId} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><span>ANPR {event.plateNumber} · {event.processingStatus}</span><span className="text-xs text-slate-500">{formatDateTime(event.capturedAt)}</span></div>)}
          {!detail.anprHistory?.length && <p className="py-2 text-sm text-slate-500">Chưa có sự kiện ANPR.</p>}</div>
      </section>
      </>}

      {activeTab === "history" && <>
      <section>
        <h3 className="mb-2 text-sm font-semibold text-slate-800">Lượt rửa gần đây</h3>
        <div className="divide-y rounded-lg border">
          {(detail.recentVisits ?? []).map((visit) => <div key={`visit-${visit.id}`} className="flex flex-wrap justify-between gap-2 p-3 text-sm"><div><p className="font-medium">{visit.plateNumber} · {visit.branchName}</p><p className="text-xs text-slate-500">{formatDateTime(visit.arrivedAt)} · {visit.status} · {visit.washMode}</p></div><span className="font-mono font-semibold">{formatMoney(visit.totalAmount)}</span></div>)}
          {detail.recentSessions.map((session) => <div key={session.id} className="flex flex-wrap justify-between gap-2 p-3 text-sm"><div><p className="font-medium">{session.boxCode || "Trạm rửa"} · {session.status}</p><p className="text-xs text-slate-500">{formatDateTime(session.startTime)}</p></div><span className="font-mono font-semibold">{formatMoney(session.totalAmount)}</span></div>)}
          {!detail.recentSessions.length && !detail.recentVisits?.length && <p className="p-3 text-sm text-slate-500">Chưa có lượt rửa được liên kết.</p>}
        </div>
      </section>
      </>}
      {activeTab === "orders" && <section className="space-y-2 rounded-lg border p-4">
        <div><h3 className="text-sm font-semibold text-slate-800">Đơn rửa của phương tiện</h3><p className="mt-1 text-xs text-slate-500">Dữ liệu từ đơn đã liên kết với lượt rửa và biển số hiện tại/lịch sử.</p></div>
        <div className="divide-y rounded-lg border">{(detail.recentVisits ?? []).filter((visit) => visit.orderPublicId).map((visit) => <div key={visit.id} className="flex flex-wrap justify-between gap-3 p-3 text-sm"><div><p className="font-medium">{visit.orderPublicId} · {visit.branchName}</p><p className="text-xs text-slate-500">{formatDateTime(visit.arrivedAt)} · {visit.paymentStatus} · {visit.paymentMethod}</p><p className="mt-1 text-xs">{(visit.services ?? []).map((service) => service.name).join(", ") || visit.washMode}</p></div><span className="font-mono font-semibold">{formatMoney(visit.totalAmount)}</span></div>)}
          {!(detail.recentVisits ?? []).some((visit) => visit.orderPublicId) && <p className="p-3 text-sm text-slate-500">Chưa có đơn rửa được liên kết.</p>}</div>
      </section>}
      {activeTab === "sites" && <section className="space-y-2 rounded-lg border p-4">
        <h3 className="text-sm font-semibold text-slate-800">Các trạm đã phục vụ</h3>
        <div className="divide-y rounded-lg border">{(detail.sitesVisited ?? []).map((site) => <div key={site.branchId} className="flex flex-wrap justify-between gap-2 p-3 text-sm"><div><p className="font-medium">{site.siteName}</p><p className="text-xs text-slate-500">{site.partnerName || "Chưa gán đối tác"} · {site.provinceName || "Chưa có tỉnh/thành"}</p></div><div className="text-right"><p>{site.totalVisits} lượt</p><p className="text-xs text-slate-500">{site.lastVisit ? formatDateTime(site.lastVisit) : "—"}</p></div></div>)}
          {!detail.sitesVisited?.length && <p className="p-3 text-sm text-slate-500">Chưa có dữ liệu trạm đã ghé.</p>}</div>
      </section>}
      {activeTab === "packages" && <section className="space-y-2 rounded-lg border p-4">
        <div><h3 className="text-sm font-semibold text-slate-800">Gói áp dụng cho xe hoặc chủ xe</h3><p className="mt-1 text-xs text-slate-500">Gồm gói gắn trực tiếp với xe và gói dùng chung của khách hàng liên kết.</p></div>
        <div className="divide-y rounded-lg border">{(detail.packageBalances ?? []).map((item) => <div key={item.id} className="flex flex-wrap justify-between gap-2 p-3 text-sm"><div><p className="font-medium">{item.packageName}</p><p className="text-xs text-slate-500">{item.packageCode} · {item.status} · dùng tại {item.branchIds.length ? `${item.branchIds.length} trạm` : "mọi trạm đủ điều kiện"}</p></div><span className="font-semibold">{item.remainingUses}/{item.totalUses} lượt còn lại</span></div>)}
          {!detail.packageBalances?.length && <p className="p-3 text-sm text-slate-500">Chưa có gói dịch vụ liên kết.</p>}</div>
      </section>}
      {activeTab === "transactions" && <section className="space-y-2 rounded-lg border p-4">
        <h3 className="text-sm font-semibold text-slate-800">Thanh toán đơn rửa</h3>
        <div className="divide-y rounded-lg border">{(detail.recentVisits ?? []).filter((visit) => visit.orderPublicId).map((visit) => <div key={visit.id} className="flex flex-wrap justify-between gap-2 p-3 text-sm"><div><p className="font-medium">{visit.orderPublicId} · {visit.branchName}</p><p className="text-xs text-slate-500">{formatDateTime(visit.arrivedAt)} · {visit.paymentMethod} · {visit.paymentStatus}</p></div><span className="font-mono font-semibold">{formatMoney(visit.totalAmount)}</span></div>)}
          {!(detail.recentVisits ?? []).some((visit) => visit.orderPublicId) && <p className="p-3 text-sm text-slate-500">Chưa có giao dịch đơn rửa.</p>}</div>
      </section>}
      {activeTab === "anpr" && <section className="space-y-2 rounded-lg border p-4">
        <div><h3 className="text-sm font-semibold text-slate-800">Lịch sử nhận diện biển số</h3><p className="mt-1 text-xs text-slate-500">Chỉ hiển thị sự kiện ANPR đã được ghi nhận trong hệ thống.</p></div>
        <div className="divide-y rounded-lg border">{(detail.anprHistory ?? []).map((event) => <div key={event.eventId} className="flex flex-wrap justify-between gap-2 p-3 text-sm"><div><p className="font-mono font-semibold">{event.plateNumber} · {event.locationName || "Không rõ trạm"}</p><p className="text-xs text-slate-500">{event.source} · {event.processingStatus}{event.reviewDecision ? ` · ${event.reviewDecision}` : ""}{event.acceptedPlate ? ` · xác nhận ${event.acceptedPlate}` : ""}</p></div><span className="text-xs text-slate-500">{formatDateTime(event.capturedAt)}{event.confidence != null ? ` · ${event.confidence}%` : ""}</span></div>)}
          {!detail.anprHistory?.length && <p className="p-3 text-sm text-slate-500">Chưa có sự kiện ANPR cho biển số này.</p>}</div>
      </section>}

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
