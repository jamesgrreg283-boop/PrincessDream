/**
 * Event ticketing helpers (server). Separate from private party bookings.
 */

export const EVENT_HOLD_MINUTES = 20;

export function slugifyTitle(title) {
  return String(title || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80) || `event-${Date.now()}`;
}

export function makeOrderRef() {
  const n = Math.floor(Math.random() * 1e8)
    .toString()
    .padStart(8, "0");
  return `PD-EVT-${n}`;
}

export function makeTicketRef(orderRef, index) {
  return `${orderRef}-T${String(index + 1).padStart(2, "0")}`;
}

export function ukDateLabel(iso) {
  if (!iso) return "Date TBC";
  try {
    return new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

export function formatTimeLabel(t) {
  if (!t) return "Time TBC";
  const [h, m] = String(t).split(":").map(Number);
  if (!Number.isFinite(h)) return t;
  const period = h >= 12 ? "pm" : "am";
  const h12 = ((h + 11) % 12) + 1;
  return `${h12}:${String(m || 0).padStart(2, "0")} ${period}`;
}

/** Count tickets that consume inventory for a ticket type. */
export async function countCommittedTickets(supabase, ticketTypeId, now = new Date()) {
  const { data: orders, error } = await supabase
    .from("event_orders")
    .select("id, status, hold_expires_at, quantity")
    .eq("ticket_type_id", ticketTypeId)
    .in("status", ["pending", "paid"]);

  if (error) throw error;

  let n = 0;
  for (const o of orders ?? []) {
    if (o.status === "paid") {
      n += Number(o.quantity) || 0;
      continue;
    }
    if (o.status === "pending") {
      if (!o.hold_expires_at || new Date(o.hold_expires_at) > now) {
        n += Number(o.quantity) || 0;
      }
    }
  }
  return n;
}

export async function getTicketTypeAvailability(supabase, ticketType, now = new Date()) {
  const committed = await countCommittedTickets(supabase, ticketType.id, now);
  const capacity = Number(ticketType.capacity) || 0;
  const remaining = Math.max(0, capacity - committed);
  return { committed, capacity, remaining, soldOut: remaining <= 0 };
}

/** Adult ticket inventory from event_orders.adult_quantity (pending holds + paid). */
export async function getAdultTicketAvailability(supabase, event, now = new Date()) {
  const capacity = Number(event.adult_capacity) || 0;
  if (!event.adult_tickets_enabled || capacity <= 0) {
    return { committed: 0, capacity: 0, remaining: 0, soldOut: true };
  }

  const { data: orders, error } = await supabase
    .from("event_orders")
    .select("status, hold_expires_at, adult_quantity")
    .eq("event_id", event.id)
    .in("status", ["pending", "paid"]);

  if (error) throw error;

  let committed = 0;
  for (const o of orders ?? []) {
    const q = Number(o.adult_quantity) || 0;
    if (o.status === "paid") {
      committed += q;
      continue;
    }
    if (o.status === "pending") {
      if (!o.hold_expires_at || new Date(o.hold_expires_at) > now) {
        committed += q;
      }
    }
  }

  const remaining = Math.max(0, capacity - committed);
  return { committed, capacity, remaining, soldOut: remaining <= 0 };
}

/**
 * Public availability label for an event card.
 * @returns {"sold_out"|"tickets_available"|"coming_soon"|"draft"|"cancelled"|"past"}
 */
export function eventAvailabilityStatus(event, remainingTickets) {
  if (event.status === "cancelled") return "cancelled";
  if (event.status === "draft") return "draft";
  if (event.status === "completed") return "past";

  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  if (event.event_date < today) return "past";

  if (event.status !== "published") return "coming_soon";

  // Incomplete schedule details → coming soon even if published later by mistake
  if (!event.start_time || !event.venue_name) return "coming_soon";

  if (remainingTickets != null && remainingTickets <= 0) return "sold_out";
  return "tickets_available";
}

export function availabilityLabel(status) {
  switch (status) {
    case "sold_out":
      return "Sold Out";
    case "tickets_available":
      return "Tickets Available";
    case "coming_soon":
      return "Coming Soon";
    case "cancelled":
      return "Cancelled";
    case "past":
      return "Past Event";
    case "draft":
      return "Draft";
    default:
      return status;
  }
}

export async function expireStaleHolds(supabase, now = new Date()) {
  const iso = now.toISOString();
  const { data: stale } = await supabase
    .from("event_orders")
    .select("id")
    .eq("status", "pending")
    .lt("hold_expires_at", iso)
    .limit(200);

  for (const row of stale ?? []) {
    await supabase.from("event_orders").update({ status: "expired" }).eq("id", row.id);
    await supabase
      .from("event_tickets")
      .update({ status: "cancelled" })
      .eq("order_id", row.id)
      .eq("status", "reserved");
  }
}

export function publicEventShape(event, ticketTypes, remaining, adultAvail = null) {
  const status = eventAvailabilityStatus(event, remaining);
  const adultEnabled = Boolean(event.adult_tickets_enabled);
  const adultPrice = Number(event.adult_price_pence) || 0;
  return {
    id: event.id,
    slug: event.slug,
    title: event.title,
    summary: event.summary,
    description: event.description,
    bannerImageUrl: event.banner_image_url,
    locationCity: event.location_city,
    venueName: event.venue_name,
    venueAddress: event.venue_address,
    eventDate: event.event_date,
    eventDateLabel: ukDateLabel(event.event_date),
    startTime: event.start_time,
    endTime: event.end_time,
    startTimeLabel: formatTimeLabel(event.start_time),
    endTimeLabel: formatTimeLabel(event.end_time),
    durationMinutes: event.duration_minutes,
    ageGuidance: event.age_guidance,
    adultsRequired: event.adults_required,
    adultAdmissionNotes: event.adult_admission_notes,
    babiesComeFree: Boolean(event.babies_come_free),
    adultTicketsEnabled: adultEnabled,
    adultPricePence: adultEnabled ? adultPrice : null,
    adultPriceGbp: adultEnabled ? Math.round(adultPrice) / 100 : null,
    // Per-order max is public; remaining capacity stays server-side only.
    adultMaxPerOrder: Number(event.adult_max_per_order) || 6,
    adultSoldOut: adultEnabled ? Boolean(adultAvail?.soldOut) : true,
    activities: Array.isArray(event.activities) ? event.activities : [],
    faqs: Array.isArray(event.faqs) ? event.faqs : [],
    terms: event.terms,
    cancellationPolicy: event.cancellation_policy,
    status: event.status,
    availability: status,
    availabilityLabel: availabilityLabel(status),
    ticketsRemaining: remaining,
    ticketTypes: (ticketTypes ?? [])
      .filter((t) => (t.kind || "child") !== "adult")
      .map((t) => ({
        id: t.id,
        name: t.name,
        description: t.description,
        pricePence: t.price_pence,
        priceGbp: Math.round(t.price_pence) / 100,
        capacity: t.capacity,
        maxPerOrder: t.max_per_order,
        kind: t.kind || "child",
        active: t.active,
        remaining: t.remaining,
        soldOut: t.soldOut,
      })),
  };
}
