import type { ComponentProps } from "react";
import { Button } from "@tokophi/ui/button";

type Props = ComponentProps<"a"> & Pick<ComponentProps<typeof Button>, "variant" | "size">;

export default function ButtonLink({ variant, size, className, children, ...anchor }: Props) {
  return <Button variant={variant} size={size} className={className} render={<a {...anchor} />} nativeButton={false}>{children}</Button>;
}
