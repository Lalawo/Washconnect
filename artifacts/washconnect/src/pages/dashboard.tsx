import { useEffect } from "react";
import { 
  Car, 
  MapPin, 
  Activity, 
  CircleDollarSign,
  Users,
  AlertTriangle,
  AlertCircle,
  Info,
  CheckCircle,
  Layers,
  Box,
  Cpu,
  Wifi,
  UserCheck
} from "lucide-react";
import { 
  ComposedChart, 
  Line, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { mockDashboard } from "@/lib/mockData";
import { useHeader } from "@/contexts/HeaderContext";

export default function Dashboard() {
  const { setTitle } = useHeader();

  useEffect(() => {
    setTitle("Tổng quan hệ thống");
  }, [setTitle]);

  const { 
    totalRevenue,
    totalSessions,
    activeStations,
    totalStations,
    activeBays,
    totalBays,
    totalCustomers,
    revenueChart31Days,
    deviceStatus,
    notifications,
    recentActivity,
    topStations,
    paymentMethods,
    bottomStats
  } = mockDashboard;

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('vi-VN').format(val) + ' đ';
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-500 pb-8">
      {/* Header handled by context, but we keep the direct label logic or rely on layout.
          The requirement said:
          Remove the inline h1 title (the header now shows it)
          Keep "● Cập nhật trực tiếp" badge in the page header row
          We'll add a small top bar just for the badge since title is in layout header. */}
      <div className="flex justify-end mb-2">
        <div className="flex items-center gap-2 text-sm bg-muted/50 px-3 py-1.5 rounded-full border">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
          </span>
          <span className="font-medium text-muted-foreground">Cập nhật trực tiếp</span>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
        {/* Card 1 */}
        <div className="bg-white rounded-xl p-5 border shadow-sm flex items-center gap-4">
          <div className="h-12 w-12 rounded-xl bg-[#2563EB] flex items-center justify-center shrink-0">
            <CircleDollarSign className="h-6 w-6 text-white" />
          </div>
          <div>
            <p className="text-sm text-gray-500">Tổng doanh thu</p>
            <p className="text-xl font-bold text-slate-900">{formatCurrency(totalRevenue)}</p>
            <p className="text-xs text-emerald-500 font-medium">+12,5% so với kỳ trước</p>
          </div>
        </div>

        {/* Card 2 */}
        <div className="bg-white rounded-xl p-5 border shadow-sm flex items-center gap-4">
          <div className="h-12 w-12 rounded-xl bg-[#10B981] flex items-center justify-center shrink-0">
            <Car className="h-6 w-6 text-white" />
          </div>
          <div>
            <p className="text-sm text-gray-500">Lượt rửa xe</p>
            <p className="text-xl font-bold text-slate-900">{totalSessions.toLocaleString('vi-VN')} lượt</p>
            <p className="text-xs text-emerald-500 font-medium">+8,33%</p>
          </div>
        </div>

        {/* Card 3 */}
        <div className="bg-white rounded-xl p-5 border shadow-sm flex items-center gap-4">
          <div className="h-12 w-12 rounded-xl bg-[#6366F1] flex items-center justify-center shrink-0">
            <MapPin className="h-6 w-6 text-white" />
          </div>
          <div>
            <p className="text-sm text-gray-500">Số trạm hoạt động</p>
            <p className="text-xl font-bold text-slate-900">{activeStations} / {totalStations}</p>
            <p className="text-xs text-blue-500 font-medium">87,5% trạm</p>
          </div>
        </div>

        {/* Card 4 */}
        <div className="bg-white rounded-xl p-5 border shadow-sm flex items-center gap-4">
          <div className="h-12 w-12 rounded-xl bg-[#8B5CF6] flex items-center justify-center shrink-0">
            <Layers className="h-6 w-6 text-white" />
          </div>
          <div>
            <p className="text-sm text-gray-500">Số buồng rửa</p>
            <p className="text-xl font-bold text-slate-900">{activeBays} / {totalBays}</p>
            <p className="text-xs text-blue-500 font-medium">80% hoạt động</p>
          </div>
        </div>

        {/* Card 5 */}
        <div className="bg-white rounded-xl p-5 border shadow-sm flex items-center gap-4">
          <div className="h-12 w-12 rounded-xl bg-[#14B8A6] flex items-center justify-center shrink-0">
            <Users className="h-6 w-6 text-white" />
          </div>
          <div>
            <p className="text-sm text-gray-500">Khách hàng</p>
            <p className="text-xl font-bold text-slate-900">{totalCustomers.toLocaleString('vi-VN')}</p>
            <p className="text-xs text-emerald-500 font-medium">+15,4%</p>
          </div>
        </div>
      </div>

      {/* Main Grid Row 1 */}
      <div className="grid grid-cols-12 gap-4">
        {/* Revenue Chart */}
        <Card className="col-span-12 lg:col-span-6 shadow-sm flex flex-col">
          <CardHeader className="pb-2 flex flex-row items-center justify-between">
            <CardTitle className="text-base font-bold">Doanh thu</CardTitle>
            <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-lg">
              <button className="px-3 py-1 text-xs font-medium text-slate-500 rounded-md">Ngày</button>
              <button className="px-3 py-1 text-xs font-medium text-slate-500 rounded-md">Tuần</button>
              <button className="px-3 py-1 text-xs font-medium bg-white text-slate-900 shadow-sm rounded-md">Tháng</button>
            </div>
          </CardHeader>
          <CardContent className="flex-1 pb-4">
            <div className="flex items-center gap-4 text-xs font-medium text-slate-500 mb-4">
              <span className="flex items-center gap-1"><div className="w-3 h-0.5 bg-[#2563EB]"></div> Tổng doanh thu</span>
              <span className="flex items-center gap-1"><div className="w-3 h-0.5 bg-[#10B981]"></div> Lượt rửa</span>
            </div>
            <div className="h-[240px]">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={revenueChart31Days} margin={{ top: 5, right: 0, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis 
                    dataKey="date" 
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    dy={10}
                    interval={4}
                  />
                  <YAxis 
                    yAxisId="revenue"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    tickFormatter={(val) => `${val / 1000000}tr`}
                    width={50}
                  />
                  <YAxis 
                    yAxisId="sessions"
                    orientation="right"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    width={40}
                  />
                  <Tooltip 
                    contentStyle={{ backgroundColor: '#fff', borderRadius: '8px', border: '1px solid #E2E8F0', fontSize: '12px' }}
                    labelStyle={{ color: '#64748B', marginBottom: '4px' }}
                  />
                  <Line 
                    yAxisId="revenue"
                    type="monotone" 
                    dataKey="revenue" 
                    stroke="#2563EB" 
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line 
                    yAxisId="sessions"
                    type="monotone" 
                    dataKey="sessions" 
                    stroke="#10B981" 
                    strokeWidth={2}
                    dot={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        {/* Device Donut */}
        <Card className="col-span-12 lg:col-span-3 shadow-sm flex flex-col">
          <CardHeader className="pb-0">
            <CardTitle className="text-base font-bold">Tình trạng thiết bị</CardTitle>
          </CardHeader>
          <CardContent className="flex-1 flex flex-col items-center pt-4">
            <div className="relative flex items-center justify-center" style={{ height: 190, width: 190 }}>
              <PieChart width={190} height={190}>
                <Pie
                  data={deviceStatus}
                  cx={90}
                  cy={90}
                  innerRadius={58}
                  outerRadius={88}
                  paddingAngle={2}
                  dataKey="value"
                  stroke="none"
                >
                  {deviceStatus.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip contentStyle={{ borderRadius: '8px', border: '1px solid #E2E8F0', fontSize: '12px' }} />
              </PieChart>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="text-[11px] text-gray-500 font-medium">Tổng số</span>
                <span className="text-[28px] font-bold text-slate-900 leading-none">86</span>
              </div>
            </div>
            <div className="w-full mt-4 space-y-2">
              {deviceStatus.map((item, idx) => (
                <div key={idx} className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full" style={{ backgroundColor: item.color }}></div>
                    <span className="text-slate-600">{item.name}</span>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="font-semibold text-slate-900">{item.value}</span>
                    <span className="text-gray-500 text-xs w-10 text-right">{item.pct.toFixed(1)}%</span>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Notifications List */}
        <Card className="col-span-12 lg:col-span-3 shadow-sm flex flex-col">
          <CardHeader className="pb-3 flex flex-row items-center justify-between">
            <CardTitle className="text-base font-bold">Thông báo</CardTitle>
            <a href="#" className="text-sm text-blue-600 hover:underline">Xem tất cả →</a>
          </CardHeader>
          <CardContent className="flex-1 p-0">
            <ScrollArea className="h-[280px]">
              <div className="px-6 pb-4 space-y-0">
                {notifications.map((notif, idx) => {
                  let Icon = Info;
                  let colorClass = "text-blue-500";
                  if (notif.type === "error") { Icon = AlertTriangle; colorClass = "text-red-500"; }
                  if (notif.type === "warning") { Icon = AlertCircle; colorClass = "text-amber-500"; }
                  if (notif.type === "success") { Icon = CheckCircle; colorClass = "text-emerald-500"; }
                  
                  return (
                    <div key={notif.id} className={`py-3 flex gap-3 ${idx !== notifications.length - 1 ? 'border-b border-gray-100' : ''}`}>
                      <Icon className={`h-5 w-5 mt-0.5 shrink-0 ${colorClass}`} />
                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between items-start mb-0.5">
                          <p className="text-sm font-medium text-slate-900 truncate">{notif.title}</p>
                          <span className="text-xs text-gray-400 shrink-0 ml-2">{notif.time}</span>
                        </div>
                        <p className="text-xs text-gray-500 truncate">{notif.desc}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </ScrollArea>
          </CardContent>
        </Card>
      </div>

      {/* Main Grid Row 2 */}
      <div className="grid grid-cols-12 gap-4">
        {/* Activity Table */}
        <Card className="col-span-12 lg:col-span-6 shadow-sm">
          <CardHeader className="pb-3 flex flex-row items-center justify-between">
            <CardTitle className="text-base font-bold">Hoạt động gần đây</CardTitle>
            <a href="#" className="text-sm text-blue-600 hover:underline">Xem tất cả →</a>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-slate-500 text-xs">
                  <tr>
                    <th className="px-4 py-3 font-medium">Thời gian</th>
                    <th className="px-4 py-3 font-medium">Loại</th>
                    <th className="px-4 py-3 font-medium">Nội dung</th>
                    <th className="px-4 py-3 font-medium">Trạm/Thiết bị</th>
                    <th className="px-4 py-3 font-medium">Người dùng</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {recentActivity.map((act) => (
                    <tr key={act.id} className="hover:bg-slate-50/50">
                      <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">{act.time}</td>
                      <td className="px-4 py-2.5">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium
                          ${act.type === 'Giao dịch' ? 'bg-blue-50 text-blue-700' : 
                            act.type === 'Sự cố' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700'}
                        `}>
                          {act.type}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-900">{act.content}</td>
                      <td className="px-4 py-2.5 text-slate-600">{act.station}</td>
                      <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">{act.user}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        {/* Top Stations */}
        <Card className="col-span-12 lg:col-span-3 shadow-sm">
          <CardHeader className="pb-3 flex flex-row items-center justify-between">
            <CardTitle className="text-base font-bold">Top trạm doanh thu cao</CardTitle>
            <a href="#" className="text-sm text-blue-600 hover:underline">Xem tất cả →</a>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {topStations.map((station) => (
                <div key={station.rank}>
                  <div className="flex justify-between items-center mb-1.5 text-sm">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-blue-600">{station.rank}</span>
                      <span className="text-slate-700 font-medium">{station.name}</span>
                    </div>
                    <span className="text-slate-900 font-semibold">{(station.revenue / 1000000).toFixed(0)} tr</span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-[#2563EB] rounded-full" 
                      style={{ width: `${(station.revenue / station.maxRevenue) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Payment Methods */}
        <Card className="col-span-12 lg:col-span-3 shadow-sm flex flex-col">
          <CardHeader className="pb-0">
            <CardTitle className="text-base font-bold">Phương thức thanh toán</CardTitle>
          </CardHeader>
          <CardContent className="flex-1 flex flex-col items-center pt-4">
            <div className="relative flex items-center justify-center" style={{ height: 170, width: 170 }}>
              <PieChart width={170} height={170}>
                <Pie
                  data={paymentMethods}
                  cx={80}
                  cy={80}
                  innerRadius={50}
                  outerRadius={78}
                  paddingAngle={2}
                  dataKey="value"
                  stroke="none"
                >
                  {paymentMethods.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip contentStyle={{ borderRadius: '8px', border: '1px solid #E2E8F0', fontSize: '12px' }} />
              </PieChart>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="text-[18px] font-bold text-slate-900 leading-none">1.25 tỷ</span>
              </div>
            </div>
            <div className="w-full mt-4 space-y-2">
              {paymentMethods.map((item, idx) => (
                <div key={idx} className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full" style={{ backgroundColor: item.color }}></div>
                    <span className="text-slate-600">{item.name}</span>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="font-semibold text-slate-900">{(item.amount / 1000000).toFixed(0)} tr</span>
                    <span className="text-gray-500 text-xs w-10 text-right">{item.value}%</span>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Bottom Mini Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-8 gap-3">
        {bottomStats.map((stat, idx) => {
          let Icon = MapPin;
          if (stat.icon === "CheckCircle") Icon = CheckCircle;
          if (stat.icon === "Box") Icon = Box;
          if (stat.icon === "Activity") Icon = Activity;
          if (stat.icon === "Cpu") Icon = Cpu;
          if (stat.icon === "Wifi") Icon = Wifi;
          if (stat.icon === "Users") Icon = Users;
          if (stat.icon === "UserCheck") Icon = UserCheck;

          const isGreenBadge = stat.change.includes("+") || stat.change.includes("%");

          return (
            <div key={idx} className="bg-white rounded-xl p-3 border shadow-sm">
              <Icon className="h-5 w-5 mb-2" style={{ color: stat.color }} />
              <div className="text-lg font-bold text-slate-900 leading-none">{stat.value}</div>
              <div className="text-[11px] text-slate-500 mt-1 mb-2 leading-tight h-6">{stat.label}</div>
              <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-medium
                ${isGreenBadge ? 'bg-emerald-50 text-emerald-600' : 'bg-blue-50 text-blue-600'}`}>
                {stat.change}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
