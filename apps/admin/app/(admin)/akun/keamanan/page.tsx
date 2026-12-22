import { getSecurity } from "@/lib/actions/security";
import { getMySessions } from "@/lib/data/sessions";
import { SecurityClient } from "./security-client";
import { SessionsCard } from "./sessions-card";

export const dynamic = "force-dynamic";

export default async function KeamananPage() {
  const [sec, sessions] = await Promise.all([getSecurity(), getMySessions()]);
  if (!sec) return null;
  return (
    <div className="space-y-4">
      <SecurityClient email={sec.email} twoFactor={sec.twoFactor} recoveryLeft={sec.recoveryLeft} hasPassword={sec.hasPassword} />
      {sessions && <SessionsCard rows={sessions} />}
    </div>
  );
}
