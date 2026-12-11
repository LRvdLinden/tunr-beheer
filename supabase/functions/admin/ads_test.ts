// deno test supabase/functions/admin/ads_test.ts
import { AD_SPOTS, cleanAdList, isAdId, ownImagePath, parseAdInput, parseUpload, publicImageUrl } from "./ads.ts";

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
  ok(isAdId(ID) && !isAdId("x"), "id");
});

Deno.test("ad_upload: types, grootte en pad", () => {
  const r = parseUpload({ spot: "discover", type: "image/gif", size: 1000 }, ID);
  ok(!("error" in r) && r.path === `discover/${ID}.gif`, JSON.stringify(r));
  const e = (b: Record<string, unknown>) => { const x = parseUpload(b, ID); return "error" in x ? x.error : ""; };
  ok(e({ spot: "x", type: "image/png", size: 1 }) === "bad_spot", "spot");
  ok(e({ spot: "player", type: "image/svg+xml", size: 1 }) === "bad_type", "svg niet");
  ok(e({ spot: "player", type: "image/png", size: 0 }) === "bad_size", "leeg");
  ok(e({ spot: "player", type: "image/jpeg", size: 4 * 1024 * 1024 }) === "too_large", "te groot");
});

Deno.test("eigen uploads herkennen (alleen die worden verwijderd)", () => {
  const base = "https://ref.supabase.co";
  const u = publicImageUrl(base + "/", `player/${ID}.png`);
  ok(u === `https://ref.supabase.co/storage/v1/object/public/ads/player/${ID}.png`, u);
  ok(ownImagePath(base, u) === `player/${ID}.png`, "eigen");
  ok(ownImagePath(base, "https://bingr.online/banner.png") === null, "elders");
  ok(ownImagePath(base, `${base}/storage/v1/object/public/ads/../x.png`) === null, "rare paden");
});
