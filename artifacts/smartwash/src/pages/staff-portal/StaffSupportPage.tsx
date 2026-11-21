import { Link } from "wouter";
import {
  ArrowUpRight,
  Banknote,
  Camera,
  CircleHelp,
  ContactRound,
  Cpu,
  ShieldAlert,
  Wrench,
} from "lucide-react";

const modules = [
  {
    title: "Tra cứu khách hàng và thành viên",
    category: "Hồ sơ khách hàng",
    icon: ContactRound,
    status: "Chưa mở cho nhân viên",
    detail:
      "Hồ sơ khách hàng và ví cũ chưa gắn chắc với từng địa điểm. Chưa hiển thị để tránh nhân viên nhìn thấy dữ liệu ngoài phạm vi.",
  },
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
          <div><h1 className="text-3xl font-semibold tracking-tight text-[#edf7f5]">Công cụ hỗ trợ</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-[#9cb4b0]">Các màn hình khách hàng cũ vẫn được giữ lại. Trang này cho biết công cụ nào nhân viên có thể dùng an toàn theo phạm vi hiện tại.</p></div>
          <Link href="/staff" className="inline-flex w-fit items-center gap-2 rounded-lg bg-[#37d6c2] px-4 py-2.5 text-sm font-bold text-[#0c1820] hover:bg-[#57e4d1]">Mở điều phối <ArrowUpRight size={15} /></Link>
        </div>
      </header>

      <div className="mb-5 flex items-start gap-3 rounded-xl border border-[#584d32] bg-[#211f17] p-4 text-sm text-[#d8c997]">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
        <p className="leading-6">Các hồ sơ khách hàng cũ chưa gắn với địa điểm vận hành. Chúng tôi chưa mở chức năng tra cứu cho nhân viên cho đến khi API có thể giới hạn dữ liệu theo chi nhánh.</p>
      </div>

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
