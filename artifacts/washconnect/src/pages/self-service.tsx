import { useState, useMemo } from "react";
import { mockWashBays, mockStations, regions, cities } from "@/lib/mockData";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Search, MapPin, Car, Activity, StopCircle, RefreshCw, Power, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function SelfService() {
  const [regionFilter, setRegionFilter] = useState<string>("all");
  const [cityFilter, setCityFilter] = useState<string>("all");
  const [stationFilter, setStationFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");

  const selfServiceBays = useMemo(() => mockWashBays.filter(b => b.type === "self-service"), []);

  const filteredBays = useMemo(() => {
    return selfServiceBays.filter(bay => {
      const station = mockStations.find(s => s.id === bay.stationId);
      if (!station) return false;

      if (regionFilter !== "all" && station.region !== regionFilter) return false;
      if (cityFilter !== "all" && station.city !== cityFilter) return false;
      if (stationFilter !== "all" && station.id !== stationFilter) return false;
      if (searchQuery && !bay.bayCode.toLowerCase().includes(searchQuery.toLowerCase()) && 
          !station.name.toLowerCase().includes(searchQuery.toLowerCase())) return false;

      return true;
    });
  }, [selfServiceBays, regionFilter, cityFilter, stationFilter, searchQuery]);

  const stats = useMemo(() => {
    return {
      total: filteredBays.length,
      available: filteredBays.filter(b => b.status === "available").length,
      occupied: filteredBays.filter(b => b.status === "occupied").length,
      offline: filteredBays.filter(b => b.status === "offline" || b.status === "maintenance").length,
    };
  }, [filteredBays]);

  return (
    <div className="flex flex-col h-full gap-6 animate-in fade-in duration-300">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Buồng rửa tự phục vụ</h1>
        <p className="text-muted-foreground mt-1">Giám sát trạng thái hoạt động các buồng rửa tự phục vụ.</p>
      </div>

      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-muted-foreground">Tổng số buồng</p>
              <p className="text-2xl font-bold">{stats.total}</p>
            </div>
            <div className="p-2 bg-primary/10 rounded-lg text-primary">
              <Activity className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-muted-foreground">Sẵn sàng</p>
              <p className="text-2xl font-bold text-emerald-600">{stats.available}</p>
            </div>
            <div className="p-2 bg-emerald-500/10 rounded-lg text-emerald-600">
              <Activity className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-muted-foreground">Đang sử dụng</p>
              <p className="text-2xl font-bold text-blue-600">{stats.occupied}</p>
            </div>
            <div className="p-2 bg-blue-500/10 rounded-lg text-blue-600">
              <Car className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-muted-foreground">Mất kết nối / Bảo trì</p>
              <p className="text-2xl font-bold text-amber-600">{stats.offline}</p>
            </div>
            <div className="p-2 bg-amber-500/10 rounded-lg text-amber-600">
              <Power className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="bg-card p-4 rounded-xl border flex flex-col md:flex-row gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input 
            placeholder="Tìm kiếm mã buồng, tên trạm..." 
            className="pl-9"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
        <Select value={regionFilter} onValueChange={setRegionFilter}>
          <SelectTrigger className="w-full md:w-[180px]">
            <SelectValue placeholder="Khu vực" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tất cả khu vực</SelectItem>
            {regions.map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={cityFilter} onValueChange={setCityFilter}>
          <SelectTrigger className="w-full md:w-[180px]">
            <SelectValue placeholder="Thành phố" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tất cả thành phố</SelectItem>
            {regionFilter !== "all" 
              ? cities[regionFilter as keyof typeof cities]?.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)
              : Object.values(cities).flat().map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)
            }
          </SelectContent>
        </Select>
        <Select value={stationFilter} onValueChange={setStationFilter}>
          <SelectTrigger className="w-full md:w-[200px]">
            <SelectValue placeholder="Trạm" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tất cả trạm</SelectItem>
            {mockStations
              .filter(s => (regionFilter === "all" || s.region === regionFilter) && (cityFilter === "all" || s.city === cityFilter))
              .map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)
            }
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 pb-10">
        {filteredBays.map(bay => (
          <Card key={bay.id} className={`overflow-hidden border-l-4 ${
            bay.status === 'available' ? 'border-l-emerald-500' :
            bay.status === 'occupied' ? 'border-l-blue-500' :
            bay.status === 'maintenance' ? 'border-l-amber-500' :
            'border-l-destructive'
          }`}>
            <CardHeader className="pb-2 p-4 bg-muted/20">
              <div className="flex justify-between items-start">
                <div>
                  <CardTitle className="text-base font-bold">Buồng {bay.bayCode}</CardTitle>
                  <CardDescription className="text-xs flex items-center gap-1 mt-1 line-clamp-1">
                    <MapPin className="h-3 w-3 shrink-0" /> {bay.stationName}
                  </CardDescription>
                </div>
                <Badge variant="outline" className={
                  bay.status === 'available' ? 'bg-emerald-50 text-emerald-600 border-emerald-200' :
                  bay.status === 'occupied' ? 'bg-blue-50 text-blue-600 border-blue-200' :
                  bay.status === 'maintenance' ? 'bg-amber-50 text-amber-600 border-amber-200' :
                  'bg-destructive/10 text-destructive border-destructive/20'
                }>
                  {bay.status === 'available' ? 'Sẵn sàng' :
                   bay.status === 'occupied' ? 'Đang rửa' :
                   bay.status === 'maintenance' ? 'Bảo trì' : 'Mất kết nối'}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="p-4">
              {bay.status === 'occupied' ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">BKS:</span>
                    <span className="font-mono font-medium">{bay.plateNumber || 'Không rõ'}</span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Bắt đầu:</span>
                    <span>{new Date(bay.currentSessionStartTime || '').toLocaleTimeString('vi-VN')}</span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Còn lại:</span>
                    <span className="font-mono font-bold text-blue-600">
                      {Math.floor((bay.remainingSeconds || 0) / 60)}:{(bay.remainingSeconds || 0) % 60 < 10 ? '0' : ''}{(bay.remainingSeconds || 0) % 60}
                    </span>
                  </div>
                  <div className="pt-3 border-t flex gap-2">
                    <Button size="sm" variant="outline" className="flex-1" title="Dừng khẩn cấp">
                      <StopCircle className="h-4 w-4 mr-1 text-destructive" /> Dừng
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="py-4 text-center text-muted-foreground text-sm flex flex-col items-center justify-center">
                  {bay.status === 'available' ? (
                    <>
                      <Car className="h-8 w-8 mb-2 text-emerald-500/50" />
                      Sẵn sàng phục vụ
                    </>
                  ) : (
                    <>
                      <Wrench className="h-8 w-8 mb-2 text-amber-500/50" />
                      Không thể phục vụ lúc này
                    </>
                  )}
                  
                  <div className="pt-4 mt-2 border-t w-full flex justify-center">
                    <Button size="sm" variant="ghost" className="h-8 text-xs">
                      <RefreshCw className="h-3 w-3 mr-1" /> Reset thiết bị
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
