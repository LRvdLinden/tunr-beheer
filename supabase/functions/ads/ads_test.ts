// deno test supabase/functions/ads/ads_test.ts
import { clickTarget, CountLimiter, FALLBACK_URL, isBot, isHttpsUrl, isLive, publicList, SPOTS, viewCounts } from "./logic.ts";

const ok = (c: unknown, m: string) => { if (!c) throw new Error(m); };
const ID = "3f2b8c1e-1d2a-4b5c-9e8f-0a1b2c3d4e5f";
const ROW = { id: ID, spot: "discover", title: "Bingr", image_url: "https://bingr.online/ad/discover.png", link_url: "https://bingr.online/",
  active: true, starts_on: null, ends_on: null };
const NOW = new Date("2026-12-11T10:00:00Z");

Deno.test("formaten per plek", () => {
  ok(SPOTS.discover.w === 1200 && SPOTS.discover.h === 300, "discover");
  ok(SPOTS.player.w === 1200 && SPOTS.player.h === 200, "player");
  ok(SPOTS.library.w === 1200 && SPOTS.library.h === 300, "library");
});

Deno.test("alleen https zonder inloggegevens", () => {
  for (const u of ["https://bingr.online/a.png", "https://x.example/b?c=1"]) ok(isHttpsUrl(u), u);
  for (const u of ["http://bingr.online/", "javascript:alert(1)", "https://user:pw@x.nl/", "https://localhost/", "data:image/png;base64,xx", "", 5, null, "https://x.nl/" + "a".repeat(500)]) ok(!isHttpsUrl(u), String(u));
});

Deno.test("looptijd en actief", () => {
  ok(isLive(ROW, NOW), "live");
  ok(!isLive({ ...ROW, active: false }, NOW), "uit");
  ok(isLive({ ...ROW, starts_on: "2026-12-11", ends_on: "2026-12-11" }, NOW), "zelfde dag telt mee");
  ok(!isLive({ ...ROW, starts_on: "2026-12-12" }, NOW), "nog niet begonnen");
  ok(!isLive({ ...ROW, ends_on: "2026-12-10" }, NOW), "verlopen");
  ok(!isLive({ ...ROW, spot: "popup" }, NOW), "onbekende plek");
});

Deno.test("openbare lijst: klik via de functie, formaat erbij, niets extra", () => {
  const l = publicList([ROW, { ...ROW, id: "x" }, { ...ROW, id: ID.replace("3f", "4f"), active: false }, null], "https://ref.supabase.co", NOW);
  ok(l.ads.length === 1, JSON.stringify(l.ads));
  const a = l.ads[0];
  ok(a.url === `https://ref.supabase.co/functions/v1/ads?go=${ID}` && a.image === ROW.image_url && a.w === 1200 && a.h === 300, JSON.stringify(a));
  ok(!("link_url" in a) && !("active" in a), "geen interne velden");
  ok(publicList(null, "x", NOW).ads.length === 0, "leeg");
});

Deno.test("klik: link van een live advertentie, anders tunr.online", () => {
  ok(clickTarget([ROW], ID, NOW) === ROW.link_url, "live");
  ok(clickTarget([{ ...ROW, ends_on: "2026-01-01" }], ID, NOW) === FALLBACK_URL, "verlopen");
  for (const id of [null, "", "x", ID.toUpperCase()]) ok(clickTarget([ROW], id, NOW) === FALLBACK_URL, String(id));
});

Deno.test("robots tellen niet, limiet per IP", () => {
  ok(isBot("Googlebot/2.1") && isBot("curl/8") && !isBot("Mozilla/5.0 (iPhone)") && !isBot("Tunr/1.0.0"), "ua");
  const l = new CountLimiter(2, 1000);
  ok(l.hit("a", 0) && l.hit("a", 1) && !l.hit("a", 2) && l.hit("b", 2) && l.hit("a", 1000), "limiet");
});

Deno.test("weergave telt alleen voor een live advertentie en geen robot", () => {
  ok(viewCounts([ROW], ID, "Tunr/1.0.0", NOW), "live");
  ok(!viewCounts([ROW], ID, "Googlebot", NOW), "robot");
  ok(!viewCounts([{ ...ROW, active: false }], ID, "Tunr/1.0.0", NOW), "uit");
  ok(!viewCounts([ROW], "x", "Tunr/1.0.0", NOW) && !viewCounts([ROW], null, "Tunr/1.0.0", NOW), "onbekend");
});
