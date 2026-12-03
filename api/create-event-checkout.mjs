import Stripe from "stripe";
import crypto from "node:crypto";
import { applyCors, handleOptions, isAllowedFrontendOrigin } from "./_lib/cors.mjs";
import { getSupabaseAdmin } from "./_lib/supabase.mjs";
import {
  EVENT_HOLD_MINUTES,
  eventAvailabilityStatus,
  expireStaleHolds,
  getTicketTypeAvailability,
  makeOrderRef,
  makeTicketRef,
} from "./_lib/events.mjs";

const EMAIL_RE = /^\S+@\S+\.\S+$/;

function parseBody(req) {
  const b = req.body;
  if (b && typeof b === "object" && !Buffer.isBuffer(b)) return b;
  if (typeof b === "string" && b.length > 0) {
    try {
      return JSON.parse(b);
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * POST /api/create-event-checkout
 * Creates pending order + reserved tickets, then Stripe Checkout (full payment).
 * Prices and inventory are always taken from the database — never from the client.
 */
export default async function handler(req, res) {
  const requestOrigin = req.headers.origin || "";
  if (handleOptions(req, res)) return;

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!isAllowedFrontendOrigin(requestOrigin)) {
    return res.status(403).json({ error: "Origin not allowed" });
  }
  applyCors(res, requestOrigin);

  const body = parseBody(req);
  if (!body) {
    return res.status(400).json({ error: "Invalid JSON body" });
  }

  const {
    eventSlug,
    ticketTypeId,
    quantity: qtyRaw,
    buyerName,
    email,
    phone,
    attendees,
    returnOrigin,
    idempotencyKey: clientKey,
  } = body;

  const ro =
    typeof returnOrigin === "string" ? returnOrigin.trim().replace(/\/$/, "") : "";
  const o = requestOrigin.trim().replace(/\/$/, "");
  if (!ro || ro !== o) {
    return res.status(403).json({
      error: "returnOrigin must match the site address (refresh and try again).",
    });
  }

  const quantity = Number(qtyRaw);
  if (!Number.isInteger(quantity) || quantity < 1) {
    return res.status(400).json({ error: "Invalid quantity" });
  }

  const name = String(buyerName || "").trim();
  const mail = String(email || "").trim().toLowerCase();
  const tel = String(phone || "").trim();
  if (!name || name.length < 2) {
    return res.status(400).json({ error: "Please enter your name" });
  }
  if (!EMAIL_RE.test(mail)) {
    return res.status(400).json({ error: "Please enter a valid email" });
  }
  if (!tel || tel.length < 7) {
    return res.status(400).json({ error: "Please enter a valid phone number" });
  }

  const secret = process.env.STRIPE_SECRET_KEY;
  if (!secret) {
    return res.status(500).json({ error: "Stripe is not configured" });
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

  await expireStaleHolds(supabase);

  const slug = String(eventSlug || "").trim();
  if (!slug || !ticketTypeId) {
    return res.status(400).json({ error: "Missing event or ticket type" });
  }

  const { data: event, error: eErr } = await supabase
    .from("events")
    .select("*")
    .eq("slug", slug)
    .maybeSingle();

  if (eErr || !event) {
    return res.status(404).json({ error: "Event not found" });
  }

  if (event.status !== "published" || !event.start_time || !event.venue_name) {
    return res.status(400).json({
      error: "Tickets are not on sale for this event yet.",
    });
  }

  const { data: ticketType, error: tErr } = await supabase
    .from("event_ticket_types")
    .select("*")
    .eq("id", ticketTypeId)
    .eq("event_id", event.id)
    .eq("active", true)
    .maybeSingle();

  if (tErr || !ticketType) {
    return res.status(400).json({ error: "Invalid ticket type" });
  }

  if (quantity > ticketType.max_per_order) {
    return res.status(400).json({
      error: `Maximum ${ticketType.max_per_order} tickets per order`,
    });
  }

  const avail = await getTicketTypeAvailability(supabase, ticketType);
  const status = eventAvailabilityStatus(event, avail.remaining);
  if (status !== "tickets_available" || avail.remaining < quantity) {
    return res.status(409).json({
      error:
        avail.remaining <= 0
          ? "Sorry, this event is sold out."
          : `Only ${avail.remaining} ticket${avail.remaining === 1 ? "" : "s"} left.`,
    });
  }

  const attendeeList = Array.isArray(attendees) ? attendees : [];
  const normalizedAttendees = [];
  for (let i = 0; i < quantity; i++) {
    const a = attendeeList[i] || {};
    const childName = String(a.name || "").trim();
    const childAge = String(a.age || "").trim();
    if (!childName) {
      return res.status(400).json({
        error: `Please enter a name for child ticket ${i + 1}`,
      });
    }
    normalizedAttendees.push({
      name: childName.slice(0, 80),
      age: childAge.slice(0, 20) || null,
    });
  }

  const unitPrice = Number(ticketType.price_pence);
  const totalPence = unitPrice * quantity;
  const holdExpires = new Date(
    Date.now() + EVENT_HOLD_MINUTES * 60 * 1000
  ).toISOString();

  const idempotencyKey =
    typeof clientKey === "string" && clientKey.trim().length >= 8
      ? clientKey.trim().slice(0, 128)
      : crypto.randomUUID();

  // Idempotent replay: same key returns existing Stripe session if still pending
  const { data: existing } = await supabase
    .from("event_orders")
    .select("*")
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();

  if (existing) {
    if (existing.status === "paid") {
      return res.status(200).json({
        alreadyPaid: true,
        orderRef: existing.order_ref,
        url: `${ro}/event-success?order=${encodeURIComponent(existing.order_ref)}`,
      });
    }
    if (existing.status === "pending" && existing.stripe_session_id) {
      const stripe = new Stripe(secret);
      try {
        const session = await stripe.checkout.sessions.retrieve(
          existing.stripe_session_id
        );
        if (session.url && session.status !== "expired") {
          return res.status(200).json({ url: session.url, orderRef: existing.order_ref });
        }
      } catch {
        /* recreate below */
      }
    }
  }

  let orderRef = makeOrderRef();
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: clash } = await supabase
      .from("event_orders")
      .select("id")
      .eq("order_ref", orderRef)
      .maybeSingle();
    if (!clash) break;
    orderRef = makeOrderRef();
  }

  // Re-check inventory immediately before insert (best-effort atomicity)
  const avail2 = await getTicketTypeAvailability(supabase, ticketType);
  if (avail2.remaining < quantity) {
    return res.status(409).json({ error: "Sorry, those tickets just sold out." });
  }

  const orderRow = {
    order_ref: orderRef,
    event_id: event.id,
    ticket_type_id: ticketType.id,
    buyer_name: name.slice(0, 120),
    email: mail.slice(0, 200),
    phone: tel.slice(0, 40),
    quantity,
    unit_price_pence: unitPrice,
    total_pence: totalPence,
    status: "pending",
    hold_expires_at: holdExpires,
    idempotency_key: idempotencyKey,
  };

  const { data: order, error: oErr } = await supabase
    .from("event_orders")
    .insert(orderRow)
    .select("*")
    .single();

  if (oErr || !order) {
    if (oErr?.code === "23505" && existing) {
      return res.status(409).json({ error: "Duplicate request — please wait a moment." });
    }
    console.error(oErr);
    return res.status(500).json({ error: "Could not reserve tickets" });
  }

  const ticketRows = normalizedAttendees.map((a, i) => ({
    order_id: order.id,
    event_id: event.id,
    ticket_type_id: ticketType.id,
    ticket_ref: makeTicketRef(orderRef, i),
    attendee_name: a.name,
    attendee_age: a.age,
    status: "reserved",
  }));

  const { error: tickErr } = await supabase.from("event_tickets").insert(ticketRows);
  if (tickErr) {
    console.error(tickErr);
    await supabase.from("event_orders").update({ status: "cancelled" }).eq("id", order.id);
    return res.status(500).json({ error: "Could not create ticket holds" });
  }

  const stripe = new Stripe(secret);
  let session;
  try {
    session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        allow_promotion_codes: true,
        customer_email: mail,
        line_items: [
          {
            price_data: {
              currency: "gbp",
              unit_amount: unitPrice,
              product_data: {
                name: `${event.title} — ${ticketType.name}`,
                description: `${ukDateSafe(event.event_date)} · ${event.location_city}`,
              },
            },
            quantity,
          },
        ],
        success_url: `${ro}/event-success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${ro}/events/${encodeURIComponent(event.slug)}?canceled=1`,
        client_reference_id: order.id,
        metadata: {
          checkout_type: "event_ticket",
          event_order_id: order.id,
          event_id: event.id,
          event_slug: event.slug,
          order_ref: orderRef,
          quantity: String(quantity),
        },
      },
      { idempotencyKey: `evt-checkout-${idempotencyKey}` }
    );
  } catch (e) {
    console.error(e);
    await supabase.from("event_orders").update({ status: "cancelled" }).eq("id", order.id);
    await supabase
      .from("event_tickets")
      .update({ status: "cancelled" })
      .eq("order_id", order.id);
    return res.status(500).json({
      error:
        e && typeof e.message === "string"
          ? e.message
          : "Could not start checkout session",
    });
  }

  if (!session.url) {
    await supabase.from("event_orders").update({ status: "cancelled" }).eq("id", order.id);
    return res.status(500).json({ error: "No checkout URL returned" });
  }

  const { error: upErr } = await supabase
    .from("event_orders")
    .update({ stripe_session_id: session.id })
    .eq("id", order.id);

  if (upErr) {
    console.error(upErr);
    return res.status(500).json({
      error: "Order reserved but checkout link failed to save. Contact support.",
    });
  }

  return res.status(200).json({ url: session.url, orderRef });
}

function ukDateSafe(iso) {
  if (!iso) return "Date TBC";
  try {
    return new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}
