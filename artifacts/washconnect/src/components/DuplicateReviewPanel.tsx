import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getListCustomersQueryKey,
  getListMasterDataDuplicatesQueryKey,
  getListVehiclesQueryKey,
  useIgnoreMasterDataDuplicate,
  useListMasterDataDuplicates,
  useMergeMasterDataDuplicate,
  type DuplicateRecordSuggestion,
} from "@workspace/api-client-react";
import { AlertTriangle, Check, GitMerge, X } from "lucide-react";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getApiError } from "@/pages/modules/shared-utils";

type DuplicateKind = "customer" | "vehicle";
type PendingMerge = {
  suggestion: DuplicateRecordSuggestion;
  sourceId: number;
  targetId: number;
  retainedIdentityCustomerId: number | null;
};

export function DuplicateReviewPanel({ kind }: { kind: DuplicateKind }) {
  const cache = useQueryClient();
  const [pendingMerge, setPendingMerge] = useState<PendingMerge | null>(null);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const params = { kind };
  const duplicatesQuery = useListMasterDataDuplicates(params, {
    query: {
      queryKey: getListMasterDataDuplicatesQueryKey(params),
      refetchInterval: 30000,
    },
  });
  const ignoreDuplicate = useIgnoreMasterDataDuplicate();
  const mergeDuplicate = useMergeMasterDataDuplicate();
  const suggestions = duplicatesQuery.data ?? [];

  const refreshLists = async () => {
    await Promise.all([
      cache.invalidateQueries({ queryKey: getListMasterDataDuplicatesQueryKey() }),
      cache.invalidateQueries({ queryKey: getListCustomersQueryKey() }),
      cache.invalidateQueries({ queryKey: getListVehiclesQueryKey() }),
    ]);
  };

  const ignore = async (suggestion: DuplicateRecordSuggestion) => {
    setActionError("");
    setNotice("");
    try {
      await ignoreDuplicate.mutateAsync({
        kind,
        sourceId: suggestion.first.id,
        targetId: suggestion.second.id,
      });
      await refreshLists();
      setNotice("Đã bỏ qua gợi ý này; lựa chọn được lưu lại.");
    } catch (error) {
      setActionError(getApiError(error));
    }
  };

  const merge = async () => {
    if (!pendingMerge) return;
    setActionError("");
    setNotice("");
    try {
      const result = await mergeDuplicate.mutateAsync({
        kind,
        sourceId: pendingMerge.sourceId,
        targetId: pendingMerge.targetId,
        data: { retainedIdentityCustomerId: pendingMerge.retainedIdentityCustomerId },
      });
      await refreshLists();
      setPendingMerge(null);
      setNotice([result.message, result.identityRecoveryGuidance].filter(Boolean).join(" "));
    } catch (error) {
      setActionError(getApiError(error));
    }
  };

  const chooseSurvivor = (suggestion: DuplicateRecordSuggestion, keepId: number) => {
    const sourceId = keepId === suggestion.first.id ? suggestion.second.id : suggestion.first.id;
    const identityOwners = [suggestion.first, suggestion.second]
      .filter((record) => record.hasSignInIdentity)
      .map((record) => record.id);
    setActionError("");
    setPendingMerge({
      suggestion,
      sourceId,
      targetId: keepId,
      retainedIdentityCustomerId: identityOwners.length === 1 ? identityOwners[0]! : null,
    });
  };

  return (
    <section aria-labelledby={`duplicate-review-${kind}`} className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id={`duplicate-review-${kind}`} className="text-base font-semibold text-slate-900">
            {kind === "customer" ? "Gợi ý khách hàng trùng" : "Gợi ý phương tiện trùng"}
          </h2>
          <p className="text-xs text-slate-500">So sánh bằng chứng trước khi gộp hoặc bỏ qua.</p>
        </div>
        {suggestions.length > 0 && (
          <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">
            {suggestions.length} cặp cần rà soát
          </span>
        )}
      </div>

      {duplicatesQuery.isLoading ? (
        <Card><CardContent className="p-4 text-sm text-slate-500">Đang tìm hồ sơ có thể trùng…</CardContent></Card>
      ) : duplicatesQuery.isError ? (
        <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
          {getApiError(duplicatesQuery.error)}
        </p>
      ) : suggestions.length === 0 ? (
        <Card><CardContent className="p-4 text-sm text-slate-500">Không có gợi ý trùng đang chờ xử lý.</CardContent></Card>
      ) : (
        <div className="space-y-3">
          {suggestions.map((suggestion) => (
            <Card key={suggestion.key} className="overflow-hidden border-amber-200">
              <CardContent className="space-y-3 p-4">
                <div className="flex items-start gap-2 text-sm text-amber-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <p className="font-medium">Có thể là cùng một {kind === "customer" ? "khách hàng" : "phương tiện"}</p>
                    <ul className="mt-1 list-inside list-disc text-xs text-amber-800">
                      {suggestion.matchReasons.map((reason) => <li key={reason}>{reason}</li>)}
                    </ul>
                  </div>
                </div>
                <div className="grid gap-2 md:grid-cols-2">
                  {[suggestion.first, suggestion.second].map((record) => (
                    <div key={record.id} className="min-w-0 rounded-lg border bg-white p-3">
                      <p className="truncate font-semibold text-slate-900">{record.label}</p>
                      <p className="mt-1 break-all text-sm text-slate-700">{record.primary}</p>
                      {record.secondary && <p className="break-all text-xs text-slate-500">{record.secondary}</p>}
                      {record.details && <p className="mt-1 text-xs text-slate-500">{record.details}</p>}
                      {kind === "customer" && record.hasSignInIdentity && (
                        <p className="mt-2 inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-800">
                          Có tài khoản đăng nhập liên kết
                        </p>
                      )}
                      <p className="mt-1 text-[11px] text-slate-400">
                        Mã {record.id} · tạo {new Date(record.createdAt).toLocaleDateString("vi-VN")}
                        {kind === "customer" ? ` · ${record.linkedCount} xe` : ""}
                      </p>
                      {suggestion.mergeBlockedReason ? (
                        <p className="mt-2 text-xs text-amber-800">{suggestion.mergeBlockedReason}</p>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          className="mt-2 w-full"
                          disabled={mergeDuplicate.isPending || ignoreDuplicate.isPending}
                          onClick={() => chooseSurvivor(suggestion, record.id)}
                        >
                          <GitMerge className="mr-1.5 h-3.5 w-3.5" />
                          Giữ hồ sơ này
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                  <p className="text-xs text-slate-500">
                    {kind === "customer"
                      ? "Các liên kết và lịch sử dịch vụ được giữ khi gộp."
                      : "Lịch sử biển số và sự kiện nhận dạng không xác minh vẫn được lưu."}
                  </p>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={mergeDuplicate.isPending || ignoreDuplicate.isPending}
                    onClick={() => void ignore(suggestion)}
                  >
                    <X className="mr-1.5 h-3.5 w-3.5" />Bỏ qua
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {actionError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{actionError}</p>}
      {notice && <p role="status" className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800"><Check className="h-4 w-4" />{notice}</p>}

      <AlertDialog open={pendingMerge !== null} onOpenChange={(open) => { if (!open && !mergeDuplicate.isPending) setPendingMerge(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xác nhận gộp hồ sơ</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingMerge && (
                <>
                  Giữ hồ sơ khách hàng <strong>{pendingMerge.suggestion.first.id === pendingMerge.targetId
                    ? pendingMerge.suggestion.first.label
                    : pendingMerge.suggestion.second.label}</strong> và gộp hồ sơ còn lại vào đó.
                  Hồ sơ nguồn sẽ được lưu trữ; lịch sử và liên kết được giữ. Thao tác này không thể tự hoàn tác.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {pendingMerge && kind === "customer" && [pendingMerge.suggestion.first, pendingMerge.suggestion.second].some((record) => record.hasSignInIdentity) && (
            <fieldset className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3" data-testid="fieldset-retained-customer-identity">
              <legend className="px-1 text-xs font-semibold text-emerald-950">Chọn tài khoản đăng nhập còn quyền truy cập</legend>
              <p className="text-xs leading-5 text-slate-600">Tài khoản được chọn sẽ gắn với hồ sơ sống sót, kể cả khi đó là tài khoản của hồ sơ nguồn.</p>
              {[pendingMerge.suggestion.first, pendingMerge.suggestion.second]
                .filter((record) => record.hasSignInIdentity)
                .map((record) => (
                  <label key={record.id} className="flex cursor-pointer items-start gap-2 rounded-md bg-white p-2.5 text-xs text-slate-700">
                    <input
                      type="radio"
                      name="retained-customer-identity"
                      value={record.id}
                      checked={pendingMerge.retainedIdentityCustomerId === record.id}
                      onChange={() => setPendingMerge({ ...pendingMerge, retainedIdentityCustomerId: record.id })}
                      className="mt-0.5 accent-emerald-700"
                      data-testid={`radio-retained-identity-${record.id}`}
                    />
                    <span><strong>{record.label}</strong><span className="block text-slate-500">SĐT: {record.primary} · Email hồ sơ: {record.secondary || "chưa có"}</span></span>
                  </label>
                ))}
              {[pendingMerge.suggestion.first, pendingMerge.suggestion.second].filter((record) => record.hasSignInIdentity).length > 1 && (
                <p className="border-t border-emerald-200 pt-2 text-xs leading-5 text-amber-900">Tài khoản còn lại sẽ không truy cập hồ sơ sau khi gộp. Người dùng cần đăng nhập bằng tài khoản được giữ; nếu mất quyền truy cập, hãy liên hệ hỗ trợ để xác minh trước khi tạo hồ sơ mới.</p>
              )}
            </fieldset>
          )}
          {actionError && <p role="alert" className="text-sm text-rose-700">{actionError}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={mergeDuplicate.isPending}>Quay lại</AlertDialogCancel>
            <Button
              disabled={mergeDuplicate.isPending || Boolean(pendingMerge && kind === "customer" &&
                [pendingMerge.suggestion.first, pendingMerge.suggestion.second].some((record) => record.hasSignInIdentity) &&
                pendingMerge.retainedIdentityCustomerId === null)}
              onClick={() => void merge()}
            >
              {mergeDuplicate.isPending ? "Đang gộp…" : "Xác nhận gộp"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
