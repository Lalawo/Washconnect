import { useState } from "react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { Droplets, LockKeyhole, Phone } from "lucide-react";
import { getGetMeQueryKey, useLogin, useLogout } from "@workspace/api-client-react";

export default function LoginPage() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const login = useLogin();
  const logout = useLogout();
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage("");
    login.mutate(
      { data: { phone: phone.trim(), password } },
      {
        onSuccess: (data) => {
          if (data.user.role === "customer") {
            logout.mutate(undefined, {
              onSuccess: () => setMessage("Tài khoản này không có quyền truy cập hệ thống quản trị."),
              onError: () => setMessage("Tài khoản này không có quyền truy cập hệ thống quản trị."),
            });
            return;
          }
          queryClient.setQueryData(getGetMeQueryKey(), data.user);
          setLocation("/dashboard");
        },
        onError: (error) => {
          setMessage(error instanceof Error ? error.message : "Không thể đăng nhập. Vui lòng thử lại.");
        },
      },
    );
  };

  const isSubmitting = login.isPending || logout.isPending;

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-10 text-slate-100">
      <div className="mx-auto flex min-h-[calc(100vh-5rem)] max-w-md flex-col justify-center">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-cyan-400 text-slate-950 shadow-lg shadow-cyan-500/20">
            <Droplets className="h-7 w-7" aria-hidden="true" />
          </div>
          <p className="text-sm font-semibold uppercase tracking-[0.22em] text-cyan-300">WashConnect</p>
          <h1 className="mt-3 text-2xl font-bold">Đăng nhập quản trị</h1>
          <p className="mt-2 text-sm text-slate-400">Dành cho quản trị viên và nhân viên được cấp tài khoản</p>
        </div>

        <form onSubmit={handleSubmit} className="rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl sm:p-8">
          <label className="mb-2 block text-sm font-medium text-slate-200" htmlFor="login-phone">
            Số điện thoại
          </label>
          <div className="relative mb-5">
            <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
            <input
              id="login-phone"
              name="phone"
              autoComplete="username"
              inputMode="tel"
              required
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              className="h-11 w-full rounded-lg border border-slate-700 bg-slate-950 pl-10 pr-3 text-sm outline-none transition focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/20"
              placeholder="Nhập số điện thoại"
            />
          </div>

          <label className="mb-2 block text-sm font-medium text-slate-200" htmlFor="login-password">
            Mật khẩu
          </label>
          <div className="relative">
            <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
            <input
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="h-11 w-full rounded-lg border border-slate-700 bg-slate-950 pl-10 pr-3 text-sm outline-none transition focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/20"
              placeholder="Nhập mật khẩu"
            />
          </div>

          {message && (
            <p role="alert" className="mt-4 rounded-lg border border-rose-900/70 bg-rose-950/60 px-3 py-2 text-sm text-rose-200">
              {message}
            </p>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="mt-6 flex h-11 w-full items-center justify-center rounded-lg bg-cyan-400 px-4 text-sm font-bold text-slate-950 transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? "Đang xác thực..." : "Đăng nhập"}
          </button>
        </form>

        <p className="mt-5 text-center text-xs leading-5 text-slate-500">
          Tài khoản nhân viên do quản trị viên của hệ thống cấp.
        </p>
      </div>
    </main>
  );
}
