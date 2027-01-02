import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getListSystemSettingsQueryKey, useListSystemSettings, useUpdateSystemSetting, type SystemSetting } from "@workspace/api-client-react";
import { ActionButton, errorText, Feedback, formatDate, Module, PageHeading, Panel, QueryState, SubmitLabel, textInputClass, useNotice } from "@/components/portal/PortalPrimitives";

export default function SystemSettingsPage() {
  const list = useListSystemSettings({ query: { queryKey: getListSystemSettingsQueryKey() } });
  return <Module>
    <PageHeading eyebrow="Hệ thống" title="Cấu hình hệ thống" description="Các giá trị dùng chung cho toàn nền tảng. Thay đổi có hiệu lực ngay và được ghi vào nhật ký." />
    {list.isLoading || list.isError ? <Panel><QueryState loading={list.isLoading} error={list.error} onRetry={() => void list.refetch()} /></Panel>
      : <div className="space-y-3">{(list.data ?? []).map((setting) => <SettingRow key={`${setting.key}:${setting.version}`} setting={setting} />)}</div>}
  </Module>;
}

function SettingRow({ setting }: { setting: SystemSetting }) {
  const client = useQueryClient();
  const update = useUpdateSystemSetting();
  const [value, setValue] = useState(String(setting.value));
  const { notice, setNotice } = useNotice();
  const number = Number(value);
  const valid = value.trim() !== "" && Number.isInteger(number) && number >= setting.minimum && number <= setting.maximum;
  const save = (next: number | null) => update.mutate({ key: setting.key, data: { value: next, version: setting.version } }, {
    onSuccess: () => void client.invalidateQueries({ queryKey: getListSystemSettingsQueryKey() }),
    onError: (error) => setNotice({ message: errorText(error), error: true }),
  });
  return <Panel className="p-4 sm:p-5">
    <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between" data-testid={`setting-${setting.key}`}>
      <div className="max-w-2xl"><p className="text-[11px] font-semibold text-[#47847b]">{setting.group}</p><h2 className="mt-0.5 text-sm font-semibold text-[#2c4547]">{setting.label}</h2><p className="mt-1 text-xs leading-5 text-[#718381]">{setting.description}</p>
        <p className="mt-1.5 text-[11px] text-[#82918f]">Mặc định {setting.defaultValue} {setting.unit}. Cho phép {setting.minimum} đến {setting.maximum}.{setting.updatedAt && ` ${setting.updatedByName ?? "Quản trị viên"} sửa ngày ${formatDate(setting.updatedAt)}.`}</p></div>
      <div className="flex shrink-0 items-center gap-2">
        <input type="number" value={value} min={setting.minimum} max={setting.maximum} onChange={(event) => { setValue(event.target.value); setNotice({ message: "" }); }} aria-label={setting.label} aria-invalid={!valid} className={`${textInputClass()} !w-20 text-right`} data-testid={`input-${setting.key}`} /><span className="w-9 text-xs text-[#718481]">{setting.unit}</span>
        <ActionButton disabled={!valid || number === setting.value || update.isPending} onClick={() => save(number)} testId={`save-${setting.key}`}><SubmitLabel pending={update.isPending}>Lưu</SubmitLabel></ActionButton>
        {setting.value !== setting.defaultValue && <ActionButton kind="quiet" disabled={update.isPending} onClick={() => save(null)}>Về mặc định</ActionButton>}
      </div>
    </div>
    {!valid && <div className="mt-3"><Feedback message={`Nhập số nguyên từ ${setting.minimum} đến ${setting.maximum}.`} error /></div>}
    {notice.message && <div className="mt-3"><Feedback message={notice.message} error={notice.error} /></div>}
  </Panel>;
}
