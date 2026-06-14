import { useMemo } from "react";
import { 
  BarChart3, 
  Car, 
  MapPin, 
  Activity, 
  CircleDollarSign,
  MonitorPlay,
  TrendingUp,
  AlertCircle,
  Clock,
  Wifi,
  WifiOff,
  Wrench
} from "lucide-react";
import { 
  LineChart, 
  Line, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { mockDashboard } from "@/lib/mockData";
import { format } from "date-fns";
import { vi } from "date-fns/locale";

export default function Dashboard() {
  const { 
    totalStations, 
    totalSessionsToday, 
    totalRevenueToday, 
    activeDevicesPercentage,
    revenueChart,
    deviceStatus,
    paymentMethods,
    recentActivity
  } = mockDashboard;

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(val);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">Tổng quan hệ thống</h1>
          <p className="text-muted-foreground mt-1">Theo dõi hoạt động toàn quốc trong thời gian thực</p>
        </div>
        <div className="flex items-center gap-2 text-sm bg-muted/50 px-3 py-1.5 rounded-full border">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
          </span>
          <span className="font-medium text-muted-foreground">Cập nhật trực tiếp</span>
        </div>
      </div>
      
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card className="hover-elevate">
          <CardContent className="p-6">
            <div className="flex justify-between items-start">
              <div className="space-y-2">
                <p className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                  <MapPin className="h-4 w-4 text-primary" />
                  Tổng số trạm
                </p>
                <div className="text-3xl font-bold text-foreground">{totalStations}</div>
              </div>
              <div className="p-3 bg-primary/10 rounded-xl text-primary">
                <Activity className="h-5 w-5" />
              </div>
            </div>
            <p className="text-xs text-muted-foreground mt-4 flex items-center gap-1">
              <TrendingUp className="h-3 w-3 text-emerald-500" />
              <span className="text-emerald-500 font-medium">+2 trạm</span> trong tháng này
            </p>
          </CardContent>
        </Card>

        <Card className="hover-elevate">
          <CardContent className="p-6">
            <div className="flex justify-between items-start">
              <div className="space-y-2">
                <p className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                  <Car className="h-4 w-4 text-primary" />
                  Phiên rửa xe (Hôm nay)
                </p>
                <div className="text-3xl font-bold text-foreground">{totalSessionsToday.toLocaleString()}</div>
              </div>
              <div className="p-3 bg-blue-500/10 rounded-xl text-blue-500">
                <Car className="h-5 w-5" />
              </div>
            </div>
            <p className="text-xs text-muted-foreground mt-4 flex items-center gap-1">
              <TrendingUp className="h-3 w-3 text-emerald-500" />
              <span className="text-emerald-500 font-medium">+15%</span> so với hôm qua
            </p>
          </CardContent>
        </Card>

        <Card className="hover-elevate">
          <CardContent className="p-6">
            <div className="flex justify-between items-start">
              <div className="space-y-2">
                <p className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                  <CircleDollarSign className="h-4 w-4 text-primary" />
                  Doanh thu (Hôm nay)
                </p>
                <div className="text-3xl font-bold text-foreground">
                  {(totalRevenueToday / 1000000).toFixed(1)}<span className="text-xl ml-1 text-muted-foreground">Tr</span>
                </div>
              </div>
              <div className="p-3 bg-emerald-500/10 rounded-xl text-emerald-600">
                <CircleDollarSign className="h-5 w-5" />
              </div>
            </div>
            <p className="text-xs text-muted-foreground mt-4 flex items-center gap-1">
              <TrendingUp className="h-3 w-3 text-emerald-500" />
              <span className="text-emerald-500 font-medium">+8.2%</span> so với cùng kỳ
            </p>
          </CardContent>
        </Card>

        <Card className="hover-elevate">
          <CardContent className="p-6">
            <div className="flex justify-between items-start">
              <div className="space-y-2">
                <p className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                  <MonitorPlay className="h-4 w-4 text-primary" />
                  Thiết bị trực tuyến
                </p>
                <div className="text-3xl font-bold text-foreground">{activeDevicesPercentage}%</div>
              </div>
              <div className="p-3 bg-indigo-500/10 rounded-xl text-indigo-500">
                <Wifi className="h-5 w-5" />
              </div>
            </div>
            <p className="text-xs text-muted-foreground mt-4 flex items-center gap-1">
              <AlertCircle className="h-3 w-3 text-amber-500" />
              <span className="text-amber-500 font-medium">12</span> cảnh báo cần chú ý
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 md:grid-cols-7">
        <Card className="md:col-span-4 lg:col-span-5 flex flex-col">
          <CardHeader>
            <CardTitle>Doanh thu 14 ngày qua</CardTitle>
            <CardDescription>Biểu đồ hiển thị doanh thu gộp từ tất cả các trạm</CardDescription>
          </CardHeader>
          <CardContent className="flex-1 min-h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={revenueChart} margin={{ top: 10, right: 10, left: 10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                <XAxis 
                  dataKey="date" 
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }}
                  dy={10}
                />
                <YAxis 
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }}
                  tickFormatter={(val) => `${val / 1000000}M`}
                  width={40}
                />
                <Tooltip 
                  contentStyle={{ backgroundColor: 'hsl(var(--card))', borderRadius: '8px', border: '1px solid hsl(var(--border))' }}
                  formatter={(val: number) => [formatCurrency(val), "Doanh thu"]}
                  labelStyle={{ color: 'hsl(var(--muted-foreground))', marginBottom: '8px' }}
                />
                <Line 
                  type="monotone" 
                  dataKey="revenue" 
                  stroke="hsl(var(--primary))" 
                  strokeWidth={3}
                  dot={{ r: 4, fill: 'hsl(var(--primary))', strokeWidth: 2, stroke: 'hsl(var(--background))' }}
                  activeDot={{ r: 6, strokeWidth: 0 }}
                  animationDuration={1500}
                />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card className="md:col-span-3 lg:col-span-2 flex flex-col">
          <CardHeader>
            <CardTitle>Phương thức thanh toán</CardTitle>
            <CardDescription>Phân bổ tỷ lệ thanh toán hôm nay</CardDescription>
          </CardHeader>
          <CardContent className="flex-1 flex flex-col items-center justify-center min-h-[300px]">
            <ResponsiveContainer width="100%" height={240}>
              <PieChart>
                <Pie
                  data={paymentMethods}
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={80}
                  paddingAngle={2}
                  dataKey="value"
                  animationDuration={1000}
                >
                  {paymentMethods.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip 
                  formatter={(value: number) => [`${value}%`, 'Tỷ lệ']}
                  contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: 'var(--shadow-md)' }}
                />
                <Legend 
                  layout="horizontal" 
                  verticalAlign="bottom" 
                  align="center"
                  iconType="circle"
                  wrapperStyle={{ paddingTop: '20px', fontSize: '12px' }}
                />
              </PieChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        <Card className="md:col-span-2 flex flex-col">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <div className="space-y-1">
              <CardTitle>Trạng thái thiết bị</CardTitle>
              <CardDescription>Trạng thái các buồng rửa & máy bán hàng tự động</CardDescription>
            </div>
            <Badge variant="outline" className="font-normal text-xs bg-card">
              Cập nhật 2 phút trước
            </Badge>
          </CardHeader>
          <CardContent className="pt-4 pb-6">
            <div className="flex h-4 w-full rounded-full overflow-hidden mb-6 bg-muted">
              {deviceStatus.map((item, i) => (
                <div 
                  key={i} 
                  style={{ width: `${item.value}%`, backgroundColor: item.color }} 
                  className="h-full transition-all duration-500"
                  title={`${item.name}: ${item.value}%`}
                />
              ))}
            </div>
            <div className="grid grid-cols-3 gap-4">
              {deviceStatus.map((item, i) => {
                const isOnline = item.name === "Online";
                const isOffline = item.name === "Offline";
                const Icon = isOnline ? Wifi : isOffline ? WifiOff : Wrench;
                
                return (
                  <div key={i} className="flex flex-col gap-2 p-3 rounded-lg border bg-card/50">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Icon className="h-4 w-4" style={{ color: item.color }} />
                      <span>{item.name}</span>
                    </div>
                    <div className="text-2xl font-semibold" style={{ color: item.color }}>
                      {item.value}%
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        <Card className="flex flex-col">
          <CardHeader>
            <CardTitle>Hoạt động gần đây</CardTitle>
            <CardDescription>Sự kiện từ các trạm trên toàn quốc</CardDescription>
          </CardHeader>
          <CardContent className="flex-1 p-0">
            <ScrollArea className="h-[300px]">
              <div className="px-6 space-y-4 pb-6">
                {recentActivity.map((log) => {
                  const isError = log.severity === 'error';
                  const isWarning = log.severity === 'warning';
                  
                  return (
                    <div key={log.id} className="flex gap-3 relative">
                      <div className="flex flex-col items-center">
                        <div className={`h-2 w-2 mt-1.5 rounded-full ${
                          isError ? 'bg-destructive' : isWarning ? 'bg-amber-500' : 'bg-primary'
                        }`} />
                        <div className="w-px h-full bg-border mt-2" />
                      </div>
                      <div className="flex-1 pb-4">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-medium leading-none">{log.stationName}</p>
                          <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                            {format(new Date(log.timestamp), 'HH:mm', { locale: vi })}
                          </span>
                        </div>
                        <p className={`text-xs mt-1 ${isError ? 'text-destructive/90' : isWarning ? 'text-amber-600/90' : 'text-muted-foreground'}`}>
                          {log.description}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </ScrollArea>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
