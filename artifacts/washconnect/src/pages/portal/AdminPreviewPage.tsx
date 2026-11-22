import { useMemo, useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import {
  Activity, ArrowDownRight, ArrowUpRight, ArrowUpRightFromSquare, BarChart3, Check,
  ChevronRight, CircleHelp, Clock3, MapPin, Search, ShieldAlert, SlidersHorizontal,
} from "lucide-react";
import { Module, Panel } from "@/components/portal/PortalPrimitives";
import {
  PartnerPerformancePreview,
  Province360Preview,
  WashSite360Preview,
} from "@/pages/portal/AdminModuleScreens";
import { AdminAuditLogPage } from "@/pages/portal/AdminAuditLogPage";
import { PlatformAnalyticsPage } from "@/pages/portal/PlatformAnalyticsPage";

type PreviewRow = { id: string; name: string; area: string; status: string; value: string; note: string };
type PreviewConfig = { title: string; group: string; intro: string; focus: string; metrics: [string, string, string, string] };

const modules: Record<string, PreviewConfig> = {
  "platform-kpi": { title: "Platform KPI", group: "Dashboard", intro: "KPI framework and a focused platform snapshot.", focus: "KPI definition", metrics: ["Partners", "Wash sites", "Orders", "Revenue"] },
  "dashboard-analytics": { title: "Platform Analytics", group: "Dashboard", intro: "Live network metrics, trends, and filters backed by completed wash sessions.", focus: "Platform analytics", metrics: ["Partners", "Wash sites", "Orders", "Revenue"] },
  "partner-ranking": { title: "Partner Ranking", group: "Dashboard", intro: "Compare partner performance using the same local sample window.", focus: "Partner ranking", metrics: ["Ranked partners", "Sites represented", "Service volume", "Average ticket"] },
  "site-ranking": { title: "Site Ranking", group: "Dashboard", intro: "Compare sites by volume, operating readiness, and sample revenue.", focus: "Site ranking", metrics: ["Sites in view", "Active sites", "Wash orders", "Average ticket"] },
  "revenue-analytics": { title: "Revenue Analytics", group: "Dashboard", intro: "Explore revenue trend and mix concepts with a local-only sample.", focus: "Revenue trend", metrics: ["Sample revenue", "Period change", "Sites represented", "Service mix"] },
  "wash-analytics": { title: "Wash Analytics", group: "Dashboard", intro: "Wash volume, customer return, and service model indicators.", focus: "Wash activity", metrics: ["Sample orders", "Returning customers", "Vehicle classes", "Peak window"] },
  "province-360": { title: "Province 360", group: "Province Management", intro: "A province-level view joining partners, sites, customers, vehicles, and service activity.", focus: "Province overview", metrics: ["Partners", "Wash sites", "Customers", "Wash orders"] },
  "province-performance": { title: "Province Performance", group: "Province Management", intro: "Compare province-level operating patterns and business indicators.", focus: "Province performance", metrics: ["Sites", "Active sites", "Sample orders", "Sample revenue"] },
  "province-map": { title: "Province Map", group: "Province Management", intro: "Illustrative geographic view for exploring province and site drill-down.", focus: "Geographic sample", metrics: ["Provinces", "Sites plotted", "Regions", "Unverified pins"] },
  "partner-performance": { title: "Partner Performance", group: "Partner Management", intro: "Partner-level performance with drill-down into sites and customer activity.", focus: "Partner performance", metrics: ["Wash sites", "Customers", "Sample orders", "Sample revenue"] },
  "partner-site-performance": { title: "Partner Site Performance", group: "Partner Management", intro: "Compare site-level volume, service mix, and operational status for a partner.", focus: "Site comparison", metrics: ["Sites", "Active sites", "Orders / site", "Revenue / site"] },
  "partner-customer-analytics": { title: "Partner Customer Analytics", group: "Partner Management", intro: "Sample customer cohorts, repeat patterns, and preferred sites.", focus: "Customer cohorts", metrics: ["Customers", "New customers", "Returning", "Repeat rate"] },
  "partner-vehicle-analytics": { title: "Partner Vehicle Analytics", group: "Partner Management", intro: "Explore vehicle mix and wash frequency across partner sites.", focus: "Vehicle mix", metrics: ["Vehicles", "Cars", "Motorcycles", "Average frequency"] },
  "partner-service-history": { title: "Partner Service History", group: "Partner Management", intro: "Search a sample service timeline across a partner's sites.", focus: "Service history", metrics: ["Completed visits", "Sites", "Service models", "Average duration"] },
  "partner-revenue": { title: "Partner Revenue", group: "Partner Management", intro: "Revenue mix and trend concepts for partner-to-site drill-down.", focus: "Revenue by site", metrics: ["Sample revenue", "Average ticket", "Top site", "Period trend"] },
  "wash-site-360": { title: "Wash Site 360", group: "Wash Site Management", intro: "An operating profile for site information, service setup, bays, activity, and revenue.", focus: "Site overview", metrics: ["Bays", "Orders in sample", "Customers", "Devices"] },
  "wash-site-map": { title: "Wash Site Map", group: "Wash Site Management", intro: "Fictional map pins for local exploration by province, partner, and status.", focus: "Site map", metrics: ["Sites plotted", "Provinces", "Active pins", "Needs review"] },
  "site-performance": { title: "Site Performance", group: "Wash Site Management", intro: "Review sample site KPIs and compare service throughput.", focus: "Site performance", metrics: ["Sample orders", "Average ticket", "Returning customers", "Busy bays"] },
  "site-information": { title: "Site Information", group: "Wash Site Management", intro: "Illustrative site identity, address and location-verification workspace.", focus: "Site profile", metrics: ["Site records", "Verified pins", "Operating hours", "Assigned partner"] },
  "site-service-configuration": { title: "Site Service Configuration", group: "Wash Site Management", intro: "Preview how a site selects centrally governed service models and price rules.", focus: "Service assignment", metrics: ["Models available", "Assigned models", "Service options", "Price rules"] },
  "site-operation-configuration": { title: "Site Operation Configuration", group: "Wash Site Management", intro: "Preview workflow, operating-hour and checklist assignments for a site.", focus: "Workflow assignment", metrics: ["Workflow templates", "Steps", "Checklists", "Queue rules"] },
  "bays-equipment": { title: "Bays & Equipment", group: "Wash Site Management", intro: "Illustrative bay, lane, and equipment inventory with local selection.", focus: "Bay inventory", metrics: ["Bays", "Available", "In service", "Maintenance"] },
  "service-categories": { title: "Service Categories", group: "Configuration", intro: "A local taxonomy preview for centrally managed service categories.", focus: "Category catalog", metrics: ["Categories", "Active", "Linked services", "Needs review"] },
  "service-pricing": { title: "Service Pricing", group: "Configuration", intro: "Local-only price matrix preview with service, vehicle, model, and site-level sample rules.", focus: "Sample price matrix", metrics: ["Price rules", "Services", "Vehicle classes", "Review items"] },
  "programs": { title: "Programs", group: "Configuration", intro: "Local-only program catalog preview with fictional eligibility windows and redemption examples.", focus: "Program catalog", metrics: ["Programs", "Eligible sites", "Redemptions", "Active windows"] },
  "package-catalog": { title: "Packages", group: "Configuration", intro: "Local-only service package preview with fictional usage, price, and validity details.", focus: "Package catalog", metrics: ["Packages", "Included uses", "Vehicle classes", "Validity rules"] },
  "combos": { title: "Combos", group: "Configuration", intro: "Preview bundles and combo relationships without publishing or saving.", focus: "Combo catalog", metrics: ["Combos", "Included services", "Eligible sites", "Draft rules"] },
  "vehicle-categories": { title: "Vehicle Categories", group: "Configuration", intro: "A locally browsable vehicle classification hierarchy.", focus: "Vehicle taxonomy", metrics: ["Categories", "Vehicle types", "Brands", "Models"] },
  "vehicle-types": { title: "Vehicle Types", group: "Configuration", intro: "Preview vehicle type definitions and supported service eligibility.", focus: "Vehicle types", metrics: ["Types", "Service models", "Eligible sites", "Rules"] },
  "vehicle-brands": { title: "Vehicle Brands", group: "Configuration", intro: "A local catalog preview for vehicle makes and aliases.", focus: "Brand catalog", metrics: ["Brands", "Models", "Aliases", "Needs review"] },
  "vehicle-models": { title: "Vehicle Models", group: "Configuration", intro: "Preview model catalogue, vehicle class, and service compatibility.", focus: "Model catalog", metrics: ["Models", "Vehicle types", "Compatible services", "Review queue"] },
  "workflow-templates": { title: "Workflow Templates", group: "Configuration", intro: "Preview centrally governed workflows and their site assignments.", focus: "Workflow templates", metrics: ["Templates", "Steps", "Assigned sites", "Versions"] },
  "process-checklist": { title: "Process & Checklist", group: "Configuration", intro: "Explore process stages and checklist requirements in local sample state.", focus: "Process steps", metrics: ["Process stages", "Checklist items", "Required roles", "Exceptions"] },
  "queue-rules": { title: "Queue Rules", group: "Configuration", intro: "Preview local queue policies for routing, priority, and wait-time targets.", focus: "Queue policy", metrics: ["Rules", "Sites covered", "Priority groups", "SLA targets"] },
  "booking-rules": { title: "Booking Rules", group: "Configuration", intro: "Preview booking windows, site capacity, and cancellation policy definitions.", focus: "Booking policy", metrics: ["Rules", "Booking types", "Sites covered", "Cancellation windows"] },
  "customer-configuration": { title: "Customer Configuration", group: "Configuration", intro: "Preview customer types, profile rules, and notification preferences.", focus: "Customer rules", metrics: ["Customer types", "Profile fields", "Consent topics", "Templates"] },
  "organization-registry": { title: "Organization Registry", group: "Configuration", intro: "Connected organization management remains available in its existing workflow.", focus: "Organization registry", metrics: ["Organization records", "Hierarchy levels", "Partner links", "Status"] },
  "brand-registry": { title: "Brand Registry", group: "Configuration", intro: "Connected network brand records remain available in their existing workflow.", focus: "Network brand registry", metrics: ["Brand records", "Assigned sites", "Partners", "Status"] },
  "active-orders": { title: "Active Wash Orders", group: "Operations Monitoring", intro: "Illustrative in-progress orders; this view does not monitor live operations.", focus: "Order queue sample", metrics: ["Active orders", "Waiting", "In service", "Delayed"] },
  "queue-monitoring": { title: "Queue Monitoring", group: "Operations Monitoring", intro: "A sample queue board for local selection and wait-time review.", focus: "Queue sample", metrics: ["Waiting vehicles", "Priority", "Average wait", "Sites represented"] },
  "bay-monitoring": { title: "Bay Monitoring", group: "Operations Monitoring", intro: "Illustrative bay occupancy across fictional sites.", focus: "Bay status sample", metrics: ["Bays", "Available", "Occupied", "Maintenance"] },
  "site-status": { title: "Site Status", group: "Operations Monitoring", intro: "Local example of nationwide site readiness and exception status.", focus: "Site status sample", metrics: ["Sites", "Operating", "At capacity", "Attention needed"] },
  "partner-reports": { title: "Partner Reports", group: "Reports & Analytics", intro: "Partner comparison report categories and local drill-down preview.", focus: "Partner comparison", metrics: ["Partners", "Sites", "Sample revenue", "Orders"] },
  "site-reports": { title: "Site Reports", group: "Reports & Analytics", intro: "Site performance reporting with sample throughput and service mix.", focus: "Site comparison", metrics: ["Sites", "Orders", "Average duration", "Revenue mix"] },
  "province-reports": { title: "Province Reports", group: "Reports & Analytics", intro: "Province-level reporting categories for local exploration.", focus: "Province comparison", metrics: ["Provinces", "Partners", "Sites", "Sample revenue"] },
  "customer-reports": { title: "Customer Reports", group: "Reports & Analytics", intro: "Sample customer acquisition and return-analysis report categories.", focus: "Customer trends", metrics: ["Customers", "New", "Returning", "Repeat rate"] },
  "vehicle-reports": { title: "Vehicle Reports", group: "Reports & Analytics", intro: "Sample vehicle counts, type mix, and service frequency categories.", focus: "Vehicle trends", metrics: ["Vehicles", "Vehicle types", "Wash frequency", "Sites"] },
  "service-reports": { title: "Service Reports", group: "Reports & Analytics", intro: "Sample service popularity, model mix, and duration categories.", focus: "Service mix", metrics: ["Services", "Models", "Orders", "Average duration"] },
  "revenue-reports": { title: "Revenue Reports", group: "Reports & Analytics", intro: "Revenue reporting concepts by period, province, partner, and site.", focus: "Revenue trend", metrics: ["Sample revenue", "Average ticket", "Sites", "Period change"] },
  "program-reports": { title: "Program Reports", group: "Reports & Analytics", intro: "Preview program eligibility, redemption, and utilization report categories.", focus: "Program usage", metrics: ["Programs", "Redemptions", "Eligible sites", "Utilization"] },
  "platform-users": { title: "Platform Users", group: "User & Permission Management", intro: "Connected access administration remains in the existing user workflow.", focus: "Platform access", metrics: ["Role families", "Scope types", "Access levels", "Review items"] },
  "partner-users": { title: "Partner Users", group: "User & Permission Management", intro: "Connected access administration remains in the existing user workflow.", focus: "Partner access", metrics: ["Partner roles", "Partners", "Scope types", "Review items"] },
  "staff-users": { title: "Staff Users", group: "User & Permission Management", intro: "Connected access administration remains in the existing user workflow.", focus: "Staff access", metrics: ["Staff roles", "Sites", "Scope types", "Review items"] },
  "roles": { title: "Roles", group: "User & Permission Management", intro: "Local role matrix preview. Role assignments are not changed here.", focus: "Role catalog", metrics: ["Role templates", "Modules", "Actions", "Scope levels"] },
  "permissions": { title: "Permissions", group: "User & Permission Management", intro: "Preview a permission matrix for view, create, edit, approve, and export actions.", focus: "Permission matrix", metrics: ["Modules", "Actions", "Scopes", "Rules"] },
  "system-activity": { title: "System Activity", group: "Audit Log", intro: "Search real platform audit events and inspect recorded changes.", focus: "System activity", metrics: ["Events", "Modules", "Actions", "Users"] },
  "configuration-changes": { title: "Configuration Changes", group: "Audit Log", intro: "Review configuration events with safe before-and-after snapshots.", focus: "Configuration events", metrics: ["Changes", "Categories", "Actions", "Results"] },
  "user-activity": { title: "User Activity", group: "Audit Log", intro: "Review real account access assignments and administrator activity.", focus: "User activity", metrics: ["Events", "Users", "Scope changes", "Results"] },
};

const sampleRows: PreviewRow[] = [
  { id: "SMP-014", name: "WashConnect Thảo Điền", area: "TP. Hồ Chí Minh · Đối tác An Phúc", status: "Đang hoạt động", value: "128", note: "Cụm miền Nam · hồ sơ minh họa" },
  { id: "SMP-021", name: "WashConnect Ninh Kiều", area: "Cần Thơ · Đối tác Mekong Auto", status: "Cần rà soát", value: "96", note: "Cụm miền Tây · hồ sơ minh họa" },
  { id: "SMP-032", name: "WashConnect Hải Châu", area: "Đà Nẵng · Đối tác Bờ Biển", status: "Đang hoạt động", value: "84", note: "Cụm miền Trung · hồ sơ minh họa" },
  { id: "SMP-046", name: "WashConnect Cầu Giấy", area: "Hà Nội · Đối tác Thành Đô", status: "Tạm ngưng", value: "57", note: "Cụm miền Bắc · hồ sơ minh họa" },
  { id: "SMP-058", name: "WashConnect Đà Lạt", area: "Lâm Đồng · Đối tác Cao Nguyên", status: "Đang hoạt động", value: "73", note: "Cụm Tây Nguyên · hồ sơ minh họa" },
];

const alternateRows: PreviewRow[] = [
  { id: "EVT-208", name: "Cập nhật cấu hình dịch vụ", area: "Nguyễn Hà · Platform", status: "Thành công", value: "09:42", note: "Thay đổi cục bộ trong bộ dữ liệu mẫu" },
  { id: "EVT-214", name: "Phân công phạm vi địa điểm", area: "Lê Quỳnh · Access", status: "Đang rà soát", value: "10:18", note: "Mục minh họa, không phải lịch sử thực" },
  { id: "EVT-231", name: "Điều chỉnh workflow chuẩn", area: "Trần Phúc · Operations", status: "Thành công", value: "11:06", note: "Giá trị cũ / mới được dựng cho xem trước" },
  { id: "EVT-249", name: "Cập nhật quy tắc đặt lịch", area: "Mai Dung · Configuration", status: "Đã ghi nhận", value: "13:27", note: "Bản ghi giả lập, không gửi lên hệ thống" },
];

function fixtureRowsFor(slug: string): PreviewRow[] {
  if (slug.includes("activity") || slug.includes("changes") || slug.includes("audit")) return alternateRows;
  if (slug === "service-pricing") return [
    { id: "PR-S01", name: "Rửa xe tiêu chuẩn · Ô tô", area: "Thủ công · cấp nền tảng → trạm", status: "Đang hoạt động", value: "120,000 ₫", note: "Giá mẫu, chưa áp dụng cho bất kỳ địa điểm nào." },
    { id: "PR-S02", name: "Chăm sóc nội thất · SUV", area: "Chi tiết · cấp đối tác", status: "Cần rà soát", value: "350,000 ₫", note: "Quy tắc giá hư cấu để minh họa thứ tự ưu tiên." },
    { id: "PR-S03", name: "Rửa nhanh · Xe máy", area: "Tự động · cấp địa điểm", status: "Đang hoạt động", value: "45,000 ₫", note: "Không phải bảng giá thực tế hoặc báo giá khách hàng." },
  ];
  if (slug === "programs") return [
    { id: "PG-S01", name: "Chăm sóc định kỳ", area: "Khách cá nhân · toàn mạng lưới", status: "Đang hoạt động", value: "06 tuần", note: "Điều kiện và thời hạn chương trình chỉ là dữ liệu mẫu." },
    { id: "PG-S02", name: "Ưu đãi thành viên mới", area: "Khách mới · 12 trạm mẫu", status: "Đang rà soát", value: "10%", note: "Mức ưu đãi hư cấu; không thể đổi hoặc áp dụng." },
    { id: "PG-S03", name: "Gói doanh nghiệp", area: "Đội xe · khách tổ chức", status: "Tạm ngưng", value: "20 xe", note: "Không tạo quyền lợi hoặc hợp đồng thực." },
  ];
  if (slug === "package-catalog") return [
    { id: "PK-S01", name: "Gói rửa linh hoạt · 05 lượt", area: "Ô tô · rửa thủ công", status: "Đang hoạt động", value: "540,000 ₫", note: "Giá, số lượt và hiệu lực đều là fixture." },
    { id: "PK-S02", name: "Gói chăm sóc xe máy", area: "Xe máy · rửa nhanh", status: "Đang hoạt động", value: "180,000 ₫", note: "Gói minh họa, không thể mua hoặc sử dụng." },
    { id: "PK-S03", name: "Gói đội xe thương mại", area: "Van · 10 lượt", status: "Cần rà soát", value: "1,850,000 ₫", note: "Dữ liệu mẫu, không đại diện báo giá thực." },
  ];
  if (slug.includes("province")) return [
    { id: "PV-S01", name: "TP. Hồ Chí Minh", area: "Miền Nam · địa bàn mẫu", status: "Đang hoạt động", value: "128", note: "Bản ghi địa bàn hư cấu để xem bố cục Province 360." },
    { id: "PV-S02", name: "Cần Thơ", area: "Miền Tây · địa bàn mẫu", status: "Đang hoạt động", value: "46", note: "Bản ghi địa bàn hư cấu để so sánh hiệu suất." },
    { id: "PV-S03", name: "Đà Nẵng", area: "Miền Trung · địa bàn mẫu", status: "Cần rà soát", value: "37", note: "Điểm địa lý minh họa, không dùng làm tọa độ." },
    { id: "PV-S04", name: "Lâm Đồng", area: "Tây Nguyên · địa bàn mẫu", status: "Đang hoạt động", value: "22", note: "Bản ghi địa bàn giả lập, chỉ dùng trong preview." },
  ];
  if (slug.includes("partner")) return [
    { id: "PT-S01", name: "An Phúc Mobility", area: "TP. Hồ Chí Minh · đối tác mẫu", status: "Đang hoạt động", value: "128", note: "Hồ sơ đối tác giả lập · 4 địa điểm trong bộ mẫu." },
    { id: "PT-S02", name: "Mekong Auto Care", area: "Cần Thơ · đối tác mẫu", status: "Đang hoạt động", value: "96", note: "Hồ sơ đối tác giả lập · dữ liệu chỉ để xem trước." },
    { id: "PT-S03", name: "Bờ Biển Service", area: "Đà Nẵng · đối tác mẫu", status: "Cần rà soát", value: "84", note: "Hồ sơ đối tác giả lập · chưa liên kết hệ thống." },
    { id: "PT-S04", name: "Cao Nguyên Wash", area: "Lâm Đồng · đối tác mẫu", status: "Tạm ngưng", value: "57", note: "Hồ sơ đối tác giả lập · trạng thái không có hiệu lực thực." },
  ];
  if (slug.includes("vehicle")) return [
    { id: "VH-S14", name: "Mazda CX-5 · 51K-284.16", area: "Khách mẫu · TP. Hồ Chí Minh", status: "Đang hoạt động", value: "08", note: "Xe giả lập, không khớp với hồ sơ thật." },
    { id: "VH-S18", name: "Toyota Corolla Cross · 65A-517.42", area: "Khách mẫu · Cần Thơ", status: "Đang hoạt động", value: "05", note: "Dữ liệu xe và lượt rửa chỉ minh họa." },
    { id: "VH-S31", name: "Honda Vision · 59A-923.08", area: "Khách mẫu · TP. Hồ Chí Minh", status: "Cần rà soát", value: "03", note: "Bản ghi giả lập để xem bộ lọc theo loại xe." },
  ];
  if (slug.includes("customer")) return [
    { id: "KH-S481", name: "Nguyễn Minh Anh", area: "Đối tác An Phúc · khách mẫu", status: "Đang hoạt động", value: "08", note: "Hồ sơ khách hàng giả lập, không phải tài khoản thực." },
    { id: "KH-S492", name: "Trần Quốc Bảo", area: "Mekong Auto Care · khách mẫu", status: "Đang hoạt động", value: "05", note: "Thông tin phân tích chỉ nhằm minh họa." },
    { id: "KH-S503", name: "Lê Hoàng Phúc", area: "Cao Nguyên Wash · khách mẫu", status: "Cần rà soát", value: "02", note: "Bản ghi không được dùng để liên hệ khách hàng." },
  ];
  if (slug.includes("workflow") || slug.includes("process") || slug.includes("queue-rules") || slug.includes("booking-rules")) return [
    { id: "WF-S01", name: "Vehicle Arrival · Tiếp nhận xe", area: "Workflow tiêu chuẩn · bước 01", status: "Đang hoạt động", value: "03 phút", note: "Mốc quy trình minh họa, không phải SLA đã cấu hình." },
    { id: "WF-S02", name: "Vehicle Identification · Xác nhận xe", area: "Workflow tiêu chuẩn · bước 02", status: "Đang hoạt động", value: "02 phút", note: "Checklist và thời lượng đều là dữ liệu mẫu." },
    { id: "WF-S03", name: "Queue & Bay Assignment · Điều phối", area: "Workflow tiêu chuẩn · bước 03", status: "Cần rà soát", value: "05 phút", note: "Quy tắc hàng đợi giả lập, không áp dụng cho trạm." },
    { id: "WF-S04", name: "Quality Control · Kiểm tra", area: "Workflow tiêu chuẩn · bước 04", status: "Đang hoạt động", value: "04 phút", note: "Phiên bản quy trình hiển thị chỉ để xem giao diện." },
  ];
  if (slug.includes("bay") || slug.includes("equipment")) return [
    { id: "BY-S01", name: "Khoang rửa A · Thủ công", area: "WashConnect Thảo Điền · mẫu", status: "Đang hoạt động", value: "01", note: "Thiết bị và trạng thái khoang là fixture hư cấu." },
    { id: "BY-S02", name: "Khoang rửa B · Tự động", area: "WashConnect Ninh Kiều · mẫu", status: "Cần rà soát", value: "02", note: "Thông số bay minh họa, không phản ánh kết nối máy." },
    { id: "BY-S03", name: "Khoang chăm sóc · Chi tiết", area: "WashConnect Hải Châu · mẫu", status: "Tạm ngưng", value: "03", note: "Trạng thái chỉ thay đổi trong ví dụ giao diện." },
  ];
  if (slug.includes("active-orders") || slug.includes("monitoring") || slug.includes("site-status")) return [
    { id: "WO-S842", name: "Lượt rửa · 51K-284.16", area: "WashConnect Thảo Điền · khoang A", status: "Đang hoạt động", value: "12 phút", note: "Đơn và thời gian xử lý giả lập, không phải hoạt động live." },
    { id: "WO-S780", name: "Lượt rửa · 65A-517.42", area: "WashConnect Ninh Kiều · hàng đợi", status: "Cần rà soát", value: "18 phút", note: "Tình trạng queue minh họa, không phản ánh vận hành thật." },
    { id: "WO-S944", name: "Lượt rửa · 49A-316.72", area: "WashConnect Đà Lạt · khoang B", status: "Đang hoạt động", value: "09 phút", note: "Hồ sơ xe và thời gian là dữ liệu hư cấu." },
  ];
  if (["service-categories", "combos", "vehicle-categories", "vehicle-types", "vehicle-brands", "vehicle-models"].includes(slug)) return [
    { id: "CFG-S01", name: slug.includes("vehicle") ? "Xe du lịch · SUV" : "Rửa xe tiêu chuẩn", area: "Danh mục trung tâm · mẫu", status: "Đang hoạt động", value: "06", note: "Phân loại và mối liên kết chỉ mang tính minh họa." },
    { id: "CFG-S02", name: slug.includes("vehicle") ? "Xe máy · tay ga" : "Chăm sóc nội thất", area: "Danh mục trung tâm · mẫu", status: "Đang hoạt động", value: "04", note: "Dữ liệu không được áp dụng cho bất kỳ trạm nào." },
    { id: "CFG-S03", name: slug.includes("vehicle") ? "Xe thương mại · van" : "Rửa nhanh kết hợp phủ sáp", area: "Danh mục trung tâm · mẫu", status: "Cần rà soát", value: "02", note: "Bản xem trước, không ghi thay đổi cấu hình." },
  ];
  if (slug.includes("role") || slug.includes("permission") || slug.includes("user")) return [
    { id: "ROLE-S01", name: "Platform Super Admin", area: "Phạm vi nền tảng · mẫu", status: "Đang hoạt động", value: "View · Edit", note: "Vai trò minh họa, không cấp quyền truy cập." },
    { id: "ROLE-S02", name: "Partner Admin", area: "Phạm vi đối tác · mẫu", status: "Đang hoạt động", value: "View · Manage", note: "Ma trận phân quyền không phản ánh hệ thống thực." },
    { id: "ROLE-S03", name: "Site Staff", area: "Phạm vi địa điểm · mẫu", status: "Cần rà soát", value: "View · Create", note: "Dữ liệu vai trò giả lập; không được gán cho người dùng." },
  ];
  if (slug.includes("report") || slug.includes("analytics") || slug.includes("ranking") || slug.includes("performance")) return [
    { id: "AN-S01", name: "TP. Hồ Chí Minh · nhóm mẫu", area: "Chỉ số khu vực / nền tảng", status: "Đang hoạt động", value: "128", note: "Giá trị phân tích minh họa, không phải báo cáo thực." },
    { id: "AN-S02", name: "Mekong Auto Care · nhóm mẫu", area: "Chỉ số đối tác / địa điểm", status: "Đang hoạt động", value: "96", note: "Không dùng để suy luận hiệu suất đối tác." },
    { id: "AN-S03", name: "Dịch vụ rửa tiêu chuẩn · nhóm mẫu", area: "Phân tích dịch vụ / doanh thu", status: "Cần rà soát", value: "84", note: "Số liệu hư cấu cho trình diễn drill-down." },
  ];
  return sampleRows;
}

function SampleBanner() {
  return <div className="mb-5 flex items-start gap-3 rounded-xl border border-[#dbcda9] bg-[#fbf5e7] px-4 py-3.5 text-[#695a39]" role="status" data-testid="admin-preview-sample-notice">
    <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[#c5ae72] font-mono text-[10px] font-bold">i</span>
    <div><p className="text-xs font-bold tracking-wide">Bản xem trước · dữ liệu mẫu, không kết nối dữ liệu</p><p className="mt-1 text-[11px] leading-5 text-[#81724f]">Toàn bộ tên, mã và chỉ số dưới đây là fixture hư cấu. Tìm kiếm, lọc và drill-down chỉ thay đổi trạng thái hiển thị cục bộ.</p></div>
  </div>;
}

export function AdminPreviewPage() {
  const { slug = "" } = useParams<{ slug: string }>();
  const [, setLocation] = useLocation();
  const config = modules[slug] ?? {
    title: "Module preview", group: "WashConnect", intro: "A local sample workspace for exploring the module structure.", focus: "Sample records", metrics: ["Records", "Active", "Review", "Period"],
  };
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("Tất cả trạng thái");
  const [view, setView] = useState<"overview" | "records" | "map">("overview");
  const [selectedId, setSelectedId] = useState(sampleRows[0].id);
  const [includeReview, setIncludeReview] = useState(true);
  const baseRows = useMemo(() => fixtureRowsFor(slug), [slug]);
  const rows = useMemo(() => {
    return baseRows.filter((row) => {
      const matched = `${row.id} ${row.name} ${row.area} ${row.note}`.toLocaleLowerCase("vi").includes(query.toLocaleLowerCase("vi"));
      const statusMatch = status === "Tất cả trạng thái" || row.status === status;
      const reviewMatch = includeReview || !["Cần rà soát", "Đang rà soát"].includes(row.status);
      return matched && statusMatch && reviewMatch;
    });
  }, [baseRows, includeReview, query, status]);
  const selected = rows.find((row) => row.id === selectedId) ?? rows[0];
  const hasMap = slug.includes("map") || slug.includes("province-360") || slug.includes("wash-site-360") || slug.includes("site-information");
  const statuses = [...new Set(baseRows.map((row) => row.status))];

  if (slug === "dashboard-analytics") return <PlatformAnalyticsPage />;
  if (slug === "system-activity" || slug === "configuration-changes" || slug === "user-activity") {
    return <AdminAuditLogPage view={slug} />;
  }
  if (slug === "province-360") return <Province360Preview />;
  if (slug === "partner-performance") return <PartnerPerformancePreview />;
  if (slug === "wash-site-360") return <WashSite360Preview />;

  return <Module>
    <SampleBanner />
    <header className="relative mb-5 overflow-hidden rounded-2xl border border-[#cfe0d8] bg-[#e8f2ed] px-5 py-5 sm:px-7 sm:py-6" data-testid="admin-preview-header">
      <div className="pointer-events-none absolute -right-12 -top-24 h-64 w-64 rounded-full border border-[#c5d9ce] before:absolute before:inset-7 before:rounded-full before:border before:border-[#c5d9ce] after:absolute after:inset-14 after:rounded-full after:border after:border-[#c5d9ce]" />
      <div className="relative flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#488078]">{config.group} <span className="px-1 text-[#9cb9af]">/</span> local preview</p>
          <h1 className="mt-2 break-words text-[clamp(1.8rem,4vw,2.65rem)] font-semibold leading-tight tracking-[-.05em] text-[#20383a]" data-testid="text-admin-preview-title">{config.title}</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[#657c77]">{config.intro}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2 rounded-lg border border-[#cbded5] bg-[#f7faf7] px-3 py-2 text-[10px] font-semibold text-[#54736c]"><ShieldAlert className="h-4 w-4 text-[#8d7441]" /> Local-only · no live data</div>
      </div>
    </header>

    <section className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4" aria-label="Chỉ số minh họa" data-testid="admin-preview-metrics">
      {config.metrics.map((label, index) => {
        const value = ["05", "03", index === 2 ? "438" : "12", index === 3 ? "84.6%" : "—"][index];
        return <Panel key={label} className="relative overflow-hidden p-4" data-testid={`preview-metric-${index}`}><div className="absolute -right-3 -top-4 h-16 w-16 rounded-full bg-[#edf5f0]" /><div className="relative flex items-center justify-between gap-2"><span className="text-[10px] font-bold uppercase tracking-[.1em] text-[#7b8d87]">{label}</span>{index % 2 ? <Activity className="h-4 w-4 text-[#43877a]" /> : <BarChart3 className="h-4 w-4 text-[#43877a]" />}</div><p className="relative mt-3 font-mono text-2xl font-semibold tracking-[-.04em] text-[#294447]">{value}</p><p className="relative mt-1 text-[10px] text-[#8a9993]">Chỉ số mẫu · không phải dữ liệu thực</p></Panel>;
      })}
    </section>

    <section className="mb-5 grid gap-4 xl:grid-cols-[1.25fr_.75fr]">
      <Panel className="overflow-hidden">
        <div className="border-b border-[#e4ece9] px-4 py-4 sm:px-5">
          <div className="flex flex-col justify-between gap-3 md:flex-row md:items-end">
            <div><p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#4a857b]">Local workspace</p><h2 className="mt-1 text-base font-semibold text-[#294447]">{config.focus}</h2><p className="mt-1 text-[11px] text-[#81918c]">Tương tác dưới đây chỉ tác động lên các bản ghi hư cấu của phiên xem này.</p></div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <label className="relative block"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" /><input value={query} onChange={(event) => setQuery(event.target.value)} className="h-10 w-full rounded-lg border border-[#d5e1de] bg-white pl-9 pr-3 text-sm text-[#294447] outline-none focus:border-[#6daaa4] focus:ring-2 focus:ring-[#cce4df] sm:w-52" placeholder="Tìm bản ghi mẫu" aria-label="Tìm bản ghi mẫu" data-testid="input-preview-search" /></label>
              <select value={status} onChange={(event) => setStatus(event.target.value)} className="h-10 rounded-lg border border-[#d5e1de] bg-white px-3 text-xs text-[#536c69]" aria-label="Lọc trạng thái mẫu" data-testid="select-preview-status"><option>Tất cả trạng thái</option>{statuses.map((item) => <option key={item}>{item}</option>)}</select>
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between gap-3">
            <nav className="flex gap-1 overflow-x-auto" aria-label="Chế độ xem mẫu" role="tablist">
              {([{ id: "overview", label: "Tổng quan" }, { id: "records", label: "Bản ghi" }, ...(hasMap ? [{ id: "map", label: "Bản đồ mẫu" }] : [])] as Array<{ id: "overview" | "records" | "map"; label: string }>).map((item) => <button key={item.id} type="button" role="tab" aria-selected={view === item.id} onClick={() => setView(item.id)} className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold transition ${view === item.id ? "bg-[#176c70] text-white" : "text-[#718481] hover:bg-[#f1f7f3]"}`} data-testid={`tab-preview-${item.id}`}>{item.label}</button>)}
            </nav>
            <button type="button" onClick={() => setIncludeReview((current) => !current)} aria-pressed={!includeReview} className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-[10px] font-semibold ${includeReview ? "border-[#d5e1de] bg-white text-[#607773]" : "border-[#c7dfd3] bg-[#edf7f0] text-[#337865]"}`} data-testid="button-preview-review-filter"><SlidersHorizontal className="h-3.5 w-3.5" />{includeReview ? "Ẩn mục rà soát" : "Hiện mục rà soát"}</button>
          </div>
        </div>

        {view === "map" ? <div className="relative min-h-[300px] overflow-hidden bg-[#e9f0eb] p-5" data-testid="preview-map-canvas">
          <div className="absolute inset-0 opacity-70" style={{ backgroundImage: "linear-gradient(27deg, transparent 48%, #d0ddd2 49%, #d0ddd2 50%, transparent 51%), linear-gradient(112deg, transparent 48%, #d0ddd2 49%, #d0ddd2 50%, transparent 51%)", backgroundSize: "190px 135px" }} />
          <div className="absolute left-[13%] top-[27%] h-24 w-32 rounded-[55%] border border-[#cbd9cf] bg-[#dce9dd]/60" /><div className="absolute right-[12%] top-[18%] h-32 w-40 rounded-[55%] border border-[#cbd9cf] bg-[#dce9dd]/55" /><div className="absolute bottom-[13%] left-[42%] h-28 w-40 rounded-[55%] border border-[#cbd9cf] bg-[#dce9dd]/60" />
          {baseRows.slice(0, 5).map((row, index) => <button key={row.id} type="button" onClick={() => { setSelectedId(row.id); setView("overview"); }} className="absolute z-10 flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-[#176c70] text-[10px] font-bold text-white shadow-md transition hover:scale-105" style={{ left: `${16 + index * 16}%`, top: `${27 + (index % 3) * 17}%` }} aria-label={`Chọn điểm mẫu ${row.name}`} data-testid={`button-map-pin-${row.id}`}><MapPin className="h-4 w-4" /></button>)}
          <div className="absolute bottom-4 left-4 rounded-lg border border-[#d8e4db] bg-[#fffefa]/90 px-3 py-2 text-[10px] text-[#667b75]">Bản đồ khái niệm · vị trí không chính xác</div>
        </div> : view === "overview" ? <div className="grid gap-4 p-4 sm:p-5 lg:grid-cols-[1fr_.8fr]">
          <div className="rounded-xl border border-[#e0eae5] bg-[#f8fbf8] p-4">
            <div className="flex items-start justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#52857a]">{config.focus}</p><h3 className="mt-1 text-sm font-semibold text-[#334c4c]">Phân bổ trong kỳ mẫu</h3></div><span className="rounded-full bg-[#e7f2eb] px-2 py-1 text-[9px] font-bold text-[#4e786a]">PREVIEW</span></div>
            <div className="mt-5 space-y-4">{baseRows.slice(0, 4).map((row, index) => <button type="button" key={row.id} onClick={() => { setSelectedId(row.id); setView("records"); }} className="block w-full text-left" data-testid={`button-preview-bar-${row.id}`}><span className="mb-1.5 flex justify-between gap-3 text-[11px]"><span className="truncate font-medium text-[#526b67]">{row.name}</span><span className="font-mono text-[#6e8580]">{[82, 67, 54, 39][index]}%</span></span><span className="block h-2 overflow-hidden rounded-full bg-[#e3ebe6]"><span className="block h-full rounded-full bg-[#62a892]" style={{ width: `${[82, 67, 54, 39][index]}%` }} /></span></button>)}</div>
            <p className="mt-4 border-t border-[#e4ece8] pt-3 text-[10px] text-[#899792]">Tỷ lệ hiển thị là dữ liệu minh họa, không được suy ra từ hệ thống.</p>
          </div>
          <div className="rounded-xl border border-[#e0eae5] bg-white p-4">
            <div className="flex items-center gap-2"><Clock3 className="h-4 w-4 text-[#47847b]" /><h3 className="text-sm font-semibold text-[#334c4c]">Điểm cần xem</h3></div>
            <div className="mt-4 space-y-2">
              {baseRows.slice(0, 3).map((row, index) => <button type="button" key={row.id} onClick={() => { setSelectedId(row.id); setView("records"); }} className="flex w-full items-start gap-3 rounded-lg border border-[#e9efeb] p-3 text-left transition hover:bg-[#f7faf8]" data-testid={`button-preview-insight-${row.id}`}><span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${index === 1 ? "bg-[#faf2df] text-[#977b3e]" : "bg-[#e9f4ee] text-[#428477]"}`}>{index === 1 ? <ArrowDownRight className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}</span><span className="min-w-0"><span className="block text-xs font-semibold text-[#425d59]">{row.name}</span><span className="mt-1 block text-[10px] leading-4 text-[#81918c]">{row.note}</span></span><ChevronRight className="mt-1 h-4 w-4 shrink-0 text-[#9aaba5]" /></button>)}
            </div>
          </div>
        </div> : <div className="overflow-x-auto" data-testid="preview-records">
          {rows.length ? <table className="w-full min-w-[640px] text-left"><thead><tr className="bg-[#f2f7f5] text-[9px] uppercase tracking-[.13em] text-[#718481]"><th className="px-4 py-3 font-bold sm:px-5">Bản ghi mẫu</th><th className="px-4 py-3 font-bold">Khu vực / liên hệ</th><th className="px-4 py-3 font-bold">Giá trị</th><th className="px-4 py-3 font-bold">Trạng thái</th><th className="px-4 py-3" /></tr></thead><tbody className="divide-y divide-[#edf1ef]">{rows.map((row) => <tr key={row.id} className={selected?.id === row.id ? "bg-[#f4faf6]" : ""} data-testid={`row-preview-${row.id}`}><td className="px-4 py-3.5 sm:px-5"><button type="button" onClick={() => setSelectedId(row.id)} className="text-left"><span className="block text-xs font-semibold text-[#314b4a]">{row.name}</span><span className="mt-1 block font-mono text-[9px] text-[#84948e]">{row.id}</span></button></td><td className="px-4 py-3.5 text-xs text-[#687d77]">{row.area}</td><td className="px-4 py-3.5 font-mono text-xs text-[#4e7069]">{row.value}</td><td className="px-4 py-3.5"><span className={`rounded-full px-2 py-1 text-[9px] font-bold ${row.status.includes("rà soát") ? "bg-[#fbf3e0] text-[#8b7138]" : row.status.includes("ngưng") ? "bg-[#f7ebe7] text-[#98604e]" : "bg-[#e8f4ec] text-[#4c7c65]"}`}>{row.status}</span></td><td className="px-4 py-3.5 text-right"><button type="button" onClick={() => setSelectedId(row.id)} className="rounded-md p-2 text-[#56877b] hover:bg-[#eaf4ee]" aria-label={`Mở chi tiết ${row.name}`} data-testid={`button-open-preview-${row.id}`}><ArrowUpRightFromSquare className="h-4 w-4" /></button></td></tr>)}</tbody></table>
            : <div className="px-5 py-12 text-center" data-testid="preview-empty-state"><Search className="mx-auto h-6 w-6 text-[#9aafaa]" /><p className="mt-3 text-sm font-semibold text-[#526966]">Không có bản ghi phù hợp</p><p className="mt-1 text-xs text-[#83938f]">Thử thay đổi từ khóa hoặc bộ lọc.</p></div>}
        </div>}
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e7eeeb] bg-[#fcfdfb] px-4 py-3 text-[10px] text-[#84938f] sm:px-5"><span data-testid="text-preview-result-count">{rows.length} bản ghi mẫu đang hiển thị</span><span>Thao tác không lưu và không gửi dữ liệu</span></footer>
      </Panel>

      <Panel className="overflow-hidden">
        <div className="border-b border-[#e4ece9] px-4 py-4 sm:px-5"><p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#4a857b]">Drill-down</p><h2 className="mt-1 text-base font-semibold text-[#294447]">Chi tiết đang chọn</h2><p className="mt-1 text-[11px] text-[#81918c]">Chọn một dòng để xem thông tin minh họa.</p></div>
        {selected ? <div className="p-4 sm:p-5" data-testid="preview-selected-record"><div className="flex items-start justify-between gap-3"><div><p className="font-mono text-[10px] text-[#81918c]">{selected.id}</p><h3 className="mt-1 text-lg font-semibold leading-snug text-[#2b4547]" data-testid="text-preview-selected-name">{selected.name}</h3></div><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#eaf4ef] text-[#3c8074]"><MapPin className="h-4 w-4" /></span></div>
          <p className="mt-3 text-xs leading-5 text-[#6f837e]">{selected.note}</p>
          <dl className="mt-5 divide-y divide-[#e9efec] rounded-xl border border-[#e4ece8] bg-[#fbfdfb] px-3"><div className="flex justify-between gap-3 py-3"><dt className="text-[10px] text-[#81918c]">Địa bàn / nhóm</dt><dd className="text-right text-[10px] font-semibold text-[#4a6661]">{selected.area}</dd></div><div className="flex justify-between gap-3 py-3"><dt className="text-[10px] text-[#81918c]">Chỉ số minh họa</dt><dd className="font-mono text-xs font-semibold text-[#3b7068]">{selected.value}</dd></div><div className="flex justify-between gap-3 py-3"><dt className="text-[10px] text-[#81918c]">Trạng thái</dt><dd className="text-xs font-semibold text-[#4a6661]">{selected.status}</dd></div></dl>
          <button type="button" onClick={() => setLocation("/dashboard")} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#cdded6] bg-white px-3 py-2.5 text-xs font-semibold text-[#47776f] hover:bg-[#f5faf7]" data-testid="button-preview-back-dashboard">Trở lại Dashboard <ArrowUpRight className="h-3.5 w-3.5" /></button>
          <Link href="/reports" className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#176c70] px-3 py-2.5 text-xs font-semibold text-white hover:bg-[#105b60]" data-testid="link-preview-connected-reports">Báo cáo đã kết nối <ChevronRight className="h-3.5 w-3.5" /></Link>
        </div> : <div className="p-6 text-center" data-testid="preview-detail-empty"><CircleHelp className="mx-auto h-6 w-6 text-[#93a9a2]" /><p className="mt-2 text-xs text-[#80918c]">Không có kết quả đang chọn.</p></div>}
      </Panel>
    </section>
    <p className="px-1 text-[10px] leading-5 text-[#8a9994]">Đây là prototype giao diện. Chức năng vận hành thực tế, nguồn dữ liệu và lưu thay đổi không nằm trong Task #76.</p>
  </Module>;
}

export default AdminPreviewPage;
