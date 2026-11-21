import { useState } from "react";
import { Link, useLocation } from "wouter";
import {
  getListBoxesQueryKey,
  useListBranches,
  useListBoxes,
} from "@workspace/api-client-react";
import { MapPin, Box, Zap } from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export default function Home() {
  const [location, setLocation] = useLocation();
  const { data: branches, isLoading: branchesLoading } = useListBranches();

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-black tracking-tight uppercase">System Overview</h1>
          <p className="text-muted-foreground">Select a branch to begin washing operations.</p>
        </div>
        <Button size="lg" className="font-bold tracking-wider" onClick={() => setLocation("/scan")}>
          <Zap className="mr-2 h-5 w-5" />
          START SESSION
        </Button>
      </div>

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {branchesLoading ? (
          // Skeletons
          Array(3).fill(0).map((_, i) => (
            <Card key={i} className="border-border bg-card animate-pulse">
              <CardHeader className="h-24 bg-muted/20" />
              <CardContent className="h-32 bg-muted/10" />
            </Card>
          ))
        ) : branches?.map(branch => (
          <BranchCard key={branch.id} branch={branch} />
        ))}
      </div>
    </div>
  );
}

function BranchCard({ branch }: { branch: any }) {
  const { data: boxes, isLoading } = useListBoxes(branch.id, {
    query: { queryKey: getListBoxesQueryKey(branch.id), enabled: !!branch.id }
  });

  return (
    <Card className="border-border bg-card overflow-hidden transition-all hover:border-primary/50 relative group">
      <div className="absolute inset-0 bg-gradient-to-br from-primary/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
      
      <CardHeader className="pb-3 border-b border-border/50">
        <div className="flex items-start justify-between">
          <div>
            <CardTitle className="text-xl font-bold uppercase tracking-wider">{branch.name}</CardTitle>
            <div className="flex items-center text-muted-foreground text-sm mt-1">
              <MapPin className="w-4 h-4 mr-1 shrink-0" />
              <span className="truncate">{branch.address}</span>
            </div>
          </div>
          <div className={`px-2 py-1 rounded text-xs font-bold uppercase tracking-wider border ${
            branch.status === 'open' ? 'bg-green-500/10 text-green-400 border-green-500/20' : 
            branch.status === 'busy' ? 'bg-orange-500/10 text-orange-400 border-orange-500/20' : 
            'bg-red-500/10 text-red-400 border-red-500/20'
          }`}>
            {branch.status}
          </div>
        </div>
      </CardHeader>

      <CardContent className="pt-4">
        <div className="flex items-center justify-between mb-4">
          <span className="text-sm text-muted-foreground font-medium uppercase tracking-wider">Available Boxes</span>
          <span className="text-2xl font-black text-primary">
            {branch.availableBoxes} / {branch.totalBoxes}
          </span>
        </div>

        {isLoading ? (
          <div className="flex gap-2">
            {[1,2,3].map(i => <div key={i} className="h-8 w-12 bg-muted/20 rounded animate-pulse" />)}
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {boxes?.map(box => (
              <div 
                key={box.id} 
                className={`flex items-center justify-center px-3 py-1.5 rounded-md text-sm font-bold border transition-colors ${
                  box.status === 'available' ? 'bg-card border-border hover:border-primary text-foreground cursor-pointer' :
                  box.status === 'occupied' ? 'bg-primary/20 border-primary text-primary' :
                  'bg-muted border-muted-foreground/30 text-muted-foreground opacity-50'
                }`}
                title={`Status: ${box.status}`}
              >
                <Box className="w-3 h-3 mr-1.5 opacity-70" />
                {box.boxCode}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
