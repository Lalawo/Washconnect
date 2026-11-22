export type ConfigurationMenuItem = {
  label: string;
  href: string;
  description: string;
  records?: string[];
};

export type ConfigurationMenuGroup = {
  id: string;
  label: string;
  items: ConfigurationMenuItem[];
};

const entry = (
  label: string,
  href: string,
  description: string,
  records?: string[],
): ConfigurationMenuItem => ({ label, href, description, records });

export const configurationMenuGroups: ConfigurationMenuGroup[] = [
  {
    id: "wash-models",
    label: "Wash Models",
    items: [
      entry("Wash Model List", "/configuration/wash-models", "Danh mục mô hình rửa dùng chung toàn mạng lưới."),
      entry("Wash Model 360", "/configuration/wash-models/WM", "Hồ sơ 360° về dịch vụ, quy trình, yêu cầu và hiệu suất của mô hình."),
      entry("Model Categories", "/configuration/wash-models/categories", "Phân nhóm mô hình theo cách thức và năng lực phục vụ.", ["Thủ công", "Tự động", "Tự phục vụ", "Lưu động"]),
      entry("Model-Service Mapping", "/configuration/wash-models/service-mapping", "Khai báo dịch vụ được cung cấp trong từng mô hình.", ["Manual Wash · Rửa tiêu chuẩn", "Automatic Wash · Rửa tự động", "Detailing Wash · Chăm sóc chi tiết"]),
      entry("Model Workflow", "/configuration/wash-models/workflow", "Sắp xếp các bước vận hành và thời lượng mục tiêu theo mô hình.", ["Tiếp nhận xe", "Tiền xử lý", "Rửa chính", "Kiểm tra chất lượng", "Bàn giao"]),
      entry("Model Requirements", "/configuration/wash-models/requirements", "Khai báo nhân sự, thiết bị, khu vực và năng lực tối thiểu.", ["Nhân sự được đào tạo", "Thiết bị áp lực cao", "Khoang rửa phù hợp", "Nguồn nước và thoát nước"]),
      entry("Site Assignment", "/locations", "Tra cứu trạm và mở cấu hình để phân công mô hình theo hiệu lực."),
    ],
  },
  {
    id: "services",
    label: "Services",
    items: [
      entry("Service List", "/service-catalog", "Danh mục dịch vụ chuẩn đang được quản lý trong hệ thống."),
      entry("Service Categories", "/configuration/services/categories", "Phân loại dịch vụ theo nhóm vận hành.", ["Rửa ngoại thất", "Chăm sóc nội thất", "Đánh bóng và phủ bảo vệ"]),
      entry("Service Details", "/configuration/services/details", "Thông tin mã dịch vụ, thời lượng, phương tiện và hình thức áp dụng.", ["Mã dịch vụ", "Thời lượng chuẩn", "Loại xe áp dụng", "Mô hình rửa"]),
      entry("Add-on Services", "/configuration/services/add-ons", "Dịch vụ bổ sung có thể ghép vào một lượt rửa.", ["Khử mùi cabin", "Vệ sinh khoang máy", "Phủ bảo vệ kính"]),
    ],
  },
  {
    id: "service-pricing",
    label: "Service Pricing",
    items: [
      entry("Price Lists", "/configuration/service-pricing/price-lists", "Quản lý bảng giá, thời hạn hiệu lực và phạm vi áp dụng.", ["Bảng giá tiêu chuẩn", "Bảng giá mùa cao điểm", "Bảng giá doanh nghiệp"]),
      entry("Service Pricing", "/configuration/service-pricing/service-pricing", "Cấu hình giá cơ sở cho từng dịch vụ.", ["Rửa tiêu chuẩn", "Rửa cao cấp", "Vệ sinh nội thất"]),
      entry("Vehicle Pricing", "/configuration/service-pricing/vehicle-pricing", "Điều chỉnh giá theo nhóm và kích thước phương tiện.", ["Xe máy", "Ô tô 4–5 chỗ", "SUV / MPV", "Xe thương mại"]),
      entry("Partner Pricing", "/configuration/service-pricing/partner-pricing", "Theo dõi mức giá riêng theo đối tác.", ["WashConnect Central", "Saigon Auto Care", "Mekong Wash"]),
      entry("Site Pricing", "/configuration/service-pricing/site-pricing", "Theo dõi bảng giá theo từng trạm rửa.", ["Trạm Nguyễn Văn Linh", "Trạm Thảo Điền", "Trạm Ninh Kiều"]),
      entry("Price Rules", "/configuration/service-pricing/price-rules", "Điều kiện ưu tiên, ngày hiệu lực và quy tắc chồng lấn giá.", ["Ưu tiên giá theo trạm", "Giá cuối tuần", "Kiểm tra trùng hiệu lực"]),
    ],
  },
  {
    id: "programs-packages",
    label: "Programs & Packages",
    items: [
      entry("Program List", "/configuration/programs-packages/programs", "Quản lý chương trình thành viên và chương trình ưu đãi."),
      entry("Package List", "/configuration/programs-packages/packages", "Quản lý gói dịch vụ, số lượt, giá và phạm vi sử dụng."),
      entry("Combo Management", "/configuration/programs-packages/combos", "Kết hợp nhiều dịch vụ trong một gói bán."),
      entry("Program Rules", "/configuration/programs-packages/program-rules", "Điều kiện tham gia và phạm vi áp dụng chương trình.", ["Đối tượng khách hàng", "Loại xe", "Đối tác / trạm", "Thời gian áp dụng"]),
      entry("Redemption Rules", "/configuration/programs-packages/redemption-rules", "Quy tắc đổi và sử dụng quyền lợi.", ["Giới hạn lượt đổi", "Trạm đủ điều kiện", "Thời hạn sử dụng"]),
    ],
  },
  {
    id: "vehicle-configuration",
    label: "Vehicle Configuration",
    items: [
      entry("Vehicle Categories", "/configuration/vehicle-configuration/categories", "Phân nhóm phương tiện phục vụ định giá và vận hành.", ["Hai bánh", "Ô tô", "Xe thương mại"]),
      entry("Vehicle Types", "/configuration/vehicle-configuration/types", "Danh mục loại xe và quy tắc phân loại.", ["Sedan", "SUV", "MPV", "Bán tải"]),
      entry("Vehicle Brands", "/configuration/vehicle-configuration/brands", "Danh mục hãng xe được chuẩn hóa toàn hệ thống.", ["Toyota", "Honda", "Hyundai", "VinFast"]),
      entry("Vehicle Models", "/configuration/vehicle-configuration/models", "Danh mục mẫu xe và liên kết với hãng, loại xe.", ["Vios", "Corolla Cross", "City", "VF 8"]),
    ],
  },
  {
    id: "operations-configuration",
    label: "Operations Configuration",
    items: [
      entry("Workflow Templates", "/configuration/operations-configuration/workflow-templates", "Mẫu quy trình có thể tái sử dụng giữa các mô hình và trạm.", ["Quy trình rửa thủ công", "Quy trình rửa tự động", "Quy trình chăm sóc chi tiết"]),
      entry("Process Steps", "/configuration/operations-configuration/process-steps", "Thư viện công đoạn, thời lượng và hướng dẫn thực hiện.", ["Tiếp nhận", "Rửa thân xe", "Làm khô", "Kiểm tra cuối"]),
      entry("Checklist Templates", "/configuration/operations-configuration/checklist-templates", "Mẫu checklist vận hành và kiểm tra chất lượng.", ["Checklist trước rửa", "Checklist kiểm tra chất lượng", "Checklist bàn giao"]),
      entry("Queue Rules", "/configuration/operations-configuration/queue-rules", "Quy tắc xếp hàng, ưu tiên và điều phối lượt xe.", ["Theo thời điểm đến", "Ưu tiên lịch hẹn", "Ưu tiên khách thành viên"]),
      entry("Bay Configuration", "/configuration/operations-configuration/bay-configuration", "Danh mục loại khoang và yêu cầu tương thích.", ["Khoang thủ công", "Khoang tự phục vụ", "Khoang tự động", "Khoang chăm sóc chi tiết"]),
    ],
  },
  {
    id: "system-configuration",
    label: "System Configuration",
    items: [
      entry("Customer Types", "/configuration/system-configuration/customer-types", "Danh mục phân loại khách hàng.", ["Cá nhân", "Doanh nghiệp", "Khách vãng lai"]),
      entry("Booking Types", "/configuration/system-configuration/booking-types", "Danh mục hình thức tiếp nhận và đặt lịch.", ["Khách đến trực tiếp", "Đặt lịch trước", "Điều phối doanh nghiệp"]),
      entry("Order Status", "/configuration/system-configuration/order-status", "Các trạng thái chuẩn trong vòng đời đơn hàng.", ["Chờ tiếp nhận", "Đang thực hiện", "Chờ thanh toán", "Hoàn tất"]),
      entry("Payment Methods", "/configuration/system-configuration/payment-methods", "Danh mục phương thức thanh toán được hệ thống nhận diện.", ["Tiền mặt", "Chuyển khoản", "Ví điện tử", "Gói dịch vụ"]),
      entry("Notification Templates", "/configuration/system-configuration/notification-templates", "Mẫu thông báo và sự kiện kích hoạt.", ["Xác nhận đặt lịch", "Xe sẵn sàng bàn giao", "Thanh toán thành công"]),
    ],
  },
];

export function getConfigurationItem(href: string) {
  return configurationMenuGroups
    .flatMap((group) => group.items)
    .find((item) => item.href === href);
}

export function getConfigurationItemByPath(category: string, slug: string) {
  return getConfigurationItem(`/configuration/${category}/${slug}`);
}
