import { useState, useMemo } from "react";
import { mockStations, regions, cities } from "@/lib/mockData";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { 
  ChevronRight, 
  ChevronDown, 
  MapPin, 
  Search, 
  Camera, 
  Car, 
  AlertCircle,
  Activity,
  Wrench,
  Settings,
  MoreVertical
} from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export default function Stations() {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedStationId, setSelectedStationId] = useState<string | null>(mockStations[0].id);
  const [expandedRegions, setExpandedRegions] = useState<Record<string, boolean>>({
    [regions[0]]: true
  });
  const [expandedCities, setExpandedCities] = useState<Record<string, boolean>>({});

  const toggleRegion = (region: string) => {
    setExpandedRegions(prev => ({ ...prev, [region]: !prev[region] }));
  };

  const toggleCity = (city: string) => {
    setExpandedCities(prev => ({ ...prev, [city]: !prev[city] }));
  };

  const selectedStation = useMemo(() => 
    mockStations.find(s => s.id === selectedStationId),
    [selectedStationId]
  );

  const filteredRegions = useMemo(() => {
    if (!searchQuery) return regions;
    
    // Filter logic if searching
    const q = searchQuery.toLowerCase();
    const matchingStations = mockStations.filter(s => 
      s.name.toLowerCase().includes(q) || s.address.toLowerCase().includes(q)
    );
    
    const validRegions = new Set(matchingStations.map(s => s.region));
    return Array.from(validRegions);
  }, [searchQuery]);

  return (
    <div className="flex flex-col h-full gap-6 animate-in fade-in duration-300">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Trạm & Thiết bị</h1>
        <p className="text-muted-foreground mt-1">Quản lý các trạm rửa xe và cấu hình phần cứng.</p>
      </div>
      
      <div className="grid grid-cols-1 md:grid-cols-4 lg:grid-cols-5 gap-6 flex-1 min-h-0">
        
        {/* Left Panel: Tree View */}
        <Card className="md:col-span-1 lg:col-span-1 flex flex-col h-[calc(100vh-140px)] md:h-auto overflow-hidden shadow-sm">
          <div className="p-4 border-b">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input 
                placeholder="Tìm kiếm trạm..." 
                className="pl-9 bg-muted/50 border-none focus-visible:ring-1"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>
          <ScrollArea className="flex-1">
            <div className="p-3 space-y-1">
              {filteredRegions.map((region) => {
                const isExpanded = expandedRegions[region] || !!searchQuery;
                const regionCities = cities[region as keyof typeof cities] || [];
                
                return (
                  <div key={region} className="space-y-1">
                    <div 
                      className="flex items-center gap-1.5 px-2 py-1.5 rounded-md hover:bg-muted cursor-pointer text-sm font-semibold"
                      onClick={() => toggleRegion(region)}
                    >
                      {isExpanded ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                      {region}
                    </div>
                    
                    {isExpanded && (
                      <div className="ml-4 space-y-1 border-l pl-2 border-border/50">
                        {regionCities.map(city => {
                          const cityStations = mockStations.filter(s => s.city === city && s.region === region && 
                            (searchQuery ? (s.name.toLowerCase().includes(searchQuery.toLowerCase()) || s.address.toLowerCase().includes(searchQuery.toLowerCase())) : true)
                          );
                          
                          if (cityStations.length === 0) return null;
                          
                          const isCityExpanded = expandedCities[city] || !!searchQuery;
                          
                          return (
                            <div key={city} className="space-y-1">
                              <div 
                                className="flex items-center gap-1.5 px-2 py-1.5 rounded-md hover:bg-muted cursor-pointer text-sm text-muted-foreground"
                                onClick={() => toggleCity(city)}
                              >
                                {isCityExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                                {city}
                              </div>
                              
                              {isCityExpanded && (
                                <div className="ml-4 space-y-0.5">
                                  {cityStations.map(station => (
                                    <div 
                                      key={station.id}
                                      onClick={() => setSelectedStationId(station.id)}
                                      className={`
                                        flex items-center justify-between px-3 py-2 rounded-md text-sm cursor-pointer transition-colors
                                        ${selectedStationId === station.id 
                                          ? 'bg-primary/10 text-primary font-medium' 
                                          : 'hover:bg-muted text-foreground/80'}
                                      `}
                                    >
                                      <span className="truncate pr-2">{station.name.replace(`WashConnect ${city} - `, 'Trạm ')}</span>
                                      <div className={`h-2 w-2 rounded-full shrink-0 ${
                                        station.status === 'active' ? 'bg-emerald-500' :
                                        station.status === 'maintenance' ? 'bg-amber-500' : 'bg-destructive'
                                      }`} />
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </ScrollArea>
        </Card>
        
        {/* Right Panel: Station Details */}
        <div className="md:col-span-3 lg:col-span-4 flex flex-col h-[calc(100vh-140px)] md:h-auto gap-4">
          {selectedStation ? (
            <>
              {/* Header Card */}
              <Card className="shrink-0 shadow-sm border-t-4" style={{ borderTopColor: selectedStation.status === 'active' ? 'hsl(142 71% 45%)' : 'hsl(43 96% 56%)' }}>
                <CardContent className="p-6">
                  <div className="flex flex-col sm:flex-row justify-between items-start gap-4">
                    <div>
                      <div className="flex items-center gap-3 mb-2">
                        <h2 className="text-2xl font-bold">{selectedStation.name}</h2>
                        <Badge variant={selectedStation.status === 'active' ? 'default' : 'secondary'} className={selectedStation.status === 'active' ? 'bg-emerald-500 hover:bg-emerald-600' : ''}>
                          {selectedStation.status === 'active' ? 'Hoạt động' : 'Bảo trì'}
                        </Badge>
                      </div>
                      <p className="text-muted-foreground flex items-center gap-2">
                        <MapPin className="h-4 w-4" />
                        {selectedStation.address}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button variant="outline" size="sm">
                        <Settings className="h-4 w-4 mr-2" />
                        Cấu hình
                      </Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon">
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem>Khởi động lại toàn trạm</DropdownMenuItem>
                          <DropdownMenuItem className="text-amber-600">Đưa vào bảo trì</DropdownMenuItem>
                          <DropdownMenuItem className="text-destructive">Tắt nguồn khẩn cấp</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                  
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-6 mt-8">
                    <div className="space-y-1">
                      <p className="text-sm text-muted-foreground">Tổng số buồng</p>
                      <p className="text-xl font-semibold">{selectedStation.totalBays}</p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm text-muted-foreground">Đang hoạt động</p>
                      <p className="text-xl font-semibold text-emerald-600">{selectedStation.activeBays}</p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm text-muted-foreground">Phiên hôm nay</p>
                      <p className="text-xl font-semibold">{selectedStation.sessionsToday}</p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm text-muted-foreground">Doanh thu hôm nay</p>
                      <p className="text-xl font-semibold text-primary">
                        {(selectedStation.revenueToday / 1000000).toFixed(1)}M đ
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Hardware & Layout Grid */}
              <div className="grid md:grid-cols-3 gap-4 flex-1 min-h-0">
                
                {/* Bay Layout */}
                <Card className="md:col-span-2 flex flex-col shadow-sm">
                  <CardHeader>
                    <CardTitle className="text-lg">Sơ đồ buồng rửa</CardTitle>
                    <CardDescription>Trạng thái thời gian thực các buồng rửa tại trạm</CardDescription>
                  </CardHeader>
                  <CardContent className="flex-1 bg-muted/20 m-4 rounded-xl border border-dashed flex items-center justify-center p-6">
                    <div className="w-full grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                      {Array.from({ length: selectedStation.totalBays }).map((_, i) => {
                        // Mocking bay status based on index
                        const isOccupied = i < selectedStation.activeBays;
                        const isMaintenance = i === selectedStation.totalBays - 1 && selectedStation.activeBays < selectedStation.totalBays;
                        const isAuto = i === 0;
                        
                        return (
                          <div 
                            key={i} 
                            className={`
                              relative overflow-hidden rounded-xl border-2 p-4 flex flex-col items-center justify-center aspect-square transition-all
                              ${isOccupied ? 'border-blue-500/50 bg-blue-500/5' : 
                                isMaintenance ? 'border-amber-500/50 bg-amber-500/5' : 
                                'border-border bg-card'}
                            `}
                          >
                            <div className={`absolute top-2 right-2 h-2.5 w-2.5 rounded-full ${
                              isOccupied ? 'bg-blue-500 animate-pulse' : 
                              isMaintenance ? 'bg-amber-500' : 'bg-emerald-500'
                            }`} />
                            
                            <Badge variant="outline" className="absolute top-2 left-2 text-[10px] bg-background">
                              {isAuto ? 'AUTO' : `BAY 0${i+1}`}
                            </Badge>

                            {isOccupied ? (
                              <Car className="h-10 w-10 text-blue-500 mb-2" />
                            ) : isMaintenance ? (
                              <Wrench className="h-10 w-10 text-amber-500 mb-2" />
                            ) : (
                              <div className="h-10 w-10 border-2 border-dashed border-muted-foreground/30 rounded-lg mb-2" />
                            )}
                            
                            <span className={`text-xs font-medium ${
                              isOccupied ? 'text-blue-600' : 
                              isMaintenance ? 'text-amber-600' : 'text-muted-foreground'
                            }`}>
                              {isOccupied ? 'Đang rửa' : isMaintenance ? 'Bảo trì' : 'Trống'}
                            </span>
                            
                            {isOccupied && (
                              <span className="text-[10px] text-muted-foreground mt-1 font-mono">
                                0{Math.floor(Math.random() * 9) + 1}:{Math.floor(Math.random() * 59).toString().padStart(2, '0')}
                              </span>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </CardContent>
                </Card>

                {/* Device Info */}
                <div className="flex flex-col gap-4">
                  <Card className="shadow-sm">
                    <CardHeader className="pb-3">
                      <CardTitle className="text-lg flex items-center gap-2">
                        <Camera className="h-4 w-4" />
                        Hệ thống ANPR
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      {selectedStation.anprEnabled ? (
                        <div className="space-y-4">
                          <div className="flex items-center justify-between">
                            <span className="text-sm text-muted-foreground">Trạng thái</span>
                            <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 border-emerald-200">Đang quay</Badge>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-sm text-muted-foreground">Số lượng Camera</span>
                            <span className="font-medium">{selectedStation.anprCameraCount} thiết bị</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-sm text-muted-foreground">Độ chính xác</span>
                            <span className="font-medium text-emerald-600">98.5%</span>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-col items-center justify-center py-6 text-center text-muted-foreground">
                          <AlertCircle className="h-8 w-8 mb-2 opacity-20" />
                          <p className="text-sm">Trạm chưa trang bị hệ thống nhận diện biển số</p>
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  <Card className="shadow-sm flex-1">
                    <CardHeader className="pb-3">
                      <CardTitle className="text-lg flex items-center gap-2">
                        <Activity className="h-4 w-4" />
                        Tình trạng Gateway
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="space-y-4">
                        <div>
                          <div className="flex justify-between text-sm mb-1">
                            <span className="text-muted-foreground">CPU Usage</span>
                            <span className="font-medium text-emerald-600">24%</span>
                          </div>
                          <div className="h-2 bg-muted rounded-full overflow-hidden">
                            <div className="h-full bg-emerald-500 w-[24%]" />
                          </div>
                        </div>
                        <div>
                          <div className="flex justify-between text-sm mb-1">
                            <span className="text-muted-foreground">Memory</span>
                            <span className="font-medium text-emerald-600">45%</span>
                          </div>
                          <div className="h-2 bg-muted rounded-full overflow-hidden">
                            <div className="h-full bg-emerald-500 w-[45%]" />
                          </div>
                        </div>
                        <div className="pt-2 border-t mt-4">
                          <div className="flex items-center justify-between text-sm">
                            <span className="text-muted-foreground">Uptime</span>
                            <span className="font-mono">14d 08h 22m</span>
                          </div>
                          <div className="flex items-center justify-between text-sm mt-2">
                            <span className="text-muted-foreground">Ping</span>
                            <span className="font-mono text-emerald-600">24ms</span>
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center bg-card rounded-xl border border-dashed text-muted-foreground">
              <MapPin className="h-12 w-12 mb-4 opacity-20" />
              <p>Chọn một trạm từ danh sách bên trái để xem chi tiết</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
