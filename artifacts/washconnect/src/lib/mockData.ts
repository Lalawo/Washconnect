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

// Dashboard Data
export const mockDashboard = {
  totalStations: mockStations.length,
  totalSessionsToday: mockStations.reduce((acc, st) => acc + st.sessionsToday, 0),
  totalRevenueToday: mockStations.reduce((acc, st) => acc + st.revenueToday, 0),
  activeDevicesPercentage: 92,
  revenueChart: Array.from({ length: 14 }).map((_, i) => ({
    date: subDays(now, 13 - i).toLocaleDateString('vi-VN', { month: '2-digit', day: '2-digit' }),
    revenue: randomInt(20000000, 80000000)
  })),
  deviceStatus: [
    { name: "Online", value: 85, color: "hsl(var(--chart-2))" },
    { name: "Offline", value: 5, color: "hsl(var(--chart-4))" },
    { name: "Bảo trì", value: 10, color: "hsl(var(--chart-3))" },
  ],
  paymentMethods: [
    { name: "QR Code", value: 45, color: "hsl(var(--chart-1))" },
    { name: "Ví thành viên", value: 30, color: "hsl(var(--chart-2))" },
    { name: "Tiền mặt", value: 15, color: "hsl(var(--chart-3))" },
    { name: "Thẻ ngân hàng", value: 10, color: "hsl(var(--chart-5))" },
  ],
  recentActivity: mockLogs.slice(0, 10)
};
