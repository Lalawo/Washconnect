export const standardLaunchChecklist = [
  { code: "legal_documents", title: "Hoàn tất hồ sơ pháp lý", description: "Kiểm tra giấy phép kinh doanh và hồ sơ pháp lý của cơ sở." },
  { code: "premises", title: "Xác nhận quyền sử dụng mặt bằng", description: "Xác nhận hợp đồng thuê, quyền sử dụng hoặc hồ sơ mặt bằng." },
  { code: "construction", title: "Nghiệm thu mặt bằng", description: "Xác nhận khu vực rửa, thoát nước, điện và lối xe ra vào." },
  { code: "wash_model_vehicle_types", title: "Cấu hình mô hình rửa và loại xe", description: "Xác nhận mô hình rửa và loại phương tiện phù hợp với năng lực trạm." },
  { code: "bays_equipment", title: "Kiểm tra khoang, thiết bị & an toàn", description: "Xác nhận khoang, máy móc, kết nối thiết bị, nghiệm thu mặt bằng và điều kiện an toàn." },
  { code: "services", title: "Gán dịch vụ được phép", description: "Xác nhận dịch vụ và tiện ích phù hợp đã được gán cho địa điểm." },
  { code: "pricing", title: "Cấu hình và rà soát bảng giá", description: "Xác nhận giá áp dụng đúng dịch vụ, mô hình rửa và loại phương tiện." },
  { code: "payment_methods", title: "Kiểm tra phương thức thanh toán", description: "Xác nhận phương thức thu tiền tại trạm đã được cấu hình và chạy thử." },
  { code: "operating_hours", title: "Cấu hình giờ hoạt động", description: "Kiểm tra lịch mở cửa và giờ vận hành dự kiến." },
  { code: "staff_readiness", title: "Phân công nhân sự vận hành", description: "Xác nhận người phụ trách và đội ngũ sẵn sàng vận hành." },
  { code: "wash_workflow_qc", title: "Chạy thử quy trình và QC", description: "Kiểm tra tiếp nhận, xếp hàng, phân khoang, rửa, QC và bàn giao." },
  { code: "platform_connectivity", title: "Kiểm tra kết nối nền tảng & ANPR", description: "Ghi nhận kết quả kết nối hệ thống, camera/provider ANPR hoặc phương án tiếp nhận thủ công; tích hợp thực tế cần thiết bị và thông tin nhà cung cấp." },
  { code: "final_readiness", title: "Xác nhận sẵn sàng khai trương", description: "Ghi nhận kết quả rà soát cuối trước khi đưa trạm vào hoạt động." },
] as const;

export function siteDevelopmentTaskEventSnapshot(
  task: {
    id: string;
    taskType: string;
    title: string;
    status: string;
    priority: string;
    dueDate: string | null;
    required: boolean;
  },
) {
  return {
    taskId: task.id,
    taskType: task.taskType,
    title: task.title,
    status: task.status,
    priority: task.priority,
    dueDate: task.dueDate,
    required: task.required,
  };
}
