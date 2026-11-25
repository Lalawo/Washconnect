import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { customerIdentityMergesTable, db } from "@workspace/db";

export function clerkIdentityHash(clerkUserId: string) {
  return createHash("sha256").update(clerkUserId, "utf8").digest("hex");
}

export async function findMergedCustomerIdentity(clerkUserId: string) {
  const [identity] = await db.select({
    retainedCustomerId: customerIdentityMergesTable.retainedCustomerId,
  }).from(customerIdentityMergesTable)
    .where(eq(customerIdentityMergesTable.identityHash, clerkIdentityHash(clerkUserId)))
    .limit(1);
  return identity ?? null;
}

export const mergedCustomerAccountRecovery = {
  error: "Danh tính đăng nhập này đã được gộp khỏi hồ sơ khách hàng.",
  code: "CUSTOMER_ACCOUNT_MERGED",
  guidance: "Hãy đăng nhập bằng tài khoản được giữ lại. Nếu bạn không còn truy cập được tài khoản đó, liên hệ bộ phận hỗ trợ để xác minh quyền sở hữu trước khi tạo hồ sơ mới.",
} as const;
