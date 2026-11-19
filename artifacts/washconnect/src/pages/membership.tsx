import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getListMembershipsQueryKey,
  useListMemberships,
  useUpdateMembershipCard,
  type MembershipListItem,
} from "@workspace/api-client-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Check, Search, X } from "lucide-react";
import { MetricCard, ModuleHeader } from "./modules/shared";
import { formatDateTime, getApiError } from "./modules/shared-utils";

type VehicleType = MembershipListItem["coveredVehicleTypes"][number];
type WashMode = MembershipListItem["coveredModes"][number];
const vehicleOptions: { value: VehicleType; label: string }[] = [
  { value: "motorcycle", label: "Xe máy" },
  { value: "car", label: "Ô tô" },
  { value: "commercial", label: "Xe thương mại" },
];
const modeOptions: { value: WashMode; label: string }[] = [
  { value: "manual", label: "Thủ công" },
  { value: "self", label: "Tự phục vụ" },
  { value: "automatic", label: "Tự động" },
];

function tierClass(tier: string) {
  return {
    bronze: "bg-orange-50 text-orange-800 border-orange-200",
    silver: "bg-slate-100 text-slate-600 border-slate-300",
    gold: "bg-amber-100 text-amber-800 border-amber-300",
    platinum: "bg-slate-800 text-white border-slate-700",
  }[tier] ?? "bg-slate-100 text-slate-700";
}

export default function Membership() {
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [coveredVehicleTypes, setCoveredVehicleTypes] = useState<VehicleType[]>([]);
  const [coveredModes, setCoveredModes] = useState<WashMode[]>([]);
  const [saveError, setSaveError] = useState("");
  const membershipsQuery = useListMemberships({
    query: { queryKey: getListMembershipsQueryKey(), refetchInterval: 30000 },
  });
  const updateMembership = useUpdateMembershipCard();
  const saving = updateMembership.isPending;
  const memberships = membershipsQuery.data ?? [];
  const filtered = useMemo(() => {
    const search = searchQuery.trim().toLowerCase();
    if (!search) return memberships;
    return memberships.filter((membership: MembershipListItem) =>
      membership.customerName.toLowerCase().includes(search)
      || membership.phone.includes(search)
      || String(membership.userId).includes(search)
      || membership.tier.includes(search),
    );
  }, [memberships, searchQuery]);
  const activeCount = memberships.filter((membership) => membership.status === "active").length;
  const expiredCount = memberships.length - activeCount;
  const beginEdit = (membership: MembershipListItem) => {
    setEditingId(membership.id);
    setCoveredVehicleTypes(membership.coveredVehicleTypes);
    setCoveredModes(membership.coveredModes);
    setSaveError("");
  };
  const saveCoverage = async (id: number) => {
    if (!coveredVehicleTypes.length || !coveredModes.length) {
      setSaveError("Chọn ít nhất một loại xe và một hình thức rửa.");
      return;
    }
    try {
      await updateMembership.mutateAsync({
        id,
        data: { coveredVehicleTypes, coveredModes },
      });
      await queryClient.invalidateQueries({ queryKey: getListMembershipsQueryKey() });
      setEditingId(null);
      setSaveError("");
    } catch (error) {
      setSaveError(getApiError(error));
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <ModuleHeader
        eyebrow="Khách hàng · Thành viên"
        title="Hội viên"
        description="Danh sách hạng, điểm và thời hạn dựa trên các hồ sơ thành viên đã lưu."
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <MetricCard label="Hồ sơ thành viên" value={memberships.length} note="Từ dữ liệu máy chủ" />
        <MetricCard label="Còn hiệu lực" value={activeCount} note="Không hết hạn hoặc còn thời hạn" color="green" />
        <MetricCard label="Đã hết hạn" value={expiredCount} note="Theo ngày hết hạn đã lưu" color="amber" />
      </div>

      <Card className="overflow-hidden rounded-xl border-slate-200">
        <div className="border-b bg-white p-4">
          <div className="relative w-full max-w-xl">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Tìm theo tên, điện thoại, mã hội viên hoặc hạng..."
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              className="pl-9"
              aria-label="Tìm hội viên"
            />
          </div>
        </div>
        {membershipsQuery.isError ? (
          <div role="alert" className="p-6 text-sm text-rose-700">{getApiError(membershipsQuery.error)}</div>
        ) : membershipsQuery.isLoading ? (
          <div className="p-8 text-center text-sm text-slate-500">Đang tải danh sách hội viên…</div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Mã hội viên</TableHead>
                  <TableHead>Khách hàng</TableHead>
                  <TableHead>Hạng</TableHead>
                  <TableHead className="text-right">Điểm</TableHead>
                  <TableHead className="text-right">Tổng lượt rửa</TableHead>
                  <TableHead>Hết hạn</TableHead>
                  <TableHead>Phạm vi gói</TableHead>
                  <TableHead>Trạng thái</TableHead>
                  <TableHead>Tham gia từ</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((membership) => (
                  <TableRow key={membership.id}>
                    <TableCell className="font-mono text-xs font-semibold">HV-{String(membership.userId).padStart(6, "0")}</TableCell>
                    <TableCell>
                      <p className="font-semibold">{membership.customerName}</p>
                      <p className="text-xs text-slate-500">{membership.phone}</p>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={`capitalize ${tierClass(membership.tier)}`}>{membership.tier}</Badge>
                    </TableCell>
                    <TableCell className="text-right">{membership.points.toLocaleString("vi-VN")}</TableCell>
                    <TableCell className="text-right">{membership.totalWashes.toLocaleString("vi-VN")}</TableCell>
                    <TableCell className="text-slate-500">
                      {membership.expiryDate ? new Date(membership.expiryDate).toLocaleDateString("vi-VN") : "Không giới hạn"}
                    </TableCell>
                    <TableCell className="min-w-64">
                      {editingId === membership.id ? (
                        <div className="space-y-2">
                          <div className="flex flex-wrap gap-x-3 gap-y-1">
                            {vehicleOptions.map(({ value, label }) => (
                              <label key={value} className="inline-flex items-center gap-1 text-xs">
                                <input
                                  type="checkbox"
                                  checked={coveredVehicleTypes.includes(value)}
                                  onChange={(event) => setCoveredVehicleTypes((current) =>
                                    event.target.checked
                                      ? [...current, value]
                                      : current.filter((item) => item !== value),
                                  )}
                                />
                                {label}
                              </label>
                            ))}
                          </div>
                          <div className="flex flex-wrap gap-x-3 gap-y-1">
                            {modeOptions.map(({ value, label }) => (
                              <label key={value} className="inline-flex items-center gap-1 text-xs">
                                <input
                                  type="checkbox"
                                  checked={coveredModes.includes(value)}
                                  onChange={(event) => setCoveredModes((current) =>
                                    event.target.checked
                                      ? [...current, value]
                                      : current.filter((item) => item !== value),
                                  )}
                                />
                                {label}
                              </label>
                            ))}
                          </div>
                          <div className="flex items-center gap-2">
                            <Button size="sm" className="h-7" disabled={saving} onClick={() => void saveCoverage(membership.id)}>
                              <Check className="mr-1 h-3 w-3" /> Lưu
                            </Button>
                            <Button size="sm" variant="ghost" className="h-7" disabled={saving} onClick={() => setEditingId(null)}>
                              <X className="mr-1 h-3 w-3" /> Hủy
                            </Button>
                          </div>
                          {saveError && <p role="alert" className="text-xs text-rose-700">{saveError}</p>}
                        </div>
                      ) : (
                        <div>
                          <p className="text-xs text-slate-700">
                            {vehicleOptions.filter(({ value }) => membership.coveredVehicleTypes.includes(value)).map(({ label }) => label).join(", ")}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {modeOptions.filter(({ value }) => membership.coveredModes.includes(value)).map(({ label }) => label).join(", ")}
                          </p>
                          <Button
                            size="sm"
                            variant="link"
                            className="h-6 px-0 text-xs"
                            onClick={() => beginEdit(membership)}
                          >
                            Cấu hình phạm vi
                          </Button>
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={membership.status === "active"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : "border-amber-200 bg-amber-50 text-amber-800"}>
                        {membership.status === "active" ? "Còn hiệu lực" : "Đã hết hạn"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-slate-500">{formatDateTime(membership.createdAt)}</TableCell>
                  </TableRow>
                ))}
                {!filtered.length && (
                  <TableRow>
                    <TableCell colSpan={9} className="h-28 text-center text-slate-500">
                      {memberships.length ? "Không tìm thấy hội viên phù hợp." : "Chưa có hồ sơ thành viên được lưu."}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>
    </div>
  );
}
