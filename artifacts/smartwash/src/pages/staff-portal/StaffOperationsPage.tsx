import { StaffWorkbench } from "@/components/staff-portal/StaffWorkbench";
import type { StaffWorkbenchView } from "@/components/staff-portal/StaffWorkbench";

export function StaffOperationsPage({ view = "dashboard" }: { view?: StaffWorkbenchView }) {
  return <StaffWorkbench view={view} />;
}

export default StaffOperationsPage;
