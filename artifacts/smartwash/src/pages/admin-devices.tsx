import { useListDevices, useRestartDevice, getListDevicesQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Server, Activity, Power, RefreshCw } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";

export default function AdminDevices() {
  const { data: devices, isLoading } = useListDevices();
  const restartDevice = useRestartDevice();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const handleRestart = (id: number) => {
    // @ts-ignore
    restartDevice.mutate({ id }, {
      onSuccess: () => {
        toast({ title: "Command Sent", description: "Restart signal transmitted to device." });
        queryClient.invalidateQueries({ queryKey: getListDevicesQueryKey() });
      }
    });
  };

  if (isLoading) return <div className="p-8 text-center animate-pulse">Scanning network...</div>;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-black uppercase tracking-widest">Device Monitor</h1>
          <p className="text-muted-foreground uppercase text-sm tracking-wider mt-2">Hardware status and telemetry</p>
        </div>
        <Button variant="outline" onClick={() => queryClient.invalidateQueries({ queryKey: getListDevicesQueryKey() })}>
          <RefreshCw className="w-4 h-4 mr-2" /> REFRESH
        </Button>
      </div>

      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
        {devices?.map(device => (
          <Card key={device.id} className="bg-card border-border/50 relative overflow-hidden group">
            <div className={`absolute top-0 left-0 w-1 h-full ${
              device.status === 'online' ? 'bg-green-500' :
              device.status === 'error' ? 'bg-red-500' :
              device.status === 'maintenance' ? 'bg-orange-500' : 'bg-gray-500'
            }`} />
            
            <CardHeader className="pb-2">
              <div className="flex justify-between items-start">
                <div>
                  <CardTitle className="uppercase tracking-widest text-lg font-black flex items-center gap-2">
                    <Server className="w-5 h-5 text-muted-foreground" />
                    {device.deviceType}
                  </CardTitle>
                  <div className="text-xs text-muted-foreground font-mono mt-1">{device.iotTopic}</div>
                </div>
                <div className={`px-2 py-1 rounded text-[10px] font-bold uppercase tracking-widest ${
                  device.status === 'online' ? 'bg-green-500/20 text-green-400' :
                  device.status === 'error' ? 'bg-red-500/20 text-red-400 animate-pulse' :
                  device.status === 'maintenance' ? 'bg-orange-500/20 text-orange-400' : 'bg-gray-500/20 text-gray-400'
                }`}>
                  {device.status}
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-3 gap-2 my-4">
                <div className="bg-muted/20 p-2 rounded text-center">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Pressure</div>
                  <div className="font-mono font-bold text-primary">{device.pressure || '--'}</div>
                </div>
                <div className="bg-muted/20 p-2 rounded text-center">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Temp</div>
                  <div className="font-mono font-bold text-orange-400">{device.temperature ? `${device.temperature}°C` : '--'}</div>
                </div>
                <div className="bg-muted/20 p-2 rounded text-center">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Flow</div>
                  <div className="font-mono font-bold text-cyan-400">{device.flowRate || '--'}</div>
                </div>
              </div>

              <div className="flex items-center justify-between mt-4 pt-4 border-t border-border/50">
                <div className="text-xs text-muted-foreground font-mono">
                  {device.lastOnline ? `Last Seen: ${format(new Date(device.lastOnline), 'HH:mm:ss')}` : 'Never connected'}
                </div>
                <Button 
                  variant="outline" 
                  size="sm" 
                  className="text-xs uppercase tracking-wider h-8 hover:bg-destructive/10 hover:text-destructive hover:border-destructive"
                  onClick={() => handleRestart(device.id)}
                  disabled={restartDevice.isPending}
                >
                  <Power className="w-3 h-3 mr-2" /> Restart
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
