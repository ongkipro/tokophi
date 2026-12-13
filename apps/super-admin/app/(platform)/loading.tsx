import { PageSkeleton } from "@tokophi/ui/admin/page-skeleton";

// Route-level loading state for every Super Admin page (force-dynamic server renders).
export default function Loading() {
  return <PageSkeleton />;
}
