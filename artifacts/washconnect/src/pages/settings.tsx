import { useState, useEffect } from "react";
import { useHeader } from "@/contexts/HeaderContext";
import { 
  Search, 
  Settings2,
  CheckCircle2,
  Wrench,
  PowerOff,
  Edit,
  RefreshCw,
  Info
} from "lucide-react";
import { Input } from "@/components/ui/input";

export default function Settings() {
  const { setBreadcrumb } = useHeader();
  const [activeTopTab, setActiveTopTab] = useState("web");
  const [activeWebTab, setActiveWebTab] = useState("general");
  const [activeDeviceTab, setActiveDeviceTab] = useState("list");

  useEffect(() => {
    setBreadcrumb("Cài đặt > Cấu hình hệ thống");
  }, [setBreadcrumb]);

  const webTabs = [
    { id: "general", label: "Thông tin chung" },
    { id: "ui", label: "Giao diện" },
    { id: "banner", label: "Banner" },
    { id: "page", label: "Trang" },
    { id: "seo", label: "SEO" },
    { id: "integrate", label: "Tích hợp" },
    { id: "email", label: "Email & SMS" },
    { id: "security", label: "Bảo mật" }
  ];

  const deviceTabs = [
    { id: "list", label: "Danh sách thiết bị" },
    { id: "type", label: "Loại thiết bị" },
    { id: "group", label: "Nhóm thiết bị" },
    { id: "protocol", label: "Giao thức kết nối" },
    { id: "alert", label: "Cảnh báo" }
  ];

  return (
    <div className="h-full flex flex-col animate-in fade-in duration-300">
      
      {/* Top Tabs */}
      <div className="flex border-b border-gray-200 mb-6 shrink-0">
        <button 
          onClick={() => setActiveTopTab("web")}
          className={`px-6 py-3 font-medium text-sm border-b-2 transition-colors ${
            activeTopTab === "web" ? "border-blue-600 text-blue-600" : "border-transparent text-gray-500 hover:text-gray-900"
          }`}
        >
          Cấu hình trang web
        </button>
        <button 
          onClick={() => setActiveTopTab("device")}
          className={`px-6 py-3 font-medium text-sm border-b-2 transition-colors ${
            activeTopTab === "device" ? "border-blue-600 text-blue-600" : "border-transparent text-gray-500 hover:text-gray-900"
          }`}
        >
          Cấu hình thiết bị
        </button>
      </div>

      <div className="flex-1 bg-white border border-gray-200 shadow-sm rounded-xl overflow-hidden flex min-h-0">
        
        {activeTopTab === "web" && (
          <>
            {/* WEB CONFIG: LEFT */}
            <div className="w-[55%] border-r border-gray-200 flex flex-col">
              <div className="p-6 border-b border-gray-100 shrink-0">
                <h2 className="font-bold text-base tracking-wide uppercase text-slate-800 mb-6">Cấu hình trang web</h2>
                <div className="flex flex-wrap gap-2">
                  {webTabs.map(t => (
                    <button 
                      key={t.id}
                      onClick={() => setActiveWebTab(t.id)}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                        activeWebTab === t.id ? "bg-slate-800 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
              
              <div className="flex-1 overflow-auto p-6 space-y-6">
                {activeWebTab === "general" && (
                  <>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-1.5 col-span-2">
                        <label className="text-sm font-medium text-slate-700">Tên website</label>
                        <Input defaultValue="Nền tảng quản lý rửa xe" className="text-sm" />
                      </div>
                      
                      <div className="space-y-1.5 col-span-2">
                        <label className="text-sm font-medium text-slate-700">Mô tả</label>
                        <textarea className="w-full min-h-[80px] p-2 border border-gray-200 rounded-md text-sm outline-none focus:border-blue-500" defaultValue="Hệ thống quản lý chuỗi rửa xe..."></textarea>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-sm font-medium text-slate-700">Domain</label>
                        <Input defaultValue="https://washplatform.vn" className="text-sm" />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-sm font-medium text-slate-700">Email liên hệ</label>
                        <Input defaultValue="info@washplatform.vn" className="text-sm" />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-sm font-medium text-slate-700">Số điện thoại</label>
                        <Input defaultValue="1900 1234" className="text-sm" />
                      </div>

                      <div className="space-y-1.5 col-span-2">
                        <label className="text-sm font-medium text-slate-700">Địa chỉ</label>
                        <Input defaultValue="123 Nguyễn Văn Linh, Quận 7..." className="text-sm" />
                      </div>
                    </div>

                    <div className="space-y-4 pt-4 border-t border-gray-100">
                      <div>
                        <label className="text-sm font-medium text-slate-700 block mb-2">Logo</label>
                        <div className="flex items-center gap-4">
                          <div className="w-20 h-20 bg-blue-50 border border-dashed border-blue-200 rounded-lg flex items-center justify-center p-2 text-center">
                            <span className="text-[8px] font-bold text-blue-800">AUTO WASH PLATFORM</span>
                          </div>
                          <div className="space-y-2">
                            <button className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-3 py-1.5 rounded text-xs font-medium mr-2">Tải lên logo mới</button>
                            <button className="text-red-500 hover:bg-red-50 px-3 py-1.5 rounded text-xs font-medium">Xóa</button>
                          </div>
                        </div>
                      </div>

                      <div>
                        <label className="text-sm font-medium text-slate-700 block mb-2">Favicon</label>
                        <div className="flex items-center gap-4">
                          <div className="w-10 h-10 bg-slate-100 border rounded flex items-center justify-center">
                            <span className="text-[8px] font-bold text-slate-400">ICO</span>
                          </div>
                          <button className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-3 py-1.5 rounded text-xs font-medium">Tải lên</button>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-4 pt-4 border-t border-gray-100">
                      <label className="text-sm font-medium text-slate-700 block">Mạng xã hội</label>
                      <div className="grid grid-cols-2 gap-4">
                        <Input placeholder="Facebook URL" className="text-sm" />
                        <Input placeholder="Zalo URL" className="text-sm" />
                        <Input placeholder="YouTube URL" className="text-sm" />
                        <Input placeholder="TikTok URL" className="text-sm" />
                      </div>
                    </div>

                    <div className="space-y-4 pt-4 border-t border-gray-100">
                      <label className="text-sm font-medium text-slate-700 block">Tính năng hiển thị</label>
                      <div className="grid grid-cols-2 gap-4">
                        <label className="flex items-center gap-2 text-sm cursor-pointer">
                          <input type="checkbox" defaultChecked className="rounded border-gray-300 text-blue-600 focus:ring-blue-500 w-4 h-4" /> Hiển thị bản đồ trạm
                        </label>
                        <label className="flex items-center gap-2 text-sm cursor-pointer">
                          <input type="checkbox" defaultChecked className="rounded border-gray-300 text-blue-600 focus:ring-blue-500 w-4 h-4" /> Hiển thị chat hỗ trợ
                        </label>
                        <label className="flex items-center gap-2 text-sm cursor-pointer">
                          <input type="checkbox" defaultChecked className="rounded border-gray-300 text-blue-600 focus:ring-blue-500 w-4 h-4" /> Hiển thị tin tức
                        </label>
                        <label className="flex items-center gap-2 text-sm cursor-pointer">
                          <input type="checkbox" className="rounded border-gray-300 text-blue-600 focus:ring-blue-500 w-4 h-4" /> Hiển thị đánh giá
                        </label>
                      </div>
                    </div>

                    <div className="flex justify-end pt-6">
                      <button className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2 rounded-lg text-sm font-medium transition-colors">
                        Lưu cấu hình
                      </button>
                    </div>
                  </>
                )}
                {activeWebTab !== "general" && (
                  <div className="flex items-center justify-center h-40 text-slate-400">Chọn "Thông tin chung" để xem mẫu</div>
                )}
              </div>
            </div>

            {/* WEB CONFIG: RIGHT (DEVICE PREVIEW) */}
            <div className="w-[45%] flex flex-col bg-slate-50/50">
              <div className="p-6 border-b border-gray-100 shrink-0">
                <h2 className="font-bold text-base tracking-wide uppercase text-slate-800 mb-6">Cấu hình thiết bị</h2>
                <div className="flex flex-wrap gap-2">
                  {deviceTabs.map(t => (
                    <button 
                      key={t.id}
                      onClick={() => setActiveDeviceTab(t.id)}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                        activeDeviceTab === t.id ? "bg-slate-800 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 overflow-auto p-6">
                {activeDeviceTab === "list" && (
                  <DeviceManagementContent compact={true} />
                )}
              </div>
            </div>
          </>
        )}

        {activeTopTab === "device" && (
          <div className="flex-1 flex flex-col w-full">
            <div className="p-6 border-b border-gray-100 shrink-0 bg-white">
              <div className="flex items-center justify-between mb-6">
                <h2 className="font-bold text-base tracking-wide uppercase text-slate-800">Quản lý & Cấu hình thiết bị IoT</h2>
              </div>
              <div className="flex gap-4 border-b border-gray-200">
                {deviceTabs.map(t => (
                  <button 
                    key={t.id}
                    onClick={() => setActiveDeviceTab(t.id)}
                    className={`pb-3 text-sm font-medium border-b-2 transition-colors ${
                      activeDeviceTab === t.id ? "border-blue-600 text-blue-600" : "border-transparent text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-auto p-6 bg-slate-50/50">
              {activeDeviceTab === "list" && (
                <DeviceManagementContent compact={false} />
              )}
            </div>
          </div>
        )}

      </div>
    </div>
  );
}

// Sub-component for the device table used in both tabs
function DeviceManagementContent({ compact }: { compact: boolean }) {
  return (
    <div className="space-y-4">
      {/* Stats Row */}
      <div className={`grid ${compact ? 'grid-cols-2' : 'grid-cols-4'} gap-3`}>
        <div className="bg-white p-3 rounded-lg border shadow-sm flex items-center gap-3">
          <div className="p-2 bg-slate-100 rounded-md"><Settings2 className="w-4 h-4 text-slate-600" /></div>
          <div>
            <div className="text-xs text-slate-500">Tổng thiết bị</div>
            <div className="font-bold text-slate-800">186</div>
          </div>
        </div>
        <div className="bg-white p-3 rounded-lg border shadow-sm flex items-center gap-3">
          <div className="p-2 bg-emerald-50 rounded-md"><CheckCircle2 className="w-4 h-4 text-emerald-600" /></div>
          <div>
            <div className="text-xs text-slate-500">Đang hoạt động</div>
            <div className="font-bold text-emerald-600">162 <span className="text-[10px] font-normal">/ 87.1%</span></div>
          </div>
        </div>
        <div className="bg-white p-3 rounded-lg border shadow-sm flex items-center gap-3">
          <div className="p-2 bg-amber-50 rounded-md"><Wrench className="w-4 h-4 text-amber-600" /></div>
          <div>
            <div className="text-xs text-slate-500">Bảo trì</div>
            <div className="font-bold text-amber-600">12 <span className="text-[10px] font-normal">/ 6.5%</span></div>
          </div>
        </div>
        <div className="bg-white p-3 rounded-lg border shadow-sm flex items-center gap-3">
          <div className="p-2 bg-red-50 rounded-md"><PowerOff className="w-4 h-4 text-red-600" /></div>
          <div>
            <div className="text-xs text-slate-500">Ngừng hoạt động</div>
            <div className="font-bold text-red-600">12 <span className="text-[10px] font-normal">/ 6.5%</span></div>
          </div>
        </div>
      </div>

      {/* Filters Row */}
      <div className="flex flex-wrap gap-2">
        <select className="border border-gray-200 rounded px-2 py-1.5 text-xs bg-white outline-none">
          <option>Tất cả trạm</option>
          <option>Trạm 01 - Nguyễn Văn Linh</option>
        </select>
        <select className="border border-gray-200 rounded px-2 py-1.5 text-xs bg-white outline-none">
          <option>Tất cả loại</option>
          <option>Camera ANPR</option>
          <option>PLC</option>
        </select>
        <select className="border border-gray-200 rounded px-2 py-1.5 text-xs bg-white outline-none">
          <option>Tất cả trạng thái</option>
          <option>Hoạt động</option>
          <option>Bảo trì</option>
        </select>
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 absolute left-2 top-2 text-gray-400" />
          <input type="text" placeholder="Tìm kiếm thiết bị..." className="w-full border border-gray-200 rounded pl-7 pr-2 py-1.5 text-xs outline-none focus:border-blue-500" />
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border rounded-lg overflow-hidden shadow-sm">
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 border-b border-gray-200 text-slate-600">
            <tr>
              <th className="px-3 py-2.5 font-medium">#</th>
              <th className="px-3 py-2.5 font-medium">Tên thiết bị</th>
              <th className="px-3 py-2.5 font-medium">Loại</th>
              <th className="px-3 py-2.5 font-medium">Trạm</th>
              {!compact && <th className="px-3 py-2.5 font-medium">IP</th>}
              <th className="px-3 py-2.5 font-medium">Trạng thái</th>
              <th className="px-3 py-2.5 font-medium text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {[
              { id: 1, name: "CAM 01 - Cổng vào", type: "Camera ANPR", station: "Trạm 01", ip: "192.168.1.101", status: "active" },
              { id: 2, name: "CAM 02 - Cổng ra", type: "Camera ANPR", station: "Trạm 01", ip: "192.168.1.102", status: "active" },
              { id: 3, name: "PLC - Khu tự phục vụ", type: "PLC", station: "Trạm 01", ip: "192.168.1.110", status: "active" },
              { id: 4, name: "Bơm cao áp 01", type: "Máy bơm", station: "Trạm 01", ip: "192.168.1.201", status: "active" },
              { id: 5, name: "Máy hút bụi 01", type: "Máy hút bụi", station: "Trạm 01", ip: "192.168.1.210", status: "maintenance" },
              { id: 6, name: "Barrier - Cổng vào", type: "Barrier", station: "Trạm 01", ip: "192.168.1.150", status: "active" },
              { id: 7, name: "Kiosk thanh toán 01", type: "Kiosk", station: "Trạm 01", ip: "192.168.1.160", status: "active" },
              { id: 8, name: "Màn hình LED 01", type: "Màn hình LED", station: "Trạm 01", ip: "192.168.1.170", status: "inactive" },
            ].map(row => (
              <tr key={row.id} className="hover:bg-slate-50">
                <td className="px-3 py-2.5 text-slate-500">{row.id}</td>
                <td className="px-3 py-2.5 font-medium text-slate-800">{row.name}</td>
                <td className="px-3 py-2.5 text-slate-600">{row.type}</td>
                <td className="px-3 py-2.5 text-slate-600">{row.station}</td>
                {!compact && <td className="px-3 py-2.5 text-slate-500 font-mono">{row.ip}</td>}
                <td className="px-3 py-2.5">
                  {row.status === "active" && <span className="inline-block px-1.5 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded text-[10px] font-medium">Hoạt động</span>}
                  {row.status === "maintenance" && <span className="inline-block px-1.5 py-0.5 bg-amber-50 text-amber-700 border border-amber-200 rounded text-[10px] font-medium">Bảo trì</span>}
                  {row.status === "inactive" && <span className="inline-block px-1.5 py-0.5 bg-slate-100 text-slate-600 border border-slate-200 rounded text-[10px] font-medium">Ngừng HĐ</span>}
                </td>
                <td className="px-3 py-2.5 text-right flex items-center justify-end gap-1">
                  <button className="p-1 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded" title="Chỉnh sửa"><Edit className="w-3.5 h-3.5" /></button>
                  <button className="p-1 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded" title="Đồng bộ"><RefreshCw className="w-3.5 h-3.5" /></button>
                  <button className="p-1 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded" title="Chi tiết"><Info className="w-3.5 h-3.5" /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        
        {/* Pagination */}
        <div className="p-3 border-t bg-white flex items-center justify-between text-xs text-slate-500">
          <div>Trang 1 của 24</div>
          <div className="flex items-center gap-2">
            <select className="border border-gray-200 rounded px-1.5 py-1 outline-none">
              <option>10/trang</option>
              <option>20/trang</option>
            </select>
            <div className="flex gap-1">
              <button className="px-2 py-1 border rounded hover:bg-slate-50 disabled:opacity-50" disabled>Trước</button>
              <button className="px-2 py-1 border rounded hover:bg-slate-50">Sau</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
