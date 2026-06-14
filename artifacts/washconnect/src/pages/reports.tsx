import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Download, Calendar, BarChart3, TrendingUp } from "lucide-react";
import { mockDashboard, mockStations } from "@/lib/mockData";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";

export default function Reports() {
  
  const stationRevenueData = mockStations.slice(0, 10).map(s => ({
    name: s.name.replace('WashConnect ', ''),
    revenue: s.revenueToday
  })).sort((a,b) => b.revenue - a.revenue);

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Báo cáo & Phân tích</h1>
          <p className="text-muted-foreground mt-1">Dữ liệu doanh thu và hiệu suất hoạt động.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline">
            <Calendar className="h-4 w-4 mr-2" /> 7 Ngày qua
          </Button>
          <Button>
            <Download className="h-4 w-4 mr-2" /> Xuất CSV
          </Button>
        </div>
      </div>

      <div className="grid md:grid-cols-3 gap-6">
        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle>Top 10 Trạm Doanh Thu Cao Nhất</CardTitle>
            <CardDescription>Dữ liệu tính trong khoảng thời gian đã chọn</CardDescription>
          </CardHeader>
          <CardContent className="h-[400px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stationRevenueData} layout="vertical" margin={{ left: 50, right: 10 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" tickFormatter={(val) => `${val/1000000}M`} />
                <YAxis dataKey="name" type="category" width={100} tick={{fontSize: 12}} />
                <Tooltip formatter={(val: number) => [`${(val/1000000).toFixed(1)}M VNĐ`, "Doanh thu"]} />
                <Bar dataKey="revenue" fill="hsl(var(--primary))" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Chỉ số tóm tắt</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-primary" />
                Tổng doanh thu kỳ này
              </p>
              <p className="text-3xl font-bold">1,245.5<span className="text-xl text-muted-foreground">M đ</span></p>
              <p className="text-sm text-emerald-600 flex items-center gap-1">
                <TrendingUp className="h-4 w-4" /> +12.5% so với kỳ trước
              </p>
            </div>
            
            <div className="pt-4 border-t space-y-2">
              <p className="text-sm text-muted-foreground">Phiên rửa xe trung bình/trạm/ngày</p>
              <p className="text-2xl font-bold">84</p>
            </div>

            <div className="pt-4 border-t space-y-2">
              <p className="text-sm text-muted-foreground">Chi tiêu trung bình/phiên</p>
              <p className="text-2xl font-bold">45,000 đ</p>
            </div>
          </CardContent>
        </Card>
      </div>

    </div>
  );
}
