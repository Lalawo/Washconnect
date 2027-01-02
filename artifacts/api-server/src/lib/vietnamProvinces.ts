// The 34 provinces and centrally-run cities in force since 1 July 2025, with
// the General Statistics Office codes. Used to recognise the province column
// of an import file and to create the province the first time it is needed.
export type VietnamProvince = { code: string; name: string; region: keyof typeof VIETNAM_REGIONS };

export const VIETNAM_REGIONS = {
  "MIEN-BAC": "Miền Bắc",
  "MIEN-TRUNG": "Miền Trung",
  "MIEN-NAM": "Miền Nam",
} as const;

const north: Array<[string, string]> = [
  ["01", "Hà Nội"], ["04", "Cao Bằng"], ["08", "Tuyên Quang"], ["11", "Điện Biên"], ["12", "Lai Châu"],
  ["14", "Sơn La"], ["15", "Lào Cai"], ["19", "Thái Nguyên"], ["20", "Lạng Sơn"], ["22", "Quảng Ninh"],
  ["24", "Bắc Ninh"], ["25", "Phú Thọ"], ["31", "Hải Phòng"], ["33", "Hưng Yên"], ["37", "Ninh Bình"],
];
const central: Array<[string, string]> = [
  ["38", "Thanh Hóa"], ["40", "Nghệ An"], ["42", "Hà Tĩnh"], ["44", "Quảng Trị"], ["46", "Huế"],
  ["48", "Đà Nẵng"], ["51", "Quảng Ngãi"], ["52", "Gia Lai"], ["56", "Khánh Hòa"], ["66", "Đắk Lắk"], ["68", "Lâm Đồng"],
];
const south: Array<[string, string]> = [
  ["75", "Đồng Nai"], ["79", "TP Hồ Chí Minh"], ["80", "Tây Ninh"], ["82", "Đồng Tháp"],
  ["86", "Vĩnh Long"], ["91", "An Giang"], ["92", "Cần Thơ"], ["96", "Cà Mau"],
];

export const VIETNAM_PROVINCES: VietnamProvince[] = [
  ...north.map(([code, name]) => ({ code, name, region: "MIEN-BAC" as const })),
  ...central.map(([code, name]) => ({ code, name, region: "MIEN-TRUNG" as const })),
  ...south.map(([code, name]) => ({ code, name, region: "MIEN-NAM" as const })),
];

// Names people still write: provinces merged on 1 July 2025, and short forms.
const formerNames: Record<string, string> = {
  "Hà Giang": "08", "Yên Bái": "15", "Bắc Kạn": "19", "Vĩnh Phúc": "25", "Hòa Bình": "25", "Bắc Giang": "24",
  "Thái Bình": "33", "Hải Dương": "31", "Hà Nam": "37", "Nam Định": "37", "Quảng Bình": "44", "Quảng Nam": "48",
  "Kon Tum": "51", "Bình Định": "52", "Ninh Thuận": "56", "Đắk Nông": "68", "Bình Thuận": "68", "Phú Yên": "66",
  "Bà Rịa Vũng Tàu": "79", "Vũng Tàu": "79", "Bình Dương": "79", "Bình Phước": "75", "Long An": "80",
  "Tiền Giang": "82", "Bến Tre": "86", "Trà Vinh": "86", "Kiên Giang": "91", "Sóc Trăng": "92",
  "Hậu Giang": "92", "Bạc Liêu": "96", "Thừa Thiên Huế": "46", "HCM": "79", "Sài Gòn": "79",
};

/** Lower-case letters and digits only, without Vietnamese marks. */
export function plainKey(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function provinceKey(value: string) {
  return plainKey(value).replace(/^(tinh|thanhpho|tp)/, "");
}

const byKey = new Map(VIETNAM_PROVINCES.map((province) => [provinceKey(province.name), province]));
for (const [name, code] of Object.entries(formerNames)) {
  byKey.set(provinceKey(name), VIETNAM_PROVINCES.find((province) => province.code === code)!);
}

export function findVietnamProvince(value: string) {
  return byKey.get(provinceKey(value));
}
