import { useState } from "react";
import { mockLogs } from "@/lib/mockData";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Search, AlertCircle, Info, AlertTriangle } from "lucide-react";
import { format } from "date-fns";
import { vi } from "date-fns/locale";

export default function Logs() {
  const [searchQuery, setSearchQuery] = useState("");

  const filteredLogs = mockLogs.filter(l => 
    l.description.toLowerCase().includes(searchQuery.toLowerCase()) || 
    l.stationName.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="flex flex-col h-full gap-6 animate-in fade-in duration-300">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Nhật ký hệ thống</h1>
        <p className="text-muted-foreground mt-1">Theo dõi mọi sự kiện và lỗi từ thiết bị toàn quốc.</p>
      </div>

      <Card className="flex-1 flex flex-col overflow-hidden">
        <div className="p-4 border-b bg-muted/20">
          <div className="relative w-full md:w-96">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input 
              placeholder="Tìm theo nội dung, tên trạm..." 
              className="pl-9 bg-background"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>
        
        <div className="flex-1 overflow-auto">
          <Table>
            <TableHeader className="sticky top-0 bg-card z-10">
              <TableRow>
                <TableHead className="w-[180px]">Thời gian</TableHead>
                <TableHead>Mức độ</TableHead>
                <TableHead>Trạm</TableHead>
                <TableHead>Sự kiện</TableHead>
                <TableHead className="w-1/2">Chi tiết</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredLogs.map((log) => (
                <TableRow key={log.id} className="text-sm">
                  <TableCell className="text-muted-foreground whitespace-nowrap">
                    {format(new Date(log.timestamp), 'dd/MM/yyyy HH:mm:ss', { locale: vi })}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center">
                      {log.severity === 'error' ? (
                        <Badge variant="outline" className="bg-destructive/10 text-destructive border-destructive/20 border-none"><AlertCircle className="w-3 h-3 mr-1"/> Lỗi</Badge>
                      ) : log.severity === 'warning' ? (
                        <Badge variant="outline" className="bg-amber-500/10 text-amber-600 border-none"><AlertTriangle className="w-3 h-3 mr-1"/> Cảnh báo</Badge>
                      ) : (
                        <Badge variant="outline" className="bg-blue-500/10 text-blue-600 border-none"><Info className="w-3 h-3 mr-1"/> Thông tin</Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="font-medium">{log.stationName}</TableCell>
                  <TableCell className="font-mono text-xs">{log.eventType}</TableCell>
                  <TableCell className="text-muted-foreground">{log.description}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  );
}
