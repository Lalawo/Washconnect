import { useGetMySessions } from "@workspace/api-client-react";
import { format } from "date-fns";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export default function Sessions() {
  const { data: sessions, isLoading } = useGetMySessions();

  if (isLoading) {
    return <div className="p-8 text-center text-muted-foreground animate-pulse">Loading history...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-black uppercase tracking-widest">Wash History</h1>
          <p className="text-muted-foreground uppercase text-sm tracking-wider mt-2">Past sessions and records</p>
        </div>
      </div>

      <Card className="bg-card border-border/50 shadow-lg">
        <CardContent className="p-0">
          <Table>
            <TableHeader className="bg-muted/30">
              <TableRow>
                <TableHead className="uppercase text-xs tracking-wider">Date</TableHead>
                <TableHead className="uppercase text-xs tracking-wider">Box</TableHead>
                <TableHead className="uppercase text-xs tracking-wider">Plate</TableHead>
                <TableHead className="uppercase text-xs tracking-wider">Duration</TableHead>
                <TableHead className="uppercase text-xs tracking-wider text-right">Cost</TableHead>
                <TableHead className="uppercase text-xs tracking-wider text-right">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sessions?.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-8 text-muted-foreground uppercase tracking-widest">No wash sessions found</TableCell>
                </TableRow>
              ) : sessions?.map(session => (
                <TableRow key={session.id} className="hover:bg-muted/10 transition-colors">
                  <TableCell className="font-mono text-sm">
                    {format(new Date(session.startTime), 'MMM dd, yyyy HH:mm')}
                  </TableCell>
                  <TableCell className="font-bold">{session.boxCode}</TableCell>
                  <TableCell className="font-mono">{session.plateNumber || '--'}</TableCell>
                  <TableCell className="font-mono">
                    {Math.floor((session.durationSeconds || 0) / 60)}m {(session.durationSeconds || 0) % 60}s
                  </TableCell>
                  <TableCell className="text-right font-mono font-bold">${session.totalAmount?.toFixed(2)}</TableCell>
                  <TableCell className="text-right">
                    <Badge variant={session.status === 'completed' ? 'default' : 'secondary'} className="uppercase tracking-wider text-[10px]">
                      {session.status}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
