// SHIP-MENGANTAR — the bridge from TokoΦ's KiriminAja area tables to Mengantar's area ids, computed from
// `mengantar_areas` alone (no file). ONE definition, used by:
//   · `load-mengantar-areas.ts` after it upserts a dataset, and
//   · `seed-areas.ts`, which TRUNCATES and reloads `kiriminaja_areas` + `kelurahan` on EVERY deploy
//     (docker-compose.coolify.yml) — wiping the bridge columns. Found 2026-11-12: the first production
//     deploy after the area import left 0 of 7 030 kecamatan bridged, and every Mengantar quote fell back.
// Rules (analysis §3.3–3.5, SOM Step C2): a bridge is written only on a UNIQUE match; ambiguous rows
// stay NULL (resolved deterministically at checkout if unambiguous); a seller's own origin is never
// overwritten. Idempotent.
import type { Sql } from "postgres";

export type MgBridgeCounts = {
  kelByPostcode: number;
  kelByDistrict: number;
  kelByAlias: number;
  kecFromKel: number;
  kecFromDistrict: number;
  kecByAlias: number;
  senders: number;
};

/** Same normalisation as SQL `pg_temp.mg_norm`: upper-case, drop KOTA/KABUPATEN/KAB/ADM/ADMINISTRASI, keep A-Z0-9. */
export function mgNorm(raw: string | null | undefined): string {
  return String(raw ?? "")
    .toUpperCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(KOTA|KABUPATEN|KAB|ADMINISTRASI|ADM)\b/g, " ")
    .replace(/[^A-Z0-9]/g, "");
}

function normPlain(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/\b(KOTA|KABUPATEN|KAB|ADMINISTRASI|ADM)\b/g, " ")
    .replace(/[^A-Z0-9]/g, "");
}

/** Expand slash-separated token alternatives ("Sei/Sungai Kunyit", "Selemadeg / Salamadeg Timur") up to 8 forms. */
function expandSlashes(raw: string): string[] {
  const collapsed = raw.replace(/\s*\/\s*/g, "/").trim();
  if (!collapsed) return [];
  const tokens = collapsed.split(/\s+/).filter(Boolean);
  let forms: string[][] = [[]];
  for (const tok of tokens) {
    const alts = tok.includes("/") ? tok.split("/").map((p) => p.trim()).filter(Boolean) : [tok];
    if (!alts.length) continue;
    const next: string[][] = [];
    for (const f of forms) {
      for (const a of alts) {
        next.push([...f, a]);
        if (next.length >= 8) break;
      }
      if (next.length >= 8) break;
    }
    forms = next;
  }
  return forms.map((f) => f.join(" "));
}

/**
 * Deterministic normalised candidate names for an area string (district, city, subdistrict, or province).
 * Handles parenthetical renames ("Pontianak (Mempawah)", "Siantan (Jongkat)", "Maluku Tenggara Barat (Tanimbar)")
 * and slash spelling variants ("Sei/Sungai Kunyit", "Pelabuhan/Palabuhan Ratu", "Pulau Talibu / Taliabu").
 */
export function areaNameCandidates(raw: string | null | undefined): string[] {
  const s = String(raw ?? "").trim();
  if (!s) return [];
  const out = new Set<string>();
  const add = (v: string) => {
    for (const expanded of expandSlashes(v)) {
      const n = normPlain(expanded);
      if (n) out.add(n);
      // Regency renames often drop or add "KEPULAUAN" (e.g. Tanimbar ↔ Kepulauan Tanimbar)
      if (n.startsWith("KEPULAUAN") && n.length > 9) out.add(n.slice(9));
    }
  };
  // 1. Base form with parenthetical parts removed
  const base = s.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  add(base);
  // 2. Parenthetical alias(es) alone, and combined with a leading prefix word (e.g. "Pulau Gorong (Gorom)" → "Pulau Gorom")
  const baseWords = base.split(/\s+/).filter(Boolean);
  for (const m of s.matchAll(/\(([^)]+)\)/g)) {
    const inner = m[1].trim();
    if (!inner) continue;
    add(inner);
    if (baseWords.length >= 2 && !inner.includes(" ")) {
      add(`${baseWords[0]} ${inner}`);
    }
  }
  return [...out];
}

export async function bridgeMengantarAreas(client: Sql): Promise<MgBridgeCounts> {
  // The SAME naive normaliser the offline feasibility measurement used (analysis §3.3): upper-case,
  // drop bracketed parts and the words KOTA / KABUPATEN / KAB, keep letters and digits only.
  return client.begin(async (tx) => {
    await tx`
      create or replace function pg_temp.mg_norm(t text) returns text language sql immutable as $$
        select regexp_replace(
                 regexp_replace(regexp_replace(upper(coalesce(t, '')), '\\([^)]*\\)', '', 'g'),
                                '\\m(KOTA|KABUPATEN|KAB)\\M', '', 'g'),
                 '[^A-Z0-9]', '', 'g')
      $$`;

    // 2a. kelurahan ← unique (name, postcode).
    const byPostcode = await tx`
      with m as (
        select pg_temp.mg_norm(subdistrict) n, postal_code pc, min(id) id, count(*) c
        from mengantar_areas where postal_code <> '' group by 1, 2
      )
      update kelurahan k set mengantar_area_id = m.id
      from m
      where m.c = 1 and m.n = pg_temp.mg_norm(k.name) and m.pc = k.postcode
        and k.mengantar_area_id is distinct from m.id`;

    // 2b. still-unmatched kelurahan ← unique (name, district, city).
    const byDistrict = await tx`
      with m as (
        select pg_temp.mg_norm(subdistrict) n, pg_temp.mg_norm(district) d, pg_temp.mg_norm(city) cty,
               min(id) id, count(*) c
        from mengantar_areas group by 1, 2, 3
      )
      update kelurahan k set mengantar_area_id = m.id
      from kiriminaja_areas a, m
      where k.district_id = a.id and k.mengantar_area_id is null and m.c = 1
        and m.n = pg_temp.mg_norm(k.name) and m.d = pg_temp.mg_norm(a.district_name)
        and m.cty = pg_temp.mg_norm(a.city_name)`;

    // 2c. SOM Step C2: still-unmatched kelurahan ← deterministic alias match (slash/parenthetical variants),
    //     ONLY when the candidate maps to a single unique Mengantar area row.
    let kelByAlias = 0;
    const unbridgedKels = await tx<{ id: string; name: string; postcode: string; districtName: string; cityName: string }[]>`
      select k.id, k.name, k.postcode, a.district_name as "districtName", a.city_name as "cityName"
        from kelurahan k
        join kiriminaja_areas a on a.id = k.district_id
       where k.mengantar_area_id is null
         and (k.name ~ '[/()]' or a.district_name ~ '[/()]' or a.city_name ~ '[/()]')`;

    if (unbridgedKels.length > 0) {
      const mgKelRows = await tx<{ id: string; sub: string; dist: string; cty: string; pc: string }[]>`
        select id, subdistrict as sub, district as dist, city as cty, postal_code as pc from mengantar_areas`;
      const bySubPc = new Map<string, string | null>();
      const bySubDistCty = new Map<string, string | null>();
      const putUnique = (map: Map<string, string | null>, key: string, id: string) => {
        const cur = map.get(key);
        if (cur === undefined) map.set(key, id);
        else if (cur !== id) map.set(key, null);
      };
      for (const m of mgKelRows) {
        const subs = areaNameCandidates(m.sub);
        const dists = areaNameCandidates(m.dist);
        const ctys = areaNameCandidates(m.cty);
        if (m.pc) {
          for (const s of subs) putUnique(bySubPc, `${s}|${m.pc}`, m.id);
        }
        for (const s of subs) {
          for (const d of dists) {
            for (const c of ctys) putUnique(bySubDistCty, `${s}|${d}|${c}`, m.id);
          }
        }
      }
      const kelUpdates: { id: string; areaId: string }[] = [];
      for (const k of unbridgedKels) {
        const subs = areaNameCandidates(k.name);
        const hits = new Set<string>();
        if (k.postcode) {
          for (const s of subs) {
            const h = bySubPc.get(`${s}|${k.postcode}`);
            if (h) hits.add(h);
          }
        }
        if (hits.size === 0) {
          const dists = areaNameCandidates(k.districtName);
          const ctys = areaNameCandidates(k.cityName);
          for (const s of subs) {
            for (const d of dists) {
              for (const c of ctys) {
                const h = bySubDistCty.get(`${s}|${d}|${c}`);
                if (h) hits.add(h);
              }
            }
          }
        }
        if (hits.size === 1) kelUpdates.push({ id: k.id, areaId: [...hits][0] });
      }
      if (kelUpdates.length > 0) {
        const ids = kelUpdates.map((u) => u.id);
        const areaIds = kelUpdates.map((u) => u.areaId);
        const res = await tx`
          update kelurahan k set mengantar_area_id = v.area_id
            from unnest(${ids}::text[], ${areaIds}::text[]) as v(id, area_id)
           where k.id = v.id and k.mengantar_area_id is null`;
        kelByAlias = res.count;
      }
    }

    // 3a. kecamatan representative = its first BRIDGED kelurahan (by postcode, then name) — deterministic.
    const repFromKel = await tx`
      update kiriminaja_areas a set mengantar_area_id = r.id
      from (
        select distinct on (k.district_id) k.district_id, k.mengantar_area_id id
        from kelurahan k where k.mengantar_area_id is not null
        order by k.district_id, k.postcode, k.name
      ) r
      where r.district_id = a.id and a.mengantar_area_id is distinct from r.id`;

    // 3b. no bridged kelurahan → the first Mengantar row of the same (district, city), by postcode then name.
    const repFromDistrict = await tx`
      update kiriminaja_areas a set mengantar_area_id = r.id
      from (
        select distinct on (pg_temp.mg_norm(district), pg_temp.mg_norm(city))
               pg_temp.mg_norm(district) d, pg_temp.mg_norm(city) cty, id
        from mengantar_areas
        order by pg_temp.mg_norm(district), pg_temp.mg_norm(city), postal_code, subdistrict
      ) r
      where a.mengantar_area_id is null and r.d = pg_temp.mg_norm(a.district_name) and r.cty = pg_temp.mg_norm(a.city_name)`;

    // 3c. SOM Step C2: still-unbridged kecamatan → deterministic alias match:
    //     (i) unique (district_candidate, city_candidate), else
    //     (ii) province-unique (district_candidate, province_candidate) ONLY when every Mengantar row
    //          matching (district_candidate, province_candidate) belongs to ONE distinct (district, city).
    let kecByAlias = 0;
    const unbridgedDists = await tx<{ id: number; districtName: string; cityName: string; provinceName: string }[]>`
      select id, district_name as "districtName", city_name as "cityName", province_name as "provinceName"
        from kiriminaja_areas
       where mengantar_area_id is null`;

    if (unbridgedDists.length > 0) {
      const mgReps = await tx<{ district: string; city: string; province: string; id: string }[]>`
        select distinct on (pg_temp.mg_norm(district), pg_temp.mg_norm(city), pg_temp.mg_norm(province))
               district, city, province, id
          from mengantar_areas
         order by pg_temp.mg_norm(district), pg_temp.mg_norm(city), pg_temp.mg_norm(province), postal_code, subdistrict`;

      const byDistCity = new Map<string, Set<string>>();
      const byDistProv = new Map<string, Set<string>>();
      const addHit = (map: Map<string, Set<string>>, key: string, id: string) => {
        let s = map.get(key);
        if (!s) {
          s = new Set();
          map.set(key, s);
        }
        s.add(id);
      };
      for (const m of mgReps) {
        const dCands = areaNameCandidates(m.district);
        const cCands = areaNameCandidates(m.city);
        const pCands = areaNameCandidates(m.province);
        for (const d of dCands) {
          for (const c of cCands) addHit(byDistCity, `${d}|${c}`, m.id);
          for (const p of pCands) addHit(byDistProv, `${d}|${p}`, m.id);
        }
      }

      const distUpdates: { id: number; areaId: string }[] = [];
      for (const a of unbridgedDists) {
        const dCands = areaNameCandidates(a.districtName);
        const cCands = areaNameCandidates(a.cityName);
        const pCands = areaNameCandidates(a.provinceName);
        const cityHits = new Set<string>();
        for (const d of dCands) {
          for (const c of cCands) {
            const found = byDistCity.get(`${d}|${c}`);
            if (found) for (const id of found) cityHits.add(id);
          }
        }
        if (cityHits.size === 1) {
          distUpdates.push({ id: a.id, areaId: [...cityHits][0] });
          continue;
        }
        if (cityHits.size > 1) continue; // ambiguous across candidates → never guess
        const provHits = new Set<string>();
        for (const d of dCands) {
          for (const p of pCands) {
            const found = byDistProv.get(`${d}|${p}`);
            if (found) for (const id of found) provHits.add(id);
          }
        }
        if (provHits.size === 1) {
          distUpdates.push({ id: a.id, areaId: [...provHits][0] });
        }
      }
      if (distUpdates.length > 0) {
        const ids = distUpdates.map((u) => u.id);
        const areaIds = distUpdates.map((u) => u.areaId);
        const res = await tx`
          update kiriminaja_areas a set mengantar_area_id = v.area_id
            from unnest(${ids}::int[], ${areaIds}::text[]) as v(id, area_id)
           where a.id = v.id and a.mengantar_area_id is null`;
        kecByAlias = res.count;
      }
    }

    // 4. Seller origins — only where still empty (a merchant's later choice is never overwritten):
    //    their kelurahan's bridge when known, else their kecamatan's representative.
    const senders = await tx`
      update store_settings s set sender_mengantar_area_id = coalesce(
        (select k.mengantar_area_id from kelurahan k where k.ka_kelurahan_id = s.sender_kelurahan_id and k.mengantar_area_id is not null limit 1),
        (select a.mengantar_area_id from kiriminaja_areas a where a.id = s.sender_kecamatan_id))
      where s.sender_mengantar_area_id is null and s.sender_kecamatan_id is not null`;

    return {
      kelByPostcode: byPostcode.count,
      kelByDistrict: byDistrict.count,
      kelByAlias,
      kecFromKel: repFromKel.count,
      kecFromDistrict: repFromDistrict.count,
      kecByAlias,
      senders: senders.count,
    };
  });
}

export const bridgeSummary = (c: MgBridgeCounts) =>
  `bridges: kelurahan +${c.kelByPostcode} by (name, postcode), +${c.kelByDistrict} by (name, district), +${c.kelByAlias} by alias; ` +
  `kecamatan +${c.kecFromKel} from kelurahan, +${c.kecFromDistrict} by (district, city), +${c.kecByAlias} by alias; seller origins +${c.senders}`;
