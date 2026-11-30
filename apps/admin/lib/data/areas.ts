import "server-only";
import { pickKelurahan, pickMengantarKelurahan } from "@/lib/kelurahan-pick";
import { db, schema } from "@tokophi/db";
import { areaNameCandidates, mgNorm } from "@tokophi/db/mengantar-bridges";
import { or, ilike, eq, asc, sql } from "drizzle-orm";
import { kaAddressByName } from "@tokophi/lib/kiriminaja";
import { cacheGet, cacheSet } from "@tokophi/lib/cache";
import { likeEscape } from "@tokophi/lib/like";
import { mgSearchArea, type MgArea, type MgCallOptions } from "@tokophi/lib/mengantar";

// The STRUCTURED parts, not just the display string: the storefront checkout uses them to auto-fill
// Kota and Provinsi from the chosen kecamatan, so the shopper types the district once instead of
// re-keying an address the aggregator already knows. There is deliberately no postal code — neither
// `kiriminaja_areas` nor KiriminAja's get_address_by_name carries one, so kodepos stays a manual
// field rather than a guess.
export type Area = {
  id: number;
  text: string;
  district?: string;
  city?: string; // includes the "Kabupaten"/"Kota" prefix, as the shopper would write it
  province?: string;
};

const fmt = (r: { districtName: string; cityType: string | null; cityName: string; provinceName: string }) =>
  `${r.districtName}, ${r.cityType ?? ""} ${r.cityName}, ${r.provinceName}`.replace(/\s+/g, " ").trim();

// Local KiriminAja area search (kecamatan/city name → id) from the imported reference table.
//
// ⚠️ THE ORDER IS THE FEATURE. This had NO `order by` at all — 7.030 districts, `limit 8`, and
// whatever Postgres felt like returning. Typing "Semarang" put **"Suti Semarang, Kabupaten
// Bengkayang, Kalimantan Barat"** first, above Semarang, Jawa Tengah. A shopper who takes the first
// row — which is what a shopper does — buys a dress with a 13–21 day cargo quote to the wrong island
// and no COD, and nothing on the page says anything is wrong: the quote is real, it is just for
// somewhere they have never been. `dest_id` is the ONE field the whole shipping chain hangs off.
//
// RANKED BY WHAT A PERSON MEANS WHEN THEY TYPE A PLACE NAME, which is usually a CITY.
//
// The obvious ranking — exact district name first — is wrong, and measuring it is the only reason we
// know: "Bandung" then puts *Bandung, Kabupaten Tulungagung* (a village in East Java) above every
// district of Kota Bandung, because that village is literally named "Bandung" while Kota Bandung's
// districts are "Bandung Kidul", "Bandung Kulon", … Same for "Malang" → "Malangbong, Garut".
// Nobody typing "Bandung" means the village.
//
// So an exact CITY match outranks an exact district match, and `Kota` outranks `Kabupaten` within it
// (723 kota vs 6.307 kabupaten — the kota are where the people and the parcels are). Ties break
// alphabetically so the list is stable between keystrokes instead of reshuffling under the finger.
export async function searchAreaLocal(q: string, limit = 8): Promise<Area[]> {
  const raw = q.trim();
  // `%` and `_` are LIKE wildcards. Unescaped, a lone "%" matched all 7.030 rows and returned the
  // first 8 arbitrarily — parameterised, so never injection, but a search that answers nonsense.
  const lit = likeEscape(raw);
  const term = `%${lit}%`;
  const prefix = `${lit}%`;
  const rows = await db
    .select()
    .from(schema.kiriminajaAreas)
    .where(or(ilike(schema.kiriminajaAreas.districtName, term), ilike(schema.kiriminajaAreas.cityName, term)))
    .orderBy(
      sql`case
        when lower(${schema.kiriminajaAreas.cityName}) = lower(${raw})
             and ${schema.kiriminajaAreas.cityType} = 'Kota' then 0
        when lower(${schema.kiriminajaAreas.cityName}) = lower(${raw}) then 1
        when lower(${schema.kiriminajaAreas.districtName}) = lower(${raw}) then 2
        when ${schema.kiriminajaAreas.districtName} ilike ${prefix} then 3
        when ${schema.kiriminajaAreas.cityName} ilike ${prefix} then 4
        when ${schema.kiriminajaAreas.districtName} ilike ${term} then 5
        else 6
      end`,
      asc(schema.kiriminajaAreas.districtName),
    )
    .limit(limit);
  return rows.map((r) => ({
    id: r.id,
    text: fmt(r),
    district: r.districtName,
    city: `${r.cityType ?? ""} ${r.cityName}`.replace(/\s+/g, " ").trim(),
    province: r.provinceName,
  }));
}

/**
 * Best-effort split of the LIVE API's display string, which has no structured fields — it returns
 * only `{ id, text }`, formatted the same way `fmt()` builds ours ("Kecamatan, Kota X, Provinsi").
 * Anything that doesn't parse cleanly is left undefined, and the checkout simply doesn't auto-fill
 * for it: a half-parsed address silently written into the form is worse than one the shopper types.
 */
function splitAreaText(a: Area): Area {
  const parts = a.text.split(",").map((s) => s.trim());
  if (parts.length < 3) return a;
  return { ...a, district: parts[0], city: parts[1], province: parts.slice(2).join(", ") };
}

// Resolve an area by name — local table first (instant, no rate limit), live API as fallback.
export async function resolveArea(q: string, limit = 8): Promise<Area[]> {
  if (!q.trim()) return [];
  const local = await searchAreaLocal(q, limit);
  if (local.length) return local;
  return (await kaAddressByName(q)).map((a) => splitAreaText(a));
}

/**
 * The province of a KiriminAja district id — the ONLY province we are willing to trust.
 *
 * The buyer types their province into a free-text field, so `address.provinsi` is a claim, not a
 * fact: a hostile client can send "DKI Jakarta" and have the parcel delivered to Papua, walking
 * straight through platform_cod.allowed_provinces. The district id, by contrast, is the one the
 * ongkir quote was actually issued for and the one the parcel will be booked against — it cannot
 * disagree with where the package goes.
 *
 * Returns null when the id is unknown. Callers gating money (COD) must treat null as "cannot
 * verify" and refuse, never as "probably fine".
 */
/**
 * The kecamatan behind a `dest_id` — the ONLY validation a kecamatan can meaningfully have.
 *
 * The district is PICKED FROM A LIST, so a character rule on the text the shopper sees proves
 * nothing: what matters is that the id resolves to a real KiriminAja district, because that id is
 * what the ongkir was priced against and what the parcel will be booked to. Null = it does not
 * exist → the order API refuses the order rather than write an address nothing can ship to.
 */
export async function areaById(districtId: number): Promise<Area | null> {
  if (!Number.isFinite(districtId) || districtId <= 0) return null;
  const [r] = await db
    .select()
    .from(schema.kiriminajaAreas)
    .where(eq(schema.kiriminajaAreas.id, districtId))
    .limit(1);
  if (!r) return null;
  return {
    id: r.id,
    text: fmt(r),
    district: r.districtName,
    city: `${r.cityType ?? ""} ${r.cityName}`.replace(/\s+/g, " ").trim(),
    province: r.provinceName,
  };
}

export async function provinceForDistrict(districtId: number): Promise<string | null> {
  if (!Number.isFinite(districtId) || districtId <= 0) return null;
  const [row] = await db
    .select({ province: schema.kiriminajaAreas.provinceName })
    .from(schema.kiriminajaAreas)
    .where(eq(schema.kiriminajaAreas.id, districtId))
    .limit(1);
  return row?.province ?? null;
}

export type Kelurahan = { name: string; postcode: string };

/**
 * The kelurahan of a KiriminAja district, for the checkout's kodepos auto-fill.
 *
 * Empty list = we have no kelurahan for that district (the Kemendagri dataset could not be matched
 * to it; ~4% of KiriminAja's districts). Callers must treat that as "let the shopper type the
 * kodepos", NOT as "this district has no kelurahan" — the distinction matters because the wrong
 * postal code ends up printed on a real parcel.
 */
export async function kelurahanForDistrict(districtId: number): Promise<Kelurahan[]> {
  if (!Number.isFinite(districtId) || districtId <= 0) return [];
  return db
    .select({ name: schema.kelurahan.name, postcode: schema.kelurahan.postcode })
    .from(schema.kelurahan)
    .where(eq(schema.kelurahan.districtId, districtId))
    .orderBy(schema.kelurahan.name);
}

/** As above, plus KiriminAja's OWN subdistrict id — `null` where we could not match one. */
export type KelurahanWithKaId = Kelurahan & { kaKelurahanId: number | null };

/**
 * The same list, carrying `kelurahan.ka_kelurahan_id` (Task 8.17).
 *
 * ⚠️ A SEPARATE FUNCTION ON PURPOSE — `kelurahanForDistrict` is served to the SHOPPER's browser by
 * `/api/public/ongkir`, and the checkout needs exactly one thing from a kelurahan: its postcode.
 * Publishing the courier id there would put a value into the client that only the server may
 * decide, and the next change to make is always "echo it back in the order body". The vendor id is
 * read on the SELLER's path only, where the id is chosen and stored server-side.
 *
 * `kaKelurahanId === null` is the normal state for part of the table: the name match against
 * `POST /api/mitra/kelurahan` fails for 6,0% of rows — 4 747 of 78 764, measured (see
 * `packages/db/scripts/build-ka-kelurahan-ids.mjs`). NULL means the booking omits the field, which
 * is what it already does today.
 */
/**
 * Resolve the DESTINATION subdistrict a shopper picked at checkout into the pair the order stores
 * (Task 8.17, destination half): the canonical name and KiriminAja's own id.
 *
 * 🔴 THE NAME IS A CLAIM AND THE ID IS NEVER TAKEN FROM THE REQUEST. The checkout's kelurahan
 * control is a picker over OUR OWN list, so the honest check is "does this name exist in the
 * district the ongkir was priced against?" — the same shape as `saveSenderAddress` re-deriving the
 * seller's id, and the same reason: a courier id a client can choose is a courier id a client will
 * eventually choose. Nothing is published to the browser either; `/api/public/ongkir` still serves
 * `kelurahanForDistrict`, which has no id column.
 *
 * MATCHING IS EXACT (case- and space-insensitive), NEVER FUZZY. The populator's 0.82 bigram floor
 * exists to join two datasets that were written by different people; here both sides are this same
 * table, so a near-miss means the value did not come from our list and guessing which village was
 * meant would put a stranger's subdistrict on a real parcel.
 *
 * Returns `null` for "no honest answer" — no name given (the common case: the picker is only shown
 * for the 18% of districts where the postcode is ambiguous), a name that does not resolve, or a row
 * whose `ka_kelurahan_id` we never matched (6,0% of the table). The caller stores NULL for both
 * columns and the booking omits the field, exactly as it always has.
 */
export async function resolveDestinationKelurahan(
  districtId: number,
  name: string | null | undefined,
): Promise<{ name: string; kaKelurahanId: number } | null> {
  // The DECISION is `pickKelurahan` — pure, and therefore tested. This function is the read.
  if (!(name ?? "").trim()) return null; // the common case: skip the query entirely
  if (!Number.isFinite(districtId) || districtId <= 0) return null;
  return pickKelurahan(await kelurahanWithKaIdForDistrict(districtId), name);
}

export async function kelurahanWithKaIdForDistrict(districtId: number): Promise<KelurahanWithKaId[]> {
  if (!Number.isFinite(districtId) || districtId <= 0) return [];
  return db
    .select({
      name: schema.kelurahan.name,
      postcode: schema.kelurahan.postcode,
      kaKelurahanId: schema.kelurahan.kaKelurahanId,
    })
    .from(schema.kelurahan)
    .where(eq(schema.kelurahan.districtId, districtId))
    .orderBy(schema.kelurahan.name);
}

/**
 * SHIP-MENGANTAR — the DESTINATION a Mengantar quote is priced to, from the ids the checkout already
 * sends (a KiriminAja district id + optionally the kelurahan NAME the shopper picked). Nothing here
 * comes from the client as a Mengantar id; the browser never sees one.
 *
 * Resolution order (analysis §3.5, option a):
 *   1. the picked kelurahan's own bridge (`kelurahan.mengantar_area_id`, exact name match in THIS district)
 *   2. the district's deterministic representative (`kiriminaja_areas.mengantar_area_id`)
 *   3. nothing → `null`, and the caller answers "unavailable". No live fuzzy search, no guess.
 */
export async function mengantarDestination(
  districtId: number,
  kelurahanName?: string | null,
): Promise<{ areaId: string; from: "kelurahan" | "district" } | null> {
  if (!Number.isFinite(districtId) || districtId <= 0) return null;
  if ((kelurahanName ?? "").trim()) {
    const rows = await db
      .select({ name: schema.kelurahan.name, mengantarAreaId: schema.kelurahan.mengantarAreaId })
      .from(schema.kelurahan)
      .where(eq(schema.kelurahan.districtId, districtId));
    const hit = pickMengantarKelurahan(rows, kelurahanName);
    if (hit) return { areaId: hit, from: "kelurahan" };
  }
  const [rep] = await db
    .select({ areaId: schema.kiriminajaAreas.mengantarAreaId })
    .from(schema.kiriminajaAreas)
    .where(eq(schema.kiriminajaAreas.id, districtId))
    .limit(1);
  return rep?.areaId ? { areaId: rep.areaId, from: "district" } : null;
}

const MG_DEST_FALLBACK_TTL_MS = 24 * 3600_000;

/**
 * Pure, deterministic selection from `mgSearchArea` results for an unbridged district (SOM Step C2).
 * Accepts ONLY exact normalised `(district, province)` candidate matches belonging to a SINGLE
 * `(city, district)` in Mengantar's response — never guesses across ambiguous cities.
 */
export function pickMengantarLiveArea(
  area: { district?: string | null; city?: string | null; province?: string | null },
  hits: MgArea[],
  kelurahanName?: string | null,
): string | null {
  const wantDistricts = new Set(areaNameCandidates(area.district));
  const wantProvinces = new Set(areaNameCandidates(area.province));
  if (!wantDistricts.size || !wantProvinces.size || !hits.length) return null;

  const overlaps = (set: Set<string>, raw: string) => areaNameCandidates(raw).some((c) => set.has(c));
  const matched = hits.filter((h) => h.id && overlaps(wantDistricts, h.district) && overlaps(wantProvinces, h.province));
  if (!matched.length) return null;

  const wantCities = new Set(areaNameCandidates(area.city));
  const byCity = wantCities.size ? matched.filter((h) => overlaps(wantCities, h.city)) : [];
  const pool = byCity.length ? byCity : matched;

  // Ambiguity guard: refuse if matches span more than one distinct normalised (city, district).
  const distinctGroups = new Set(pool.map((h) => `${mgNorm(h.city)}|${mgNorm(h.district)}`));
  if (distinctGroups.size !== 1) return null;

  if ((kelurahanName ?? "").trim()) {
    const wantKel = new Set(areaNameCandidates(kelurahanName));
    const kelHit = pool.find((h) => overlaps(wantKel, h.subdistrict));
    if (kelHit) return kelHit.id;
  }

  const sorted = [...pool].sort((a, b) =>
    `${a.postalCode}|${a.subdistrict}|${a.id}`.localeCompare(`${b.postalCode}|${b.subdistrict}|${b.id}`),
  );
  return sorted[0]?.id ?? null;
}

/** Primary keyword to search Mengantar when a KiriminAja district has no local bridge. */
function searchKeywordForDistrict(district: string): string {
  const base = district.replace(/\([^)]*\)/g, " ").replace(/\s*\/\s*/g, "/").trim();
  const firstVariant = base
    .split(/\s+/)
    .map((tok) => (tok.includes("/") ? tok.split("/")[0] : tok))
    .join(" ")
    .trim();
  return firstVariant || district.trim();
}

/**
 * SOM Step C2 — deterministic Mengantar destination resolver with live `mgSearchArea` fallback:
 *   1. Local bridge (`mengantarDestination`: exact kelurahan bridge → district representative).
 *   2. If still unbridged AND we have a real `(district, province)` row in `kiriminaja_areas`,
 *      query Mengantar's `GET /address/search` (cached 24h on positive hits so checkout quote and
 *      order re-quote agree deterministically) and accept ONLY an unambiguous match via `pickMengantarLiveArea`.
 *   3. Otherwise `null` — the caller refuses cleanly ("Ongkir belum tersedia untuk kecamatan ini.").
 */
export async function resolveMengantarDestinationFallback(
  districtId: number,
  kelurahanName: string | null | undefined,
  call: MgCallOptions,
): Promise<{ areaId: string; from: "kelurahan" | "district" | "live-search" } | null> {
  const local = await mengantarDestination(districtId, kelurahanName);
  if (local) return local;
  if (!Number.isFinite(districtId) || districtId <= 0) return null;

  const area = await areaById(districtId);
  if (!area?.district || !area?.province) return null;

  const normKel = (kelurahanName ?? "").trim().toLowerCase();
  const cacheKey = `mg:dest-fallback:${call.cfg.env}:${districtId}:${normKel}`;
  const cached = cacheGet<string>(cacheKey);
  if (cached) return { areaId: cached, from: "live-search" };

  const keyword = searchKeywordForDistrict(area.district);
  if (!keyword) return null;
  try {
    const r = await mgSearchArea(keyword, call);
    if (!r.ok || !r.data.length) return null;
    const picked = pickMengantarLiveArea(area, r.data, kelurahanName);
    if (!picked) return null;
    cacheSet(cacheKey, picked, MG_DEST_FALLBACK_TTL_MS);
    return { areaId: picked, from: "live-search" };
  } catch {
    return null;
  }
}
