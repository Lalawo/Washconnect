import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Save } from "lucide-react";

export default function Settings() {
  return (
    <div className="space-y-6 animate-in fade-in duration-300 max-w-5xl mx-auto w-full">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Cài đặt hệ thống</h1>
        <p className="text-muted-foreground mt-1">Quản lý cấu hình chung và tích hợp hệ thống.</p>
      </div>

      <Tabs defaultValue="general" className="w-full">
        <TabsList className="grid w-full grid-cols-4 lg:w-[600px]">
          <TabsTrigger value="general">Chung</TabsTrigger>
          <TabsTrigger value="pricing">Bảng giá</TabsTrigger>
          <TabsTrigger value="devices">Thiết bị IoT</TabsTrigger>
          <TabsTrigger value="integration">Tích hợp</TabsTrigger>
        </TabsList>
        
        <TabsContent value="general" className="mt-6">
          <Card>
            <CardHeader>
              <CardTitle>Thông tin công ty</CardTitle>
              <CardDescription>Thông tin này sẽ hiển thị trên biên lai và ứng dụng khách hàng.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Tên công ty</Label>
                  <Input defaultValue="WashConnect Vietnam JSC" />
                </div>
                <div className="space-y-2">
                  <Label>Mã số thuế</Label>
                  <Input defaultValue="0101234567" />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Địa chỉ trụ sở</Label>
                <Input defaultValue="Tòa nhà WashConnect, Quận 1, TP.HCM" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Hotline CSKH</Label>
                  <Input defaultValue="1900 1234" />
                </div>
                <div className="space-y-2">
                  <Label>Email liên hệ</Label>
                  <Input defaultValue="support@washconnect.vn" />
                </div>
              </div>
              <div className="flex justify-end pt-4">
                <Button>
                  <Save className="h-4 w-4 mr-2" /> Lưu thay đổi
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="pricing" className="mt-6">
          <Card>
            <CardHeader>
              <CardTitle>Cấu hình giá cơ bản</CardTitle>
              <CardDescription>Giá tính theo phút cho các loại dịch vụ tự phục vụ.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid grid-cols-2 gap-6">
                <div className="space-y-4">
                  <h3 className="font-semibold border-b pb-2">Rửa xe máy</h3>
                  <div className="space-y-2">
                    <Label>Nước áp lực cao (VNĐ/phút)</Label>
                    <Input type="number" defaultValue="3000" />
                  </div>
                  <div className="space-y-2">
                    <Label>Bọt tuyết (VNĐ/phút)</Label>
                    <Input type="number" defaultValue="4000" />
                  </div>
                </div>
                <div className="space-y-4">
                  <h3 className="font-semibold border-b pb-2">Rửa ô tô</h3>
                  <div className="space-y-2">
                    <Label>Nước áp lực cao (VNĐ/phút)</Label>
                    <Input type="number" defaultValue="5000" />
                  </div>
                  <div className="space-y-2">
                    <Label>Bọt tuyết (VNĐ/phút)</Label>
                    <Input type="number" defaultValue="7000" />
                  </div>
                </div>
              </div>
              <div className="flex justify-end pt-4">
                <Button>
                  <Save className="h-4 w-4 mr-2" /> Lưu thay đổi
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Other tabs can be empty placeholders for now */}
        <TabsContent value="devices" className="mt-6">
          <Card>
            <CardContent className="p-10 text-center text-muted-foreground">
              Cấu hình MQTT Broker và thông số kết nối phần cứng.
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="integration" className="mt-6">
          <Card>
            <CardContent className="p-10 text-center text-muted-foreground">
              Cấu hình ZaloPay, MoMo, VNPay và SMS Gateway.
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
