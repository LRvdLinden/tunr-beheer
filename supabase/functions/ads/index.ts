// Tunr: advertenties (openbaar, verify_jwt = false). Vorm en regels: docs/CONTRACT.md (Advertenties).
// GET /functions/v1/ads          -> {spots, ads} (Cache-Control 5 min, CORS *)
// GET /functions/v1/ads?go=<id>  -> 302 naar de link van de advertentie; telt één klik (dag + id, geen IP), max. 20 per IP per uur.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { clickTarget, clientIp, CountLimiter, FALLBACK_URL, isBot, LIST_TTL_MS, publicList, UUID_RE, VIEW_MAX, viewCounts } from "./logic.ts";

const env = (k: string) => Deno.env.get(k) ?? "";
const BASE = env("SUPABASE_URL").replace(/\/+$/, "");
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { autoRefreshToken: false, persistSession: false },
});
const limiter = new CountLimiter();
const viewLimiter = new CountLimiter(VIEW_MAX);

let rows: unknown[] = [], until = 0;
async function load(): Promise<unknown[]> {
  if (Date.now() < until) return rows;
  try {
    const { data, error } = await db.from("ads").select("id,spot,title,image_url,link_url,active,starts_on,ends_on")
      .eq("active", true).order("created_at", { ascending: false }).limit(100);
    if (error) throw new Error(error.message);
    rows = data ?? [];
    until = Date.now() + LIST_TTL_MS;
  } catch (e) {
    console.error("ads", e instanceof Error ? e.message : "?");
    until = Date.now() + 10_000;
  }
  return rows;
}

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "apikey, content-type" };

async function later(p: Promise<unknown>) {
  const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(p); else await p;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const q = new URL(req.url).searchParams;
  const view = q.get("view");
  if (view !== null) {
    if (req.method !== "GET" && req.method !== "POST") return new Response(null, { status: 405, headers: { ...CORS, Allow: "GET, POST, OPTIONS" } });
    try {
      if (viewCounts(await load(), view, req.headers.get("user-agent")) && viewLimiter.hit(clientIp(req.headers))) {
        await later((async () => {
          const { error } = await db.rpc("tunr_ad_view", { p_id: view });
          if (error) console.error("ads", "view", error.message);
        })().catch(() => {}));
      }
    } catch (e) { console.error("ads", e instanceof Error ? e.name : "?"); }
    return new Response(null, { status: 204, headers: { ...CORS, "Cache-Control": "no-store" } });
  }
  if (req.method !== "GET" && req.method !== "HEAD") return new Response(null, { status: 405, headers: { Allow: "GET, HEAD, OPTIONS" } });
  const go = q.get("go");
  if (go !== null) {
    let to = FALLBACK_URL;
    try {
      to = clickTarget(await load(), go);
      if (to !== FALLBACK_URL && UUID_RE.test(go) && req.method === "GET" && !isBot(req.headers.get("user-agent")) && limiter.hit(clientIp(req.headers))) {
        await later((async () => {
          const { error } = await db.rpc("tunr_ad_click", { p_id: go });
          if (error) console.error("ads", "click", error.message);
        })().catch(() => {}));
      }
    } catch (e) { console.error("ads", e instanceof Error ? e.name : "?"); }
    return new Response(null, { status: 302, headers: { Location: to, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" } });
  }
  const body = JSON.stringify(publicList(await load(), BASE));
  return new Response(req.method === "HEAD" ? null : body, {
    headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "public, max-age=300", "X-Robots-Tag": "noindex" },
  });
});
