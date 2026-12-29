import { useState } from "react";
import { Link } from "wouter";
import {
  getGetMeQueryKey,
  getListBranchesQueryKey,
  useGetMe,
  useListBranches,
} from "@workspace/api-client-react";
import { ArrowRight, Banknote, CircleHelp, FileChartColumn, Settings2, TriangleAlert } from "lucide-react";
import { CashShiftPanel } from "@/components/staff-portal/CashShiftPanel";
import { StaffApprovedRefundsPanel } from "@/components/staff-portal/StaffApprovedRefundsPanel";
import { BranchCustomerLookup } from "./BranchCustomerLookup";

export function StaffCustomersPage() {
  return (
    <main className="mx-auto max-w-7xl px-4 py-6 text-[#eaf4f1] sm:px-6 lg:px-8">
      <header className="mb-5">
        <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#78cfc2]">Wash Site / Hồ sơ tại trạm</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Khách hàng & phương tiện</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[#9cb4b0]">
          Tra cứu hồ sơ đã có lượt sử dụng tại chi nhánh được cấp. Thông tin liên hệ được giới hạn theo quyền.
        </p>
      </header>
      <BranchCustomerLookup />
    </main>
  );
}

export function StaffCashPage() {
  const me = useGetMe({ query: { queryKey: getGetMeQueryKey(), retry: false } });
  const branchesQuery = useListBranches({ query: { queryKey: getListBranchesQueryKey(), retry: 1 } });
  const branches = branchesQuery.data ?? [];
  const [selectedBranchId, setSelectedBranchId] = useState<number | null>(null);
  const activeBranch = branches.find((branch) => branch.id === selectedBranchId) ?? branches[0];
  const canManageCash = me.data?.permissions.includes("operations.write") ?? false;
  const canProcessApprovedRefund = Boolean(
    canManageCash && me.data?.roles.some((role) => role.code === "cashier" || role.code === "location_manager"),
  );

  return (
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 text-[#eaf4f1] sm:px-6 lg:px-8">
      <header className="rounded-2xl border border-[#294449] bg-[#132328] p-5 sm:p-6">
        <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#6dd4c3]">Wash Site / Thu ngân</p>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-semibold"><Banknote size={22} className="text-[#6dd4c3]" />Thanh toán & tiền mặt</h1>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-[#9bb4b0]">
              Ca tiền mặt và sổ giao dịch theo chi nhánh được cấp. Không có dữ liệu ngoài phạm vi của tài khoản.
            </p>
          </div>
          {branches.length > 1 && (
            <label className="min-w-56 space-y-1 text-xs font-semibold text-[#9bb4b0]">
              Điểm làm việc
              <select
                value={activeBranch?.id ?? ""}
                onChange={(event) => setSelectedBranchId(Number(event.target.value))}
                className="h-10 w-full rounded-lg border border-[#365257] bg-[#0e1a1e] px-3 text-sm text-[#edf7f5]"
                data-testid="select-cash-branch"
              >
                {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
              </select>
            </label>
          )}
        </div>
      </header>

      {branchesQuery.isLoading ? (
        <p className="rounded-xl border border-[#2b4549] bg-[#111d21] p-5 text-sm text-[#9cb4b0]" role="status">Đang tải chi nhánh được cấp quyền…</p>
      ) : branchesQuery.isError ? (
        <p className="rounded-xl border border-[#684246] bg-[#271b1d] p-5 text-sm text-[#f0b7b7]" role="alert">Không tải được chi nhánh. Hãy thử lại sau.</p>
      ) : !activeBranch ? (
        <p className="rounded-xl border border-[#584d32] bg-[#211f17] p-5 text-sm leading-6 text-[#d8c997]" role="status">Tài khoản chưa được gán điểm làm việc nên chưa thể mở sổ tiền mặt.</p>
      ) : (
        <>
          <div className="rounded-xl border border-[#2b4549] bg-[#111d21] px-4 py-3 text-xs text-[#9cb4b0]">
            Điểm làm việc: <strong className="text-[#eaf4f1]">{activeBranch.name}</strong>
            {!canManageCash && <span className="ml-2 text-[#ddc982]">· Chế độ chỉ xem</span>}
          </div>
          <CashShiftPanel branchId={activeBranch.id} canManage={canManageCash} />
          <StaffApprovedRefundsPanel branchId={activeBranch.id} canProcess={canProcessApprovedRefund} />
          <p className="rounded-xl border border-[#5c5034] bg-[#242117] px-4 py-3 text-xs leading-5 text-[#ddc982]">
            Chuyển khoản tại kiosk được tự xác nhận khi ngân hàng báo có. Chuyển khoản tại quầy cần thu ngân xác nhận tay.
          </p>
        </>
      )}
    </main>
  );
}

export function StaffModuleStatusPage({ module }: { module: "reports" | "settings" }) {
  const isReports = module === "reports";
  const Icon = isReports ? FileChartColumn : Settings2;

  return (
    <main className="mx-auto max-w-4xl px-4 py-8 text-[#eaf4f1] sm:px-6 lg:py-12">
      <section className="rounded-2xl border border-[#2b4549] bg-[#111d21] p-6 sm:p-8" data-testid={`staff-module-${module}`}>
        <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#355459] bg-[#1a3438] text-[#80d9ca]"><Icon size={21} /></span>
        <p className="mt-5 text-[10px] font-bold uppercase tracking-[.18em] text-[#78cfc2]">Wash Site / {isReports ? "Báo cáo" : "Cấu hình"}</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">{isReports ? "Báo cáo trạm" : "Cài đặt trạm"}</h1>
        <div className="mt-4 inline-flex rounded-full border border-[#6a5d39] bg-[#292518] px-3 py-1 text-[10px] font-bold text-[#e0cd8f]" data-testid={`status-${module}-not-connected`}>
          {isReports ? "Chưa kết nối API báo cáo trạm" : "Nhân viên không có quyền sửa cấu hình trạm"}
        </div>
        <p className="mt-4 max-w-2xl text-sm leading-6 text-[#9cb4b0]">
          {isReports
            ? "Chưa có API báo cáo riêng cho Wash Site. Màn hình không tự tổng hợp số liệu thay cho báo cáo được xác thực; số đơn và dòng tiền vẫn được xem trong các luồng vận hành, thu ngân hiện có."
            : "Thông tin và cấu hình địa điểm được quản lý bởi Partner hoặc Super Admin trong WashConnect. Nhân viên tại trạm chỉ xem và thao tác trong phạm vi được giao."}
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          {isReports ? (
            <Link href="/staff" className="inline-flex items-center gap-2 rounded-lg bg-[#37d6c2] px-4 py-2.5 text-xs font-bold text-[#0c1820] hover:bg-[#57e4d1]" data-testid="link-staff-report-operations">
              Mở tổng quan vận hành <ArrowRight size={14} />
            </Link>
          ) : (
            <Link href="/staff/support" className="inline-flex items-center gap-2 rounded-lg bg-[#37d6c2] px-4 py-2.5 text-xs font-bold text-[#0c1820] hover:bg-[#57e4d1]" data-testid="link-staff-settings-support">
              <CircleHelp size={14} /> Hỗ trợ tại trạm
            </Link>
          )}
          <Link href="/staff/incidents" className="inline-flex items-center gap-2 rounded-lg border border-[#365257] px-4 py-2.5 text-xs font-semibold text-[#b7cbc7] hover:bg-white/5" data-testid={`link-${module}-incidents`}>
            <TriangleAlert size={14} /> Sự cố tại trạm
          </Link>
        </div>
      </section>
    </main>
  );
}
