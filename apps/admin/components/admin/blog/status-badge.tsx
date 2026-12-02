import { Badge } from "@tokophi/ui/badge";

export function BlogStatusBadge({ published }: { published: boolean }) {
  if (published) {
    return (
      <Badge variant="success">
        Terbit
      </Badge>
    );
  }
  return <Badge className="bg-muted text-muted-foreground">Draft</Badge>;
}
