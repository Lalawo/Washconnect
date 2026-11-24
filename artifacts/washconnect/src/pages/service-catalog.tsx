import { useEffect, useMemo, useState } from "react";
import { useSearch } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  getListOperationServicesQueryKey,
  useCreateOperationService,
  useListBranches,
  useListOperationServices,
  useUpdateOperationService,
  type OperationService,
  type OperationServiceInput,
} from "@workspace/api-client-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import StandardServiceCatalogPanel from "@/pages/portal/StandardServiceCatalogPanel";
import { ServicePricingPanel } from "@/pages/portal/ServicePricingPanel";
import {
  Check,
  ChevronDown,
  CircleDollarSign,
  Edit3,
  Layers3,
  Plus,
  Search,
  ToggleLeft,
  ToggleRight,
  X,
} from "lucide-react";

type VehicleType = OperationServiceInput["vehicleTypes"][number];
type WashMode = OperationServiceInput["modes"][number];
type ServiceForm = Omit<OperationServiceInput, "price" | "sortOrder"> & {
  price: string;
  sortOrder: string;
};

const vehicleLabels: Record<VehicleType, string> = {
  motorcycle: "Xe máy",
  car: "Ô tô",
  commercial: "Xe thương mại",
};
const modeLabels: Record<WashMode, string> = {
  manual: "Thủ công",
  self: "Tự phục vụ",
  automatic: "Tự động",
};

const emptyForm = (branchId: number | null): ServiceForm => ({
  branchId,
  code: "",
  name: "",
  description: "",
  price: "0",
  vehicleTypes: ["car"],
  modes: ["manual"],
  isActive: true,
  sortOrder: "0",
});

const formatMoney = (value: number) => new Intl.NumberFormat("vi-VN").format(value) + " ₫";
const apiError = (error: unknown) =>
  error instanceof Error ? error.message.replace(/^HTTP \d+ [^:]+:\s*/, "") : "Không thể lưu dữ liệu.";

export default function ServiceCatalogPage() {
  const searchParams = new URLSearchParams(useSearch().replace(/^\?/, ""));
  const requestedScope = searchParams.get("scope");
  const queryClient = useQueryClient();
  const branchesQuery = useListBranches();
  const branches = branchesQuery.data ?? [];
  const [branchId, setBranchId] = useState<number | null>(null);
  const activeBranchId = branchId ?? branches[0]?.id ?? 1;
  const servicesQuery = useListOperationServices(
    { branchId: activeBranchId },
    { query: { queryKey: getListOperationServicesQueryKey({ branchId: activeBranchId }), enabled: activeBranchId > 0 } },
  );
  const createMutation = useCreateOperationService();
  const updateMutation = useUpdateOperationService();
  const busy = createMutation.isPending || updateMutation.isPending;
  const [search, setSearch] = useState("");
  const [scopeFilter, setScopeFilter] = useState<"all" | "global" | "branch">(requestedScope === "global" || requestedScope === "branch" ? requestedScope : "all");
  const [activeFilter, setActiveFilter] = useState<"all" | "active" | "inactive">("all");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<OperationService | null>(null);
  const [form, setForm] = useState<ServiceForm>(emptyForm(null));
  const [message, setMessage] = useState("");
  const services = servicesQuery.data ?? [];

  useEffect(() => {
    if (branchId === null && branches.length) setBranchId(branches[0].id);
  }, [branchId, branches]);

  useEffect(() => {
    if (requestedScope === "global" || requestedScope === "branch") setScopeFilter(requestedScope);
  }, [requestedScope]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return services.filter((service) => {
      const matchesSearch = !needle || `${service.name} ${service.code} ${service.description}`.toLowerCase().includes(needle);
      const matchesScope =
        scopeFilter === "all" ||
        (scopeFilter === "global" && service.branchId === null) ||
        (scopeFilter === "branch" && service.branchId === activeBranchId);
      const matchesStatus =
        activeFilter === "all" ||
        (activeFilter === "active" && service.isActive) ||
        (activeFilter === "inactive" && !service.isActive);
      return matchesSearch && matchesScope && matchesStatus;
    });
  }, [activeFilter, activeBranchId, scopeFilter, search, services]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm(activeBranchId));
    setEditorOpen(true);
    setMessage("");
  };

  const openEdit = (service: OperationService) => {
    setEditing(service);
    setForm({
      branchId: service.branchId,
      code: service.code,
      name: service.name,
      description: service.description,
      price: String(service.price),
      vehicleTypes: service.vehicleTypes,
      modes: service.modes,
      isActive: service.isActive,
      sortOrder: String(service.sortOrder),
    });
    setEditorOpen(true);
    setMessage("");
  };

  const refreshCatalog = async () => {
    await queryClient.invalidateQueries({ queryKey: getListOperationServicesQueryKey() });
  };

  const saveService = async () => {
    if (!form.code.trim() || !form.name.trim() || Number(form.price) < 0 || !form.vehicleTypes.length || !form.modes.length) {
      setMessage("Nhập mã, tên, giá hợp lệ và chọn ít nhất một loại xe, chế độ rửa.");
      return;
    }
    const payload: OperationServiceInput = {
      branchId: form.branchId,
      code: form.code.trim().toLowerCase(),
      name: form.name.trim(),
      description: form.description.trim(),
      price: Number(form.price),
      vehicleTypes: form.vehicleTypes,
      modes: form.modes,
      isActive: form.isActive,
      sortOrder: Math.max(0, Number(form.sortOrder) || 0),
    };
    try {
      if (editing) await updateMutation.mutateAsync({ id: editing.id, data: payload });
      else await createMutation.mutateAsync({ data: payload });
      await refreshCatalog();
      setEditorOpen(false);
      setMessage("");
    } catch (error) {
      setMessage(apiError(error));
    }
  };

  const toggleActive = async (service: OperationService) => {
    try {
      await updateMutation.mutateAsync({ id: service.id, data: { isActive: !service.isActive } });
      await refreshCatalog();
      setMessage("");
    } catch (error) {
      setMessage(apiError(error));
    }
  };

  const toggleValue = <T extends string>(key: "vehicleTypes" | "modes", value: T) => {
    setForm((current) => {
      const values = current[key] as T[];
      return {
        ...current,
        [key]: values.includes(value) ? values.filter((item) => item !== value) : [...values, value],
      };
    });
  };

  const activeCount = services.filter((service) => service.isActive).length;
  const branchOverrides = services.filter((service) => service.branchId === activeBranchId).length;
  const inheritedCount = services.filter((service) => service.branchId === null).length;

  return (
    <div className="wc-module space-y-5 pb-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.14em] text-blue-700">Cài đặt · Danh mục vận hành</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">Dịch vụ & giá</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">Quản lý dịch vụ theo loại xe, hình thức rửa và phạm vi áp dụng.</p>
        </div>
        <Button onClick={openCreate} className="gap-2 bg-blue-700 text-white hover:bg-blue-800" data-testid="button-create-service">
          <Plus className="h-4 w-4" /> Thêm dịch vụ
        </Button>
      </div>

      <StandardServiceCatalogPanel />
      <ServicePricingPanel standalone />

      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">Cơ sở đang quản lý</label>
          <div className="relative">
            <select
              value={activeBranchId}
              onChange={(event) => setBranchId(Number(event.target.value))}
              className="h-9 min-w-[240px] appearance-none rounded-md border border-slate-200 bg-white pl-3 pr-8 text-sm font-medium text-slate-800"
              data-testid="select-service-branch"
            >
              {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 top-2.5 h-4 w-4 text-slate-400" />
          </div>
        </div>
        <p className="max-w-xl text-xs leading-relaxed text-slate-500">Danh mục dùng chung được kế thừa tại mọi cơ sở. Mỗi cơ sở có thể thêm dịch vụ riêng hoặc tạo mã dịch vụ cùng tên để áp dụng giá riêng.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Metric icon={<Layers3 className="h-4 w-4" />} label="Dịch vụ trong danh mục" value={services.length} note="Dùng chung và riêng cơ sở" />
        <Metric icon={<ToggleRight className="h-4 w-4" />} label="Đang kinh doanh" value={activeCount} note="Có thể chọn khi tạo đơn" />
        <Metric icon={<CircleDollarSign className="h-4 w-4" />} label="Giá riêng cơ sở" value={branchOverrides} note={`${inheritedCount} dịch vụ dùng chung`} />
      </div>

      <Card className="overflow-hidden rounded-xl border-slate-200 shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm tên, mã hoặc mô tả dịch vụ..." className="h-9 pl-9" data-testid="input-service-search" />
          </div>
          <select value={scopeFilter} onChange={(event) => setScopeFilter(event.target.value as typeof scopeFilter)} className="h-9 rounded-md border border-slate-200 bg-white px-3 text-sm" data-testid="select-service-scope">
            <option value="all">Tất cả phạm vi</option><option value="global">Dùng chung</option><option value="branch">Riêng cơ sở này</option>
          </select>
          <select value={activeFilter} onChange={(event) => setActiveFilter(event.target.value as typeof activeFilter)} className="h-9 rounded-md border border-slate-200 bg-white px-3 text-sm" data-testid="select-service-status">
            <option value="all">Tất cả trạng thái</option><option value="active">Đang hoạt động</option><option value="inactive">Đã tạm dừng</option>
          </select>
        </div>
        {message && !editorOpen && <p role="status" className="border-b border-rose-100 bg-rose-50 px-4 py-2 text-xs text-rose-800">{message}</p>}
        {servicesQuery.isError ? (
          <div role="alert" className="p-5 text-sm text-rose-700">{apiError(servicesQuery.error)}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                <tr><th className="px-4 py-3">Dịch vụ</th><th className="px-4 py-3">Loại xe</th><th className="px-4 py-3">Hình thức</th><th className="px-4 py-3">Phạm vi</th><th className="px-4 py-3 text-right">Giá</th><th className="px-4 py-3">Trạng thái</th><th className="px-4 py-3 text-right">Thao tác</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {servicesQuery.isLoading ? (
                  <tr><td colSpan={7} className="p-10 text-center text-slate-500">Đang tải danh mục…</td></tr>
                ) : filtered.length ? filtered.map((service) => (
                  <tr key={service.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5">
                      <div className="font-medium text-slate-900">{service.name}</div>
                      <div className="mt-0.5 text-[11px] text-slate-500"><span className="font-mono">{service.code}</span>{service.description && ` · ${service.description}`}</div>
                    </td>
                    <td className="px-4 py-3">{service.vehicleTypes.map((type) => <Badge key={type} variant="secondary" className="mr-1 mb-1 text-[10px]">{vehicleLabels[type]}</Badge>)}</td>
                    <td className="px-4 py-3">{service.modes.map((mode) => <Badge key={mode} variant="outline" className="mr-1 mb-1 text-[10px]">{modeLabels[mode]}</Badge>)}</td>
                    <td className="px-4 py-3 text-xs">{service.branchId === null ? <span className="text-slate-600">Dùng chung</span> : branches.find((branch) => branch.id === service.branchId)?.name ?? `Cơ sở ${service.branchId}`}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold">{formatMoney(service.price)}</td>
                    <td className="px-4 py-3"><Badge className={service.isActive ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-50" : "bg-slate-100 text-slate-600 hover:bg-slate-100"}>{service.isActive ? "Đang bán" : "Tạm dừng"}</Badge></td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-1">
                        <Button size="icon" variant="ghost" onClick={() => openEdit(service)} aria-label={`Sửa ${service.name}`} data-testid={`button-edit-service-${service.id}`}><Edit3 className="h-4 w-4" /></Button>
                        <Button size="icon" variant="ghost" disabled={busy} onClick={() => void toggleActive(service)} aria-label={service.isActive ? `Tạm dừng ${service.name}` : `Kích hoạt ${service.name}`} data-testid={`button-toggle-service-${service.id}`}>{service.isActive ? <ToggleRight className="h-4 w-4 text-emerald-600" /> : <ToggleLeft className="h-4 w-4 text-slate-400" />}</Button>
                      </div>
                    </td>
                  </tr>
                )) : (
                  <tr><td colSpan={7} className="p-10 text-center"><p className="font-medium text-slate-700">Chưa có dịch vụ phù hợp</p><p className="mt-1 text-xs text-slate-500">Thêm dịch vụ dùng chung hoặc riêng cho cơ sở này.</p></td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <p className="text-xs text-slate-500">Dịch vụ đã dùng trong đơn cũ được lưu dưới dạng bản chụp; tạm dừng dịch vụ không làm thay đổi lịch sử.</p>

      {editorOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) setEditorOpen(false); }}>
          <div role="dialog" aria-modal="true" className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6">
            <div className="mb-5 flex items-start justify-between">
              <div><h2 className="text-lg font-semibold text-slate-900">{editing ? "Chỉnh sửa dịch vụ" : "Thêm dịch vụ"}</h2><p className="mt-1 text-xs text-slate-500">Chọn phạm vi, loại xe và chế độ rửa áp dụng.</p></div>
              <button onClick={() => setEditorOpen(false)} aria-label="Đóng" className="rounded p-1.5 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Phạm vi áp dụng">
                <select value={form.branchId === null ? "global" : String(form.branchId)} onChange={(event) => setForm((current) => ({ ...current, branchId: event.target.value === "global" ? null : Number(event.target.value) }))} className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm" data-testid="select-edit-service-scope">
                  <option value="global">Dùng chung toàn hệ thống</option>
                  {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
                </select>
              </Field>
              <Field label="Mã dịch vụ"><Input value={form.code} onChange={(event) => setForm((current) => ({ ...current, code: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") }))} placeholder="rua-nhanh" disabled={Boolean(editing)} data-testid="input-service-code" /></Field>
              <Field label="Tên dịch vụ"><Input value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} placeholder="Rửa nhanh" data-testid="input-service-name" /></Field>
              <Field label="Giá (VND)"><Input type="number" min="0" step="1000" value={form.price} onChange={(event) => setForm((current) => ({ ...current, price: event.target.value }))} data-testid="input-service-price" /></Field>
              <Field label="Thứ tự hiển thị"><Input type="number" min="0" value={form.sortOrder} onChange={(event) => setForm((current) => ({ ...current, sortOrder: event.target.value }))} data-testid="input-service-order" /></Field>
              <Field label="Mô tả"><Input value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} placeholder="Mô tả ngắn" data-testid="input-service-description" /></Field>
              <div className="space-y-2 sm:col-span-2">
                <span className="block text-[11px] font-medium text-slate-500">Loại xe áp dụng</span>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(vehicleLabels).map(([value, label]) => <Choice key={value} checked={form.vehicleTypes.includes(value as VehicleType)} label={label} onClick={() => toggleValue("vehicleTypes", value as VehicleType)} />)}
                </div>
              </div>
              <div className="space-y-2 sm:col-span-2">
                <span className="block text-[11px] font-medium text-slate-500">Hình thức rửa</span>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(modeLabels).map(([value, label]) => <Choice key={value} checked={form.modes.includes(value as WashMode)} label={label} onClick={() => toggleValue("modes", value as WashMode)} />)}
                </div>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700 sm:col-span-2">
                <input type="checkbox" checked={form.isActive} onChange={(event) => setForm((current) => ({ ...current, isActive: event.target.checked }))} className="h-4 w-4 accent-blue-700" data-testid="checkbox-service-active" />
                Cho phép chọn dịch vụ trong đơn mới
              </label>
            </div>
            {message && <p role="alert" className="mt-4 rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-800">{message}</p>}
            <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-4">
              <Button variant="outline" onClick={() => setEditorOpen(false)} data-testid="button-cancel-service">Hủy</Button>
              <Button disabled={busy} onClick={() => void saveService()} className="gap-2 bg-blue-700 text-white hover:bg-blue-800" data-testid="button-save-service"><Check className="h-4 w-4" />{busy ? "Đang lưu…" : "Lưu dịch vụ"}</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Metric({ icon, label, value, note }: { icon: React.ReactNode; label: string; value: number; note: string }) {
  return <Card className="rounded-xl border-slate-200 shadow-sm"><CardContent className="flex items-center justify-between gap-3 p-4"><div><p className="text-xs font-medium text-slate-500">{label}</p><p className="mt-1 text-2xl font-bold text-slate-900">{value}</p><p className="mt-1 text-[10px] text-slate-400">{note}</p></div><div className="rounded-lg bg-blue-50 p-2 text-blue-700">{icon}</div></CardContent></Card>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block min-w-0 space-y-1.5"><span className="block text-[11px] font-medium text-slate-500">{label}</span>{children}</label>;
}

function Choice({ checked, label, onClick }: { checked: boolean; label: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} className={`rounded-full border px-3 py-1.5 text-xs transition ${checked ? "border-blue-300 bg-blue-50 text-blue-800" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}><span className="flex items-center gap-1.5">{checked && <Check className="h-3 w-3" />}{label}</span></button>;
}
