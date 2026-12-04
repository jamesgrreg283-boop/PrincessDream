import { applyCors, handleOptions, isAllowedFrontendOrigin } from "./cors.mjs";
import { getSupabaseAdmin } from "./supabase.mjs";

/**
 * GET /api/event-order-status?session_id=cs_...
 * Public poll after Stripe Checkout (mirrors booking-status).
 */
export default async function handler(req, res) {
  const requestOrigin = req.headers.origin || "";
  if (handleOptions(req, res)) return;

  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (requestOrigin && !isAllowedFrontendOrigin(requestOrigin)) {
    return res.status(403).json({ error: "Origin not allowed" });
  }
  applyCors(res, requestOrigin || "*");

  const sessionId =
    typeof req.query?.session_id === "string"
      ? req.query.session_id.trim()
      : "";

  if (!sessionId || !sessionId.startsWith("cs_")) {
    return res.status(400).json({ error: "Missing session_id" });
  }

  let supabase;
  try {
    supabase = getSupabaseAdmin();
  } catch (e) {
    if (e?.code === "NO_SUPABASE") {
      return res.status(500).json({ error: "Database is not configured" });
    }
    throw e;
  }

  const { data: order, error } = await supabase
    .from("event_orders")
    .select(
      "id, order_ref, status, quantity, adult_quantity, total_pence, unit_price_pence, adult_unit_price_pence, event_id, buyer_name, email"
    )
    .eq("stripe_session_id", sessionId)
    .maybeSingle();

  if (error) {
    console.error(error);
    return res.status(500).json({ error: "Could not load order" });
  }
  if (!order) {
    return res.status(404).json({ error: "Order not found" });
  }

  const { data: event } = await supabase
    .from("events")
    .select("title, slug, event_date, location_city")
    .eq("id", order.event_id)
    .maybeSingle();

  const { data: tickets } = await supabase
    .from("event_tickets")
    .select("ticket_ref, attendee_name, attendee_age, attendee_kind, status")
    .eq("order_id", order.id)
    .order("ticket_ref", { ascending: true });

  const childQty = Number(order.quantity) || 0;
  const adultQty = Number(order.adult_quantity) || 0;

  return res.status(200).json({
    status: order.status,
    orderId: order.id,
    orderRef: order.order_ref,
    quantity: childQty,
    adultQuantity: adultQty,
    totalPence: order.total_pence,
    totalGbp: Math.round(order.total_pence) / 100,
    buyerName: order.buyer_name,
    email: order.email,
    eventTitle: event?.title ?? null,
    eventSlug: event?.slug ?? null,
    eventDate: event?.event_date ?? null,
    locationCity: event?.location_city ?? null,
    tickets: (tickets ?? []).map((t) => ({
      ticketRef: t.ticket_ref,
      attendeeName: t.attendee_name,
      attendeeAge: t.attendee_age,
      attendeeKind: t.attendee_kind || "child",
      status: t.status,
    })),
  });
}
