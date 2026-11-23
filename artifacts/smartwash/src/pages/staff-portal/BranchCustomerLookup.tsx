import { useEffect, useState } from "react";
import {
  getGetBranchCustomerDetailQueryKey,
  getListBranchCustomersQueryKey,
  getListBranchesQueryKey,
  useGetBranchCustomerDetail,
  useListBranches,
  useListBranchCustomers,
  type BranchCustomerDetail,
} from "@workspace/api-client-react";
import { ContactRound, LoaderCircle, RefreshCw, Search, UserRound } from "lucide-react";

const tierLabels: Record<string, string> = {
  bronze: "Đồng",
  silver: "Bạc",
  gold: "Vàng",
  platinum: "Bạch kim",
};

const sessionStatusLabels: Record<string, string> = {
  active: "Đang rửa",
  paused: "Tạm dừng",
  completed: "Hoàn tất",
  cancelled: "Đã hủy",
};

const membershipStatusLabels: Record<string, string> = {
  active: "Còn hiệu lực",
  suspended: "Tạm khóa",
  expired: "Hết hạn",
};

const vehicleLabels: Record<string, string> = {
  motorcycle: "Xe máy",
  car: "Ô tô",
  commercial: "Xe thương mại",
};

const modeLabels: Record<string, string> = {
  manual: "Rửa thủ công",
  self: "Tự phục vụ",
  automatic: "Tự động",
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(value));
}

export function BranchCustomerLookup() {
  const branchesQuery = useListBranches({ query: { queryKey: getListBranchesQueryKey(), retry: 1 } });
  const branches = branchesQuery.data ?? [];
  const [selectedBranchId, setSelectedBranchId] = useState<number | null>(null);
  const activeBranch = branches.find((branch) => branch.id === selectedBranchId) ?? branches[0];
  const branchId = activeBranch?.id;
  const [search, setSearch] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);
  const query = search.trim();

  useEffect(() => {
    setSelectedCustomerId(null);
  }, [branchId]);

  const customersQuery = useListBranchCustomers(
    { branchId: branchId ?? 0, q: query },
    {
      query: {
        queryKey: getListBranchCustomersQueryKey({ branchId: branchId ?? 0, q: query }),
        enabled: Boolean(branchId) && query.length >= 2,
        retry: 1,
      },
    },
  );
  const detailQuery = useGetBranchCustomerDetail(
    { branchId: branchId ?? 0, customerId: selectedCustomerId ?? 0 },
    {
      query: {
        queryKey: getGetBranchCustomerDetailQueryKey({
          branchId: branchId ?? 0,
          customerId: selectedCustomerId ?? 0,
        }),
        enabled: Boolean(branchId && selectedCustomerId),
        retry: 1,
      },
    },
  );

  return (
    <section className="mb-5 rounded-2xl border border-[#2b4549] bg-[#111d21] p-5 sm:p-6" aria-labelledby="customer-lookup-title">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#78cfc2]">Hồ sơ đã có lịch sử tại trạm</p>
          <h2 id="customer-lookup-title" className="mt-1 text-xl font-semibold text-[#edf7f5]">Tra cứu khách hàng</h2>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-[#9cb4b0]">
            Kết quả chỉ gồm khách đã có lượt rửa tại chi nhánh được chọn. Số điện thoại được ẩn một phần.
          </p>
        </div>
        {branches.length > 1 && (
          <label className="block w-full max-w-xs text-xs font-semibold text-[#b7cbc7]">
            Chi nhánh
            <select
              value={branchId ?? ""}
              onChange={(event) => setSelectedBranchId(Number(event.target.value))}
              className="mt-1.5 w-full rounded-lg border border-[#365358] bg-[#0b171a] px-3 py-2.5 text-sm text-[#edf7f5] outline-none focus:border-[#37d6c2]"
              data-testid="customer-lookup-branch"
            >
              {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </select>
          </label>
        )}
      </div>

      {branchesQuery.isLoading ? (
        <div className="mt-5 flex items-center gap-2 text-sm text-[#9cb4b0]"><LoaderCircle className="h-4 w-4 animate-spin" />Đang tải chi nhánh được cấp quyền...</div>
      ) : branchesQuery.isError ? (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#684246] bg-[#271b1d] p-4 text-sm text-[#f0b7b7]" role="alert">
          <span>Không tải được danh sách chi nhánh.</span>
          <button className="inline-flex items-center gap-2 font-semibold" onClick={() => void branchesQuery.refetch()}><RefreshCw size={14} /> Thử lại</button>
        </div>
      ) : branches.length === 0 ? (
        <div className="mt-5 rounded-xl border border-[#584d32] bg-[#211f17] p-4 text-sm leading-6 text-[#d8c997]">
          Tài khoản chưa được cấp quyền tại chi nhánh nào. Hãy nhờ quản trị viên gán phạm vi trước khi tra cứu.
        </div>
      ) : (
        <>
          <label className="mt-5 flex items-center gap-3 rounded-xl border border-[#365358] bg-[#0b171a] px-4 py-3 focus-within:border-[#37d6c2]">
            <Search className="h-4 w-4 shrink-0 text-[#78cfc2]" />
            <span className="sr-only">Tìm theo tên hoặc số điện thoại</span>
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Nhập ít nhất 2 ký tự tên hoặc số điện thoại"
              className="min-w-0 flex-1 bg-transparent text-sm text-[#edf7f5] outline-none placeholder:text-[#718985]"
              autoComplete="off"
              data-testid="customer-lookup-search"
            />
          </label>

          {query.length < 2 ? (
            <p className="mt-3 text-xs text-[#718985]">Nhập thêm ký tự để bắt đầu tra cứu.</p>
          ) : customersQuery.isLoading ? (
            <div className="mt-4 flex items-center gap-2 text-sm text-[#9cb4b0]"><LoaderCircle className="h-4 w-4 animate-spin" />Đang tìm hồ sơ trong phạm vi chi nhánh...</div>
          ) : customersQuery.isError ? (
            <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-[#684246] bg-[#271b1d] p-4 text-sm text-[#f0b7b7]" role="alert">
              <span>Không thể tra cứu hồ sơ tại chi nhánh này.</span>
              <button className="inline-flex shrink-0 items-center gap-2 font-semibold" onClick={() => void customersQuery.refetch()}><RefreshCw size={14} /> Thử lại</button>
            </div>
          ) : customersQuery.data?.length ? (
            <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(260px,.9fr)_minmax(0,1.4fr)]">
              <div className="space-y-2" aria-label="Kết quả tra cứu">
                {customersQuery.data.map((customer) => (
                  <button
                    type="button"
                    key={customer.id}
                    onClick={() => setSelectedCustomerId(customer.id)}
                    aria-pressed={selectedCustomerId === customer.id}
                    className={`w-full rounded-xl border p-4 text-left transition ${selectedCustomerId === customer.id ? "border-[#37d6c2] bg-[#173236]" : "border-[#2b4549] bg-[#0d191d] hover:border-[#4a7775]"}`}
                    data-testid={`customer-result-${customer.id}`}
                  >
                    <span className="flex items-start justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-[#edf7f5]">{customer.name}</span>
                        <span className="mt-1 block text-xs text-[#9cb4b0]">{customer.phoneMasked}</span>
                      </span>
                      <span className="rounded-full bg-[#1a3438] px-2 py-1 text-[10px] font-bold text-[#80d9ca]">{tierLabels[customer.membershipTier] ?? customer.membershipTier}</span>
                    </span>
                    <span className="mt-3 flex justify-between gap-2 text-[11px] text-[#829c98]">
                      <span>{customer.visitsAtBranch} lượt tại trạm</span>
                      <span>{customer.lastVisitAtBranch ? formatDate(customer.lastVisitAtBranch) : "Chưa có lượt rửa"}</span>
                    </span>
                  </button>
                ))}
              </div>

              <CustomerDetailPanel
                detail={detailQuery.data}
                isLoading={detailQuery.isLoading}
                isError={detailQuery.isError}
                onRetry={() => void detailQuery.refetch()}
                hasSelection={Boolean(selectedCustomerId)}
              />
            </div>
          ) : (
            <div className="mt-4 rounded-xl border border-[#2b4549] bg-[#0d191d] p-5 text-sm text-[#9cb4b0]" role="status">
              Không tìm thấy khách có lịch sử tại chi nhánh này. Khách chưa có hồ sơ liên kết vẫn có thể được tiếp nhận theo quy trình khách vãng lai.
            </div>
          )}
        </>
      )}
    </section>
  );
}

function CustomerDetailPanel({
  detail,
  isLoading,
  isError,
  onRetry,
  hasSelection,
}: {
  detail: BranchCustomerDetail | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  hasSelection: boolean;
}) {
  if (!hasSelection) {
    return (
      <div className="flex min-h-48 flex-col items-center justify-center rounded-xl border border-dashed border-[#365358] bg-[#0d191d] p-6 text-center">
        <UserRound className="h-8 w-8 text-[#5c7e7a]" />
        <p className="mt-3 text-sm font-semibold text-[#b7cbc7]">Chọn hồ sơ để xem chi tiết</p>
        <p className="mt-1 max-w-sm text-xs leading-5 text-[#718985]">Thông tin hiển thị chỉ gồm hội viên và lượt rửa tại chi nhánh đang chọn.</p>
      </div>
    );
  }
  if (isLoading) {
    return <div className="flex min-h-48 items-center justify-center gap-2 rounded-xl border border-[#2b4549] bg-[#0d191d] text-sm text-[#9cb4b0]"><LoaderCircle className="h-4 w-4 animate-spin" />Đang tải hồ sơ...</div>;
  }
  if (isError || !detail) {
    return <div className="flex min-h-48 items-center justify-between gap-3 rounded-xl border border-[#684246] bg-[#271b1d] p-4 text-sm text-[#f0b7b7]" role="alert"><span>Không thể mở hồ sơ này trong phạm vi hiện tại.</span><button className="inline-flex shrink-0 items-center gap-2 font-semibold" onClick={onRetry}><RefreshCw size={14} /> Thử lại</button></div>;
  }

  return (
    <div className="rounded-xl border border-[#2b4549] bg-[#0d191d] p-4 sm:p-5" data-testid="customer-lookup-detail">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#1a3438] text-[#80d9ca]"><ContactRound size={18} /></span>
          <div><h3 className="font-semibold text-[#edf7f5]">{detail.name}</h3><p className="mt-0.5 text-xs text-[#9cb4b0]">{detail.phoneMasked}</p></div>
        </div>
        <span className="rounded-full border border-[#365358] px-2.5 py-1 text-[10px] font-bold text-[#80d9ca]">{tierLabels[detail.membershipTier] ?? detail.membershipTier}</span>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <Metric label="Lượt tại chi nhánh" value={String(detail.visitsAtBranch)} />
        <Metric label="Điểm thành viên" value={String(detail.points ?? detail.membership?.points ?? 0)} />
      </div>

      {detail.membership && (
        <div className="mt-4 rounded-lg border border-[#2b4549] bg-[#111d21] p-3">
          <p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#78cfc2]">Thẻ hội viên</p>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#edf7f5]">{tierLabels[detail.membership.tier] ?? detail.membership.tier} · {membershipStatusLabels[detail.membership.status] ?? detail.membership.status}</span>
            <span className="text-[#9cb4b0]">{detail.membership.totalWashes} lượt đã dùng</span>
          </div>
          <p className="mt-1 text-[11px] text-[#829c98]">
            Áp dụng: {detail.membership.coveredVehicleTypes.map((value) => vehicleLabels[value] ?? value).join(", ")} · {detail.membership.coveredModes.map((value) => modeLabels[value] ?? value).join(", ")}
          </p>
          {detail.membership.expiryDate && <p className="mt-1 text-[11px] text-[#829c98]">Hết hạn: {formatDate(detail.membership.expiryDate)}</p>}
        </div>
      )}

      <div className="mt-4">
        <div className="mb-2 flex items-center justify-between gap-3">
          <h4 className="text-xs font-semibold text-[#d6e5e1]">Lịch sử tại chi nhánh này</h4>
          <span className="text-[10px] text-[#718985]">Cập nhật gần nhất {formatDate(detail.lastVisitAtBranch)}</span>
        </div>
        <div className="space-y-2">
          {detail.recentWashSessions.map((session) => (
            <div key={session.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#233a3e] px-3 py-2.5">
              <div>
                <p className="text-xs font-semibold text-[#edf7f5]">{session.plateNumber || "Chưa ghi biển số"}</p>
                <p className="mt-0.5 text-[10px] text-[#829c98]">{modeLabels[session.currentMode ?? ""] ?? session.currentMode ?? "Chưa rõ hình thức"} · {formatDate(session.startTime)}</p>
              </div>
              <span className="rounded-full bg-[#1a3438] px-2 py-1 text-[10px] font-semibold text-[#9fcec6]">{sessionStatusLabels[session.status] ?? session.status}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="rounded-lg border border-[#233a3e] bg-[#111d21] p-3"><p className="text-[10px] text-[#829c98]">{label}</p><p className="mt-1 text-sm font-bold text-[#edf7f5]">{value}</p></div>;
}

export default BranchCustomerLookup;
