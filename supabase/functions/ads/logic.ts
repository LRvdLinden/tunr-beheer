// Functie ads: pure logica (geen netwerk of database), getest in ads_test.ts. Vorm: docs/CONTRACT.md (Advertenties).
// GET /functions/v1/ads          -> {spots, ads}: de actieve banners per plek (openbaar, 5 min cache)
// GET /functions/v1/ads?go=<id>  -> telt één klik (dag + advertentie, geen IP) en 302 naar de link van de adverteerder
// GET|POST /functions/v1/ads?view=<id> -> telt één weergave (dag + advertentie, geen IP); 204

/** Advertentieplekken met hun vaste formaat (pixels). Gelijk houden met admin/ads.ts en de apps. */
export const SPOTS = {
  discover: { w: 1200, h: 300 },
  player: { w: 1200, h: 200 },
  library: { w: 1200, h: 300 },
} as const;
export type Spot = keyof typeof SPOTS;
export const isSpot = (v: unknown): v is Spot => typeof v === "string" && Object.hasOwn(SPOTS, v);

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Waar een onbekende of verlopen advertentie heen gaat. */
export const FALLBACK_URL = "https://tunr.online/";
export const LIST_TTL_MS = 60_000;
export const COUNT_MAX = 20;
export const COUNT_WINDOW_MS = 3600_000;
/** Weergaven: hoogstens zoveel per IP per uur (de apps tellen zelf al hoogstens 1× per 10 minuten per advertentie). */
export const VIEW_MAX = 300;

export type AdRow = {
  id: string; spot: string; title: string; image_url: string; link_url: string;
  active: boolean; starts_on: string | null; ends_on: string | null;
};
export type PublicAd = { id: string; spot: Spot; title: string; image: string; url: string; w: number; h: number };

/** Alleen https-adressen zonder inloggegevens, max. 500 tekens. */
export function isHttpsUrl(v: unknown): v is string {
  if (typeof v !== "string" || v.length > 500) return false;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !u.username && !u.password && u.hostname.includes(".");
  } catch { return false; }
}

const day = (now: Date) => now.toISOString().slice(0, 10);
/** Actief en binnen de looptijd (datums in UTC, begin en eind tellen mee). */
export function isLive(r: AdRow, now = new Date()): boolean {
  const d = day(now);
  return !!r.active && isSpot(r.spot) && isHttpsUrl(r.image_url) && isHttpsUrl(r.link_url) &&
    (!r.starts_on || r.starts_on.slice(0, 10) <= d) && (!r.ends_on || r.ends_on.slice(0, 10) >= d);
}

/** Klik-link: via deze functie, zodat de klik telt. */
export const clickUrl = (base: string, id: string) => `${base}/functions/v1/ads?go=${id}`;

/** Openbare lijst: alleen wat de apps nodig hebben. */
export function publicList(rows: unknown, base: string, now = new Date()) {
  const ads: PublicAd[] = [];
  for (const r of Array.isArray(rows) ? rows as AdRow[] : []) {
    if (!r || typeof r !== "object" || !UUID_RE.test(String(r.id)) || !isLive(r, now)) continue;
    const s = r.spot as Spot;
    ads.push({ id: r.id, spot: s, title: String(r.title ?? "").slice(0, 80), image: r.image_url, url: clickUrl(base, r.id), ...SPOTS[s] });
  }
  return { spots: SPOTS, ads };
}

/** Doel van een klik: de link van een live advertentie, anders tunr.online. */
export function clickTarget(rows: unknown, id: string | null, now = new Date()): string {
  if (!id || !UUID_RE.test(id)) return FALLBACK_URL;
  const r = (Array.isArray(rows) ? rows as AdRow[] : []).find((x) => x?.id === id);
  return r && isLive(r, now) ? r.link_url : FALLBACK_URL;
}

/** Robots en linkvoorbeelden tellen niet mee als klik. */
const BOT_RE = /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|whatsapp|telegram|discord|curl|wget|python|headless|lighthouse|monitor/i;
export const isBot = (ua: string | null | undefined) => BOT_RE.test((ua ?? "").trim());

/** Limiet in het geheugen (best effort): hoogstens `max` kliks per sleutel (IP) per uur; er wordt niets opgeslagen. */
export class CountLimiter {
  private hits = new Map<string, { start: number; n: number }>();
  constructor(readonly max = COUNT_MAX, readonly windowMs = COUNT_WINDOW_MS, readonly maxKeys = 20000) {}
  hit(key: string, now = Date.now()): boolean {
    const h = this.hits.get(key);
    if (!h || now - h.start >= this.windowMs) {
      if (this.hits.size >= this.maxKeys) this.hits.clear();
      this.hits.set(key, { start: now, n: 1 });
      return true;
    }
    return ++h.n <= this.max;
  }
}

export function clientIp(h: Headers): string {
  const g = (k: string) => (h.get(k) ?? "").trim();
  const xff = g("x-forwarded-for").split(",").map((s) => s.trim()).filter(Boolean);
  return (g("cf-connecting-ip") || g("x-real-ip") || xff[xff.length - 1] || "?").slice(0, 64);
}

/** Telt deze weergave? Alleen een bekende, live advertentie en geen robot. */
export function viewCounts(rows: unknown, id: string | null, ua: string | null | undefined, now = new Date()): boolean {
  if (!id || !UUID_RE.test(id) || isBot(ua)) return false;
  const r = (Array.isArray(rows) ? rows as AdRow[] : []).find((x) => x?.id === id);
  return !!r && isLive(r, now);
}
