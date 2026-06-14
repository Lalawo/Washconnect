import { useState, useEffect } from "react";
import { useHeader } from "@/contexts/HeaderContext";
import { 
  Search, 
  Folder, 
  ChevronRight, 
  ChevronDown, 
  Camera, 
  Image as ImageIcon,
  Pencil
} from "lucide-react";
import { Input } from "@/components/ui/input";

export default function Stations() {
  const { setBreadcrumb } = useHeader();

  useEffect(() => {
    setBreadcrumb("Cấu hình hệ thống > Khu vực trạm & Thiết bị");
  }, [setBreadcrumb]);

  const [expandedNodes, setExpandedNodes] = useState<Record<string, boolean>>({
    root: true,
    mienBac: true,
    haNoi: true
  });

  const toggleNode = (node: string) => {
    setExpandedNodes(prev => ({ ...prev, [node]: !prev[node] }));
  };

  return (
    <div className="flex h-full bg-white border shadow-sm rounded-xl overflow-hidden animate-in fade-in duration-300">
      
      {/* LEFT PANEL */}
      <div className="w-[280px] shrink-0 border-r flex flex-col bg-white">
        <div className="p-3 border-b">
          <h2 className="font-semibold text-sm mb-3">Danh sách khu vực trạm</h2>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-2 top-2 h-4 w-4 text-gray-400" />
              <Input placeholder="Tìm kiếm..." className="h-8 pl-8 text-xs" />
            </div>
            <button className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium px-2 rounded">
              + Thêm
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-auto p-2 text-sm">
          {/* Tree Root */}
          <div className="flex items-center gap-1.5 py-1">
            <Folder className="h-4 w-4 text-slate-400 fill-slate-200" />
            <span className="font-bold text-slate-800">HỆ THỐNG RỬA XE ABC</span>
          </div>

          {/* Miền Bắc */}
          <div className="ml-2">
            <div 
              className="flex items-center gap-1.5 py-1.5 px-1 hover:bg-slate-50 cursor-pointer rounded"
              onClick={() => toggleNode('mienBac')}
            >
              {expandedNodes.mienBac ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              <Folder className="h-4 w-4 text-slate-400 fill-slate-200" />
              <span className="font-medium">Miền Bắc</span>
            </div>
            
            {expandedNodes.mienBac && (
              <div className="ml-4 border-l pl-2 border-slate-200 mt-1 space-y-0.5">
                {/* Hà Nội */}
                <div 
                  className="flex items-center gap-1.5 py-1.5 px-1 hover:bg-slate-50 cursor-pointer rounded"
                  onClick={() => toggleNode('haNoi')}
                >
                  {expandedNodes.haNoi ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                  <Folder className="h-4 w-4 text-slate-400 fill-slate-200" />
                  <span>Hà Nội</span>
                </div>

                {expandedNodes.haNoi && (
                  <div className="ml-5 space-y-0.5 mt-1">
                    <div className="flex items-center justify-between py-1.5 px-2 bg-blue-50 text-blue-700 rounded cursor-pointer">
                      <div className="flex items-center gap-2">
                        <Camera className="h-3.5 w-3.5" />
                        <span className="truncate w-32">Trạm 01 - Nguyễn Văn Linh</span>
                      </div>
                      <div className="h-2 w-2 rounded-full bg-emerald-500"></div>
                    </div>
                    <div className="flex items-center justify-between py-1.5 px-2 hover:bg-slate-50 rounded cursor-pointer text-slate-600">
                      <div className="flex items-center gap-2">
                        <Camera className="h-3.5 w-3.5" />
                        <span className="truncate w-32">Trạm 02 - Cầu Giấy</span>
                      </div>
                      <div className="h-2 w-2 rounded-full bg-emerald-500"></div>
                    </div>
                    <div className="flex items-center justify-between py-1.5 px-2 hover:bg-slate-50 rounded cursor-pointer text-slate-600">
                      <div className="flex items-center gap-2">
                        <Camera className="h-3.5 w-3.5" />
                        <span className="truncate w-32">Trạm 03 - Long Biên</span>
                      </div>
                      <div className="h-2 w-2 rounded-full bg-emerald-500"></div>
                    </div>
                    <div className="flex items-center justify-between py-1.5 px-2 hover:bg-slate-50 rounded cursor-pointer text-slate-600" title="Bảo trì">
                      <div className="flex items-center gap-2">
                        <Camera className="h-3.5 w-3.5" />
                        <span className="truncate w-32">Trạm 04 - Hà Đông</span>
                      </div>
                      <div className="h-2 w-2 rounded-full bg-amber-500"></div>
                    </div>
                  </div>
                )}

                {/* Hải Phòng */}
                <div className="flex items-center gap-1.5 py-1.5 px-1 hover:bg-slate-50 cursor-pointer rounded text-slate-600">
                  <ChevronRight className="h-3.5 w-3.5" />
                  <Folder className="h-4 w-4 text-slate-400 fill-slate-200" />
                  <span>Hải Phòng</span>
                </div>
              </div>
            )}
          </div>

          {/* Miền Trung */}
          <div className="ml-2">
            <div className="flex items-center gap-1.5 py-1.5 px-1 hover:bg-slate-50 cursor-pointer rounded text-slate-600">
              <ChevronRight className="h-3.5 w-3.5" />
              <Folder className="h-4 w-4 text-slate-400 fill-slate-200" />
              <span className="font-medium">Miền Trung</span>
            </div>
          </div>

          {/* Miền Nam */}
          <div className="ml-2">
            <div className="flex items-center gap-1.5 py-1.5 px-1 hover:bg-slate-50 cursor-pointer rounded text-slate-600">
              <ChevronRight className="h-3.5 w-3.5" />
              <Folder className="h-4 w-4 text-slate-400 fill-slate-200" />
              <span className="font-medium">Miền Nam</span>
            </div>
          </div>
        </div>
      </div>

      {/* MIDDLE PANEL */}
      <div className="flex-1 flex flex-col min-w-0 bg-white">
        <div className="h-12 px-4 border-b flex items-center shrink-0">
          <h2 className="font-semibold text-slate-800">Thông tin khu vực trạm</h2>
        </div>
        
        {/* Station Info Card */}
        <div className="p-4 border-b shrink-0 flex gap-5">
          <div className="w-[140px] h-[100px] bg-slate-100 rounded-lg flex items-center justify-center border border-slate-200 shrink-0">
            <ImageIcon className="h-8 w-8 text-slate-300" />
          </div>
          <div className="flex-1 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <div className="flex gap-2"><span className="text-slate-500 w-28">Tên khu vực:</span> <span className="font-medium">Trạm 01 - Nguyễn Văn Linh</span></div>
            <div className="flex gap-2"><span className="text-slate-500 w-28">Mã khu vực:</span> <span>ST01</span></div>
            <div className="flex gap-2 col-span-2">
              <span className="text-slate-500 w-28">Loại hình:</span> 
              <div className="flex gap-2">
                <span className="bg-blue-50 text-blue-700 px-2 py-0.5 rounded text-xs border border-blue-100">Rửa xe tự phục vụ</span>
                <span className="bg-blue-50 text-blue-700 px-2 py-0.5 rounded text-xs border border-blue-100">Buồng rửa tự động</span>
              </div>
            </div>
            <div className="flex gap-2 col-span-2"><span className="text-slate-500 w-28">Địa chỉ:</span> <span>123 Nguyễn Văn Linh, Quận 7, TP. HCM</span></div>
            <div className="flex gap-2"><span className="text-slate-500 w-28">Giờ hoạt động:</span> <span>05:00 - 22:00</span></div>
            <div className="flex gap-2 items-center"><span className="text-slate-500 w-28">Trạng thái:</span> 
              <div className="flex items-center gap-1.5 px-2 py-0.5 bg-emerald-50 text-emerald-700 rounded-full border border-emerald-100 text-xs font-medium">
                <div className="h-1.5 w-1.5 rounded-full bg-emerald-500"></div> Hoạt động
              </div>
            </div>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-6 px-4 border-b shrink-0 text-sm">
          <button className="py-3 font-medium text-slate-500 hover:text-slate-900 border-b-2 border-transparent">Thiết bị trong khu vực</button>
          <button className="py-3 font-medium text-blue-600 border-b-2 border-blue-600">Camera ANPR</button>
          <button className="py-3 font-medium text-slate-500 hover:text-slate-900 border-b-2 border-transparent">Thiết bị điều khiển</button>
          <button className="py-3 font-medium text-slate-500 hover:text-slate-900 border-b-2 border-transparent">Lịch sử hoạt động</button>
          <button className="py-3 font-medium text-slate-500 hover:text-slate-900 border-b-2 border-transparent">Nhật ký cảnh báo</button>
        </div>

        {/* Tab Content (Camera ANPR) */}
        <div className="flex-1 flex flex-row min-h-0">
          {/* Sub Col 1: Cam List */}
          <div className="w-[200px] border-r flex flex-col">
            <div className="p-3 border-b bg-slate-50 shrink-0">
              <h3 className="font-semibold text-xs text-slate-700">Danh sách camera ANPR</h3>
            </div>
            <div className="flex-1 overflow-auto p-2 space-y-1">
              {[1,2,3,4,5].map(i => (
                <div key={i} className={`flex items-center gap-2 p-2 rounded cursor-pointer text-sm ${i === 1 ? 'bg-blue-50 border border-blue-100' : 'hover:bg-slate-50 border border-transparent'}`}>
                  <Camera className={`h-4 w-4 ${i === 1 ? 'text-blue-600' : 'text-slate-400'}`} />
                  <span className={`flex-1 ${i === 1 ? 'text-blue-700 font-medium' : 'text-slate-700'}`}>Camera 0{i}</span>
                  <div className={`h-2 w-2 rounded-full ${i === 4 ? 'bg-amber-500' : 'bg-emerald-500'}`}></div>
                </div>
              ))}
            </div>
          </div>

          {/* Sub Col 2: Cam Info */}
          <div className="w-[240px] border-r flex flex-col">
             <div className="p-3 border-b bg-slate-50 shrink-0">
              <h3 className="font-semibold text-xs text-slate-700">Thông tin camera ANPR</h3>
            </div>
            <div className="flex-1 overflow-auto p-4 space-y-4 text-sm">
              <div className="space-y-1"><span className="text-slate-500 text-xs">Tên camera</span><div className="font-medium">Camera 01 - Cổng vào</div></div>
              <div className="space-y-1"><span className="text-slate-500 text-xs">Vị trí</span><div>Cổng chính</div></div>
              <div className="space-y-1"><span className="text-slate-500 text-xs">IP Address</span><div className="font-mono text-xs">192.168.1.101</div></div>
              <div className="space-y-1"><span className="text-slate-500 text-xs">Model</span><div>Hikvision DS-2CD2T43G2</div></div>
              <div className="space-y-1"><span className="text-slate-500 text-xs">Độ phân giải</span><div>4MP (2688 × 1520)</div></div>
              <div className="space-y-1"><span className="text-slate-500 text-xs">Trạng thái</span><div><span className="text-emerald-600 font-medium">Kết nối tốt</span></div></div>
              <div className="space-y-1"><span className="text-slate-500 text-xs">Chế độ nhận dạng</span><div>Tự động chụp & nhận diện</div></div>
              <div className="space-y-1"><span className="text-slate-500 text-xs">Ghi chú</span><div className="text-slate-400 italic">Không có</div></div>
              <button className="w-full py-1.5 border border-blue-600 text-blue-600 rounded text-xs font-medium hover:bg-blue-50 mt-4">
                Cấu hình nâng cao
              </button>
            </div>
          </div>

          {/* Sub Col 3: Live View & Config */}
          <div className="flex-1 flex flex-col bg-slate-50/50">
             <div className="p-3 border-b bg-slate-50 shrink-0 flex justify-between items-center">
              <h3 className="font-semibold text-xs text-slate-700">Xem trực tiếp & Cấu hình</h3>
            </div>
            <div className="p-4 flex-1 overflow-auto flex flex-col">
              
              <div className="aspect-video bg-slate-900 rounded-lg relative overflow-hidden mb-6 flex items-center justify-center">
                {/* Mock Live View */}
                <div className="absolute inset-0 bg-[url('https://images.unsplash.com/photo-1549317661-bd32c8ce0db2?auto=format&fit=crop&q=80&w=800')] bg-cover bg-center opacity-40 mix-blend-luminosity"></div>
                <div className="absolute w-[50%] h-[30%] border-2 border-emerald-400 bg-emerald-400/10 flex items-end justify-center pb-1">
                  <span className="bg-emerald-900/80 text-emerald-400 px-2 py-0.5 rounded text-xs font-mono font-bold tracking-wider">51H-123.45</span>
                </div>
                <div className="absolute top-3 right-3 flex items-center gap-1.5 bg-black/50 px-2 py-1 rounded text-xs text-white">
                  <div className="h-1.5 w-1.5 rounded-full bg-red-500 animate-pulse"></div>
                  LIVE
                </div>
              </div>

              <div className="grid grid-cols-2 gap-x-6 gap-y-4 max-w-lg mb-8">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">Độ nhạy nhận dạng</label>
                  <input type="range" className="w-full" defaultValue="80" />
                  <div className="flex justify-between text-[10px] text-slate-500"><span>Thấp</span><span>Cao (80%)</span></div>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">Loại biển số</label>
                  <select className="w-full border rounded p-1.5 text-sm outline-none focus:border-blue-500 bg-white">
                    <option>Ô tô + Xe máy (Việt Nam)</option>
                    <option>Chỉ Ô tô</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">Khoảng cách quét (m)</label>
                  <select className="w-full border rounded p-1.5 text-sm outline-none focus:border-blue-500 bg-white">
                    <option>2 - 5 mét</option>
                    <option>5 - 8 mét</option>
                  </select>
                </div>
                <div className="space-y-1.5 flex flex-col justify-center">
                  <label className="flex items-center gap-2 cursor-pointer mt-5">
                    <input type="checkbox" defaultChecked className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 h-4 w-4" />
                    <span className="text-sm font-medium text-slate-700">Lưu ảnh khi nhận dạng</span>
                  </label>
                </div>
              </div>

              <div className="flex gap-3 mt-auto">
                <button className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded text-sm font-medium">
                  Lưu cấu hình
                </button>
                <button className="border border-slate-300 hover:bg-slate-50 text-slate-700 px-4 py-2 rounded text-sm font-medium">
                  Hủy
                </button>
              </div>

            </div>
          </div>
        </div>
      </div>

      {/* RIGHT PANEL: SƠ ĐỒ */}
      <div className="w-[320px] shrink-0 border-l flex flex-col bg-white">
        <div className="p-3 border-b flex justify-between items-center bg-slate-50">
          <h2 className="font-semibold text-sm">Sơ đồ khu vực</h2>
          <button className="flex items-center gap-1 text-emerald-600 hover:bg-emerald-50 px-2 py-1 rounded text-xs font-medium border border-emerald-200 bg-white">
            <Pencil className="h-3 w-3" /> Chỉnh sửa
          </button>
        </div>
        
        <div className="flex-1 relative m-4 border rounded-xl bg-slate-50 overflow-hidden shadow-inner flex flex-col">
          <div className="flex-1 relative">
            {/* Draw Area Diagram */}
            
            {/* Cổng vào */}
            <div className="absolute top-4 left-4 w-20 h-10 bg-blue-100 border-2 border-blue-400 rounded-md flex items-center justify-center text-[10px] font-bold text-blue-800 shadow-sm">
              Cổng vào
              <div className="absolute -right-3 -top-2 bg-white rounded-full p-0.5 shadow border">
                <Camera className="h-3 w-3 text-slate-600" />
              </div>
            </div>

            {/* Cổng ra */}
            <div className="absolute bottom-4 left-4 w-20 h-10 bg-orange-100 border-2 border-orange-400 rounded-md flex items-center justify-center text-[10px] font-bold text-orange-800 shadow-sm">
              Cổng ra
              <div className="absolute -right-3 -top-2 bg-white rounded-full p-0.5 shadow border">
                <Camera className="h-3 w-3 text-slate-600" />
              </div>
            </div>

            {/* Khu tự phục vụ */}
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex gap-1 bg-slate-200/50 p-2 rounded-lg border border-slate-300">
              <div className="w-12 h-20 bg-blue-500/20 border-2 border-blue-500 rounded flex items-center justify-center text-[10px] font-bold text-blue-900 [writing-mode:vertical-lr]">Vịnh 1</div>
              <div className="w-12 h-20 bg-blue-500/20 border-2 border-blue-500 rounded flex items-center justify-center text-[10px] font-bold text-blue-900 [writing-mode:vertical-lr]">Vịnh 2</div>
              <div className="w-12 h-20 bg-blue-500/20 border-2 border-blue-500 rounded flex items-center justify-center text-[10px] font-bold text-blue-900 [writing-mode:vertical-lr]">Vịnh 3</div>
            </div>

            {/* Buồng rửa */}
            <div className="absolute top-4 right-4 w-16 h-24 bg-purple-100 border-2 border-purple-400 rounded-md flex items-center justify-center text-[10px] font-bold text-purple-800 text-center shadow-sm">
              Buồng<br/>rửa<br/>A
            </div>
            
            <div className="absolute top-32 right-4 w-16 h-24 bg-purple-100 border-2 border-purple-400 rounded-md flex items-center justify-center text-[10px] font-bold text-purple-800 text-center shadow-sm">
              Buồng<br/>rửa<br/>B
            </div>

            {/* Path lines */}
            <svg className="absolute inset-0 w-full h-full pointer-events-none" style={{ zIndex: 0 }}>
              <path d="M 50 60 L 50 150 L 100 150" stroke="#cbd5e1" strokeWidth="2" strokeDasharray="4 4" fill="none" />
            </svg>
          </div>

          <div className="p-3 bg-white border-t text-[10px] grid grid-cols-2 gap-2">
            <div className="flex items-center gap-1.5"><div className="w-3 h-3 bg-blue-500/20 border border-blue-500 rounded-sm"></div> Khu tự phục vụ</div>
            <div className="flex items-center gap-1.5"><div className="w-3 h-3 bg-purple-100 border border-purple-400 rounded-sm"></div> Buồng rửa tự động</div>
            <div className="flex items-center gap-1.5"><div className="w-3 h-3 bg-orange-100 border border-orange-400 rounded-sm"></div> Cổng ra/vào</div>
            <div className="flex items-center gap-1.5"><Camera className="w-3.5 h-3.5 text-slate-500" /> Camera ANPR</div>
          </div>
        </div>
      </div>

    </div>
  );
}
