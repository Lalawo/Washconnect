import { z } from "zod";

/** Ngân hàng hỗ trợ VietQR (mã BIN theo NAPAS). */
export const VIETQR_BANKS: Array<{ bin: string; shortName: string; name: string }> = [
  { bin: "970436", shortName: "Vietcombank", name: "Ngân hàng TMCP Ngoại thương Việt Nam" },
  { bin: "970415", shortName: "VietinBank", name: "Ngân hàng TMCP Công thương Việt Nam" },
  { bin: "970418", shortName: "BIDV", name: "Ngân hàng TMCP Đầu tư và Phát triển Việt Nam" },
  { bin: "970405", shortName: "Agribank", name: "Ngân hàng Nông nghiệp và Phát triển Nông thôn" },
  { bin: "970407", shortName: "Techcombank", name: "Ngân hàng TMCP Kỹ thương Việt Nam" },
  { bin: "970422", shortName: "MB Bank", name: "Ngân hàng TMCP Quân đội" },
  { bin: "970416", shortName: "ACB", name: "Ngân hàng TMCP Á Châu" },
  { bin: "970432", shortName: "VPBank", name: "Ngân hàng TMCP Việt Nam Thịnh Vượng" },
  { bin: "970423", shortName: "TPBank", name: "Ngân hàng TMCP Tiên Phong" },
  { bin: "970403", shortName: "Sacombank", name: "Ngân hàng TMCP Sài Gòn Thương Tín" },
  { bin: "970441", shortName: "VIB", name: "Ngân hàng TMCP Quốc tế Việt Nam" },
  { bin: "970437", shortName: "HDBank", name: "Ngân hàng TMCP Phát triển TP.HCM" },
  { bin: "970443", shortName: "SHB", name: "Ngân hàng TMCP Sài Gòn - Hà Nội" },
  { bin: "970448", shortName: "OCB", name: "Ngân hàng TMCP Phương Đông" },
  { bin: "970426", shortName: "MSB", name: "Ngân hàng TMCP Hàng Hải" },
  { bin: "970440", shortName: "SeABank", name: "Ngân hàng TMCP Đông Nam Á" },
  { bin: "970449", shortName: "LPBank", name: "Ngân hàng TMCP Lộc Phát Việt Nam" },
  { bin: "970431", shortName: "Eximbank", name: "Ngân hàng TMCP Xuất Nhập khẩu Việt Nam" },
];

export const BankQrInput = z.object({
  bankBin: z.string().refine((value) => VIETQR_BANKS.some((bank) => bank.bin === value), "Ngân hàng không hợp lệ."),
  accountNumber: z.string().trim().regex(/^[0-9A-Za-z]{4,30}$/, "Số tài khoản chỉ gồm chữ và số (4–30 ký tự)."),
  accountName: z.string().trim().min(2).max(80),
});

export type BankQrConfig = z.infer<typeof BankQrInput>;

export function readBankQr(profile: unknown): BankQrConfig | null {
  const raw = (profile as { bankQr?: unknown } | null | undefined)?.bankQr;
  const parsed = BankQrInput.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function bankLabel(bin: string) {
  return VIETQR_BANKS.find((bank) => bank.bin === bin)?.shortName ?? bin;
}

/** Nội dung chuyển khoản cố định theo lượt xe để đối soát (và để cổng tự xác nhận sau này). */
export function transferContentForVisit(visitId: number) {
  return `WC${visitId}`;
}

function asciiUpper(value: string) {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toUpperCase();
}

export function vietQrImageUrl(config: BankQrConfig, amount: number, content: string) {
  const params = new URLSearchParams({
    amount: String(Math.round(amount)),
    addInfo: content,
    accountName: asciiUpper(config.accountName),
  });
  return `https://img.vietqr.io/image/${config.bankBin}-${encodeURIComponent(config.accountNumber)}-compact2.png?${params.toString()}`;
}

function emv(id: string, value: string) {
  return `${id}${String(value.length).padStart(2, "0")}${value}`;
}

function crc16Ccitt(input: string) {
  let crc = 0xffff;
  for (const byte of Buffer.from(input, "utf8")) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/**
 * VietQR (NAPAS 247, EMVCo) payload string for a fixed-amount transfer, so a
 * kiosk can draw the QR itself instead of downloading an image.
 */
export function vietQrPayload(config: BankQrConfig, amount: number, content: string) {
  const beneficiary = emv("00", config.bankBin) + emv("01", config.accountNumber);
  const merchantAccount = emv("00", "A000000727") + emv("01", beneficiary) + emv("02", "QRIBFTTA");
  const purpose = asciiUpper(content).replace(/[^A-Z0-9 ]/g, "").slice(0, 25);
  const body = emv("00", "01")
    + emv("01", "12")
    + emv("38", merchantAccount)
    + emv("53", "704")
    + emv("54", String(Math.round(amount)))
    + emv("58", "VN")
    + emv("62", emv("08", purpose))
    + "6304";
  return body + crc16Ccitt(body);
}
