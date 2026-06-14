import { addDays, subDays, subHours, subMinutes } from "date-fns";

// Generators
const randomInt = (min: number, max: number) => Math.floor(Math.random() * (max - min + 1)) + min;
const randomItem = <T,>(arr: T[]): T => arr[randomInt(0, arr.length - 1)];

const now = new Date();

export const regions = ["Miền Bắc", "Miền Trung", "Miền Nam"];
export const cities = {
  "Miền Bắc": ["Hà Nội", "Hải Phòng", "Quảng Ninh"],
  "Miền Trung": ["Đà Nẵng", "Nha Trang", "Huế"],
  "Miền Nam": ["TP. Hồ Chí Minh", "Cần Thơ"]
};

// Stations
export const mockStations = Array.from({ length: 24 }).map((_, i) => {
  const region = randomItem(regions);
  const city = randomItem(cities[region as keyof typeof cities]);
  return {
    id: `st-${i + 1}`,
    name: `WashConnect ${city} - ${i + 1}`,
    region,
    city,
    address: `${randomInt(10, 999)} Nguyễn Văn Cừ, ${city}`,
    status: randomItem(["active", "active", "active", "active", "maintenance", "inactive"]),
    totalBays: randomInt(3, 8),
    activeBays: randomInt(2, 6),
    anprEnabled: Math.random() > 0.3,
    anprCameraCount: randomInt(1, 4),
    revenueToday: randomInt(1000000, 10000000),
    sessionsToday: randomInt(20, 150)
  };
});

// Wash Bays
export const mockWashBays = mockStations.flatMap(station => {
  return Array.from({ length: station.totalBays }).map((_, i) => {
    const isAuto = Math.random() > 0.8;
    const status = randomItem(["available", "available", "occupied", "occupied", "offline", "maintenance"]);
    return {
      id: `bay-${station.id}-${i + 1}`,
      stationId: station.id,
      stationName: station.name,
      bayCode: `${isAuto ? 'A' : 'S'}${i + 1}`,
      type: isAuto ? "auto" : "self-service",
      status,
      currentSessionStartTime: status === "occupied" ? subMinutes(now, randomInt(1, 15)).toISOString() : undefined,
      plateNumber: status === "occupied" && station.anprEnabled ? `${randomInt(11, 99)}A-${randomInt(100, 999)}.${randomInt(10, 99)}` : undefined,
      remainingSeconds: status === "occupied" ? randomInt(60, 900) : undefined,
    };
  });
});

// Customers
export const mockCustomers = Array.from({ length: 50 }).map((_, i) => {
  const tier = randomItem(["bronze", "silver", "gold", "platinum"]);
  return {
    id: `cust-${i + 1}`,
    name: `Khách Hàng ${i + 1}`,
    phone: `09${randomInt(10000000, 99999999)}`,
    email: `customer${i + 1}@example.com`,
    tier,
    walletBalance: randomInt(0, 2000000),
    points: randomInt(0, 5000),
    totalSessions: randomInt(1, 100),
    totalSpend: randomInt(100000, 20000000),
    registeredAt: subDays(now, randomInt(10, 365)).toISOString(),
  };
});

// Memberships
export const mockMemberships = mockCustomers.filter(c => c.tier !== "bronze").map((c, i) => {
  const status = randomItem(["active", "active", "active", "expired", "suspended"]);
  return {
    id: `mem-${i + 1}`,
    customerId: c.id,
    customerName: c.name,
    tier: c.tier,
    cardNumber: `WC-${randomInt(1000, 9999)}-${randomInt(1000, 9999)}`,
    issuedAt: subDays(now, randomInt(30, 300)).toISOString(),
    expiresAt: addDays(now, status === "expired" ? -10 : randomInt(30, 300)).toISOString(),
    status,
  };
});

// Staff
export const mockStaff = Array.from({ length: 30 }).map((_, i) => {
  const role = randomItem(["admin", "supervisor", "technician", "technician", "technician"]);
  const assignedStation = role !== "admin" ? randomItem(mockStations) : null;
  return {
    id: `staff-${i + 1}`,
    name: `Nhân Viên ${i + 1}`,
    phone: `08${randomInt(10000000, 99999999)}`,
    role,
    assignedStationId: assignedStation?.id,
    assignedStationName: assignedStation?.name,
    status: randomItem(["active", "active", "inactive"]),
    lastLogin: subHours(now, randomInt(1, 48)).toISOString(),
  };
});

// Logs
export const mockLogs = Array.from({ length: 100 }).map((_, i) => {
  const severity = randomItem(["info", "info", "info", "warning", "error"]);
  return {
    id: `log-${i + 1}`,
    timestamp: subMinutes(now, randomInt(1, 60 * 24)).toISOString(),
    eventType: randomItem(["system_start", "device_offline", "payment_failed", "anpr_read", "maintenance_alert"]),
    stationName: randomItem(mockStations).name,
    description: `Sự kiện hệ thống được ghi nhận với mức độ ${severity}`,
    severity,
  };
}).sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

// Tickets
export const mockTickets = Array.from({ length: 20 }).map((_, i) => {
  return {
    id: `tk-${i + 1}`,
    subject: `Lỗi thiết bị trạm ${randomInt(1, 24)}`,
    category: randomItem(["hardware", "software", "billing", "other"]),
    status: randomItem(["open", "in-progress", "resolved"]),
    priority: randomItem(["low", "medium", "high"]),
    createdAt: subHours(now, randomInt(1, 72)).toISOString(),
    stationName: randomItem(mockStations).name,
    description: "Mô tả chi tiết về lỗi được báo cáo từ người quản lý trạm.",
  };
});

// Helper for generating realistic daily data
const generateMayData = () => {
  const days = [];
  let currentRevenue = 25000000;
  for (let i = 1; i <= 31; i++) {
    const isWeekend = (i % 7 === 4 || i % 7 === 5); // Rough weekend bump
    const bump = isWeekend ? 1.5 : 1;
    const baseRevenue = randomInt(25000000, 60000000);
    const revenue = Math.floor(baseRevenue * bump);
    const sessions = Math.floor((revenue / 100000) + randomInt(-20, 20)); // Approx 100k per session
    days.push({
      date: `${String(i).padStart(2, '0')}/05`,
      revenue,
      sessions
    });
  }
  return days;
};

// Dashboard Data
export const mockDashboard = {
  totalStations: 32,
  activeStations: 28,
  totalSessions: 12580,
  totalRevenue: 1250000000,
  totalBays: 10,
  activeBays: 8,
  totalCustomers: 8680,
  activeDevicesPercentage: 86,
  totalSessionsToday: 12580,
  totalRevenueToday: 125000000,

  revenueChart31Days: generateMayData(),
  revenueChart: generateMayData(),

  deviceStatus: [
    { name: "Hoạt động", value: 62, pct: 72.1, color: "#10B981" },
    { name: "Bảo trì", value: 12, pct: 14.0, color: "#F59E0B" },
    { name: "Sự cố", value: 6, pct: 7.0, color: "#EF4444" },
    { name: "Ngừng hoạt động", value: 6, pct: 7.0, color: "#94A3B8" },
  ],

  notifications: [
    { id: 1, type: "error", title: "Áp lực nước thấp", desc: "Trạm 12 - Súng rửa cao áp 2", time: "5 phút trước" },
    { id: 2, type: "warning", title: "Cảm biến cửa lỗi", desc: "Buồng rửa số 02", time: "15 phút trước" },
    { id: 3, type: "warning", title: "Mất kết nối thiết bị", desc: "Trạm 07 - Thiết bị thanh toán", time: "32 phút trước" },
    { id: 4, type: "info", title: "Bảo trì định kỳ", desc: "Buồng rửa số 03 đến hạn bảo trì", time: "1 giờ trước" },
    { id: 5, type: "success", title: "Trạm mới kết nối", desc: "Trạm 32 - Bình Dương đã online", time: "2 giờ trước" },
  ],

  recentActivity: [
    { id: 1, time: "31/05 10:15", type: "Giao dịch", content: "Thanh toán thành công 85.000đ", station: "Trạm 01 - Cổng vào", user: "KH09123" },
    { id: 2, time: "31/05 10:08", type: "Sự cố", content: "Áp lực nước giảm dưới ngưỡng", station: "Trạm 12 - Bơm 02", user: "Hệ thống" },
    { id: 3, time: "31/05 09:52", type: "Bảo trì", content: "Kiểm tra định kỳ hoàn thành", station: "Trạm 05 - Buồng A", user: "NV Tuấn" },
    { id: 4, time: "31/05 09:41", type: "Giao dịch", content: "Nạp thẻ thành viên 500.000đ", station: "Trạm 03 - Kiosk", user: "KH07891" },
    { id: 5, time: "31/05 09:30", type: "Giao dịch", content: "Rửa xe tự phục vụ 45.000đ", station: "Trạm 07 - Bay 3", user: "KH05634" },
    { id: 6, time: "31/05 09:18", type: "Sự cố", content: "Mất kết nối cảm biến cửa", station: "Trạm 09 - Buồng B", user: "Hệ thống" },
  ],

  topStations: [
    { rank: 1, name: "Trạm 05 - Nguyễn Văn Linh", revenue: 125000000, maxRevenue: 125000000 },
    { rank: 2, name: "Trạm 01 - Cầu Giấy HN", revenue: 98000000, maxRevenue: 125000000 },
    { rank: 3, name: "Trạm 08 - Thủ Đức", revenue: 87000000, maxRevenue: 125000000 },
    { rank: 4, name: "Trạm 03 - Đà Nẵng", revenue: 72000000, maxRevenue: 125000000 },
    { rank: 5, name: "Trạm 11 - Bình Dương", revenue: 65000000, maxRevenue: 125000000 },
  ],

  paymentMethods: [
    { name: "Tiền mặt", value: 45, amount: 562500000, color: "#2563EB" },
    { name: "Thẻ thành viên", value: 30, amount: 375000000, color: "#10B981" },
    { name: "Ví điện tử", value: 15, amount: 187500000, color: "#F59E0B" },
    { name: "Thẻ ngân hàng", value: 10, amount: 125000000, color: "#8B5CF6" },
  ],

  bottomStats: [
    { label: "Tổng số trạm", value: "32", change: "+2 mới", icon: "MapPin", color: "#2563EB" },
    { label: "Trạm hoạt động", value: "28", change: "87.5%", icon: "CheckCircle", color: "#10B981" },
    { label: "Tổng số buồng rửa", value: "10", change: "buồng", icon: "Box", color: "#6366F1" },
    { label: "Buồng hoạt động", value: "8", change: "80%", icon: "Activity", color: "#8B5CF6" },
    { label: "Tổng số thiết bị", value: "86", change: "+5 mới", icon: "Cpu", color: "#14B8A6" },
    { label: "Thiết bị hoạt động", value: "62", change: "72.1%", icon: "Wifi", color: "#10B981" },
    { label: "Nhân viên", value: "24", change: "+2 mới", icon: "Users", color: "#F59E0B" },
    { label: "Khách thành viên", value: "8.680", change: "+15.4%", icon: "UserCheck", color: "#2563EB" },
  ],
};
