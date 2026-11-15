import {
  getGetBranchPerformanceQueryKey,
  getGetRevenueSummaryQueryKey,
  useGetBranchPerformance,
  useGetRevenueSummary,
  type BranchPerformance,
  type RevenueEntry,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Download } from "lucide-react";
import { MetricCard, ModuleHeader } from "./modules/shared";
import { csvDownload, formatMoney, getApiError } from "./modules/shared-utils";

function shortDate(value: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
}

function sumRevenue(entries: RevenueEntry[]) {
  return entries.reduce((sum, entry) => sum + entry.revenue, 0);
}

export default function Reports() {
  const revenueQuery = useGetRevenueSummary({
    query: { queryKey: getGetRevenueSummaryQueryKey(), refetchInterval: 60000 },
  });
  const branchQuery = useGetBranchPerformance({
    query: { queryKey: getGetBranchPerformanceQueryKey(), refetchInterval: 60000 },
  });
  const revenueByDay = revenueQuery.data ?? [];
  const branches = branchQuery.data ?? [];
  const recentWeekRevenue = sumRevenue(revenueByDay.slice(-7));
  const previousWeekRevenue = sumRevenue(revenueByDay.slice(0, 7));
  const revenueChange = previousWeekRevenue > 0
    ? ((recentWeekRevenue - previousWeekRevenue) / previousWeekRevenue) * 100
    : null;
  const totalRevenue = sumRevenue(revenueByDay);
  const totalSessions = revenueByDay.reduce((sum, entry) => sum + entry.sessions, 0);
  const averageTicket = totalSessions > 0 ? totalRevenue / totalSessions : 0;
  const topBranches = [...branches].sort((a, b) => b.revenue - a.revenue).slice(0, 10);
  const hasDailyRevenue = revenueByDay.some((entry) => entry.revenue > 0);
  const hasBranchRevenue = topBranches.some((branch) => branch.revenue > 0);
  const isLoading = revenueQuery.isLoading || branchQuery.isLoading;
  const error = revenueQuery.error ?? branchQuery.error;

  function exportReport() {
    const rows: (string | number)[][] = [
      ["Doanh thu theo ngày · 14 ngày gần nhất"],
      ["Ngày", "Doanh thu (VND)", "Phiên hoàn tất"],
      ...revenueByDay.map((entry) => [entry.date, entry.revenue, entry.sessions]),
      [],
      ["Hiệu suất theo cơ sở · 14 ngày gần nhất"],
      ["Cơ sở", "Doanh thu (VND)", "Phiên hoàn tất", "Thiết bị trực tuyến (%)"],
      ...topBranches.map((branch: BranchPerformance) => [
        branch.branchName,
        branch.revenue,
        branch.sessions,
        branch.deviceUptime ?? 0,
      ]),
    ];
    csvDownload("washconnect-bao-cao.csv", rows);
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <ModuleHeader
        eyebrow="Báo cáo · Phân tích"
        title="Báo cáo hoạt động"
        description="Doanh thu và số phiên hoàn tất trong 14 ngày gần nhất, tổng hợp từ dữ liệu máy chủ."
        actions={
          <Button variant="outline" onClick={exportReport} disabled={!revenueByDay.length && !branches.length}>
            <Download className="mr-2 h-4 w-4" />Xuất CSV
          </Button>
        }
      />
      {error && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {getApiError(error)}
        </div>
      )}
      {isLoading ? (
        <Card><CardContent className="p-8 text-center text-sm text-slate-500">Đang tổng hợp báo cáo…</CardContent></Card>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard label="Doanh thu 14 ngày" value={formatMoney(totalRevenue)} note="Phiên đã hoàn tất" color="green" />
            <MetricCard label="Phiên hoàn tất" value={totalSessions} note="Trong 14 ngày gần nhất" />
            <MetricCard label="Giá trị trung bình" value={formatMoney(averageTicket)} note="Mỗi phiên hoàn tất" color="amber" />
            <MetricCard
              label="So với 7 ngày trước"
              value={revenueChange === null ? "—" : `${revenueChange >= 0 ? "+" : ""}${revenueChange.toFixed(1)}%`}
              note={revenueChange === null ? "Chưa đủ dữ liệu kỳ trước" : "Doanh thu 7 ngày gần đây"}
              color={revenueChange !== null && revenueChange < 0 ? "rose" : "blue"}
            />
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <Card className="rounded-xl border-slate-200">
              <CardHeader>
                <CardTitle>Doanh thu theo ngày</CardTitle>
                <CardDescription>Chỉ tính các phiên đã hoàn tất; ngày không có phiên hiển thị bằng 0.</CardDescription>
              </CardHeader>
              <CardContent className="h-[340px]">
                {revenueByDay.length && hasDailyRevenue ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={revenueByDay} margin={{ top: 10, right: 12, left: 6, bottom: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fontSize: 11 }} />
                      <YAxis tickFormatter={(value) => new Intl.NumberFormat("vi-VN", { notation: "compact" }).format(Number(value))} tick={{ fontSize: 11 }} width={54} />
                      <Tooltip labelFormatter={(label) => new Date(`${label}T00:00:00`).toLocaleDateString("vi-VN")} formatter={(value) => [formatMoney(Number(value)), "Doanh thu"]} />
                      <Bar dataKey="revenue" name="Doanh thu" fill="#0f766e" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-sm text-slate-500">
                    <p>Chưa có phiên hoàn tất trong 14 ngày gần nhất.</p>
                    <p className="text-xs">Doanh thu sẽ xuất hiện ở đây khi có phiên được ghi nhận hoàn tất.</p>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="rounded-xl border-slate-200">
              <CardHeader>
                <CardTitle>Hiệu suất theo cơ sở</CardTitle>
                <CardDescription>Doanh thu và phiên hoàn tất theo buồng rửa trong cùng kỳ.</CardDescription>
              </CardHeader>
              <CardContent className="h-[340px]">
                {topBranches.length && hasBranchRevenue ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={topBranches} layout="vertical" margin={{ top: 8, right: 20, left: 12, bottom: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                      <XAxis type="number" tickFormatter={(value) => new Intl.NumberFormat("vi-VN", { notation: "compact" }).format(Number(value))} tick={{ fontSize: 11 }} />
                      <YAxis dataKey="branchName" type="category" width={120} tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(value) => [formatMoney(Number(value)), "Doanh thu"]} />
                      <Bar dataKey="revenue" name="Doanh thu" fill="#2563eb" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-center justify-center text-center text-sm text-slate-500">
                    Chưa ghi nhận doanh thu theo cơ sở trong kỳ này.
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <Card className="overflow-hidden rounded-xl border-slate-200">
            <CardHeader>
              <CardTitle>Chi tiết cơ sở</CardTitle>
              <CardDescription>Tình trạng thiết bị được tính từ trạng thái kết nối hiện tại.</CardDescription>
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Cơ sở</th>
                    <th className="px-4 py-3 text-right font-semibold">Phiên hoàn tất</th>
                    <th className="px-4 py-3 text-right font-semibold">Doanh thu</th>
                    <th className="px-4 py-3 text-right font-semibold">Thiết bị trực tuyến</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {topBranches.map((branch) => (
                    <tr key={branch.branchId}>
                      <td className="px-4 py-3 font-medium">{branch.branchName}</td>
                      <td className="px-4 py-3 text-right">{branch.sessions}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold">{formatMoney(branch.revenue)}</td>
                      <td className="px-4 py-3 text-right">{branch.deviceUptime ?? 0}%</td>
                    </tr>
                  ))}
                  {!topBranches.length && (
                    <tr><td colSpan={4} className="px-4 py-8 text-center text-slate-500">Chưa có cơ sở để tổng hợp.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
