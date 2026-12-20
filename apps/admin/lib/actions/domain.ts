"use server";
import { schema } from "@tokophi/db";
import { and, eq } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { resolveCname, resolveTxt } from "node:dns/promises";
import { revalidatePath } from "next/cache";
import { uniqueViolationConstraint } from "@tokophi/lib/pg-errors";
import { requireCapability } from "@/lib/rbac";
import { withTenant } from "@/lib/tenant";
import {
  domainRecords,
  getStoreDomains,
  systemDomainFor,
  domainKind,
  isLockedStatus,
  CNAME_TARGET,
  PLATFORM_ZONES,
  type StoreDomainRow,
} from "@/lib/data/domain";
import { getStoreSlug } from "@/lib/data/store";
import { servableVerdict } from "@/lib/domain-servable";
import { createTicket } from "@/lib/actions/support";
import { createCustomHostname, findCustomHostname, getCustomHostname, provisioningState } from "@/lib/cloudflare-saas";

// Custom-domain writes (Pengaturan → Domain). CUSTOM_DOMAIN.md.
//
// Every action is gated by RBAC (`settings:write`) and runs under the `tokophi_app` role via
// withTenant, so the RLS policy from migration 0050 is the tenant boundary — a merchant can only ever
// touch their own store's domains. `store_domains.host` is UNIQUE across the whole platform, so a host
// already claimed by ANOTHER store is rejected by the DB, not by an app-level check that could be
// forgotten.
//
// TXT ownership is checked here first. Once it succeeds, the hostname is registered with Cloudflare
// for SaaS and remains `provisioning` until both the hostname and its edge certificate are active.
// The domain poller owns that final transition; neither the browser nor the merchant can forge it.

type Result = { ok: true } | { ok: false; error: string };

// Reads are exposed as a server action, not imported from lib/data directly: that module is
// `server-only`, and the card is a client component. `cnameTarget` rides along so the client never has
// to import the env-reading constant either.
export async function listDomains(): Promise<{
  rows: StoreDomainRow[];
  cnameTarget: string;
  systemDomain: string;
}> {
  const { storeId } = await requireCapability("settings:write", { allowSuspended: true });
  const slug = await getStoreSlug(storeId);
  return {
    rows: await getStoreDomains(),
    cnameTarget: CNAME_TARGET,
    systemDomain: slug ? systemDomainFor(slug) : "",
  };
}

/** lowercase, strip scheme/port/path/trailing dot. Mirrors the storefront's normalizeHost. */
function normalizeHost(input: string): string {
  return (input || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "")
    .replace(/\.$/, "");
}

// A hostname, at least one dot, no scheme/space. Deliberately strict: this string becomes a UNIQUE
// key and a DNS lookup target.
const HOST_RE = /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

export async function addDomain(input: string): Promise<Result> {
  const { storeId } = await requireCapability("settings:write");
  const host = normalizeHost(input);

  if (!HOST_RE.test(host)) {
    return { ok: false, error: "Format domain tidak valid. Contoh: toko.com atau www.toko.com" };
  }
  // SECURITY: a merchant may never attach any platform-owned zone (tokophi.id/.com/.cc) or a host
  // under it — that would let them squat `app.tokophi.com`, the `cname.tokophi.cc` fallback, or
  // another store's `<slug>.tokophi.id`. The store's own `<slug>.tokophi.id` is already served
  // automatically and is system-locked; there is nothing to add here.
  if (PLATFORM_ZONES.some((z) => host === z || host.endsWith(`.${z}`))) {
    return { ok: false, error: "Domain bawaan sistem tidak bisa ditambahkan. Masukkan domain milikmu sendiri (mis. toko-kamu.com)." };
  }

  const token = randomBytes(16).toString("hex"); // 32 hex

  try {
    return await withTenant(storeId, async (db) => {
      // One root + one www per store (Shopify's primary+redirect shape). Reject a second host of the
      // same kind — not a raw count, so the seller can't attach five random subdomains.
      const existing = await db
        .select({ host: schema.storeDomains.host })
        .from(schema.storeDomains)
        .where(eq(schema.storeDomains.storeId, storeId));
      const kind = domainKind(host);
      if (existing.some((e) => domainKind(e.host) === kind)) {
        return {
          ok: false,
          error:
            kind === "www"
              ? "Kamu sudah punya satu domain www. Batasnya satu domain utama + satu www."
              : "Kamu sudah punya satu domain utama. Batasnya satu domain utama + satu www (mis. namadomaintokomu.com dan www.namadomaintokomu.com).",
        };
      }
      await db.insert(schema.storeDomains).values({ storeId, host, verificationToken: token });
      await db.insert(schema.platformActivity).values({
        kind: "admin",
        storeId,
        text: `Domain ditambahkan: ${host}`,
      });
      revalidatePath("/pengaturan");
      return { ok: true };
    });
  } catch (e: unknown) {
    // The UNIQUE(host) violation is the important one: the host is taken by another store (or this one).
    // drizzle >= 0.44 hides the Postgres text on `.cause`; matching the message would never fire.
    if (uniqueViolationConstraint(e) !== null) {
      return { ok: false, error: "Domain ini sudah terdaftar. Hubungi kami jika kamu yakin ini milikmu." };
    }
    return { ok: false, error: "Gagal menambahkan domain. Coba lagi." };
  }
}

export async function verifyDomain(id: string): Promise<Result> {
  const { storeId } = await requireCapability("settings:write");

  const ownership = await withTenant(storeId, async (db) => {
    const [row] = await db
      .select({
        host: schema.storeDomains.host,
        token: schema.storeDomains.verificationToken,
        providerId: schema.storeDomains.providerId,
      })
      .from(schema.storeDomains)
      .where(and(eq(schema.storeDomains.id, id), eq(schema.storeDomains.storeId, storeId)))
      .limit(1);
    if (!row) return { done: true as const, result: { ok: false as const, error: "Domain tidak ditemukan." } };
    if (row.providerId) {
      return { done: false as const, host: row.host, providerId: row.providerId, dnsHint: null };
    }

    const { txtName, txtValue } = domainRecords(row.host, row.token);
    let records: string[][] = [];
    try {
      records = await resolveTxt(txtName);
    } catch (e: unknown) {
      const code =
        e && typeof e === "object" && "code" in e && typeof e.code === "string" ? e.code : undefined;
      const notThere = code === "ENOTFOUND" || code === "ENODATA";
      const stamp = new Date();
      await db
        .update(schema.storeDomains)
        .set({
          status: "verifying",
          lastCheckedAt: stamp,
          lastError: notThere
            ? "Data TXT belum terbaca. DNS bisa perlu waktu hingga beberapa jam."
            : "Gagal membaca DNS. Coba lagi sebentar.",
        })
        .where(eq(schema.storeDomains.id, id));
      revalidatePath("/pengaturan");
      return {
        done: true as const,
        result: {
          ok: false as const,
          error: notThere ? "Data TXT belum ditemukan. Tunggu propagasi DNS lalu coba lagi." : "Gagal membaca DNS.",
        },
      };
    }

    const found = records.some((chunks) => chunks.join("") === txtValue);
    const stamp = new Date();
    if (!found) {
      await db
        .update(schema.storeDomains)
        .set({ status: "verifying", lastCheckedAt: stamp, lastError: "Nilai TXT belum cocok." })
        .where(eq(schema.storeDomains.id, id));
      revalidatePath("/pengaturan");
      return {
        done: true as const,
        result: { ok: false as const, error: "Data TXT ditemukan tapi nilainya belum cocok. Pastikan disalin persis." },
      };
    }

    // DOM-3 — ownership is proven, but that is NOT the same question as "can this be served?".
    // `beautyinu.co` passed TXT while its apex held hand-copied Cloudflare IPs and no CNAME at all, so
    // it rested at `provisioning` with a green tick and an empty `last_error` while Cloudflare refused
    // it outright. A merchant staring at a tick has nothing to act on — worse than a plain failure.
    let chain: string[] = [];
    try {
      chain = await resolveCname(row.host);
    } catch {
      // ENODATA/ENOTFOUND here is the DEFECT ITSELF, not a transient: it means the host has A records
      // (or nothing) rather than a CNAME. Leave `chain` empty and let the verdict speak.
    }
    const verdict = servableVerdict(chain, CNAME_TARGET);
    // Only `wrong-target` — a CNAME that provably points elsewhere — is a hard stop. `no-cname` falls
    // THROUGH to Cloudflare: an apex physically cannot hold a CNAME (RFC 1034 — providers publish
    // ANAME/ALIAS/flattening, which resolves as plain A records), so from DNS alone the correct apex
    // setup and the copied-IP mistake are the same bytes. Cloudflare validates against what actually
    // RESOLVES and is the only party that can tell them apart. The hard refusal that used to live
    // here told `beautyinu.co`'s owner — whose DNS was right and whose hostname Cloudflare had
    // already activated — to "remove the A records and add a CNAME": an impossible instruction.
    if (!verdict.servable && verdict.kind === "wrong-target") {
      await db
        .update(schema.storeDomains)
        .set({ status: "verifying", lastCheckedAt: stamp, lastError: verdict.message })
        .where(eq(schema.storeDomains.id, id));
      revalidatePath("/pengaturan");
      return {
        done: true as const,
        result: { ok: false as const, error: verdict.message },
      };
    }
    // The undecidable case's guidance. If Cloudflare has not (yet) activated the hostname, THIS is
    // what the merchant reads — actionable for both the subdomain and the apex — instead of nothing.
    const dnsHint = verdict.servable ? null : verdict.message;

    // Owned and routable (or owned, with Cloudflare left to judge the apex case). Persist the
    // verified boundary before registering the provider hostname.
    await db
      .update(schema.storeDomains)
      .set({ status: "provisioning", verifiedAt: stamp, lastCheckedAt: stamp, lastError: null })
      .where(eq(schema.storeDomains.id, id));
    await db.insert(schema.platformActivity).values({
      kind: "admin",
      storeId,
      text: `Domain terverifikasi: ${row.host}`,
    });
    return { done: false as const, host: row.host, providerId: null, dnsHint };
  });

  if (ownership.done) return ownership.result;

  try {
    // find-then-create: the hostname may already exist at Cloudflare with no id recorded on our side
    // (beautyinu.co's exact state — registered manually during the incident). Creating it again 409s,
    // which would fail the very verify this path exists to complete.
    const provider = ownership.providerId
      ? await getCustomHostname(ownership.providerId)
      : ((await findCustomHostname(ownership.host)) ?? (await createCustomHostname(ownership.host)));
    const state = provisioningState(provider);
    // Not yet active with no CNAME visible → show the DNS guidance. A terminal Cloudflare error is
    // more specific and still wins; `active` clears everything.
    const lastError = state.status === "active" ? null : (state.error ?? ownership.dnsHint);
    await withTenant(storeId, async (db) => {
      await db
        .update(schema.storeDomains)
        .set({
          providerId: provider.id,
          certStatus: state.certStatus,
          status: state.status,
          lastCheckedAt: new Date(),
          lastError,
        })
        .where(and(eq(schema.storeDomains.id, id), eq(schema.storeDomains.storeId, storeId)));
    });
    revalidatePath("/pengaturan");
    return state.status === "error"
      ? { ok: false, error: state.error ?? "Sertifikat SSL gagal diterbitkan." }
      : { ok: true };
  } catch (e: unknown) {
    const error = e instanceof Error ? e.message : "Sertifikat SSL gagal diterbitkan.";
    await withTenant(storeId, async (db) => {
      await db
        .update(schema.storeDomains)
        .set({ status: "error", lastCheckedAt: new Date(), lastError: error })
        .where(and(eq(schema.storeDomains.id, id), eq(schema.storeDomains.storeId, storeId)));
    });
    revalidatePath("/pengaturan");
    return { ok: false, error };
  }
}

export async function setPrimaryDomain(id: string): Promise<Result> {
  const { storeId } = await requireCapability("settings:write");

  return withTenant(storeId, async (db) => {
    const [row] = await db
      .select({ host: schema.storeDomains.host, status: schema.storeDomains.status })
      .from(schema.storeDomains)
      .where(and(eq(schema.storeDomains.id, id), eq(schema.storeDomains.storeId, storeId)))
      .limit(1);
    if (!row) return { ok: false, error: "Domain tidak ditemukan." };
    if (row.status !== "active") {
      return { ok: false, error: "Hanya domain yang sudah aktif yang bisa dijadikan domain utama." };
    }
    // The partial unique index (store_id) WHERE is_primary forbids two primaries, so clear the others
    // in the SAME txn before setting this one.
    await db
      .update(schema.storeDomains)
      .set({ isPrimary: false })
      .where(eq(schema.storeDomains.storeId, storeId));
    await db.update(schema.storeDomains).set({ isPrimary: true }).where(eq(schema.storeDomains.id, id));
    revalidatePath("/pengaturan");
    return { ok: true };
  });
}

export async function removeDomain(id: string): Promise<Result> {
  const { storeId } = await requireCapability("settings:write");

  return withTenant(storeId, async (db) => {
    const [row] = await db
      .select({
        host: schema.storeDomains.host,
        status: schema.storeDomains.status,
        providerId: schema.storeDomains.providerId,
      })
      .from(schema.storeDomains)
      .where(and(eq(schema.storeDomains.id, id), eq(schema.storeDomains.storeId, storeId)))
      .limit(1);
    if (!row) return { ok: false, error: "Domain tidak ditemukan." };

    // A domain whose ownership is proven (cert provisioning/live) is LOCKED: removing or swapping it
    // silently could point a live storefront at nothing, or free a host someone relies on. Changing it
    // is a platform decision — the seller raises a ticket (requestDomainChange), super-admin acts.
    if (row.providerId || isLockedStatus(row.status)) {
      return {
        ok: false,
        error: "Domain ini sudah terverifikasi dan dikunci. Ajukan perubahan lewat tiket — tim kami yang memprosesnya.",
      };
    }

    await db.delete(schema.storeDomains).where(eq(schema.storeDomains.id, id));
    await db.insert(schema.platformActivity).values({
      kind: "admin",
      storeId,
      text: `Domain dihapus: ${row.host}`,
    });
    revalidatePath("/pengaturan");
    return { ok: true };
  });
}

/** A verified/locked domain can't be self-served away — the seller asks the platform to change it, and
 *  that request becomes a support ticket super-admin picks up. Keeps a proven domain from being
 *  detached on a whim while still giving the merchant a clear, tracked path to change it. */
export async function requestDomainChange(id: string, note: string): Promise<Result> {
  const { storeId } = await requireCapability("settings:write");

  const host = await withTenant(storeId, async (db) => {
    const [row] = await db
      .select({ host: schema.storeDomains.host })
      .from(schema.storeDomains)
      .where(and(eq(schema.storeDomains.id, id), eq(schema.storeDomains.storeId, storeId)))
      .limit(1);
    return row?.host ?? null;
  });
  if (!host) return { ok: false, error: "Domain tidak ditemukan." };

  const reason = (note || "").trim().slice(0, 1000);
  const res = await createTicket(
    `Permintaan ubah domain: ${host}`,
    `Toko meminta perubahan/penghapusan domain terverifikasi \`${host}\`.\n\nAlasan: ${reason || "(tidak diisi)"}`,
    "teknis",
  );
  if (!res.ok) return { ok: false, error: res.error ?? "Gagal membuat tiket." };

  await withTenant(storeId, async (db) => {
    await db.insert(schema.platformActivity).values({
      kind: "admin",
      storeId,
      text: `Permintaan ubah domain (tiket): ${host}`,
    });
  });
  revalidatePath("/pengaturan");
  return { ok: true };
}
