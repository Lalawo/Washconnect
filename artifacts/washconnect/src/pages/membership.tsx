import { useState } from "react";
import { mockMemberships } from "@/lib/mockData";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Search, CreditCard } from "lucide-react";
import { format } from "date-fns";

export default function Membership() {
  const [searchQuery, setSearchQuery] = useState("");

  const filteredMemberships = mockMemberships.filter(m => 
    m.customerName.toLowerCase().includes(searchQuery.toLowerCase()) || 
    m.cardNumber.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const stats = {
    total: mockMemberships.length,
    active: mockMemberships.filter(m => m.status === 'active').length,
    expired: mockMemberships.filter(m => m.status === 'expired').length,
  };

  return (
    <div className="flex flex-col h-full gap-6 animate-in fade-in duration-300">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Thẻ thành viên</h1>
        <p className="text-muted-foreground mt-1">Quản lý thẻ vật lý và thẻ ảo của khách hàng.</p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardContent className="p-6 flex items-center gap-4">
            <div className="p-3 bg-primary/10 rounded-full text-primary">
              <CreditCard className="h-6 w-6" />
            </div>
            <div>
              <p className="text-sm font-medium text-muted-foreground">Tổng thẻ đã phát hành</p>
              <p className="text-3xl font-bold">{stats.total}</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-6 flex items-center gap-4">
            <div className="p-3 bg-emerald-500/10 rounded-full text-emerald-600">
              <CreditCard className="h-6 w-6" />
            </div>
            <div>
              <p className="text-sm font-medium text-muted-foreground">Đang hoạt động</p>
              <p className="text-3xl font-bold text-emerald-600">{stats.active}</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-6 flex items-center gap-4">
            <div className="p-3 bg-destructive/10 rounded-full text-destructive">
              <CreditCard className="h-6 w-6" />
            </div>
            <div>
              <p className="text-sm font-medium text-muted-foreground">Hết hạn / Khóa</p>
              <p className="text-3xl font-bold text-destructive">{stats.expired + mockMemberships.filter(m=>m.status==='suspended').length}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="flex-1 flex flex-col overflow-hidden">
        <div className="p-4 border-b bg-muted/20">
          <div className="relative w-full md:w-96">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input 
              placeholder="Tìm theo mã thẻ, tên khách hàng..." 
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
                <TableHead>Mã thẻ</TableHead>
                <TableHead>Khách hàng</TableHead>
                <TableHead>Hạng thẻ</TableHead>
                <TableHead>Ngày phát hành</TableHead>
                <TableHead>Ngày hết hạn</TableHead>
                <TableHead>Trạng thái</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredMemberships.map((card) => (
                <TableRow key={card.id}>
                  <TableCell className="font-mono font-medium">{card.cardNumber}</TableCell>
                  <TableCell>{card.customerName}</TableCell>
                  <TableCell className="capitalize">{card.tier}</TableCell>
                  <TableCell>{format(new Date(card.issuedAt), 'dd/MM/yyyy')}</TableCell>
                  <TableCell>{format(new Date(card.expiresAt), 'dd/MM/yyyy')}</TableCell>
                  <TableCell>
                    <Badge variant={card.status === 'active' ? 'default' : 'destructive'} 
                           className={card.status === 'active' ? 'bg-emerald-500 hover:bg-emerald-600' : ''}>
                      {card.status === 'active' ? 'Hoạt động' : card.status === 'expired' ? 'Hết hạn' : 'Đã khóa'}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  );
}
