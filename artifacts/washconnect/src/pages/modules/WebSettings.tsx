import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Check, Globe2, RotateCcw } from "lucide-react";
import { ModuleHeader } from "./shared";

type WebConfig = {
  siteName: string;
  tagline: string;
  hotline: string;
  address: string;
  primaryColor: string;
};
const storageKey = "washconnect-web-settings-v1";
const defaults: WebConfig = {
  siteName: "WashConnect",
  tagline: "Rửa xe thông minh, vận hành dễ dàng",
  hotline: "",
  address: "",
  primaryColor: "#2563eb",
};

export default function WebSettingsPage() {
  const [form, setForm] = useState<WebConfig>(defaults);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) setForm({ ...defaults, ...JSON.parse(raw) as Partial<WebConfig> });
    } catch {
      window.localStorage.removeItem(storageKey);
    }
  }, []);
  const save = () => {
    window.localStorage.setItem(storageKey, JSON.stringify(form));
    setSaved(true);
    window.setTimeout(() => setSaved(false), 2500);
  };
  const reset = () => {
    setForm(defaults);
    window.localStorage.removeItem(storageKey);
    setSaved(false);
  };

  return (
    <div className="wc-module space-y-5 pb-6">
      <ModuleHeader eyebrow="Cài đặt · Trang web" title="Thông tin website" description="Cập nhật nội dung hiển thị trên trang giới thiệu của WashConnect." />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Card className="rounded-xl border-slate-200 shadow-sm">
          <CardContent className="space-y-4 p-5">
            <Field label="Tên thương hiệu"><Input value={form.siteName} onChange={(event) => setForm((current) => ({ ...current, siteName: event.target.value }))} maxLength={80} data-testid="input-web-name" /></Field>
            <Field label="Thông điệp giới thiệu"><Input value={form.tagline} onChange={(event) => setForm((current) => ({ ...current, tagline: event.target.value }))} maxLength={160} data-testid="input-web-tagline" /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Hotline"><Input value={form.hotline} onChange={(event) => setForm((current) => ({ ...current, hotline: event.target.value }))} maxLength={32} placeholder="Chưa cấu hình" data-testid="input-web-hotline" /></Field>
              <Field label="Màu nhấn"><div className="flex h-9 items-center gap-2 rounded-md border border-slate-200 px-2"><input type="color" value={form.primaryColor} onChange={(event) => setForm((current) => ({ ...current, primaryColor: event.target.value }))} className="h-6 w-8 cursor-pointer border-0 bg-transparent p-0" data-testid="input-web-color" /><span className="font-mono text-xs text-slate-600">{form.primaryColor}</span></div></Field>
            </div>
            <Field label="Địa chỉ liên hệ"><textarea value={form.address} onChange={(event) => setForm((current) => ({ ...current, address: event.target.value }))} maxLength={240} className="min-h-24 w-full rounded-md border border-slate-200 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-100" placeholder="Địa chỉ văn phòng hoặc website" data-testid="input-web-address" /></Field>
            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
              <Button variant="outline" onClick={reset} className="gap-2" data-testid="button-reset-web-settings"><RotateCcw className="h-4 w-4" />Đặt lại</Button>
              <Button onClick={save} className="gap-2 bg-blue-700 text-white hover:bg-blue-800" data-testid="button-save-web-settings"><Check className="h-4 w-4" />{saved ? "Đã lưu" : "Lưu cấu hình"}</Button>
            </div>
          </CardContent>
        </Card>
        <Card className="overflow-hidden rounded-xl border-slate-200 shadow-sm">
          <div className="h-2" style={{ backgroundColor: form.primaryColor }} />
          <CardContent className="p-5">
            <p className="text-[10px] font-semibold uppercase tracking-[.15em] text-slate-400">Xem trước</p>
            <div className="mt-4 flex items-center gap-2 text-slate-700"><Globe2 className="h-4 w-4" style={{ color: form.primaryColor }} /><span className="font-semibold">{form.siteName || "Tên thương hiệu"}</span></div>
            <h2 className="mt-5 text-2xl font-bold leading-tight text-slate-900">{form.tagline || "Thông điệp giới thiệu"}</h2>
            <p className="mt-4 text-sm leading-relaxed text-slate-500">{form.address || "Địa chỉ liên hệ sẽ hiển thị tại đây."}</p>
            <p className="mt-4 text-sm font-semibold" style={{ color: form.primaryColor }}>{form.hotline || "Chưa có hotline"}</p>
            <p className="mt-5 rounded-lg bg-amber-50 p-3 text-[11px] leading-relaxed text-amber-900">Cấu hình hiện được lưu trong trình duyệt này; chưa đồng bộ sang cơ sở dữ liệu hoặc website công khai.</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block space-y-1.5"><span className="block text-[11px] font-medium text-slate-500">{label}</span>{children}</label>;
}
