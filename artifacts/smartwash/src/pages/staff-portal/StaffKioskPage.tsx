import { useState } from "react";
import {
  getGetOperationLocationContextQueryKey,
  getGetStationQueryKey,
  getListBranchesQueryKey,
  serverMessage,
  useGetOperationLocationContext,
  useGetStation,
  useListBranches,
} from "@workspace/api-client-react";
import { StationLive } from "@workspace/station-ui";

const NOTE = "rounded-xl border border-[#2b4549] bg-[#111d21] p-5 text-sm leading-6 text-[#9cb4b0]";

/** Kiosk work for the person standing at the station; settings stay in the management portal. */
export function StaffKioskPage() {
  const branches = useListBranches({ query: { queryKey: getListBranchesQueryKey(), retry: 1 } });
  const [picked, setPicked] = useState<number | null>(null);
  const branch = branches.data?.find((item) => item.id === picked) ?? branches.data?.[0];
  const branchId = branch?.id ?? 0;
  const context = useGetOperationLocationContext({ branchId }, { query: { queryKey: getGetOperationLocationContextQueryKey({ branchId }), enabled: branchId > 0 } });
  const locationId = context.data?.location?.id ?? "";
  const station = useGetStation({ locationId }, { query: { queryKey: getGetStationQueryKey({ locationId }), enabled: Boolean(locationId), refetchInterval: 5000 } });
  const failed = [branches, context, station].find((query) => query.isError);

  return (
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 text-[#eaf4f1] sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Kiosk và hàng chờ</h1>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-[#9cb4b0]">Xe đang rửa, xe chờ và những việc kiosk cần nhân viên xử lý.</p>
        </div>
        {(branches.data?.length ?? 0) > 1 && <label className="min-w-56 space-y-1 text-xs font-semibold text-[#9bb4b0]">Điểm làm việc
          <select value={branchId} onChange={(event) => setPicked(Number(event.target.value))} className="h-10 w-full rounded-lg border border-[#365257] bg-[#0e1a1e] px-3 text-sm text-[#edf7f5]">{branches.data!.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
        </label>}
      </header>
      {station.data ? <StationLive key={locationId} station={station.data} stale={station.isError} boardHref="/kiosk/bang-goi" />
        : failed ? <div className={NOTE} role="alert">{serverMessage(failed.error) ?? "Không tải được dữ liệu trạm."} <button type="button" className="font-semibold text-[#6dd4c3] underline" onClick={() => void failed.refetch()}>Thử lại</button></div>
          : branches.data && !branch ? <p className={NOTE}>Tài khoản chưa được gán điểm làm việc.</p>
            : context.data && !locationId ? <p className={NOTE}>Điểm này chưa liên kết hồ sơ địa điểm nên chưa dùng được kiosk.</p>
              : <p className={NOTE} role="status">Đang tải dữ liệu trạm…</p>}
    </main>
  );
}
