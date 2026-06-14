import { mockTickets } from "@/lib/mockData";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Plus, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { format } from "date-fns";

export default function Support() {
  const getStatusBadge = (status: string) => {
    switch(status) {
      case 'open': return <Badge variant="outline" className="bg-blue-50 text-blue-600 border-blue-200">Mới</Badge>;
      case 'in-progress': return <Badge variant="outline" className="bg-amber-50 text-amber-600 border-amber-200">Đang xử lý</Badge>;
      case 'resolved': return <Badge variant="outline" className="bg-emerald-50 text-emerald-600 border-emerald-200">Đã giải quyết</Badge>;
      default: return null;
    }
  };

  const getPriorityBadge = (priority: string) => {
    switch(priority) {
      case 'high': return <Badge variant="destructive">Cao</Badge>;
      case 'medium': return <Badge variant="secondary">Trung bình</Badge>;
      case 'low': return <Badge variant="outline">Thấp</Badge>;
      default: return null;
    }
  }

  return (
    <div className="flex flex-col h-full gap-6 animate-in fade-in duration-300">
      <div className="flex justify-between items-end">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Hỗ trợ kỹ thuật</h1>
          <p className="text-muted-foreground mt-1">Quản lý các yêu cầu hỗ trợ từ các trạm.</p>
        </div>
        <Button>
          <Plus className="h-4 w-4 mr-2" /> Tạo Ticket Mới
        </Button>
      </div>

      <div className="grid md:grid-cols-4 gap-6 flex-1 min-h-0">
        <Card className="md:col-span-1 flex flex-col">
          <CardHeader>
            <CardTitle>Phân loại</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 p-4 pt-0">
            <div className="flex justify-between items-center p-2 bg-muted/50 rounded-md cursor-pointer">
              <span className="text-sm font-medium">Tất cả ticket</span>
              <Badge variant="secondary">{mockTickets.length}</Badge>
            </div>
            <div className="flex justify-between items-center p-2 hover:bg-muted/30 rounded-md cursor-pointer text-muted-foreground">
              <span className="text-sm">Đang chờ xử lý</span>
              <Badge variant="outline">{mockTickets.filter(t=>t.status === 'open').length}</Badge>
            </div>
            <div className="flex justify-between items-center p-2 hover:bg-muted/30 rounded-md cursor-pointer text-muted-foreground">
              <span className="text-sm">Đang thực hiện</span>
              <Badge variant="outline">{mockTickets.filter(t=>t.status === 'in-progress').length}</Badge>
            </div>
          </CardContent>
        </Card>

        <Card className="md:col-span-3 flex flex-col overflow-hidden">
          <div className="flex-1 overflow-auto">
            <Table>
              <TableHeader className="sticky top-0 bg-card z-10">
                <TableRow>
                  <TableHead className="w-[100px]">Mã</TableHead>
                  <TableHead>Tiêu đề</TableHead>
                  <TableHead>Trạm</TableHead>
                  <TableHead>Mức độ</TableHead>
                  <TableHead>Trạng thái</TableHead>
                  <TableHead>Ngày tạo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {mockTickets.map((ticket) => (
                  <TableRow key={ticket.id} className="cursor-pointer hover:bg-muted/50">
                    <TableCell className="font-mono text-muted-foreground text-xs">{ticket.id.toUpperCase()}</TableCell>
                    <TableCell className="font-medium max-w-[200px] truncate">{ticket.subject}</TableCell>
                    <TableCell className="text-sm">{ticket.stationName}</TableCell>
                    <TableCell>{getPriorityBadge(ticket.priority)}</TableCell>
                    <TableCell>{getStatusBadge(ticket.status)}</TableCell>
                    <TableCell className="text-muted-foreground text-sm">
                      {format(new Date(ticket.createdAt), 'dd/MM/yyyy')}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Card>
      </div>
    </div>
  );
}
