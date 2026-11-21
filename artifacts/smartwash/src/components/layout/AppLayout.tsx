interface AppLayoutProps {
  children: React.ReactNode;
}

/**
 * Legacy layout retained for customer/admin screens that have not yet moved
 * into the staff-first shell.
 */
export default function AppLayout({ children }: AppLayoutProps) {
  return <div className="min-h-screen bg-background text-foreground">{children}</div>;
}
