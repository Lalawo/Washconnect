import { useState } from "react";
import { useLocation } from "wouter";
import { getListBoxesQueryKey, useListBranches, useListBoxes, useStartSession } from "@workspace/api-client-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { QrCode, Play } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

const scanSchema = z.object({
  plateNumber: z.string().optional(),
  branchId: z.string().min(1, "Select a branch"),
  boxId: z.string().min(1, "Select a box"),
});

export default function Scan() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  
  const { data: branches, isLoading: branchesLoading } = useListBranches();
  
  const form = useForm<z.infer<typeof scanSchema>>({
    resolver: zodResolver(scanSchema),
    defaultValues: {
      plateNumber: "",
      branchId: "",
      boxId: "",
    },
  });

  const branchIdStr = form.watch("branchId");
  const branchId = branchIdStr ? parseInt(branchIdStr, 10) : 0;

  const { data: boxes, isLoading: boxesLoading } = useListBoxes(branchId, {
    query: { queryKey: getListBoxesQueryKey(branchId), enabled: !!branchId }
  });

  const startSession = useStartSession();

  function onSubmit(values: z.infer<typeof scanSchema>) {
    startSession.mutate(
      { data: { boxId: parseInt(values.boxId, 10), plateNumber: values.plateNumber } },
      {
        onSuccess: () => {
          toast({ title: "Session Started", description: "Navigating to wash control..." });
          setLocation("/wash");
        },
        onError: () => {
          toast({ variant: "destructive", title: "Error", description: "Failed to start session. Check balance or box status." });
        }
      }
    );
  }

  return (
    <div className="max-w-xl mx-auto space-y-6">
      <div className="text-center mb-8">
        <h1 className="text-3xl font-black uppercase tracking-widest">Start Wash</h1>
        <p className="text-muted-foreground uppercase text-sm tracking-wider mt-2">Initialize washing sequence</p>
      </div>

      <Card className="border-border/50 bg-card shadow-lg">
        <CardContent className="pt-6">
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
              
              <FormField
                control={form.control}
                name="branchId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Select Branch</FormLabel>
                    <Select onValueChange={field.onChange} defaultValue={field.value}>
                      <FormControl>
                        <SelectTrigger className="bg-background border-border">
                          <SelectValue placeholder={branchesLoading ? "Loading..." : "Select branch..."} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {branches?.map(b => (
                          <SelectItem key={b.id} value={b.id.toString()}>{b.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="boxId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Select Box</FormLabel>
                    <Select onValueChange={field.onChange} defaultValue={field.value} disabled={!branchId || boxesLoading}>
                      <FormControl>
                        <SelectTrigger className="bg-background border-border">
                          <SelectValue placeholder={!branchId ? "Select branch first" : boxesLoading ? "Loading..." : "Select box..."} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {boxes?.map(b => (
                          <SelectItem key={b.id} value={b.id.toString()}>{b.boxCode} ({b.status})</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="plateNumber"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs font-bold uppercase tracking-wider text-muted-foreground">License Plate (Optional)</FormLabel>
                    <FormControl>
                      <Input placeholder="Enter plate number..." className="bg-background font-mono uppercase" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="flex gap-4 pt-4">
                <Button type="button" variant="outline" className="w-1/3 border-primary/50 text-primary hover:bg-primary/10">
                  <QrCode className="mr-2 w-4 h-4" /> SCAN QR
                </Button>
                <Button type="submit" className="w-2/3 font-black tracking-widest text-lg" disabled={startSession.isPending}>
                  <Play className="mr-2 w-5 h-5 fill-current" /> 
                  {startSession.isPending ? "INITIALIZING..." : "START WASH"}
                </Button>
              </div>

            </form>
          </Form>
        </CardContent>
      </Card>
    </div>
  );
}
