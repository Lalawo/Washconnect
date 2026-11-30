import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { UserMinus, UserPlus, Users } from "lucide-react";
import {
  getGetLocationStaffQueryKey,
  getGetSiteSetupProgressQueryKey,
  useAssignLocationStaff,
  useGetLocationStaff,
  useRemoveLocationStaff,
} from "@workspace/api-client-react";

const roleLabels: Record<string, string> = {
  location_manager: "Quản lý trạm",
  receptionist: "Lễ tân",
  cashier: "Thu ngân",
  staff: "Nhân viên vận hành",
  technician: "Kỹ thuật viên",
};

export function SiteStaffPanel({ locationId }: { locationId: string }) {
  const client = useQueryClient();
  const queryKey = getGetLocationStaffQueryKey(locationId);
  const staffQuery = useGetLocationStaff(locationId, {
    query: { queryKey, enabled: Boolean(locationId) },
  });
  const assignStaff = useAssignLocationStaff();
  const removeStaff = useRemoveLocationStaff();
  const [userId, setUserId] = useState("");
  const [roleCode, setRoleCode] = useState("receptionist");
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);

  const refreshStaff = () => {
    void client.invalidateQueries({ queryKey });
    void client.invalidateQueries({ queryKey: getGetSiteSetupProgressQueryKey(locationId) });
  };
  const assign = () => {
    if (!userId || !roleCode) return;
    assignStaff.mutate({ locationId, data: { userId, roleCode: roleCode as "location_manager" | "receptionist" | "cashier" | "technician" } }, {
      onSuccess: () => {
        refreshStaff();
        setUserId("");
        setIsError(false);
        setMessage("Đã gán nhân sự vào phạm vi trạm và ghi nhật ký.");
      },
      onError: (error) => {
        setIsError(true);
        setMessage(error instanceof Error ? error.message : "Không thể gán nhân sự.");
      },
    });
  };
  const remove = (staffUserId: string, name: string) => {
    if (!window.confirm(`Kết thúc quyền truy cập trạm của ${name}?`)) return;
    removeStaff.mutate({ locationId, userId: staffUserId }, {
      onSuccess: () => {
        refreshStaff();
        setIsError(false);
        setMessage("Đã kết thúc quyền tại trạm. Vai trò ở đối tác hoặc trạm khác không bị thay đổi.");
      },
      onError: (error) => {
        setIsError(true);
        setMessage(error instanceof Error ? error.message : "Không thể kết thúc phân công.");
      },
    });
  };

  return (
    <section className="rounded-xl border border-[#e2eae5] bg-[#fbfdfb] p-4" aria-label="Phân công nhân sự trạm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 font-mono text-[9px] font-semibold uppercase tracking-[.13em] text-[#558274]"><Users size={13} /> Staff scope</p>
          <h3 className="mt-1 text-sm font-bold text-[#2e4946]">Nhân sự vận hành tại trạm</h3>
          <p className="mt-1 max-w-2xl text-[10px] leading-4 text-[#81918a]">Chỉ gán tài khoản đang hoạt động. Partner Admin chỉ thấy người đã thuộc đối tác của trạm; tạo tài khoản mới tại Quản lý truy cập.</p>
        </div>
        <span className="rounded-full border border-[#d9e7df] bg-white px-2.5 py-1 text-[9px] font-semibold text-[#668078]">{staffQuery.data?.staff.length ?? 0} phân công</span>
      </div>

      {staffQuery.isLoading ? <div className="mt-3 h-16 animate-pulse rounded-lg bg-[#edf3ef]" />
        : staffQuery.isError ? <div className="mt-3 rounded-lg border border-[#efd5ce] bg-[#fff8f4] p-3 text-[10px] text-[#965d50]">
          Không tải được danh sách nhân sự.
          <button type="button" onClick={() => void staffQuery.refetch()} className="ml-2 font-semibold underline">Thử tải lại</button>
        </div>
          : <div className="mt-3 grid gap-3 xl:grid-cols-[.9fr_1.1fr]">
            <div className="rounded-lg border border-[#e4ece7] bg-white p-3">
              <h4 className="text-[10px] font-bold text-[#45645a]">Gán tài khoản hiện có</h4>
              <label className="mt-2 block text-[9px] font-semibold text-[#788981]">Tài khoản</label>
              <select value={userId} onChange={(event) => setUserId(event.target.value)} className="mt-1 min-h-9 w-full rounded-md border border-[#d6e3da] bg-white px-2 text-[10px] text-[#38524e]">
                <option value="">Chọn người dùng</option>
                {(staffQuery.data?.availableUsers ?? []).map((user) => <option key={user.id} value={user.id}>{user.name || user.email} · {user.email}</option>)}
              </select>
              <label className="mt-2 block text-[9px] font-semibold text-[#788981]">Vai trò tại trạm</label>
              <select value={roleCode} onChange={(event) => setRoleCode(event.target.value)} className="mt-1 min-h-9 w-full rounded-md border border-[#d6e3da] bg-white px-2 text-[10px] text-[#38524e]">
                {(staffQuery.data?.roleOptions ?? []).map((role) => <option key={role.roleCode} value={role.roleCode}>{roleLabels[role.roleCode] ?? role.roleName}</option>)}
              </select>
              <button type="button" onClick={assign} disabled={!userId || !roleCode || assignStaff.isPending} className="mt-3 inline-flex min-h-9 w-full items-center justify-center gap-2 rounded-lg bg-[#276f68] px-3 text-[10px] font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">
                <UserPlus size={13} />{assignStaff.isPending ? "Đang gán…" : "Gán nhân sự"}
              </button>
              {!staffQuery.data?.availableUsers.length && <p className="mt-2 text-[9px] leading-4 text-[#98845f]">Chưa có tài khoản đủ điều kiện. Hãy tạo/kích hoạt người dùng và gán vào đối tác trước.</p>}
            </div>

            <div className="rounded-lg border border-[#e4ece7] bg-white p-3">
              <h4 className="text-[10px] font-bold text-[#45645a]">Danh sách đang được gán</h4>
              {!staffQuery.data?.staff.length
                ? <p className="mt-2 rounded-md border border-dashed border-[#dce7e0] p-3 text-[10px] text-[#87958e]">Chưa có nhân sự hoạt động tại trạm.</p>
                : <ul className="mt-2 divide-y divide-[#edf1ee]">
                  {staffQuery.data.staff.map((staff, index) => <li key={`${staff.userId}-${staff.roleCode}-${index}`} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0">
                    <div className="min-w-0">
                      <p className="truncate text-[10px] font-semibold text-[#38524e]">{staff.name || staff.email}</p>
                      <p className="truncate text-[9px] text-[#82918a]">{staff.email} · {roleLabels[staff.roleCode] ?? staff.roleName}</p>
                    </div>
                    <button type="button" onClick={() => remove(staff.userId, staff.name || staff.email)} disabled={removeStaff.isPending} className="inline-flex min-h-8 items-center gap-1 rounded-md border border-[#ead8d3] px-2 text-[9px] font-semibold text-[#986353] disabled:opacity-50">
                      <UserMinus size={12} />Kết thúc
                    </button>
                  </li>)}
                </ul>}
            </div>
          </div>}
      {message && <p role={isError ? "alert" : "status"} className={`mt-3 rounded-lg px-3 py-2 text-[10px] ${isError ? "bg-[#fff3ef] text-[#995b4d]" : "bg-[#edf7f0] text-[#397765]"}`}>{message}</p>}
    </section>
  );
}
