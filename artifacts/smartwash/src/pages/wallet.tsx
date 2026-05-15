import { useGetWallet, useListTransactions, useTopupWallet, getGetWalletQueryKey, getListTransactionsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useToast } from "@/hooks/use-toast";
import { Wallet as WalletIcon, ArrowUpRight, ArrowDownRight, RefreshCcw } from "lucide-react";
import { format } from "date-fns";

const topupSchema = z.object({
  amount: z.coerce.number().min(10, "Minimum amount is $10"),
  method: z.enum(['momo', 'zalopay', 'visa', 'apple_pay', 'cash']),
});

export default function Wallet() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data: wallet, isLoading: walletLoading } = useGetWallet();
  const { data: transactions, isLoading: txLoading } = useListTransactions();
  const topup = useTopupWallet();

  const form = useForm<z.infer<typeof topupSchema>>({
    resolver: zodResolver(topupSchema),
    defaultValues: {
      amount: 50,
      method: 'momo',
    },
  });

  function onSubmit(values: z.infer<typeof topupSchema>) {
    topup.mutate(
      { data: values },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetWalletQueryKey() });
          queryClient.invalidateQueries({ queryKey: getListTransactionsQueryKey() });
          toast({ title: "Top-up Successful", description: `$${values.amount} added to your wallet.` });
          form.reset({ ...values, amount: 0 });
        },
        onError: () => {
          toast({ variant: "destructive", title: "Top-up Failed", description: "Please try again." });
        }
      }
    );
  }

  if (walletLoading || txLoading) {
    return <div className="p-8 text-center text-muted-foreground animate-pulse">Loading wallet data...</div>;
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="grid md:grid-cols-2 gap-6">
        
        {/* Balance Card */}
        <Card className="bg-card border-border/50 shadow-lg overflow-hidden relative">
          <div className="absolute top-0 right-0 p-8 opacity-10">
            <WalletIcon className="w-32 h-32 text-primary" />
          </div>
          <CardContent className="p-8">
            <div className="text-sm font-bold text-muted-foreground uppercase tracking-widest mb-2">Available Balance</div>
            <div className="text-5xl font-black text-white font-mono mb-6">${wallet?.balance?.toFixed(2) || '0.00'}</div>
            
            <div className="pt-6 border-t border-border/50">
              <Form {...form}>
                <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 relative z-10">
                  <FormField
                    control={form.control}
                    name="amount"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs uppercase tracking-wider text-muted-foreground">Top-up Amount</FormLabel>
                        <FormControl>
                          <Input type="number" {...field} className="bg-background font-mono text-lg h-12" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="method"
                    render={({ field }) => (
                      <FormItem className="space-y-3">
                        <FormLabel className="text-xs uppercase tracking-wider text-muted-foreground">Payment Method</FormLabel>
                        <FormControl>
                          <RadioGroup
                            onValueChange={field.onChange}
                            defaultValue={field.value}
                            className="grid grid-cols-2 gap-2"
                          >
                            {['momo', 'zalopay', 'visa', 'apple_pay'].map((method) => (
                              <FormItem key={method}>
                                <FormControl>
                                  <RadioGroupItem value={method} className="peer sr-only" />
                                </FormControl>
                                <FormLabel className="flex items-center justify-center p-3 border border-border/50 rounded-md cursor-pointer peer-aria-checked:border-primary peer-aria-checked:bg-primary/10 peer-aria-checked:text-primary transition-all text-sm font-bold uppercase">
                                  {method.replace('_', ' ')}
                                </FormLabel>
                              </FormItem>
                            ))}
                          </RadioGroup>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <Button type="submit" className="w-full h-12 font-black tracking-widest text-lg" disabled={topup.isPending}>
                    {topup.isPending ? "PROCESSING..." : "ADD FUNDS"}
                  </Button>
                </form>
              </Form>
            </div>
          </CardContent>
        </Card>

        {/* Transactions */}
        <Card className="bg-card border-border/50">
          <CardHeader>
            <CardTitle className="uppercase tracking-widest text-sm text-muted-foreground">Transaction History</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y divide-border/50">
              {transactions?.length === 0 && (
                <div className="p-8 text-center text-muted-foreground text-sm uppercase tracking-wider">No transactions found</div>
              )}
              {transactions?.map((tx) => (
                <div key={tx.id} className="p-4 flex items-center justify-between hover:bg-muted/10 transition-colors">
                  <div className="flex items-center gap-4">
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center ${
                      tx.type === 'topup' ? 'bg-green-500/20 text-green-400' :
                      tx.type === 'wash' ? 'bg-primary/20 text-primary' :
                      'bg-orange-500/20 text-orange-400'
                    }`}>
                      {tx.type === 'topup' ? <ArrowDownRight className="w-5 h-5" /> :
                       tx.type === 'wash' ? <ArrowUpRight className="w-5 h-5" /> :
                       <RefreshCcw className="w-5 h-5" />}
                    </div>
                    <div>
                      <div className="font-bold uppercase text-sm">{tx.description || tx.type}</div>
                      <div className="text-xs text-muted-foreground">{format(new Date(tx.createdAt), 'MMM dd, yyyy HH:mm')}</div>
                    </div>
                  </div>
                  <div className={`font-mono font-bold ${tx.type === 'topup' ? 'text-green-400' : ''}`}>
                    {tx.type === 'topup' ? '+' : '-'}${tx.amount.toFixed(2)}
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
