import { useState, useMemo } from "react";
import { mockCustomers } from "@/lib/mockData";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Search, Eye, Filter, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { format } from "date-fns";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

export default function Customers() {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState<typeof mockCustomers[0] | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const filteredCustomers = useMemo(() => {
    return mockCustomers.filter(c => 
      c.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
      c.phone.includes(searchQuery)
    );
  }, [searchQuery]);

  const handleRowClick = (customer: typeof mockCustomers[0]) => {
    setSelectedCustomer(customer);
    setIsModalOpen(true);
  };

  const getTierColor = (tier: string) => {
    switch (tier) {
      case 'platinum': return 'bg-slate-800 text-slate-100 border-slate-700';
      case 'gold': return 'bg-amber-100 text-amber-800 border-amber-300';
      case 'silver': return 'bg-slate-100 text-slate-600 border-slate-300';
      default: return 'bg-orange-50 text-orange-800 border-orange-200';
    }
  };

  return (
    <div className="flex flex-col h-full gap-6 animate-in fade-in duration-300">
      <div className="flex justify-between items-end">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Quản lý khách hàng</h1>
          <p className="text-muted-foreground mt-1">Danh sách thông tin và lịch sử sử dụng của khách hàng.</p>
        </div>
        <Button variant="outline">
          <Download className="h-4 w-4 mr-2" /> Xuất Excel
        </Button>
      </div>

      <Card className="flex-1 flex flex-col overflow-hidden">
        <div className="p-4 border-b flex flex-col md:flex-row gap-4 justify-between items-center bg-muted/20">
          <div className="relative w-full md:w-96">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input 
              placeholder="Tìm kiếm theo tên, số điện thoại..." 
              className="pl-9 bg-background"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <Button variant="secondary">
            <Filter className="h-4 w-4 mr-2" /> Bộ lọc
          </Button>
        </div>
        
        <div className="flex-1 overflow-auto">
          <Table>
            <TableHeader className="sticky top-0 bg-card z-10 shadow-sm">
              <TableRow>
                <TableHead>Khách hàng</TableHead>
                <TableHead>Số điện thoại</TableHead>
                <TableHead>Hạng thành viên</TableHead>
                <TableHead className="text-right">Số phiên rửa</TableHead>
                <TableHead className="text-right">Tổng chi tiêu</TableHead>
                <TableHead>Ngày đăng ký</TableHead>
                <TableHead className="w-[50px]"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredCustomers.map((customer) => (
                <TableRow 
                  key={customer.id} 
                  className="cursor-pointer hover:bg-muted/50 transition-colors"
                  onClick={() => handleRowClick(customer)}
                >
                  <TableCell className="font-medium">{customer.name}</TableCell>
                  <TableCell>{customer.phone}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className={`capitalize ${getTierColor(customer.tier)}`}>
                      {customer.tier}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">{customer.totalSessions}</TableCell>
                  <TableCell className="text-right font-medium">
                    {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(customer.totalSpend)}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {format(new Date(customer.registeredAt), 'dd/MM/yyyy')}
                  </TableCell>
                  <TableCell>
                    <Button variant="ghost" size="icon" className="h-8 w-8">
                      <Eye className="h-4 w-4 text-muted-foreground" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {filteredCustomers.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                    Không tìm thấy khách hàng nào.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent className="sm:max-w-[600px]">
          <DialogHeader>
            <DialogTitle>Chi tiết khách hàng</DialogTitle>
            <DialogDescription>Thông tin và lịch sử hoạt động</DialogDescription>
          </DialogHeader>
          
          {selectedCustomer && (
            <div className="space-y-6">
              <div className="flex justify-between items-start">
                <div>
                  <h3 className="text-xl font-bold">{selectedCustomer.name}</h3>
                  <p className="text-muted-foreground">{selectedCustomer.phone}</p>
                </div>
                <Badge variant="outline" className={`px-3 py-1 text-sm capitalize ${getTierColor(selectedCustomer.tier)}`}>
                  Thành viên {selectedCustomer.tier}
                </Badge>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <Card className="bg-muted/30">
                  <CardContent className="p-4 space-y-1">
                    <p className="text-sm text-muted-foreground">Số dư ví (VNĐ)</p>
                    <p className="text-2xl font-bold text-primary">
                      {new Intl.NumberFormat('vi-VN').format(selectedCustomer.walletBalance)}
                    </p>
                  </CardContent>
                </Card>
                <Card className="bg-muted/30">
                  <CardContent className="p-4 space-y-1">
                    <p className="text-sm text-muted-foreground">Điểm tích lũy</p>
                    <p className="text-2xl font-bold text-amber-600">{selectedCustomer.points}</p>
                  </CardContent>
                </Card>
              </div>

              <div className="space-y-2">
                <h4 className="font-semibold text-sm uppercase tracking-wider text-muted-foreground">Lịch sử gần đây</h4>
                <div className="border rounded-md divide-y">
                  {[1, 2, 3].map(i => (
                    <div key={i} className="p-3 flex justify-between items-center text-sm hover:bg-muted/20">
                      <div>
                        <p className="font-medium">Rửa xe tự phục vụ - Trạm {i}</p>
                        <p className="text-muted-foreground text-xs">{format(new Date(), 'dd/MM/yyyy HH:mm')}</p>
                      </div>
                      <span className="font-medium text-destructive">-50,000đ</span>
                    </div>
                  ))}
                </div>
              </div>
              
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setIsModalOpen(false)}>Đóng</Button>
                <Button>Nạp tiền ví</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
