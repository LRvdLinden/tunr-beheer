// Functie admin: advertenties (pure logica, getest in ads_test.ts). Vorm: docs/CONTRACT.md (Advertenties).
// Plekken en formaten gelijk houden met functions/ads/logic.ts (elke functie is zelfstandig).

export const AD_SPOTS = [
  { key: "discover", w: 1200, h: 300 },
  { key: "player", w: 1200, h: 200 },
  { key: "library", w: 1200, h: 300 },
] as const;
export const MAX_ADS = 60;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const isAdId = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);
const isSpot = (v: unknown) => AD_SPOTS.some((s) => s.key === v);

export function isHttpsUrl(v: unknown): v is string {
  if (typeof v !== "string" || v.length > 500) return false;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !u.username && !u.password && u.hostname.includes(".");
  } catch { return false; }
}
function validDate(v: unknown): string | null | false {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string" || !DATE_RE.test(v)) return false;
  const d = new Date(v + "T00:00:00Z");
  return isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? false : v;
}

export type AdInput = { spot: string; title: string; image_url: string; link_url: string; active: boolean; starts_on: string | null; ends_on: string | null };

/** Invoer van ad_save → nette rij, of {error}. */
export function parseAdInput(b: Record<string, unknown>): AdInput | { error: string } {
  if (!isSpot(b.spot)) return { error: "bad_spot" };
  const image = typeof b.image_url === "string" ? b.image_url.trim() : "";
  const link = typeof b.link_url === "string" ? b.link_url.trim() : "";
  if (!isHttpsUrl(image)) return { error: "bad_image_url" };
  if (!isHttpsUrl(link)) return { error: "bad_link_url" };
  const title = typeof b.title === "string" ? b.title.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 80) : "";
  const s = validDate(b.starts_on), e = validDate(b.ends_on);
  if (s === false || e === false) return { error: "bad_date" };
  if (s && e && e < s) return { error: "bad_date" };
  return { spot: b.spot as string, title, image_url: image, link_url: link, active: b.active !== false, starts_on: s, ends_on: e };
}

/** Rijen + kliktellingen → antwoord van ads_list. */
export function cleanAdList(rows: unknown, clicks: unknown) {
  const c = new Map<string, { total: number; last_30d: number }>();
  for (const x of Array.isArray(clicks) ? clicks : []) {
    if (x && isAdId(x.id)) c.set(x.id, { total: Number(x.total) || 0, last_30d: Number(x.last_30d) || 0 });
  }
  const ads = (Array.isArray(rows) ? rows : []).filter((r) => r && isAdId(r.id)).map((r) => ({
    id: r.id as string, spot: String(r.spot), title: String(r.title ?? ""), image_url: String(r.image_url), link_url: String(r.link_url),
    active: !!r.active, starts_on: r.starts_on ? String(r.starts_on).slice(0, 10) : null, ends_on: r.ends_on ? String(r.ends_on).slice(0, 10) : null,
    created_at: String(r.created_at ?? ""), updated_at: String(r.updated_at ?? ""),
    clicks_total: c.get(r.id)?.total ?? 0, clicks_30d: c.get(r.id)?.last_30d ?? 0,
  }));
  return { spots: AD_SPOTS, ads };
}

// ---- uploaden (Supabase Storage, bucket "ads", openbaar leesbaar) ----
export const AD_BUCKET = "ads";
export const AD_MAX_BYTES = 3 * 1024 * 1024;
export const AD_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };

/** Invoer van ad_upload → pad in de bucket, of {error}. */
export function parseUpload(b: Record<string, unknown>, id: string): { path: string; type: string } | { error: string } {
  if (!isSpot(b.spot)) return { error: "bad_spot" };
  const type = typeof b.type === "string" ? b.type.toLowerCase() : "";
  const ext = AD_TYPES[type];
  if (!ext) return { error: "bad_type" };
  const size = Number(b.size);
  if (!Number.isInteger(size) || size <= 0) return { error: "bad_size" };
  if (size > AD_MAX_BYTES) return { error: "too_large" };
  if (!UUID_RE.test(id)) return { error: "bad_id" };
  return { path: `${b.spot}/${id}.${ext}`, type };
}

/** Openbare URL van een bestand in de bucket. */
export const publicImageUrl = (base: string, path: string) => `${base.replace(/\/+$/, "")}/storage/v1/object/public/${AD_BUCKET}/${path}`;

/** Pad in onze bucket als de URL een eigen upload is, anders null (afbeeldingen van elders laten we staan). */
export function ownImagePath(base: string, url: unknown): string | null {
  if (typeof url !== "string") return null;
  const prefix = publicImageUrl(base, "");
  if (!url.startsWith(prefix)) return null;
  const path = url.slice(prefix.length).split("?")[0];
  return /^(discover|player|library)\/[0-9a-f-]{36}\.(png|jpg|gif|webp)$/.test(path) ? path : null;
}
