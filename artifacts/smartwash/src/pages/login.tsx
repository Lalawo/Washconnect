import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { Droplets, LoaderCircle } from "lucide-react";
import { getGetMeQueryKey, useCreatePreviewSession } from "@workspace/api-client-react";

export const TOKEN_KEY = "sw_token";

export default function Login() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const preview = useCreatePreviewSession();
  const started = useRef(false);
  const [message, setMessage] = useState("");

  const startPreview = () => {
    setMessage("");
    preview.mutate(undefined, {
      onSuccess: (data) => {
        localStorage.setItem(TOKEN_KEY, data.token);
        queryClient.setQueryData(getGetMeQueryKey(), data.user);
        queryClient.invalidateQueries();
        setLocation("/admin");
      },
      onError: () => setMessage("Không thể mở hệ thống. Hãy thử lại sau."),
    });
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    startPreview();
  }, []);

  return (
    <main className="min-h-screen bg-[#0d0f14] px-4 py-10 text-white">
      <div className="mx-auto flex min-h-[calc(100vh-5rem)] max-w-md flex-col justify-center">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-cyan-500/40 bg-slate-900 text-cyan-400 shadow-[0_0_24px_rgba(6,182,212,.2)]">
            <Droplets className="h-7 w-7" aria-hidden="true" />
          </div>
          <p className="text-sm font-bold uppercase tracking-[.24em] text-cyan-300">SmartWash</p>
          <h1 className="mt-3 text-2xl font-bold">Đang mở hệ thống</h1>
          <p className="mt-2 text-sm text-slate-400">Không cần nhập username hoặc password.</p>
        </div>

        <div className="rounded-xl border border-amber-700/60 bg-amber-950/40 p-4 text-sm leading-6 text-amber-100">
          Mọi người dùng chung một phiên quản trị; các thao tác có thể xem và thay đổi dữ liệu hệ thống.
        </div>

        <div className="mt-6 flex min-h-14 items-center justify-center gap-3 text-sm text-slate-300" aria-live="polite">
          {preview.isPending && <LoaderCircle className="h-5 w-5 animate-spin text-cyan-300" aria-hidden="true" />}
          <span>{message || (preview.isPending ? "Đang vào ứng dụng..." : "Đang chuẩn bị phiên truy cập...")}</span>
        </div>

        {message && (
          <button
            type="button"
            className="mt-3 h-10 rounded-lg bg-cyan-400 px-4 text-sm font-bold text-slate-950 hover:bg-cyan-300"
            onClick={startPreview}
            disabled={preview.isPending}
          >
            Thử lại
          </button>
        )}
      </div>
    </main>
  );
}
