import { useState } from "react";
import { mockStaff } from "@/lib/mockData";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Search, Plus, UserSquare2, Edit2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { format } from "date-fns";

export default function Staff() {
  const [searchQuery, setSearchQuery] = useState("");

  const filteredStaff = mockStaff.filter(s => 
    s.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
    s.role.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const getRoleLabel = (role: string) => {
    switch(role) {
      case 'admin': return 'Quản trị viên';
      case 'supervisor': return 'Giám sát vùng';
      case 'technician': return 'Kỹ thuật viên';
      default: return role;
    }
  };

  const getRoleColor = (role: string) => {
    switch(role) {
      case 'admin': return 'bg-purple-100 text-purple-700 border-purple-200';
      case 'supervisor': return 'bg-blue-100 text-blue-700 border-blue-200';
      case 'technician': return 'bg-slate-100 text-slate-700 border-slate-200';
      default: return '';
    }
  }

  return (
    <div className="flex flex-col h-full gap-6 animate-in fade-in duration-300">
      <div className="flex justify-between items-end">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Nhân sự</h1>
          <p className="text-muted-foreground mt-1">Quản lý tài khoản và phân quyền nhân viên.</p>
        </div>
        <Button>
          <Plus className="h-4 w-4 mr-2" /> Thêm nhân viên
        </Button>
      </div>

      <Card className="flex-1 flex flex-col overflow-hidden">
        <div className="p-4 border-b bg-muted/20">
          <div className="relative w-full md:w-96">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input 
              placeholder="Tìm theo tên, chức vụ..." 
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
                <TableHead>Họ và tên</TableHead>
                <TableHead>Số điện thoại</TableHead>
                <TableHead>Chức vụ</TableHead>
                <TableHead>Trạm quản lý</TableHead>
                <TableHead>Đăng nhập cuối</TableHead>
                <TableHead>Trạng thái</TableHead>
                <TableHead className="w-[50px]"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredStaff.map((person) => (
                <TableRow key={person.id}>
                  <TableCell className="font-medium">
                    <div className="flex items-center gap-2">
                      <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center text-primary">
                        <UserSquare2 className="h-4 w-4" />
                      </div>
                      {person.name}
                    </div>
                  </TableCell>
                  <TableCell>{person.phone}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className={getRoleColor(person.role)}>
                      {getRoleLabel(person.role)}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {person.assignedStationName || 'Toàn hệ thống'}
                  </TableCell>
                  <TableCell className="text-sm">
                    {format(new Date(person.lastLogin), 'dd/MM/yyyy HH:mm')}
                  </TableCell>
                  <TableCell>
                    <Badge variant={person.status === 'active' ? 'default' : 'secondary'} 
                           className={person.status === 'active' ? 'bg-emerald-500 hover:bg-emerald-600' : ''}>
                      {person.status === 'active' ? 'Hoạt động' : 'Đã khóa'}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Button variant="ghost" size="icon" className="h-8 w-8">
                      <Edit2 className="h-4 w-4 text-muted-foreground" />
                    </Button>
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
