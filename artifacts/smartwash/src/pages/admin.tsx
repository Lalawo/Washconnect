import { 
  useGetDashboardStats, 
  useGetRevenueSummary, 
  useGetBranchPerformance, 
  useGetDashboardAlerts 
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { DollarSign, Activity, Server, Users, AlertTriangle } from "lucide-react";
import { format } from "date-fns";

export default function AdminDashboard() {
  const { data: stats, isLoading: statsLoading } = useGetDashboardStats();
  const { data: revenue, isLoading: revLoading } = useGetRevenueSummary();
  const { data: performance, isLoading: perfLoading } = useGetBranchPerformance();
  const { data: alerts, isLoading: alertsLoading } = useGetDashboardAlerts();

  if (statsLoading || revLoading) return <div className="p-8 text-center animate-pulse">Loading dashboard...</div>;

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-black uppercase tracking-widest">Command Center</h1>

      {/* KPIs */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="Revenue Today" value={`$${stats?.revenueToday?.toFixed(2)}`} icon={DollarSign} color="text-green-400" />
        <StatCard title="Active Sessions" value={stats?.activeSessions || 0} icon={Activity} color="text-primary" />
        <StatCard title="Device Uptime" value={`${stats?.onlineDevicesPercent?.toFixed(1)}%`} icon={Server} color="text-cyan-400" />
        <StatCard title="Total Customers" value={stats?.totalCustomers || 0} icon={Users} color="text-purple-400" />
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        {/* Chart */}
        <Card className="lg:col-span-2 bg-card border-border/50">
          <CardHeader>
            <CardTitle className="uppercase tracking-widest text-sm text-muted-foreground">Revenue (14 Days)</CardTitle>
          </CardHeader>
          <CardContent className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={revenue}>
                <CartesianGrid strokeDasharray="3 3" stroke="#2a2e39" vertical={false} />
                <XAxis dataKey="date" stroke="#6b7280" fontSize={12} tickFormatter={(val) => format(new Date(val), 'MMM dd')} />
                <YAxis stroke="#6b7280" fontSize={12} tickFormatter={(val) => `$${val}`} />
                <Tooltip 
                  contentStyle={{ backgroundColor: '#141720', borderColor: '#2a2e39' }}
                  labelStyle={{ color: '#9ca3af', marginBottom: '4px' }}
                />
                <Bar dataKey="revenue" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Alerts */}
        <Card className="bg-card border-border/50 flex flex-col">
          <CardHeader>
            <CardTitle className="uppercase tracking-widest text-sm text-muted-foreground flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-orange-400" /> System Alerts
            </CardTitle>
          </CardHeader>
          <CardContent className="flex-1 overflow-y-auto max-h-[300px] pr-2 space-y-3">
            {alerts?.map(alert => (
              <div key={alert.id} className="p-3 bg-muted/20 border border-border/50 rounded-lg text-sm">
                <div className="flex items-start justify-between mb-1">
                  <Badge variant="outline" className={`text-[10px] uppercase tracking-wider border-0 ${
                    alert.level === 'critical' ? 'bg-red-500/20 text-red-400 animate-pulse' :
                    alert.level === 'error' ? 'bg-red-500/20 text-red-400' :
                    alert.level === 'warning' ? 'bg-orange-500/20 text-orange-400' :
                    'bg-blue-500/20 text-blue-400'
                  }`}>
                    {alert.level}
                  </Badge>
                  <span className="text-xs text-muted-foreground font-mono">{format(new Date(alert.createdAt), 'HH:mm')}</span>
                </div>
                <div className="font-medium mt-2">{alert.message}</div>
                <div className="text-xs text-muted-foreground mt-1 uppercase tracking-wider">{alert.branchName} • {alert.deviceType}</div>
              </div>
            ))}
            {!alerts?.length && <div className="text-center text-muted-foreground text-sm uppercase p-4">No active alerts</div>}
          </CardContent>
        </Card>
      </div>

      {/* Branch Performance */}
      <Card className="bg-card border-border/50">
        <CardHeader>
          <CardTitle className="uppercase tracking-widest text-sm text-muted-foreground">Branch Performance</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs text-muted-foreground uppercase tracking-wider bg-muted/30">
                <tr>
                  <th className="px-4 py-3 rounded-tl-lg">Branch</th>
                  <th className="px-4 py-3">Revenue</th>
                  <th className="px-4 py-3">Sessions</th>
                  <th className="px-4 py-3">Rating</th>
                  <th className="px-4 py-3 rounded-tr-lg">Uptime</th>
                </tr>
              </thead>
              <tbody>
                {performance?.map(p => (
                  <tr key={p.branchId} className="border-b border-border/50 last:border-0 hover:bg-muted/10">
                    <td className="px-4 py-3 font-bold uppercase">{p.branchName}</td>
                    <td className="px-4 py-3 font-mono text-green-400">${p.revenue.toFixed(2)}</td>
                    <td className="px-4 py-3 font-mono">{p.sessions}</td>
                    <td className="px-4 py-3 font-mono">{p.avgRating?.toFixed(1) ?? "—"}</td>
                    <td className="px-4 py-3 font-mono text-primary">{p.deviceUptime?.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function StatCard({ title, value, icon: Icon, color }: any) {
  return (
    <Card className="bg-card border-border/50">
      <CardContent className="p-6 flex items-center gap-4">
        <div className={`p-4 rounded-lg bg-muted/20 ${color}`}>
          <Icon className="w-6 h-6" />
        </div>
        <div>
          <div className="text-xs font-bold text-muted-foreground uppercase tracking-widest mb-1">{title}</div>
          <div className="text-2xl font-black font-mono">{value}</div>
        </div>
      </CardContent>
    </Card>
  );
}
