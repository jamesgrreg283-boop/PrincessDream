import createEventCheckoutHandler from "./_lib/createEventCheckoutHandler.mjs";
import eventOrderStatusHandler from "./_lib/eventOrderStatusHandler.mjs";
import { applyCors, handleOptions, isAllowedFrontendOrigin } from "./_lib/cors.mjs";
import { getSupabaseAdmin } from "./_lib/supabase.mjs";
import {
  expireStaleHolds,
  getAdultTicketAvailability,
  getTicketTypeAvailability,
  publicEventShape,
} from "./_lib/events.mjs";

/**
 * Consolidated public events API (keeps Vercel Hobby ≤12 serverless functions).
 *
 * GET  /api/events              — list published upcoming
 * GET  /api/events?slug=…       — event detail
 * GET  /api/events?session_id=  — order status after Stripe (also /api/event-order-status)
 * POST /api/events              — create checkout (also /api/create-event-checkout)
 */
function actionOf(req) {
  const q = req.query?.action;
  if (typeof q === "string") return q;
  if (Array.isArray(q) && q[0]) return String(q[0]);
  return "";
}

export default async function handler(req, res) {
  const url = String(req.url || "");
  const action = actionOf(req);
  const isCheckout =
    req.method === "POST" ||
    action === "checkout" ||
    url.includes("create-event-checkout");
  const isOrderStatus =
    req.method === "GET" &&
    (action === "order-status" ||
      url.includes("event-order-status") ||
      (typeof req.query?.session_id === "string" &&
        String(req.query.session_id).startsWith("cs_")));

  if (isCheckout) {
    return createEventCheckoutHandler(req, res);
  }
  if (isOrderStatus) {
    return eventOrderStatusHandler(req, res);
  }

  const requestOrigin = req.headers.origin || "";
  if (handleOptions(req, res)) return;

  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (requestOrigin && !isAllowedFrontendOrigin(requestOrigin)) {
    return res.status(403).json({ error: "Origin not allowed" });
  }
  applyCors(res, requestOrigin || "*");

  let supabase;
  try {
    supabase = getSupabaseAdmin();
  } catch (e) {
    if (e?.code === "NO_SUPABASE") {
      return res.status(500).json({ error: "Database is not configured" });
    }
    throw e;
  }

  try {
    await expireStaleHolds(supabase);
  } catch (e) {
    console.warn("[events] expire holds:", e?.message || e);
  }

  const slug =
    typeof req.query?.slug === "string"
      ? req.query.slug.trim()
      : typeof req.query?.slug === "object" && req.query.slug?.[0]
        ? String(req.query.slug[0]).trim()
        : "";

  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });

  if (slug) {
    const { data: event, error } = await supabase
      .from("events")
      .select("*")
      .eq("slug", slug)
      .eq("status", "published")
      .maybeSingle();

    if (error) {
      console.error(error);
      return res.status(500).json({ error: "Could not load event" });
    }
    if (!event) {
      return res.status(404).json({ error: "Event not found" });
    }

    const { data: types, error: tErr } = await supabase
      .from("event_ticket_types")
      .select("*")
      .eq("event_id", event.id)
      .eq("active", true)
      .order("sort_order", { ascending: true });

    if (tErr) {
      console.error(tErr);
      return res.status(500).json({ error: "Could not load tickets" });
    }

    let remaining = 0;
    const enriched = [];
    for (const t of types ?? []) {
      if ((t.kind || "child") === "adult") continue;
      const avail = await getTicketTypeAvailability(supabase, t);
      remaining += avail.remaining;
      enriched.push({ ...t, remaining: avail.remaining, soldOut: avail.soldOut });
    }

    let adultAvail = null;
    try {
      adultAvail = await getAdultTicketAvailability(supabase, event);
    } catch (e) {
      console.warn("[events] adult avail:", e?.message || e);
    }

    const shaped = publicEventShape(event, enriched, remaining, adultAvail);
    return res.status(200).json({ event: shaped });
  }

  const { data: events, error } = await supabase
    .from("events")
    .select("*")
    .eq("status", "published")
    .gte("event_date", today)
    .order("event_date", { ascending: true });

  if (error) {
    console.error(error);
    return res.status(500).json({ error: "Could not load events" });
  }

  const list = [];
  for (const event of events ?? []) {
    const { data: types } = await supabase
      .from("event_ticket_types")
      .select("*")
      .eq("event_id", event.id)
      .eq("active", true)
      .order("sort_order", { ascending: true });

    let remaining = 0;
    let lowestPrice = null;
    const childTypes = [];
    for (const t of types ?? []) {
      if ((t.kind || "child") === "adult") continue;
      const avail = await getTicketTypeAvailability(supabase, t);
      remaining += avail.remaining;
      childTypes.push({ ...t, remaining: avail.remaining, soldOut: avail.soldOut });
      if (lowestPrice == null || t.price_pence < lowestPrice) {
        lowestPrice = t.price_pence;
      }
    }

    let adultAvail = null;
    try {
      adultAvail = await getAdultTicketAvailability(supabase, event);
    } catch {
      /* ignore */
    }

    const shaped = publicEventShape(event, childTypes, remaining, adultAvail);
    shaped.fromPricePence = lowestPrice;
    shaped.fromPriceGbp = lowestPrice != null ? Math.round(lowestPrice) / 100 : null;
    list.push(shaped);
  }

  return res.status(200).json({ events: list });
}
