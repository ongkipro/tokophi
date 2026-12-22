import { notFound, redirect } from "next/navigation";
import { Bot, Laptop, ShieldCheck, Store } from "lucide-react";
import { Button } from "@tokophi/ui/button";
import { FrontDoorShell } from "@/components/admin/front-door/front-door-shell";
import { getSession } from "@/lib/auth";
import { can } from "@/lib/rbac-policy";
import { listMemberships } from "@/lib/store-selection";
import { MCP_SCOPE_LABEL, mcpIssuer, mcpStoreOpen } from "@/lib/mcp/config";
import { AUTHORIZE_PARAMS, IMPERSONATION_REFUSAL, redirectHost, validateAuthorize, type ParamValue } from "@/lib/mcp/authorize";
import { findClient } from "@/lib/mcp/consent-store";
import { parseCimdClientId } from "@/lib/mcp/cimd";
import { rateLimit } from "@tokophi/lib/cache";
import { decideMcpAuthorization } from "@/lib/actions/mcp-consent";

/**
 * Seller MCP consent screen (plan §4.5). Behind the Seller session — the middleware never exempts it, so the
 * login, 2FA and password-rotation rules of the panel apply; a signed-out Seller comes back here after sign-in
 * (lib/mcp/resume.ts). 404 while MCP is dormant. Never framed (`X-Frame-Options: DENY`, next.config).
 *
 * The page validates and SHOWS; the action (`decideMcpAuthorization`) re-validates everything and DECIDES.
 */
export const dynamic = "force-dynamic";
export const metadata = { title: "Hubungkan asisten AI" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function Refusal({ title, text }: { title: string; text: string }) {
  return (
    <FrontDoorShell eyebrow="Dashboard Seller" formSide="right" title={title} lead={text} footer={<>Tutup tab ini dan kembali ke asisten AI Anda.</>}>
      <span />
    </FrontDoorShell>
  );
}

export default async function AuthorizePage({ searchParams }: { searchParams: SearchParams }) {
  const issuer = mcpIssuer();
  if (!issuer) notFound();
  const sp = await searchParams;
  const raw = (name: string): ParamValue => {
    const v = sp[name];
    return v === undefined ? null : v;
  };
  const get = (name: string) => {
    const v = raw(name);
    return typeof v === "string" ? v : null;
  };

  const session = await getSession();
  if (!session) redirect("/api/auth/signout");
  if (session.imp) return <Refusal title="Tidak bisa dari sesi ini" text={IMPERSONATION_REFUSAL} />;

  // A CIMD client is fetched from its own URL here (lib/mcp/cimd.ts). The outbound fetch is session-gated and
  // capped per Seller, so the page cannot be used to make this server request arbitrary URLs in bulk.
  const cimd = parseCimdClientId(get("client_id")) !== null;
  if (cimd && !rateLimit(`mcp_cimd:${session.userId}`, 20, 60_000).ok) {
    return <Refusal title="Terlalu banyak percobaan" text="Tunggu satu menit, lalu mulai lagi dari asisten AI Anda." />;
  }
  const client = await findClient(get("client_id"), { fetchCimd: cimd });
  const verdict = validateAuthorize(raw, client, issuer);
  if (verdict.kind === "fatal") return <Refusal title="Permintaan tidak valid" text={verdict.message} />;
  if (verdict.kind === "redirect") redirect(verdict.url);
  const req = verdict.req;

  const managed = (await listMemberships(session.userId)).filter((m) => can(m.role, "mcp:connect"));
  const stores = managed.filter((m) => mcpStoreOpen(m.storeId));
  if (managed.length > 0 && stores.length === 0) {
    return <Refusal title="Belum tersedia" text="Asisten AI belum dibuka untuk toko Anda." />;
  }
  if (stores.length === 0) {
    return (
      <Refusal
        title="Belum bisa menghubungkan"
        text="Hanya Pemilik atau Admin toko yang bisa menghubungkan asisten AI. Minta pemilik toko melakukannya."
      />
    );
  }
  const current = stores.find((s) => s.storeId === session.storeId) ?? stores[0];
  const host = redirectHost(req.redirectUri);
  // Back from "nothing ticked": keep the boxes as the Seller left them (empty) instead of re-ticking all.
  const emptyRetry = get("galat") === "izin";
  const loopback = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);

  return (
    <FrontDoorShell
      eyebrow="Asisten AI"
      formSide="right"
      title={`Hubungkan ${req.clientName}`}
      lead="Aplikasi ini meminta izin membaca data toko Anda. Pilih toko dan izin yang Anda berikan."
      footer={<>Tidak memulai permintaan ini? Pilih Tolak.</>}
    >
      <form action={decideMcpAuthorization} className="space-y-5">
        {AUTHORIZE_PARAMS.map((k) => {
          const v = get(k);
          return v === null ? null : <input key={k} type="hidden" name={k} value={v} />;
        })}

        <div className="flex items-start gap-3 rounded-lg bg-muted/50 p-3 text-sm">
          <Bot className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
          <div className="min-w-0">
            <p className="font-medium">{req.clientName}</p>
            <p className="break-all text-muted-foreground">Kembali ke {host}</p>
          </div>
        </div>
        {loopback ? (
          <p className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm text-foreground">
            <Laptop className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
            Aplikasi ini berjalan di komputer sendiri (localhost). Lanjutkan hanya jika Anda yang baru saja memulainya.
          </p>
        ) : null}

        <fieldset className="space-y-2">
          <legend className="mb-2 flex items-center gap-2 text-sm font-medium">
            <Store className="size-4 text-muted-foreground" aria-hidden /> Toko
          </legend>
          {stores.map((s) => (
            <label key={s.storeId} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 text-sm hover:bg-muted/60">
              <input type="radio" name="store_id" value={s.storeId} defaultChecked={s.storeId === current.storeId} className="size-4 accent-primary" />
              <span className="min-w-0 truncate">{s.name}</span>
            </label>
          ))}
        </fieldset>

        <fieldset className="space-y-1">
          <legend className="mb-2 flex items-center gap-2 text-sm font-medium">
            <ShieldCheck className="size-4 text-muted-foreground" aria-hidden /> Izin
          </legend>
          {emptyRetry ? (
            <p role="alert" className="text-sm text-destructive">
              Pilih minimal satu izin, atau pilih Tolak.
            </p>
          ) : null}
          {req.scopes.map((scope) => (
            <label key={scope} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg px-2 py-2 hover:bg-muted/60">
              <input type="checkbox" name="grant" value={scope} defaultChecked={!emptyRetry} className="mt-0.5 size-4 accent-primary" />
              <span className="text-sm">
                <span className="block font-medium">{MCP_SCOPE_LABEL[scope].title}</span>
                <span className="block text-muted-foreground">{MCP_SCOPE_LABEL[scope].detail}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <p className="text-xs text-muted-foreground">
          Penyedia asisten AI akan menerima data yang dibaca asisten dengan izin di atas. Hanya membaca, tidak bisa
          mengubah apa pun. Koneksi berakhir sendiri jika tidak dipakai selama 90 hari.
        </p>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="submit" name="decision" value="deny" variant="outline" className="min-h-11">
            Tolak
          </Button>
          <Button type="submit" name="decision" value="approve" className="min-h-11">
            Izinkan
          </Button>
        </div>
      </form>
    </FrontDoorShell>
  );
}
