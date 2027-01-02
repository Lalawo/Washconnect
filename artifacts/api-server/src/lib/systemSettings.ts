import { eq } from "drizzle-orm";
import { db, systemSettingsTable } from "@workspace/db";

type Reader = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;

/** Every platform setting the code reads. A setting that nothing reads must not be listed here. */
export const systemSettingDefinitions = {
  "access.invitation_valid_days": {
    group: "Người dùng", label: "Thời hạn lời mời", unit: "ngày",
    description: "Lời mời chưa dùng sẽ hết hạn sau thời gian này. Chỉ áp dụng cho lời mời tạo sau khi thay đổi.",
    defaultValue: 7, minimum: 1, maximum: 30,
  },
  "devices.offline_after_minutes": {
    group: "Thiết bị", label: "Báo mất kết nối sau", unit: "phút",
    description: "Thiết bị không gửi tín hiệu lâu hơn thời gian này được coi là mất kết nối và không nhận thêm lượt rửa.",
    defaultValue: 5, minimum: 2, maximum: 60,
  },
  "anpr.confirm_below_percent": {
    group: "Nhận diện biển số", label: "Yêu cầu khách xác nhận biển số khi độ tin cậy dưới", unit: "%",
    description: "Kiosk có ngưỡng riêng vẫn dùng ngưỡng của kiosk đó.",
    defaultValue: 90, minimum: 50, maximum: 100,
  },
  "classification.confirm_below_percent": {
    group: "Nhận diện loại xe", label: "Yêu cầu xác nhận loại xe khi độ tin cậy dưới", unit: "%",
    description: "Kết quả thấp hơn ngưỡng này không được tự dùng. Khách chọn loại xe tại kiosk hoặc nhân viên xác nhận.",
    defaultValue: 80, minimum: 50, maximum: 100,
  },
} as const;

export type SystemSettingKey = keyof typeof systemSettingDefinitions;

export function isSystemSettingKey(key: string): key is SystemSettingKey {
  return Object.hasOwn(systemSettingDefinitions, key);
}

export function isAllowedSettingValue(key: SystemSettingKey, value: unknown): value is number {
  const { minimum, maximum } = systemSettingDefinitions[key];
  return typeof value === "number" && Number.isInteger(value) && value >= minimum && value <= maximum;
}

export async function getSystemSetting(reader: Reader, key: SystemSettingKey): Promise<number> {
  const [row] = await reader.select({ value: systemSettingsTable.value }).from(systemSettingsTable)
    .where(eq(systemSettingsTable.key, key)).limit(1);
  return isAllowedSettingValue(key, row?.value) ? row!.value : systemSettingDefinitions[key].defaultValue;
}
