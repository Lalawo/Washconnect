import { useState } from "react";
import {
  getGetCustomerQueryKey,
  getListCustomersQueryKey,
  useGetCustomer,
  useListCustomers,
  type CustomerListItem,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Download, Eye, Search } from "lucide-react";
import { ModuleHeader, MetricCard } from "./modules/shared";
import { csvDownload, formatDateTime, formatMoney, getApiError } from "./modules/shared-utils";

const tiers = ["bronze", "silver", "gold", "platinum"] as const;

function tierClass(tier: string) {
  return {
    bronze: "bg-orange-50 text-orange-800 border-orange-200",
    silver: "bg-slate-100 text-slate-600 border-slate-300",
    gold: "bg-amber-100 text-amber-800 border-amber-300",
    platinum: "bg-slate-800 text-white border-slate-700",
  }[tier] ?? "bg-slate-100 text-slate-700";
}

export default function Customers() {
  const [searchQuery, setSearchQuery] = useState("");
  const [tierFilter, setTierFilter] = useState("all");
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);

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

  function exportCustomers() {
    const rows: (string | number)[][] = [
      ["Khách hàng", "Điện thoại", "Email", "Hạng", "Điểm", "Số xe", "Số phiên", "Ví (VND)", "Ngày đăng ký"],
      ...customers.map((customer: CustomerListItem) => [
        customer.name,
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

  const detail = detailQuery.data;
  const sessionStatusLabel: Record<string, string> = {
    active: "Đang rửa",
    completed: "Hoàn tất",
    cancelled: "Đã hủy",
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <ModuleHeader
        eyebrow="Khách hàng · Danh bạ"
        title="Quản lý khách hàng"
        description="Hồ sơ, hạng thành viên, số dư ví và lịch sử phiên được tải từ máy chủ."
        actions={
          <Button variant="outline" onClick={exportCustomers} disabled={!customers.length}>
            <Download className="mr-2 h-4 w-4" />Xuất CSV
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <MetricCard label="Khách hàng" value={customers.length} note="Theo bộ lọc hiện tại" />
        <MetricCard
          label="Tổng lượt ghé"
          value={customers.reduce((sum, customer) => sum + customer.totalVisits, 0)}
          note="Các phiên hoàn tất"
          color="green"
        />
        <MetricCard
          label="Tổng điểm hiện có"
          value={customers.reduce((sum, customer) => sum + customer.points, 0).toLocaleString("vi-VN")}
          note="Trong danh sách đang xem"
          color="amber"
        />
      </div>

      <Card className="overflow-hidden rounded-xl border-slate-200">
        <div className="flex flex-col gap-3 border-b bg-white p-4 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Tìm theo tên hoặc số điện thoại..."
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              className="pl-9"
              aria-label="Tìm khách hàng"
            />
          </div>
          <select
            value={tierFilter}
            onChange={(event) => setTierFilter(event.target.value)}
            className="h-10 rounded-md border border-input bg-background px-3 text-sm"
            aria-label="Lọc theo hạng thành viên"
          >
            <option value="all">Tất cả hạng thành viên</option>
            {tiers.map((tier) => <option key={tier} value={tier}>{tier}</option>)}
          </select>
        </div>
        {customersQuery.isError ? (
          <div role="alert" className="p-6 text-sm text-rose-700">{getApiError(customersQuery.error)}</div>
        ) : customersQuery.isLoading ? (
          <div className="p-8 text-center text-sm text-slate-500">Đang tải danh sách khách hàng…</div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Khách hàng</TableHead>
                  <TableHead>Điện thoại</TableHead>
                  <TableHead>Hạng</TableHead>
                  <TableHead className="text-right">Phiên</TableHead>
                  <TableHead className="text-right">Điểm</TableHead>
                  <TableHead className="text-right">Số dư ví</TableHead>
                  <TableHead>Ngày đăng ký</TableHead>
                  <TableHead className="w-12" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {customers.map((customer) => (
                  <TableRow
                    key={customer.id}
                    className="cursor-pointer hover:bg-slate-50"
                    onClick={() => setSelectedCustomerId(customer.id)}
                  >
                    <TableCell className="font-semibold">{customer.name}</TableCell>
                    <TableCell>{customer.phone}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={`capitalize ${tierClass(customer.membershipTier)}`}>
                        {customer.membershipTier}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">{customer.totalVisits}</TableCell>
                    <TableCell className="text-right">{customer.points.toLocaleString("vi-VN")}</TableCell>
                    <TableCell className="text-right font-medium">{formatMoney(customer.walletBalance)}</TableCell>
                    <TableCell className="text-slate-500">{new Date(customer.createdAt).toLocaleDateString("vi-VN")}</TableCell>
                    <TableCell>
                      <Button variant="ghost" size="icon" aria-label={`Xem ${customer.name}`}>
                        <Eye className="h-4 w-4 text-slate-500" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
                {!customers.length && (
                  <TableRow>
                    <TableCell colSpan={8} className="h-28 text-center text-slate-500">
                      Không có khách hàng phù hợp với bộ lọc.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>

      <Dialog open={selectedCustomerId !== null} onOpenChange={(open) => { if (!open) setSelectedCustomerId(null); }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Hồ sơ khách hàng</DialogTitle>
            <DialogDescription>Chi tiết và hoạt động gần đây từ dữ liệu máy chủ.</DialogDescription>
          </DialogHeader>
          {detailQuery.isLoading ? (
            <p className="py-8 text-center text-sm text-slate-500">Đang tải hồ sơ…</p>
          ) : detailQuery.isError ? (
            <p role="alert" className="py-4 text-sm text-rose-700">{getApiError(detailQuery.error)}</p>
          ) : detail ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-xl font-bold text-slate-900">{detail.name}</h3>
                  <p className="text-sm text-slate-500">{detail.phone}{detail.email ? ` · ${detail.email}` : ""}</p>
                </div>
                <Badge variant="outline" className={`capitalize ${tierClass(detail.membershipTier)}`}>
                  {detail.membershipTier}
                </Badge>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <MetricCard label="Số dư ví" value={formatMoney(detail.walletBalance)} note="VND" />
                <MetricCard label="Điểm tích lũy" value={detail.points.toLocaleString("vi-VN")} note="Điểm" color="amber" />
                <MetricCard label="Tổng chi tiêu" value={formatMoney(detail.totalSpend)} note="Phiên hoàn tất" color="green" />
              </div>
              <section>
                <h4 className="mb-2 text-sm font-semibold text-slate-800">Xe đã đăng ký ({detail.vehicles.length})</h4>
                <div className="divide-y rounded-lg border">
                  {detail.vehicles.map((vehicle) => (
                    <div key={vehicle.id} className="flex flex-wrap justify-between gap-2 p-3 text-sm">
                      <span className="font-mono font-semibold">{vehicle.plateNumber}</span>
                      <span className="text-slate-500">{[vehicle.brand, vehicle.vehicleType].filter(Boolean).join(" · ") || "Chưa có thông tin"}</span>
                    </div>
                  ))}
                  {!detail.vehicles.length && <p className="p-3 text-sm text-slate-500">Chưa có xe đăng ký.</p>}
                </div>
              </section>
              <section>
                <h4 className="mb-2 text-sm font-semibold text-slate-800">Phiên gần đây</h4>
                <div className="divide-y rounded-lg border">
                  {detail.recentSessions.map((session) => (
                    <div key={session.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                      <div>
                        <p className="font-medium">{session.plateNumber || "Không có biển số"} · {session.boxCode}</p>
                        <p className="text-xs text-slate-500">{formatDateTime(session.startTime)} · {sessionStatusLabel[session.status] ?? session.status}</p>
                      </div>
                      <span className="font-mono font-semibold">{formatMoney(session.totalAmount)}</span>
                    </div>
                  ))}
                  {!detail.recentSessions.length && <p className="p-3 text-sm text-slate-500">Chưa có phiên rửa.</p>}
                </div>
              </section>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
