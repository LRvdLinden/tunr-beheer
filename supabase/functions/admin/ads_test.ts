// deno test supabase/functions/admin/ads_test.ts
import { AD_SPOTS, cleanAdDays, cleanAdList, parseAdStats, isAdId, ownImagePath, parseAdInput, parseUpload, publicImageUrl } from "./ads.ts";

const ok = (c: unknown, m: string) => { if (!c) throw new Error(m); };
const IN = { spot: "player", title: "Bingr", image_url: "https://bingr.online/ad.png", link_url: "https://bingr.online/" };
const ID = "3f2b8c1e-1d2a-4b5c-9e8f-0a1b2c3d4e5f";

Deno.test("plekken en formaten", () => {
  ok(JSON.stringify(AD_SPOTS.map((s) => `${s.key}:${s.w}x${s.h}`)) === '["discover:1200x300","player:1200x200","library:1200x300"]', "formaten");
});

Deno.test("ad_save: geldige invoer", () => {
  const r = parseAdInput({ ...IN, starts_on: "2026-12-01", ends_on: "2026-12-31" });
  ok(!("error" in r) && r.active && r.starts_on === "2026-12-01" && r.ends_on === "2026-12-31" && r.spot === "player", JSON.stringify(r));
  const r2 = parseAdInput({ ...IN, active: false, title: "  a\u0007b  " });
  ok(!("error" in r2) && !r2.active && r2.title === "a b" && r2.starts_on === null, JSON.stringify(r2));
});

Deno.test("ad_save: fouten", () => {
  const e = (b: Record<string, unknown>) => { const r = parseAdInput(b); return "error" in r ? r.error : ""; };
  ok(e({ ...IN, spot: "popup" }) === "bad_spot", "spot");
  ok(e({ ...IN, image_url: "http://x.nl/a.png" }) === "bad_image_url", "http");
  ok(e({ ...IN, link_url: "javascript:alert(1)" }) === "bad_link_url", "js");
  ok(e({ ...IN, starts_on: "2026-02-30" }) === "bad_date", "datum");
  ok(e({ ...IN, starts_on: "2026-12-10", ends_on: "2026-12-01" }) === "bad_date", "eind voor begin");
});

Deno.test("ads_list met kliks", () => {
  const l = cleanAdList([{ id: ID, ...IN, active: true, starts_on: null, ends_on: "2026-12-31T00:00:00", created_at: "x" }, { id: "nope" }],
    [{ id: ID, total: 12, last_30d: "3" }]);
  ok(l.ads.length === 1 && l.ads[0].clicks_total === 12 && l.ads[0].clicks_30d === 3 && l.ads[0].ends_on === "2026-12-31", JSON.stringify(l.ads));
  ok(l.ads[0].views_total === 0 && l.ads[0].clicks_today === 0, "ontbrekend = 0");
  const l2 = cleanAdList([{ id: ID, ...IN }], [{ id: ID, total: 5, last_30d: 5, clicks_7d: 2, clicks_today: 1, views_total: 400, views_30d: 300, views_7d: 70, views_today: 9 }]);
  ok(l2.ads[0].views_7d === 70 && l2.ads[0].clicks_today === 1 && l2.ads[0].views_today === 9, JSON.stringify(l2.ads[0]));
  ok(isAdId(ID) && !isAdId("x"), "id");
});

Deno.test("ad_upload: types, grootte en pad", () => {
  const r = parseUpload({ spot: "discover", type: "image/gif", size: 1000 }, ID);
  ok(!("error" in r) && r.path === `discover/${ID}.gif`, JSON.stringify(r));
  const e = (b: Record<string, unknown>) => { const x = parseUpload(b, ID); return "error" in x ? x.error : ""; };
  ok(e({ spot: "x", type: "image/png", size: 1 }) === "bad_spot", "spot");
  ok(e({ spot: "player", type: "image/svg+xml", size: 1 }) === "bad_type", "svg niet");
  ok(e({ spot: "player", type: "image/png", size: 0 }) === "bad_size", "leeg");
  ok(e({ spot: "player", type: "image/jpeg", size: 11 * 1024 * 1024 }) === "too_large", "te groot");
});

Deno.test("eigen uploads herkennen (alleen die worden verwijderd)", () => {
  const base = "https://ref.supabase.co";
  const u = publicImageUrl(base + "/", `player/${ID}.png`);
  ok(u === `https://ref.supabase.co/storage/v1/object/public/ads/player/${ID}.png`, u);
  ok(ownImagePath(base, u) === `player/${ID}.png`, "eigen");
  ok(ownImagePath(base, "https://bingr.online/banner.png") === null, "elders");
  ok(ownImagePath(base, `${base}/storage/v1/object/public/ads/../x.png`) === null, "rare paden");
});

Deno.test("ad_stats: invoer en samenvatting", () => {
  ok(JSON.stringify(parseAdStats({})) === '{"id":null,"days":30}', "standaard");
  ok(parseAdStats({ id: ID, days: 7 })?.id === ID, "id");
  ok(parseAdStats({ days: 14 }) === null && parseAdStats({ id: "x" }) === null, "fout");
  const r = cleanAdDays([{ day: "2026-12-10", clicks: 2, views: 100 }, { day: "2026-12-11", clicks: 1, views: 50 }, { day: "x" }], { id: null, days: 7 });
  ok(r.summary.clicks === 3 && r.summary.views === 150 && r.summary.ctr === 2 && r.range.from === "2026-12-10" && r.per_day.length === 2, JSON.stringify(r));
  ok(cleanAdDays(null, { id: null, days: 7 }).summary.ctr === 0, "leeg");
});
