// Supabase Edge Function: my-account  (Deno, TypeScript, ASCII only)
//
// Customer dashboard data for account.html: shop purchases + paid service orders of the signed-in user,
// matched by the (confirmed) login email.
//
// Deploy:
//   supabase functions deploy my-account --no-verify-jwt
//   (or in the dashboard: Edge Functions -> New function "my-account" -> paste this file -> turn "Verify JWT" OFF;
//    the function validates the user token itself, like lab-upload does)
// Secrets: STRIPE_SECRET_KEY already exists. SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are automatic.
// Optional rate limit: needs the rate_hit() RPC from 31-abuse-limits.sql (fails open if missing).
//
// POST {}  (Authorization: Bearer <user access token>)
//   -> { purchases: [{ session_id, product_id, title, cover, created, amount_total, currency, sessions }],
//        orders:    [{ id, service_type, songs, rush, progress, paid_at, created_at, status_token }] }

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import Stripe from "npm:stripe@14.21.0";

const ALLOWED_ORIGINS = [/^https:\/\/(www\.)?yardslovesyou\.com$/, /^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/];

function corsHeaders(origin: string | null): Record<string, string> {
  const ok = origin && ALLOWED_ORIGINS.some((r) => r.test(origin));
  return {
    "Access-Control-Allow-Origin": ok ? origin! : "https://yardslovesyou.com",
    "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function json(body: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
  });
}

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY") as string, {
  apiVersion: "2023-10-16",
  httpClient: Stripe.createFetchHttpClient(),
});

// true = allowed (counts the event). On RPC error: log and allow (fail open).
async function rateAllow(db: any, kind: string, key: string, windowSeconds: number, max: number): Promise<boolean> {
  try {
    const { data, error } = await db.rpc("rate_hit", { p_kind: kind, p_key: key, p_window_seconds: windowSeconds, p_max: max });
    if (error) { console.error("rate_hit error:", kind, error.message); return true; }
    return data !== false;
  } catch (e) {
    console.error("rate_hit failed:", kind, e instanceof Error ? e.message : e);
    return true;
  }
}

// escape LIKE wildcards so ilike behaves like a case-insensitive equals
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => "\\" + c);

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, origin);

  try {
    // 1. Who is calling?
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Please sign in first." }, 401, origin);
    const url = Deno.env.get("SUPABASE_URL")!;
    const authClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: "Bearer " + token } },
      auth: { persistSession: false },
    });
    const { data: u, error: uerr } = await authClient.auth.getUser(token);
    if (uerr || !u || !u.user) return json({ error: "Please sign in again." }, 401, origin);
    const user = u.user;
    const email = String(user.email || "").trim();
    if (!email || !user.email_confirmed_at) return json({ error: "Please confirm your email address first." }, 403, origin);

    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

    // 2. Rate limit: 30 per hour per user (fail open)
    if (!(await rateAllow(admin, "my-account", user.id, 3600, 30))) {
      return json({ error: "Too many requests. Please try again in a while." }, 429, origin);
    }

    // 3. Shop purchases from Stripe (Stripe matches the email exactly, so try the lowercase form too)
    const emails = Array.from(new Set([email, email.toLowerCase()]));
    const sessions = new Map<string, Stripe.Checkout.Session>();
    for (const em of emails) {
      try {
        const list = await stripe.checkout.sessions.list({ customer_details: { email: em }, limit: 100 } as any);
        for (const s of list.data) sessions.set(s.id, s);
      } catch (e) {
        console.error("stripe list failed:", e instanceof Error ? e.message : e);
      }
    }

    type P = { session_id: string; product_id: string; created: number; amount_total: number | null; currency: string | null; sessions: number };
    const byProduct = new Map<string, P>();
    for (const s of sessions.values()) {
      if (s.payment_status !== "paid") continue;
      if (s.metadata?.kind !== "shop") continue;
      // double check the email really is the user's (case-insensitive)
      const sEmail = String(s.customer_details?.email || s.customer_email || "").toLowerCase();
      if (sEmail !== email.toLowerCase()) continue;
      const ids = String(s.metadata?.product_ids || s.metadata?.product_id || "")
        .split(",").map((x) => x.trim()).filter(Boolean);
      for (const id of ids) {
        const cur = byProduct.get(id);
        if (!cur) {
          byProduct.set(id, { session_id: s.id, product_id: id, created: s.created, amount_total: s.amount_total, currency: s.currency, sessions: 1 });
        } else {
          cur.sessions++;
          if (s.created > cur.created) { cur.session_id = s.id; cur.created = s.created; cur.amount_total = s.amount_total; cur.currency = s.currency; }
        }
      }
    }

    let purchases: Record<string, unknown>[] = [];
    if (byProduct.size) {
      const { data: prods, error: perr } = await admin
        .from("shop_products").select("id,title,image_url").in("id", Array.from(byProduct.keys()));
      if (perr) console.error("shop_products failed:", perr.message);
      const meta = new Map<string, { title: string; image_url: string | null }>();
      for (const p of prods || []) meta.set(String(p.id), { title: p.title, image_url: p.image_url });
      purchases = Array.from(byProduct.values())
        .sort((a, b) => b.created - a.created)
        .map((p) => ({
          session_id: p.session_id,
          product_id: p.product_id,
          title: meta.get(p.product_id)?.title || "Product",
          cover: meta.get(p.product_id)?.image_url || null,
          created: new Date(p.created * 1000).toISOString(),
          amount_total: p.amount_total,
          currency: p.currency,
          sessions: p.sessions,
        }));
    }

    // 4. Paid service orders (status 'complete' = paid)
    const { data: orders, error: oerr } = await admin
      .from("client_requests")
      .select("id,service_type,songs,rush,progress,paid_at,created_at,status_token")
      .ilike("email", likeEscape(email))
      .eq("status", "complete")
      .order("paid_at", { ascending: false, nullsFirst: false })
      .limit(100);
    if (oerr) {
      console.error("client_requests failed:", oerr.message);
      return json({ error: "Could not load your orders. Please try again." }, 500, origin);
    }

    return json({ purchases, orders: orders || [] }, 200, origin);
  } catch (e) {
    console.error("my-account failed:", e instanceof Error ? e.message : e);
    return json({ error: "Something went wrong. Please try again." }, 500, origin);
  }
});
