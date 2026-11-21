import { Link } from "wouter";
import {
  ArrowUpRight,
  Banknote,
  Camera,
  CircleHelp,
  Cpu,
  ShieldAlert,
  Wrench,
} from "lucide-react";
import { BranchCustomerLookup } from "./BranchCustomerLookup";

const modules = [
  {
    title: "Camera và nhận diện biển số",
    category: "Tiếp nhận xe",
    icon: Camera,
    status: "Chưa kết nối camera",
    detail:
      "Nhân viên có thể nhập biển số thủ công trong màn hình điều phối. Không có dữ liệu nhận diện giả.",
  },
  {
    title: "Cổng thanh toán",
    category: "Thu ngân",
    icon: Banknote,
    status: "Chưa kết nối cổng",
    detail:
      "Có thể ghi nhận thanh toán tiền mặt trong quy trình vận hành. Giao dịch trực tuyến và QR chưa được tích hợp.",
  },
  {
    title: "Máy rửa và thiết bị",
    category: "Thiết bị tại trạm",
    icon: Cpu,
    status: "Chưa kết nối thiết bị",
    detail:
      "Trạng thái các bước rửa được cập nhật qua API vận hành; điều khiển máy và giám sát cảm biến chưa khả dụng.",
  },
];

export function StaffSupportPage() {
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-6 sm:px-7 sm:py-8">
      <header className="mb-7">
        <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#78cfc2]">SmartWash / Hỗ trợ tại trạm</p>
        <div className="mt-2 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div><h1 className="text-3xl font-semibold tracking-tight text-[#edf7f5]">Công cụ hỗ trợ</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-[#9cb4b0]">Tra cứu hồ sơ tại chi nhánh được cấp quyền; các tích hợp camera, thanh toán trực tuyến và máy rửa được ghi rõ trạng thái.</p></div>
          <Link href="/staff" className="inline-flex w-fit items-center gap-2 rounded-lg bg-[#37d6c2] px-4 py-2.5 text-sm font-bold text-[#0c1820] hover:bg-[#57e4d1]">Mở điều phối <ArrowUpRight size={15} /></Link>
        </div>
      </header>

      <div className="mb-5 flex items-start gap-3 rounded-xl border border-[#1d4e49] bg-[#112522] p-4 text-sm text-[#a6d7cf]">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
        <p className="leading-6">Kết quả tra cứu giới hạn theo lịch sử rửa tại chi nhánh đã chọn. Số điện thoại được che bớt; email, số dư ví và lịch sử của chi nhánh khác không hiển thị.</p>
      </div>

      <BranchCustomerLookup />

      <section className="grid gap-4 md:grid-cols-2" aria-label="Trạng thái công cụ hỗ trợ">
        {modules.map(({ title, category, icon: Icon, status, detail }) => (
          <article key={title} className="rounded-2xl border border-[#2b4549] bg-[#111d21] p-5 sm:p-6" data-testid={`support-module-${title}`}>
            <div className="flex items-start justify-between gap-4">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#1a3438] text-[#80d9ca]"><Icon size={19} /></span>
              <span className="rounded-full border border-[#5c5034] bg-[#242117] px-2.5 py-1 text-[10px] font-bold text-[#ddc982]">{status}</span>
            </div>
            <p className="mt-5 text-[10px] font-bold uppercase tracking-[.16em] text-[#78cfc2]">{category}</p>
            <h2 className="mt-1 text-lg font-semibold text-[#edf7f5]">{title}</h2>
            <p className="mt-2 text-sm leading-6 text-[#9cb4b0]">{detail}</p>
          </article>
        ))}
      </section>

      <section className="mt-5 rounded-2xl border border-[#2b4549] bg-[#111d21] p-5 sm:p-6">
        <div className="flex items-start gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1a3438] text-[#80d9ca]"><Wrench size={18} /></span><div><h2 className="font-semibold text-[#edf7f5]">Đang dùng được</h2><p className="mt-1 text-sm leading-6 text-[#9cb4b0]">Tiếp nhận xe, xác nhận dịch vụ, theo dõi trạng thái rửa, kiểm tra chất lượng và ghi nhận bàn giao đều sử dụng API vận hành hiện có.</p><Link href="/staff/technician" className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-[#68d9c7] hover:text-[#a0f0e4]">Mở quy trình kỹ thuật <ArrowUpRight size={14} /></Link></div><CircleHelp className="ml-auto hidden h-5 w-5 text-[#5c7e7a] sm:block" /></div>
      </section>
    </div>
  );
}

export default StaffSupportPage;
