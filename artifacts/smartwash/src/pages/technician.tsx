import { useGetTechnicianQueue, useGetChemicalLevels } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Beaker, Wrench, Clock } from "lucide-react";

export default function TechnicianPanel() {
  const { data: queue, isLoading: qLoading } = useGetTechnicianQueue();
  const { data: chemicals, isLoading: cLoading } = useGetChemicalLevels();

  if (qLoading || cLoading) return <div className="p-8 text-center animate-pulse">Loading panel...</div>;

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-black uppercase tracking-widest">Technician Panel</h1>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Service Queue */}
        <Card className="bg-card border-border/50 shadow-lg">
          <CardHeader className="border-b border-border/50">
            <CardTitle className="uppercase tracking-widest text-sm flex items-center gap-2">
              <Wrench className="w-4 h-4 text-primary" /> Active Service Queue
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y divide-border/50">
              {queue?.map(entry => (
                <div key={entry.id} className="p-4 hover:bg-muted/10 transition-colors flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-mono font-black text-lg">{entry.plateNumber}</span>
                      <Badge variant="outline" className="text-[10px] uppercase tracking-wider bg-primary/10 text-primary border-primary/20">
                        {entry.boxCode}
                      </Badge>
                    </div>
                    <div className="text-sm text-muted-foreground font-bold uppercase">{entry.service}</div>
                  </div>
                  <div className="text-right">
                    <Badge className={`uppercase tracking-wider text-[10px] mb-2 ${
                      entry.status === 'in_progress' ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
                    }`}>
                      {entry.status}
                    </Badge>
                    <div className="flex items-center text-xs text-muted-foreground font-mono justify-end">
                      <Clock className="w-3 h-3 mr-1" /> {entry.estimatedMinutes}m est.
                    </div>
                  </div>
                </div>
              ))}
              {!queue?.length && <div className="p-8 text-center text-muted-foreground uppercase text-sm tracking-wider">Queue empty</div>}
            </div>
          </CardContent>
        </Card>

        {/* Chemical Levels */}
        <Card className="bg-card border-border/50 shadow-lg">
          <CardHeader className="border-b border-border/50">
            <CardTitle className="uppercase tracking-widest text-sm flex items-center gap-2">
              <Beaker className="w-4 h-4 text-cyan-400" /> Chemical Inventory
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 space-y-6">
            {chemicals?.map(chem => (
              <div key={chem.id}>
                <div className="flex justify-between items-center mb-2">
                  <div className="font-bold uppercase tracking-wider text-sm">{chem.name}</div>
                  <Badge variant="outline" className={`text-[10px] uppercase tracking-wider border-0 ${
                    chem.status === 'ok' ? 'bg-green-500/20 text-green-400' :
                    chem.status === 'low' ? 'bg-orange-500/20 text-orange-400' :
                    'bg-red-500/20 text-red-400 animate-pulse'
                  }`}>
                    {chem.status}
                  </Badge>
                </div>
                <div className="flex items-center gap-4">
                  <Progress value={chem.levelPercent} className={`h-2 flex-1 bg-muted/30`} />
                  <span className="font-mono text-sm font-bold w-12 text-right">{chem.levelPercent}%</span>
                </div>
                <div className="text-[10px] text-muted-foreground uppercase tracking-widest mt-2">
                  {chem.branchName} • Refilled: {chem.lastRefilled ? new Date(chem.lastRefilled).toLocaleDateString() : 'Unknown'}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
