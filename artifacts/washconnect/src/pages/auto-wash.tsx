import { useState, useMemo } from "react";
import { mockWashBays, mockStations } from "@/lib/mockData";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Search, MapPin, Activity, Settings, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function AutoWash() {
  const [searchQuery, setSearchQuery] = useState("");

  const autoBays = useMemo(() => mockWashBays.filter(b => b.type === "auto"), []);

  const filteredBays = useMemo(() => {
    return autoBays.filter(bay => {
      const station = mockStations.find(s => s.id === bay.stationId);
      if (!station) return false;

      if (searchQuery && !bay.bayCode.toLowerCase().includes(searchQuery.toLowerCase()) && 
          !station.name.toLowerCase().includes(searchQuery.toLowerCase())) return false;

      return true;
    });
  }, [autoBays, searchQuery]);

  return (
    <div className="flex flex-col h-full gap-6 animate-in fade-in duration-300">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Buồng rửa tự động (Tunnel)</h1>
        <p className="text-muted-foreground mt-1">Giám sát các hệ thống rửa xe tự động dạng băng chuyền.</p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-muted-foreground">Tổng số hệ thống</p>
              <p className="text-2xl font-bold">{autoBays.length}</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-muted-foreground">Đang hoạt động</p>
              <p className="text-2xl font-bold text-emerald-600">{autoBays.filter(b => b.status === "occupied" || b.status === "available").length}</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-muted-foreground">Lỗi / Bảo trì</p>
              <p className="text-2xl font-bold text-destructive">{autoBays.filter(b => b.status === "offline" || b.status === "maintenance").length}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="flex-1">
        <div className="p-4 border-b flex flex-col md:flex-row gap-4 justify-between items-center bg-muted/20">
          <div className="relative w-full md:w-96">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input 
              placeholder="Tìm kiếm máy, trạm..." 
              className="pl-9 bg-background"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <Button variant="outline">
            <RefreshCw className="h-4 w-4 mr-2" /> Làm mới
          </Button>
        </div>
        
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Mã máy</TableHead>
              <TableHead>Trạm</TableHead>
              <TableHead>Trạng thái</TableHead>
              <TableHead>Phiên hiện tại</TableHead>
              <TableHead className="text-right">Phiên hôm nay</TableHead>
              <TableHead className="text-right">Doanh thu hôm nay</TableHead>
              <TableHead className="w-[100px]"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredBays.map((bay) => {
              const mockDailySessions = Math.floor(Math.random() * 100) + 20;
              const mockDailyRevenue = mockDailySessions * 50000;
              
              return (
                <TableRow key={bay.id}>
                  <TableCell className="font-medium">{bay.bayCode}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1.5 text-sm">
                      <MapPin className="h-3 w-3 text-muted-foreground" />
                      {bay.stationName}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className={
                      bay.status === 'available' ? 'bg-emerald-50 text-emerald-600 border-emerald-200' :
                      bay.status === 'occupied' ? 'bg-blue-50 text-blue-600 border-blue-200 animate-pulse' :
                      bay.status === 'maintenance' ? 'bg-amber-50 text-amber-600 border-amber-200' :
                      'bg-destructive/10 text-destructive border-destructive/20'
                    }>
                      {bay.status === 'available' ? 'Sẵn sàng' :
                       bay.status === 'occupied' ? 'Đang rửa' :
                       bay.status === 'maintenance' ? 'Bảo trì' : 'Lỗi'}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {bay.status === 'occupied' ? (
                      <span className="font-mono text-sm text-blue-600">BKS: {bay.plateNumber || '---'}</span>
                    ) : (
                      <span className="text-muted-foreground text-sm">-</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right font-medium">{mockDailySessions}</TableCell>
                  <TableCell className="text-right">{(mockDailyRevenue / 1000).toLocaleString('vi-VN')}k</TableCell>
                  <TableCell>
                    <Button variant="ghost" size="sm">
                      <Settings className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              )
            })}
            {filteredBays.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center text-muted-foreground">
                  Không tìm thấy hệ thống nào phù hợp.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
