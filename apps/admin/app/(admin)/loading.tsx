import { PageSkeleton } from "@tokophi/ui/admin/page-skeleton";

// Route-level loading state for every Seller page (they are all force-dynamic server renders).
export default function Loading() {
  return <PageSkeleton />;
}
