import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { 
  useGetActiveSession, 
  useListServiceSteps,
  useChangeSessionMode,
  useStopSession,
  getGetActiveSessionQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Droplets, Wind, Waves, Sparkles, Activity, Clock, LogOut } from "lucide-react";
import { motion } from "framer-motion";
import { useToast } from "@/hooks/use-toast";

export default function WashControl() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [elapsed, setElapsed] = useState(0);

  const { data: session, isLoading: sessionLoading } = useGetActiveSession();
  const { data: steps, isLoading: stepsLoading } = useListServiceSteps();

  const changeMode = useChangeSessionMode();
  const stopSession = useStopSession();

  useEffect(() => {
    if (session?.startTime) {
      const start = new Date(session.startTime).getTime();
      const interval = setInterval(() => {
        setElapsed(Math.floor((Date.now() - start) / 1000));
      }, 1000);
      return () => clearInterval(interval);
    }
    return undefined;
  }, [session?.startTime]);

  const handleModeChange = (mode: string) => {
    if (!session?.id) return;
    // @ts-ignore
    changeMode.mutate({ id: session.id, data: { mode } }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetActiveSessionQueryKey() });
        toast({ title: "Mode Changed", description: `Active mode: ${mode.replace('_', ' ')}` });
      }
    });
  };

  const handleStop = () => {
    if (!session?.id) return;
    // @ts-ignore
    stopSession.mutate({ id: session.id }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetActiveSessionQueryKey() });
        toast({ title: "Session Stopped", description: "Wash completed." });
        setLocation("/sessions");
      }
    });
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  if (sessionLoading || stepsLoading) {
    return <div className="animate-pulse space-y-4">
      <div className="h-16 bg-muted/20 rounded"></div>
      <div className="flex gap-4">
        <div className="flex-1 h-96 bg-muted/20 rounded"></div>
        <div className="w-64 h-96 bg-muted/20 rounded"></div>
      </div>
    </div>;
  }

  if (!session) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4">
        <h2 className="text-2xl font-bold uppercase tracking-wider text-muted-foreground">No Active Session</h2>
        <Button onClick={() => setLocation("/scan")} size="lg">START NEW SESSION</Button>
      </div>
    );
  }

  const activeMode = session.currentMode;

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Top Bar */}
      <div className="flex items-center justify-between bg-card border border-border p-4 rounded-lg shadow-lg">
        <div>
          <div className="text-sm font-bold text-muted-foreground uppercase tracking-widest">BOX CODE</div>
          <div className="text-3xl font-black text-primary">{session.boxCode || "UNKNOWN"}</div>
        </div>
        <div className="text-right">
          <div className="text-sm font-bold text-muted-foreground uppercase tracking-widest">ELAPSED TIME</div>
          <div className="text-4xl font-mono font-black text-white">{formatTime(elapsed)}</div>
        </div>
      </div>

      <div className="flex flex-col lg:flex-row gap-6">
        {/* Main Control Area */}
        <div className="flex-1 space-y-6">
          {/* Car Animation Stage */}
          <div className="relative h-64 md:h-96 bg-[#0a0c10] border border-border/50 rounded-lg overflow-hidden flex items-center justify-center">
            {/* SVG Car Silhouette */}
            <svg viewBox="0 0 800 400" className="w-full h-full max-w-[600px] opacity-80" preserveAspectRatio="xMidYMid meet">
              <path d="M 150 250 L 200 150 L 500 150 L 600 250 L 700 250 L 750 300 L 750 350 L 50 350 L 50 300 L 100 250 Z" fill="none" stroke="currentColor" strokeWidth="4" className="text-muted-foreground" />
              <circle cx="200" cy="350" r="40" fill="none" stroke="currentColor" strokeWidth="4" className="text-muted-foreground" />
              <circle cx="600" cy="350" r="40" fill="none" stroke="currentColor" strokeWidth="4" className="text-muted-foreground" />
            </svg>
            
            {/* Conditional Overlays based on active mode */}
            {activeMode === 'foam' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-white/20 via-transparent to-transparent animate-pulse" />
            )}
            {activeMode === 'high_pressure' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="absolute inset-0 flex flex-col justify-center gap-4">
                <div className="h-1 w-full bg-primary/40 animate-ping" />
                <div className="h-1 w-full bg-primary/40 animate-ping delay-75" />
                <div className="h-1 w-full bg-primary/40 animate-ping delay-150" />
              </motion.div>
            )}
          </div>

          {/* Control Buttons */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {steps?.map((step) => {
              const isActive = activeMode === step.code;
              return (
                <motion.div whileTap={{ scale: 0.95 }} key={step.id}>
                  <Button
                    data-testid={`btn-mode-${step.code}`}
                    variant={isActive ? "default" : "outline"}
                    className={`w-full h-24 flex flex-col items-center justify-center gap-2 border-2 uppercase font-black tracking-wider transition-all ${
                      isActive ? 'bg-primary/20 text-primary border-primary shadow-[0_0_15px_rgba(14,165,233,0.5)]' : 'border-border/50 text-muted-foreground hover:border-primary/50'
                    }`}
                    onClick={() => handleModeChange(step.code)}
                  >
                    <Droplets className="w-6 h-6" />
                    <span>{step.name}</span>
                  </Button>
                </motion.div>
              );
            })}
            <motion.div whileTap={{ scale: 0.95 }}>
              <Button
                variant="destructive"
                className="w-full h-24 flex flex-col items-center justify-center gap-2 border-2 border-destructive uppercase font-black tracking-wider shadow-[0_0_15px_rgba(220,38,38,0.3)]"
                onClick={handleStop}
              >
                <LogOut className="w-6 h-6" />
                <span>STOP</span>
              </Button>
            </motion.div>
          </div>
        </div>

        {/* Real-time Status Sidebar */}
        <div className="w-full lg:w-80 space-y-4">
          <Card className="bg-card border-border/50 p-4">
            <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest mb-4">Telemetry</h3>
            
            <div className="space-y-4">
              <div>
                <div className="flex justify-between text-sm mb-1">
                  <span className="text-muted-foreground">Pressure</span>
                  <span className="font-mono text-primary font-bold">{session.pressure || 0} PSI</span>
                </div>
                <div className="h-2 bg-muted/30 rounded overflow-hidden">
                  <div className="h-full bg-primary" style={{ width: `${Math.min(((session.pressure || 0) / 3000) * 100, 100)}%` }} />
                </div>
              </div>

              <div>
                <div className="flex justify-between text-sm mb-1">
                  <span className="text-muted-foreground">Water Temp</span>
                  <span className="font-mono text-orange-400 font-bold">{session.waterTemp || 0}°C</span>
                </div>
                <div className="h-2 bg-muted/30 rounded overflow-hidden">
                  <div className="h-full bg-orange-400" style={{ width: `${Math.min(((session.waterTemp || 0) / 100) * 100, 100)}%` }} />
                </div>
              </div>

              <div>
                <div className="flex justify-between text-sm mb-1">
                  <span className="text-muted-foreground">Flow Rate</span>
                  <span className="font-mono text-cyan-400 font-bold">{session.waterFlow || 0} L/m</span>
                </div>
                <div className="h-2 bg-muted/30 rounded overflow-hidden">
                  <div className="h-full bg-cyan-400" style={{ width: `${Math.min(((session.waterFlow || 0) / 20) * 100, 100)}%` }} />
                </div>
              </div>
            </div>
          </Card>

          <Card className="bg-card border-border/50 p-4">
             <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest mb-4">Financial</h3>
             <div className="flex justify-between items-center py-2 border-b border-border/50">
               <span className="text-sm text-muted-foreground">Total Cost</span>
               <span className="font-mono font-bold text-lg">${session.totalAmount?.toFixed(2) || '0.00'}</span>
             </div>
             <div className="flex justify-between items-center py-2">
               <span className="text-sm text-muted-foreground">Remaining</span>
               <span className="font-mono font-bold text-lg text-green-400">${session.remainingBalance?.toFixed(2) || '0.00'}</span>
             </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
