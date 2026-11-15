import { useMemo, useState } from "react";
import { getListStaffQueryKey, useListStaff, type StaffListItem } from "@workspace/api-client-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Search } from "lucide-react";
import { MetricCard, ModuleHeader } from "./modules/shared";
import { formatDateTime, getApiError } from "./modules/shared-utils";

const roleLabels: Record<string, string> = {
  admin: "Quản trị viên",
  supervisor: "Giám sát vùng",
  technician: "Kỹ thuật viên",
};

function roleClass(role: string) {
  return {
    admin: "border-violet-200 bg-violet-50 text-violet-700",
    supervisor: "border-blue-200 bg-blue-50 text-blue-700",
    technician: "border-slate-200 bg-slate-100 text-slate-700",
  }[role] ?? "border-slate-200 bg-slate-100 text-slate-700";
}

export default function Staff() {
  const [searchQuery, setSearchQuery] = useState("");
  const staffQuery = useListStaff({
    query: { queryKey: getListStaffQueryKey(), refetchInterval: 30000 },
  });
  const staff = staffQuery.data ?? [];
  const filtered = useMemo(() => {
    const search = searchQuery.trim().toLowerCase();
    if (!search) return staff;
    return staff.filter((member: StaffListItem) =>
      member.name.toLowerCase().includes(search)
      || member.phone.includes(search)
      || member.role.toLowerCase().includes(search)
      || (member.email ?? "").toLowerCase().includes(search),
    );
  }, [searchQuery, staff]);
  const rolesCount = new Set(staff.map((member) => member.role)).size;

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <ModuleHeader
        eyebrow="Nhân sự · Tài khoản"
        title="Nhân sự"
        description="Danh bạ tài khoản nhân sự đã đăng ký. Phân quyền và trạng thái hoạt động chưa được lưu trong hệ thống."
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <MetricCard label="Tài khoản nhân sự" value={staff.length} note="Không gồm tài khoản khách hàng" />
        <MetricCard label="Nhóm vai trò" value={rolesCount} note="Theo vai trò đã lưu" color="green" />
      </div>
      <Card className="overflow-hidden rounded-xl border-slate-200">
        <div className="border-b bg-white p-4">
          <div className="relative w-full max-w-xl">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Tìm theo tên, điện thoại, email hoặc vai trò..."
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              className="pl-9"
              aria-label="Tìm nhân sự"
            />
          </div>
        </div>
        {staffQuery.isError ? (
          <div role="alert" className="p-6 text-sm text-rose-700">{getApiError(staffQuery.error)}</div>
        ) : staffQuery.isLoading ? (
          <div className="p-8 text-center text-sm text-slate-500">Đang tải danh sách nhân sự…</div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nhân sự</TableHead>
                  <TableHead>Điện thoại</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Vai trò</TableHead>
                  <TableHead>Ngày tạo tài khoản</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((member) => (
                  <TableRow key={member.id}>
                    <TableCell className="font-semibold">{member.name}</TableCell>
                    <TableCell>{member.phone}</TableCell>
                    <TableCell className="text-slate-500">{member.email || "—"}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={roleClass(member.role)}>
                        {roleLabels[member.role] ?? member.role}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-slate-500">{formatDateTime(member.createdAt)}</TableCell>
                  </TableRow>
                ))}
                {!filtered.length && (
                  <TableRow>
                    <TableCell colSpan={5} className="h-28 text-center text-slate-500">
                      {staff.length ? "Không tìm thấy tài khoản phù hợp." : "Chưa có tài khoản nhân sự trong hệ thống."}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>
    </div>
  );
}
