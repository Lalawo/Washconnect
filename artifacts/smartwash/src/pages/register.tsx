import { useLocation } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useRegister } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Droplets, Terminal, ShieldAlert } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

const registerSchema = z.object({
  name: z.string().min(2, "Name required"),
  phone: z.string().min(10, "Invalid phone number"),
  password: z.string().min(6, "Password too short"),
});

export default function Register() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const register = useRegister();

  const form = useForm<z.infer<typeof registerSchema>>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      name: "",
      phone: "",
      password: "",
    },
  });

  function onSubmit(values: z.infer<typeof registerSchema>) {
    register.mutate(
      { data: values },
      {
        onSuccess: () => {
          toast({ title: "Registration Complete", description: "Account created successfully." });
          setLocation("/login");
        },
        onError: () => {
          toast({ variant: "destructive", title: "Registration Failed", description: "Please check your inputs and try again." });
        }
      }
    );
  }

  return (
    <div className="min-h-screen bg-[#0d0f14] flex items-center justify-center p-4 relative overflow-hidden">
      <div className="absolute inset-0 opacity-10 pointer-events-none">
        <div className="absolute top-0 left-0 w-full h-full bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-primary/20 via-transparent to-transparent" />
        <div className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.05)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.05)_1px,transparent_1px)] bg-[size:50px_50px]" />
      </div>

      <div className="w-full max-w-md relative z-10">
        <div className="mb-8 text-center">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-xl bg-card border border-primary/50 shadow-[0_0_15px_rgba(14,165,233,0.3)] mb-4">
            <Droplets className="w-8 h-8 text-primary" />
          </div>
          <h1 className="text-3xl font-black tracking-widest text-foreground uppercase">SMART<span className="text-primary">WASH</span></h1>
          <p className="text-muted-foreground font-mono text-xs mt-2 uppercase tracking-[0.2em] flex items-center justify-center">
            <Terminal className="w-3 h-3 mr-2" />
            New User Registration
          </p>
        </div>

        <div className="bg-card border border-border rounded-lg p-6 shadow-2xl relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-1 bg-primary" />
          
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Full Name</FormLabel>
                    <FormControl>
                      <Input placeholder="John Doe" {...field} className="bg-background border-border focus-visible:ring-primary focus-visible:border-primary font-mono text-lg uppercase" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="phone"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Phone Number</FormLabel>
                    <FormControl>
                      <Input placeholder="09XXXXXXXX" {...field} className="bg-background border-border focus-visible:ring-primary focus-visible:border-primary font-mono text-lg" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Passcode</FormLabel>
                    <FormControl>
                      <Input type="password" placeholder="••••••••" {...field} className="bg-background border-border focus-visible:ring-primary focus-visible:border-primary font-mono text-lg" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {register.error && (
                <div className="flex items-center gap-2 text-destructive text-sm bg-destructive/10 p-3 rounded border border-destructive/20">
                  <ShieldAlert className="w-4 h-4" />
                  <span className="font-mono">REGISTRATION FAILED</span>
                </div>
              )}

              <Button type="submit" className="w-full h-12 text-lg font-black tracking-widest uppercase" disabled={register.isPending}>
                {register.isPending ? "Processing..." : "Register"}
              </Button>
            </form>
          </Form>

          <div className="mt-6 text-center text-sm text-muted-foreground">
            Already authorized? <span className="text-primary hover:underline cursor-pointer" onClick={() => setLocation("/login")}>System Login</span>
          </div>
        </div>
      </div>
    </div>
  );
}
