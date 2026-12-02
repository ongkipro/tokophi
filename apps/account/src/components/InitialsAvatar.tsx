import { Avatar, AvatarFallback } from "@tokophi/ui/avatar";

export default function InitialsAvatar({ initials, size }: { initials: string; size?: "lg" }) {
  return <Avatar size={size} aria-hidden="true"><AvatarFallback>{initials}</AvatarFallback></Avatar>;
}
