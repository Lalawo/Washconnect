import { CarFront, Tags, UsersRound } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { isPartner, Module, PageHeading, Panel, usePortalAuth } from "@/components/portal/PortalPrimitives";

const moduleDetails = {
  customerVehicle: {
    title: "Customer & Vehicle",
    eyebrow: "Partner Portal / Master data",
    description: "Tra cứu khách hàng và phương tiện từng sử dụng dịch vụ trong phạm vi đối tác.",
    status: "Chưa có API tra cứu khách hàng và phương tiện theo đối tác.",
    detail: "Master khách hàng và phương tiện hiện được bảo vệ ở cấp nền tảng. Portal đối tác chưa có endpoint giới hạn dữ liệu theo trạm, nên màn hình này không truy vấn master toàn hệ thống.",
    Icon: CarFront,
  },
  programsPackages: {
    title: "Programs & Packages",
    eyebrow: "Partner Portal / Product",
    description: "Danh mục chương trình và gói bán được áp dụng tại các trạm của đối tác.",
    status: "Chưa có API chương trình và gói theo phạm vi đối tác.",
    detail: "Danh mục hiện do Super Admin quản lý. Chưa hiển thị dữ liệu mẫu và chưa cho phép thay đổi áp dụng hoặc giá từ portal đối tác.",
    Icon: Tags,
  },
  staff: {
    title: "Staff",
    eyebrow: "Partner Portal / Team",
    description: "Quản lý nhân sự, vai trò và quyền truy cập tại các địa điểm được phân công.",
    status: "Chưa có API danh sách nhân sự theo đối tác.",
    detail: "API nhân sự hiện không cung cấp phạm vi đối tác. Màn hình chưa đọc hoặc ghi dữ liệu nhân viên để tránh hiển thị chéo tổ chức.",
    Icon: UsersRound,
  },
} satisfies Record<string, {
  title: string;
  eyebrow: string;
  description: string;
  status: string;
  detail: string;
  Icon: LucideIcon;
}>;

export type PartnerModuleStatusKey = keyof typeof moduleDetails;

export function PartnerModuleStatusPage({ module }: { module: PartnerModuleStatusKey }) {
  const { auth } = usePortalAuth();
  const content = moduleDetails[module];
  const Icon = content.Icon;

  return (
    <Module>
      <PageHeading eyebrow={content.eyebrow} title={content.title} description={content.description} />
      {!isPartner(auth) ? (
        <Panel className="p-6" data-testid={`partner-module-${module}`}>
          <p className="text-sm font-semibold text-[#334b4d]">Màn hình này chỉ dành cho tài khoản đối tác.</p>
        </Panel>
      ) : (
        <Panel className="max-w-3xl p-5 sm:p-6" data-testid={`partner-module-${module}`}>
          <div className="flex items-start gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#fff5df] text-[#9b7430]">
              <Icon className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <span className="inline-flex rounded-full border border-[#ead7a8] bg-[#fff8e9] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.1em] text-[#876a2c]">
                Chưa kết nối API
              </span>
              <h2 className="mt-3 text-base font-semibold text-[#304649]">{content.status}</h2>
              <p className="mt-2 text-sm leading-6 text-[#718481]">{content.detail}</p>
            </div>
          </div>
          <div className="mt-5 flex items-center gap-2 border-t border-[#e6ece9] pt-4 text-xs text-[#82918f]">
            <span className="h-2 w-2 rounded-full bg-[#d5a94f]" />
            Chưa đọc hoặc ghi dữ liệu từ màn hình này.
          </div>
        </Panel>
      )}
    </Module>
  );
}
