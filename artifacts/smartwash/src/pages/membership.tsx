import { useGetMembership, useGetMySessions } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Award, CheckCircle2, Droplets } from "lucide-react";

export default function Membership() {
  const { data: membership, isLoading: memberLoading } = useGetMembership();
  const { data: sessions, isLoading: sessionsLoading } = useGetMySessions();

  if (memberLoading) return <div className="p-8 animate-pulse text-center">Loading membership data...</div>;
  if (!membership) return <div className="p-8 text-center text-muted-foreground">Membership data unavailable</div>;

  const tierColors: Record<string, string> = {
    bronze: "from-orange-500/20 to-orange-500/5 border-orange-500/50 text-orange-400",
    silver: "from-slate-400/20 to-slate-400/5 border-slate-400/50 text-slate-300",
    gold: "from-yellow-400/20 to-yellow-400/5 border-yellow-400/50 text-yellow-400",
    platinum: "from-purple-500/20 to-purple-500/5 border-purple-500/50 text-purple-400"
  };

  const activeColor = tierColors[membership.tier] || tierColors.bronze;
  
  const progressToNext = membership.nextTierPoints 
    ? (membership.points / membership.nextTierPoints) * 100 
    : 100;

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      <div className="text-center mb-8">
        <h1 className="text-3xl font-black uppercase tracking-widest">Membership</h1>
        <p className="text-muted-foreground uppercase text-sm tracking-wider mt-2">Loyalty & Rewards</p>
      </div>

      <div className="grid md:grid-cols-3 gap-6">
        <div className="md:col-span-2 space-y-6">
          <Card className={`bg-gradient-to-br ${activeColor} border overflow-hidden relative shadow-2xl`}>
            <div className="absolute top-0 right-0 p-8 opacity-10">
              <Award className="w-48 h-48" />
            </div>
            <CardContent className="p-8 relative z-10">
              <div className="flex justify-between items-start mb-12">
                <div>
                  <div className="text-xs font-bold uppercase tracking-widest opacity-80 mb-1">Current Tier</div>
                  <div className="text-4xl font-black uppercase tracking-wider">{membership.tier}</div>
                </div>
                <div className="text-right">
                  <div className="text-xs font-bold uppercase tracking-widest opacity-80 mb-1">Total Points</div>
                  <div className="text-3xl font-mono font-bold">{membership.points}</div>
                </div>
              </div>

              {membership.nextTierPoints && (
                <div className="space-y-3">
                  <div className="flex justify-between text-sm font-bold uppercase tracking-wider opacity-80">
                    <span>Progress to next tier</span>
                    <span className="font-mono">{membership.points} / {membership.nextTierPoints}</span>
                  </div>
                  <Progress value={progressToNext} className="h-3 bg-black/20" />
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="bg-card border-border/50">
            <CardContent className="p-6">
              <h3 className="text-sm font-bold text-muted-foreground uppercase tracking-widest mb-6">Tier Benefits</h3>
              <ul className="space-y-4">
                {membership.benefits?.map((benefit, i) => (
                  <li key={i} className="flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                    <span className="text-foreground">{benefit}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card className="bg-card border-border/50">
            <CardContent className="p-6 text-center">
              <div className="w-16 h-16 mx-auto bg-primary/20 rounded-full flex items-center justify-center mb-4">
                <Droplets className="w-8 h-8 text-primary" />
              </div>
              <div className="text-sm font-bold text-muted-foreground uppercase tracking-widest mb-1">Total Washes</div>
              <div className="text-4xl font-black font-mono">{membership.totalWashes || sessions?.length || 0}</div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
