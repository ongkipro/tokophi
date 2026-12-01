import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { codeOnly } from "../../../test/source-code";
import { areaNameCandidates, bridgeMengantarAreas } from "./mengantar-bridges";

// EVERY DEPLOY RE-SEEDS THE AREA TABLES — the Mengantar bridge must survive it (2026-11-12: the first
// production deploy after the area import left 0/7 030 kecamatan bridged; every Mengantar quote fell back).
// `seed-areas.ts` truncates `kiriminaja_areas` + `kelurahan` (where the bridge columns live) and reloads
// them from CSV; it must then rebuild the bridge from `mengantar_areas` with the loader's own rule.

describe("seed-areas rebuilds the Mengantar bridge after its truncate (source)", () => {
  // `codeOnly`: a commented-out call must not keep this green.
  const SRC = codeOnly(readFileSync(new URL("./seed-areas.ts", import.meta.url), "utf8"));
  it("calls bridgeMengantarAreas AFTER the truncate and the kelurahan reload", () => {
    // `codeOnly` makes literal contents inert, so the anchor is the CALL that runs the truncate SQL.
    const truncate = SRC.search(/client\s*\.\s*unsafe\s*\(/);
    const reload = SRC.search(/await\s+seedKelurahan\s*\(\s*\)/);
    const bridge = SRC.search(/bridgeMengantarAreas\s*\(\s*client\s*\)/);
    expect(truncate).toBeGreaterThan(-1);
    expect(reload).toBeGreaterThan(truncate);
    expect(bridge).toBeGreaterThan(reload);
  });
});

const URL_ = process.env.TEST_DATABASE_URL;
const suite = URL_ ? describe : describe.skip;
const run = randomUUID().slice(0, 6);
const hex = () => randomBytes(12).toString("hex");
const DISTRICT = 990_000 + Math.floor(Math.random() * 9_000);
const KEL_ID = `mgb-${run}`;
const AREA = hex();
let client: Sql;

suite("bridgeMengantarAreas — the same bridge after a wipe (real Postgres)", () => {
  beforeAll(async () => {
    client = postgres(URL_!, { max: 2, onnotice: () => {} });
    await client`insert into kiriminaja_areas (id, district_name, city_name, province_name) values (${DISTRICT}, ${`Pakisuji ${run}`}, ${`Kota Ujian ${run}`}, 'Jawa Timur')`;
    await client`insert into kelurahan (id, district_id, name, postcode) values (${KEL_ID}, ${DISTRICT}, ${`Sukamaju ${run}`}, '99901')`;
    await client`insert into mengantar_areas (id, province, city, district, subdistrict, postal_code, dataset_version)
                 values (${AREA}, 'JAWA TIMUR', ${`UJIAN ${run}`}, ${`PAKISUJI ${run}`}, ${`SUKAMAJU ${run}`}, '99901', 'test')`;
  });
  afterAll(async () => {
    if (!client) return;
    await client`delete from kelurahan where id = ${KEL_ID}`;
    await client`delete from kiriminaja_areas where id = ${DISTRICT}`;
    await client`delete from mengantar_areas where id = ${AREA}`;
    await client.end();
  });
  const bridges = async () => ({
    kel: (await client<{ m: string | null }[]>`select mengantar_area_id m from kelurahan where id = ${KEL_ID}`)[0].m,
    kec: (await client<{ m: string | null }[]>`select mengantar_area_id m from kiriminaja_areas where id = ${DISTRICT}`)[0].m,
  });

  it("bridges a unique match, and rebuilds it identically after the columns are wiped (what a deploy does)", async () => {
    await bridgeMengantarAreas(client);
    const first = await bridges();
    expect(first).toEqual({ kel: AREA, kec: AREA });
    await client`update kelurahan set mengantar_area_id = null where id = ${KEL_ID}`;
    await client`update kiriminaja_areas set mengantar_area_id = null where id = ${DISTRICT}`;
    await bridgeMengantarAreas(client);
    expect(await bridges()).toEqual(first);
  });

  it("is idempotent: a second run writes nothing for already-bridged rows", async () => {
    const c = await bridgeMengantarAreas(client);
    expect(c.kelByPostcode + c.kelByDistrict + c.kelByAlias + c.kecFromKel + c.kecFromDistrict + c.kecByAlias).toBe(0);
  });

  it("SOM Step C2: bridges parenthetical/slash renames and province-unique districts, never ambiguous multi-city districts", async () => {
    const dSlash = DISTRICT + 1;
    const dProv = DISTRICT + 2;
    const dAmbig = DISTRICT + 3;
    const aSlash = hex();
    const aProv = hex();
    const aAmbig1 = hex();
    const aAmbig2 = hex();
    try {
      await client`insert into kiriminaja_areas (id, district_name, city_name, province_name) values
        (${dSlash}, ${`Sei/Sungai Kunyit ${run}`}, ${`Pontianak (Mempawah ${run})`}, 'Kalimantan Barat'),
        (${dProv}, ${`Wermakatian (Wer Maktian ${run})`}, ${`Maluku Tenggara Barat (Tanimbar ${run})`}, 'Maluku'),
        (${dAmbig}, ${`Kembar ${run}`}, ${`Kota Lama ${run}`}, 'Jawa Tengah')`;
      await client`insert into mengantar_areas (id, province, city, district, subdistrict, postal_code, dataset_version) values
        (${aSlash}, 'KALIMANTAN BARAT', ${`KAB. MEMPAWAH ${run}`}, ${`SUNGAI KUNYIT ${run}`}, 'DESA A', '78371', 'test'),
        (${aProv}, 'MALUKU', ${`KEPULAUAN TANIMBAR ${run}`}, ${`WER MAKTIAN ${run}`}, 'DESA B', '97466', 'test'),
        (${aAmbig1}, 'JAWA TENGAH', ${`KOTA SATU ${run}`}, ${`KEMBAR ${run}`}, 'DESA C', '50001', 'test'),
        (${aAmbig2}, 'JAWA TENGAH', ${`KOTA DUA ${run}`}, ${`KEMBAR ${run}`}, 'DESA D', '50002', 'test')`;

      const counts = await bridgeMengantarAreas(client);
      expect(counts.kecByAlias).toBeGreaterThanOrEqual(2);
      const rows = await client<{ id: number; m: string | null }[]>`
        select id, mengantar_area_id m from kiriminaja_areas where id in (${dSlash}, ${dProv}, ${dAmbig})`;
      const byId = new Map(rows.map((r) => [r.id, r.m]));
      expect(byId.get(dSlash)).toBe(aSlash);
      expect(byId.get(dProv)).toBe(aProv);
      expect(byId.get(dAmbig)).toBeNull();
    } finally {
      await client`delete from kiriminaja_areas where id in (${dSlash}, ${dProv}, ${dAmbig})`;
      await client`delete from mengantar_areas where id in (${aSlash}, ${aProv}, ${aAmbig1}, ${aAmbig2})`;
    }
  });
});

describe("areaNameCandidates — deterministic alias normalisation (SOM Step C2)", () => {
  it("expands parenthetical renames and slash variants cleanly", () => {
    expect(areaNameCandidates("Pontianak (Mempawah)")).toEqual(expect.arrayContaining(["PONTIANAK", "MEMPAWAH"]));
    expect(areaNameCandidates("Sei/Sungai Kunyit")).toEqual(expect.arrayContaining(["SEIKUNYIT", "SUNGAIKUNYIT"]));
    expect(areaNameCandidates("Pelabuhan/Palabuhan Ratu")).toEqual(expect.arrayContaining(["PELABUHANRATU", "PALABUHANRATU"]));
    expect(areaNameCandidates("Selemadeg / Salamadeg Timur")).toEqual(expect.arrayContaining(["SELEMADEGTIMUR", "SALAMADEGTIMUR"]));
    expect(areaNameCandidates("Pulau Gorong (Gorom)")).toEqual(expect.arrayContaining(["PULAUGORONG", "GOROM", "PULAUGOROM"]));
    expect(areaNameCandidates("Kepulauan Tanimbar")).toEqual(expect.arrayContaining(["KEPULAUANTANIMBAR", "TANIMBAR"]));
  });
});
