import { StaffWorkbench } from "@/components/staff-portal/StaffWorkbench";
import type { StaffWorkbenchView } from "@/components/staff-portal/StaffWorkbench";

export function StaffTechnicianPage({ view = "operations" }: { view?: StaffWorkbenchView }) {
  return <StaffWorkbench technician view={view} />;
}

export default StaffTechnicianPage;
