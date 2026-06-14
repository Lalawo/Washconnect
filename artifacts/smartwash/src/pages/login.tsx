import { useEffect } from "react";
import { useLocation } from "wouter";
import { useLogin } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Droplets } from "lucide-react";

export const TOKEN_KEY = "sw_token";

export default function Login() {
  const [, setLocation] = useLocation();
  const login = useLogin();
  const queryClient = useQueryClient();

  useEffect(() => {
    login.mutate(
      { data: { phone: "0901234567", password: "demo123" } },
      {
        onSuccess: (data) => {
          localStorage.setItem(TOKEN_KEY, data.token);
          queryClient.invalidateQueries();
          setLocation("/admin");
        },
      }
    );
  }, []);

  return (
    <div className="min-h-screen bg-[#0d0f14] flex items-center justify-center">
      <div className="flex flex-col items-center gap-4">
        <div className="w-14 h-14 rounded-xl bg-slate-900 border border-cyan-500/40 flex items-center justify-center"
          style={{ boxShadow: "0 0 20px rgba(6,182,212,.3)" }}>
          <Droplets className="w-7 h-7 text-cyan-400" />
        </div>
        <div className="text-white font-black text-xl tracking-widest">
          SMART<span className="text-cyan-400">WASH</span>
        </div>
        <div className="w-5 h-5 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin mt-2" />
      </div>
    </div>
  );
}
