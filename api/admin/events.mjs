import { assertAdmin } from "../_lib/authAdmin.mjs";
import { getSupabaseAdmin } from "../_lib/supabase.mjs";
import {
  applyCorsCredentials,
  getRequestOrigin,
  handleOptionsCredentials,
  isAllowedFrontendOrigin,
} from "../_lib/cors.mjs";
import {
  expireStaleHolds,
  getTicketTypeAvailability,
  slugifyTitle,
} from "../_lib/events.mjs";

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

function strOrNull(v) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s.length ? s : null;
}

/**
 * Admin Events API — separate from party bookings.
 * GET    list events (+ stats) or ?id= / ?slug=
 * POST   create | update | duplicate | publish | unpublish | cancel
 *        addTicketType | updateTicketType | addExpense | deleteExpense
 *        checkIn | refundOrder | exportAttendees
 */
export default async function handler(req, res) {
  const origin = getRequestOrigin(req);
  if (handleOptionsCredentials(req, res)) return;

  if (!isAllowedFrontendOrigin(origin)) {
    return res.status(403).json({ error: "Origin not allowed" });
  }
  applyCorsCredentials(res, origin);

  try {
    assertAdmin(req);
  } catch {
    return res.status(401).json({ error: "Unauthorized" });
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

  try {
    await expireStaleHolds(supabase);
  } catch (e) {
    console.warn("[admin/events] expire:", e?.message || e);
  }

  if (req.method === "GET") {
    return handleGet(req, res, supabase);
  }
  if (req.method === "POST") {
    const body = parseBody(req);
    if (!body || !body.action) {
      return res.status(400).json({ error: "Missing action" });
    }
    return handlePost(res, supabase, body);
  }

  return res.status(405).json({ error: "Method not allowed" });
}

async function handleGet(req, res, supabase) {
  const id =
    typeof req.query?.id === "string" ? req.query.id.trim() : "";
  const slug =
    typeof req.query?.slug === "string" ? req.query.slug.trim() : "";
  const exportId =
    typeof req.query?.exportAttendees === "string"
      ? req.query.exportAttendees.trim()
      : "";

  if (exportId) {
    return exportAttendeesCsv(res, supabase, exportId);
  }

  if (id || slug) {
    let q = supabase.from("events").select("*");
    q = id ? q.eq("id", id) : q.eq("slug", slug);
    const { data: event, error } = await q.maybeSingle();
    if (error) {
      console.error(error);
      return res.status(500).json({ error: "Could not load event" });
    }
    if (!event) return res.status(404).json({ error: "Not found" });

    const [{ data: ticketTypes }, { data: orders }, { data: tickets }, { data: expenses }] =
      await Promise.all([
        supabase
          .from("event_ticket_types")
          .select("*")
          .eq("event_id", event.id)
          .order("sort_order", { ascending: true }),
        supabase
          .from("event_orders")
          .select("*")
          .eq("event_id", event.id)
          .order("created_at", { ascending: false }),
        supabase
          .from("event_tickets")
          .select("*")
          .eq("event_id", event.id)
          .order("ticket_ref", { ascending: true }),
        supabase
          .from("event_expenses")
          .select("*")
          .eq("event_id", event.id)
          .order("created_at", { ascending: false }),
      ]);

    const typesWithAvail = await Promise.all(
      (ticketTypes ?? []).map(async (t) => {
        const avail = await getTicketTypeAvailability(supabase, t);
        return { ...t, ...avail };
      })
    );

    const finance = computeFinance(orders ?? [], expenses ?? []);

    return res.status(200).json({
      event,
      ticketTypes: typesWithAvail,
      orders: orders ?? [],
      tickets: tickets ?? [],
      expenses: expenses ?? [],
      finance,
    });
  }

  const [{ data: events, error }, { data: allTypes }, { data: allOrders }] =
    await Promise.all([
      supabase.from("events").select("*").order("event_date", { ascending: false }),
      supabase.from("event_ticket_types").select("id, event_id, capacity, kind"),
      supabase
        .from("event_orders")
        .select("event_id, ticket_type_id, quantity, adult_quantity, total_pence, refund_pence, status, hold_expires_at"),
    ]);

  if (error) {
    console.error(error);
    return res.status(500).json({ error: "Could not load events" });
  }

  const now = new Date();
  const summary = (events ?? []).map((event) => {
    const types = (allTypes ?? []).filter((t) => t.event_id === event.id);
    const eventOrders = (allOrders ?? []).filter((o) => o.event_id === event.id);

    let capacity = 0;
    let committed = 0;
    for (const t of types) {
      if ((t.kind || "child") === "adult") continue;
      capacity += Number(t.capacity) || 0;
      for (const o of eventOrders) {
        if (o.ticket_type_id !== t.id) continue;
        if (o.status === "paid") committed += Number(o.quantity) || 0;
        else if (
          o.status === "pending" &&
          (!o.hold_expires_at || new Date(o.hold_expires_at) > now)
        ) {
          committed += Number(o.quantity) || 0;
        }
      }
    }

    let revenue = 0;
    let refunds = 0;
    for (const o of eventOrders) {
      if (o.status === "paid") revenue += Number(o.total_pence) || 0;
      if (o.status === "paid" || o.status === "refunded") {
        refunds += Number(o.refund_pence) || 0;
      }
    }

    return {
      ...event,
      ticketsRemaining: Math.max(0, capacity - committed),
      ticketCapacity: capacity,
      paidRevenuePence: revenue,
      refundPence: refunds,
    };
  });

  return res.status(200).json({ events: summary });
}

function computeFinance(orders, expenses) {
  let ticketRevenue = 0;
  let refunds = 0;
  let fees = 0;
  let pending = 0;
  for (const o of orders) {
    if (o.status === "paid") {
      ticketRevenue += Number(o.total_pence) || 0;
      fees += Number(o.stripe_fee_pence) || 0;
    }
    if (o.status === "pending") pending += Number(o.total_pence) || 0;
    refunds += Number(o.refund_pence) || 0;
  }
  const expenseTotal = expenses.reduce(
    (s, e) => s + (Number(e.amount_pence) || 0),
    0
  );
  const profit = ticketRevenue - refunds - fees - expenseTotal;
  return {
    ticketRevenuePence: ticketRevenue,
    refundPence: refunds,
    feePence: fees,
    expensePence: expenseTotal,
    pendingPence: pending,
    profitPence: profit,
  };
}

async function exportAttendeesCsv(res, supabase, eventId) {
  const { data: tickets, error } = await supabase
    .from("event_tickets")
    .select(
      "ticket_ref, attendee_name, attendee_age, status, checked_in_at, order_id, event_orders(order_ref, buyer_name, email, phone, status)"
    )
    .eq("event_id", eventId)
    .in("status", ["valid", "used", "reserved"])
    .order("ticket_ref", { ascending: true });

  if (error) {
    console.error(error);
    return res.status(500).json({ error: "Export failed" });
  }

  const rows = [["ticket_ref", "attendee_name", "attendee_age", "ticket_status", "checked_in_at", "order_ref", "buyer_name", "email", "phone", "order_status"]];
  for (const t of tickets ?? []) {
    const o = t.event_orders || {};
    if (o.status && !["paid", "pending"].includes(o.status) && t.status === "reserved") {
      continue;
    }
    rows.push([
      t.ticket_ref,
      t.attendee_name ?? "",
      t.attendee_age ?? "",
      t.status,
      t.checked_in_at ?? "",
      o.order_ref ?? "",
      o.buyer_name ?? "",
      o.email ?? "",
      o.phone ?? "",
      o.status ?? "",
    ]);
  }

  const csv = rows
    .map((r) =>
      r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")
    )
    .join("\n");

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="attendees-${eventId.slice(0, 8)}.csv"`
  );
  return res.status(200).send(csv);
}

async function handlePost(res, supabase, body) {
  const { action } = body;

  switch (action) {
    case "create":
      return createEvent(res, supabase, body);
    case "update":
      return updateEvent(res, supabase, body);
    case "duplicate":
      return duplicateEvent(res, supabase, body);
    case "publish":
      return setStatus(res, supabase, body.id, "published", true);
    case "unpublish":
      return setStatus(res, supabase, body.id, "draft", false);
    case "cancelEvent":
      return setStatus(res, supabase, body.id, "cancelled", false);
    case "deleteEvent":
      return deleteEvent(res, supabase, body);
    case "upsertTicketType":
      return upsertTicketType(res, supabase, body);
    case "deleteTicketType":
      return deleteTicketType(res, supabase, body);
    case "addExpense":
      return addExpense(res, supabase, body);
    case "deleteExpense":
      return deleteExpense(res, supabase, body);
    case "checkIn":
      return checkInTicket(res, supabase, body);
    case "markOrderRefunded":
      return markOrderRefunded(res, supabase, body);
    default:
      return res.status(400).json({ error: `Unknown action: ${action}` });
  }
}

function eventFieldsFromBody(d) {
  const fields = {};
  const map = {
    title: "title",
    summary: "summary",
    description: "description",
    bannerImageUrl: "banner_image_url",
    locationCity: "location_city",
    venueName: "venue_name",
    venueAddress: "venue_address",
    eventDate: "event_date",
    startTime: "start_time",
    endTime: "end_time",
    durationMinutes: "duration_minutes",
    ageGuidance: "age_guidance",
    adultsRequired: "adults_required",
    adultAdmissionNotes: "adult_admission_notes",
    babiesComeFree: "babies_come_free",
    adultTicketsEnabled: "adult_tickets_enabled",
    adultPricePence: "adult_price_pence",
    adultCapacity: "adult_capacity",
    adultMaxPerOrder: "adult_max_per_order",
    activities: "activities",
    faqs: "faqs",
    terms: "terms",
    cancellationPolicy: "cancellation_policy",
    slug: "slug",
  };

  for (const [js, col] of Object.entries(map)) {
    if (d[js] === undefined) continue;
    if (
      js === "adultsRequired" ||
      js === "adultTicketsEnabled" ||
      js === "babiesComeFree"
    ) {
      fields[col] = Boolean(d[js]);
    } else if (js === "durationMinutes" || js === "adultMaxPerOrder") {
      const n = Number(d[js]);
      if (Number.isFinite(n) && n > 0) fields[col] = Math.round(n);
    } else if (js === "adultPricePence" || js === "adultCapacity") {
      if (d[js] === null || d[js] === "") {
        fields[col] = null;
      } else {
        const n = Number(d[js]);
        if (Number.isFinite(n) && n >= 0) fields[col] = Math.round(n);
      }
    } else if (js === "activities" || js === "faqs") {
      fields[col] = Array.isArray(d[js]) ? d[js] : [];
    } else if (
      ["venueName", "venueAddress", "startTime", "endTime", "ageGuidance", "bannerImageUrl", "summary", "description", "terms", "cancellationPolicy", "adultAdmissionNotes"].includes(
        js
      )
    ) {
      fields[col] = strOrNull(d[js]);
    } else {
      fields[col] = String(d[js] ?? "").trim();
    }
  }
  fields.updated_at = new Date().toISOString();
  return fields;
}

async function createEvent(res, supabase, body) {
  const title = String(body.title || "").trim();
  const locationCity = String(body.locationCity || "").trim();
  const eventDate = String(body.eventDate || "").trim();
  if (!title || !locationCity || !eventDate) {
    return res.status(400).json({ error: "title, locationCity and eventDate required" });
  }

  let slug = strOrNull(body.slug) || slugifyTitle(title);
  const { data: clash } = await supabase
    .from("events")
    .select("id")
    .eq("slug", slug)
    .maybeSingle();
  if (clash) slug = `${slug}-${Date.now().toString(36)}`;

  const fields = eventFieldsFromBody(body);
  fields.slug = slug;
  fields.title = title;
  fields.location_city = locationCity;
  fields.event_date = eventDate;
  fields.status = "draft";
  if (!fields.adults_required && body.adultsRequired === undefined) {
    fields.adults_required = true;
  }

  const { data, error } = await supabase
    .from("events")
    .insert(fields)
    .select("*")
    .single();

  if (error) {
    console.error(error);
    return res.status(500).json({ error: "Could not create event" });
  }

  if (body.ticketType && typeof body.ticketType === "object") {
    const tt = body.ticketType;
    await supabase.from("event_ticket_types").insert({
      event_id: data.id,
      name: String(tt.name || "Child ticket").trim(),
      description: strOrNull(tt.description),
      price_pence: Math.max(0, Math.round(Number(tt.pricePence) || 0)),
      capacity: Math.max(0, Math.round(Number(tt.capacity) || 0)),
      max_per_order: Math.max(1, Math.round(Number(tt.maxPerOrder) || 6)),
      sort_order: 0,
      active: true,
      kind: "child",
    });
  }

  if (data.adult_tickets_enabled) {
    await syncAdultTicketType(supabase, data);
  }

  return res.status(200).json({ event: data });
}

async function updateEvent(res, supabase, body) {
  const id = String(body.id || "").trim();
  if (!id) return res.status(400).json({ error: "Missing id" });

  const fields = eventFieldsFromBody(body);
  if (Object.keys(fields).length <= 1) {
    return res.status(400).json({ error: "Nothing to update" });
  }

  if (fields.slug) {
    const { data: clash } = await supabase
      .from("events")
      .select("id")
      .eq("slug", fields.slug)
      .neq("id", id)
      .maybeSingle();
    if (clash) {
      return res.status(400).json({ error: "Slug already in use" });
    }
  }

  const { data, error } = await supabase
    .from("events")
    .update(fields)
    .eq("id", id)
    .select("*")
    .maybeSingle();

  if (error) {
    console.error(error);
    return res.status(500).json({ error: "Could not update event" });
  }
  if (!data) return res.status(404).json({ error: "Not found" });

  // Keep adult ticket type row in sync when adult pricing is configured
  if (
    body.adultTicketsEnabled !== undefined ||
    body.adultPricePence !== undefined ||
    body.adultCapacity !== undefined
  ) {
    await syncAdultTicketType(supabase, data);
  }

  return res.status(200).json({ event: data });
}

async function syncAdultTicketType(supabase, event) {
  const enabled = Boolean(event.adult_tickets_enabled);
  const price = Number(event.adult_price_pence) || 0;
  const capacity = Number(event.adult_capacity) || 0;
  const maxPer = Number(event.adult_max_per_order) || 6;

  const { data: existing } = await supabase
    .from("event_ticket_types")
    .select("*")
    .eq("event_id", event.id)
    .eq("kind", "adult")
    .maybeSingle();

  const row = {
    event_id: event.id,
    name: "Adult ticket",
    description: "Admission for one accompanying adult.",
    price_pence: price,
    capacity: Math.max(0, capacity),
    max_per_order: maxPer,
    sort_order: 10,
    active: enabled && capacity > 0,
    kind: "adult",
  };

  if (existing) {
    await supabase.from("event_ticket_types").update(row).eq("id", existing.id);
  } else {
    await supabase.from("event_ticket_types").insert(row);
  }
}

async function deleteEvent(res, supabase, body) {
  const id = String(body.id || "").trim();
  if (!id) return res.status(400).json({ error: "Missing id" });

  const { data: paid } = await supabase
    .from("event_orders")
    .select("id")
    .eq("event_id", id)
    .in("status", ["paid", "refunded"])
    .limit(1);

  if (paid?.length) {
    return res.status(400).json({
      error:
        "Cannot delete an event with paid or refunded orders. Cancel it instead, or refund orders first.",
    });
  }

  // Remove non-paid orders + tickets, then ticket types/expenses/event
  const { data: orders } = await supabase
    .from("event_orders")
    .select("id")
    .eq("event_id", id);

  const orderIds = (orders ?? []).map((o) => o.id);
  if (orderIds.length) {
    await supabase.from("event_tickets").delete().in("order_id", orderIds);
    await supabase.from("event_orders").delete().eq("event_id", id);
  }
  await supabase.from("event_tickets").delete().eq("event_id", id);
  await supabase.from("event_expenses").delete().eq("event_id", id);
  await supabase.from("event_ticket_types").delete().eq("event_id", id);

  const { error } = await supabase.from("events").delete().eq("id", id);
  if (error) {
    console.error(error);
    return res.status(500).json({ error: "Could not delete event" });
  }
  return res.status(200).json({ ok: true, deletedId: id });
}

async function duplicateEvent(res, supabase, body) {
  const id = String(body.id || "").trim();
  if (!id) return res.status(400).json({ error: "Missing id" });

  const { data: src, error } = await supabase
    .from("events")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error || !src) return res.status(404).json({ error: "Not found" });

  const { id: _id, created_at: _c, updated_at: _u, published_at: _p, ...rest } = src;
  const slug = `${src.slug}-copy-${Date.now().toString(36)}`.slice(0, 80);
  const insert = {
    ...rest,
    slug,
    title: `${src.title} (copy)`,
    status: "draft",
    published_at: null,
  };

  const { data: copy, error: cErr } = await supabase
    .from("events")
    .insert(insert)
    .select("*")
    .single();
  if (cErr || !copy) {
    console.error(cErr);
    return res.status(500).json({ error: "Could not duplicate" });
  }

  const { data: types } = await supabase
    .from("event_ticket_types")
    .select("*")
    .eq("event_id", id);

  for (const t of types ?? []) {
    await supabase.from("event_ticket_types").insert({
      event_id: copy.id,
      name: t.name,
      description: t.description,
      price_pence: t.price_pence,
      capacity: t.capacity,
      max_per_order: t.max_per_order,
      sort_order: t.sort_order,
      active: t.active,
    });
  }

  return res.status(200).json({ event: copy });
}

async function setStatus(res, supabase, idRaw, status, publishing) {
  const id = String(idRaw || "").trim();
  if (!id) return res.status(400).json({ error: "Missing id" });

  if (publishing) {
    const { data: event } = await supabase
      .from("events")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (!event) return res.status(404).json({ error: "Not found" });
    if (!event.venue_name || !event.start_time) {
      return res.status(400).json({
        error:
          "Set venue name and start time before publishing. Do not publish until details are confirmed.",
      });
    }
  }

  const patch = {
    status,
    updated_at: new Date().toISOString(),
    ...(publishing ? { published_at: new Date().toISOString() } : {}),
    ...(!publishing && status === "draft" ? { published_at: null } : {}),
  };

  const { data, error } = await supabase
    .from("events")
    .update(patch)
    .eq("id", id)
    .select("*")
    .maybeSingle();

  if (error) {
    console.error(error);
    return res.status(500).json({ error: "Could not update status" });
  }
  if (!data) return res.status(404).json({ error: "Not found" });
  return res.status(200).json({ event: data });
}

async function upsertTicketType(res, supabase, body) {
  const eventId = String(body.eventId || "").trim();
  if (!eventId) return res.status(400).json({ error: "Missing eventId" });

  const row = {
    event_id: eventId,
    name: String(body.name || "Child ticket").trim(),
    description: strOrNull(body.description),
    price_pence: Math.max(0, Math.round(Number(body.pricePence) || 0)),
    capacity: Math.max(0, Math.round(Number(body.capacity) || 0)),
    max_per_order: Math.max(1, Math.round(Number(body.maxPerOrder) || 6)),
    sort_order: Math.round(Number(body.sortOrder) || 0),
    active: body.active !== false,
    kind: body.kind === "adult" ? "adult" : "child",
  };

  if (body.id) {
    const { data, error } = await supabase
      .from("event_ticket_types")
      .update(row)
      .eq("id", body.id)
      .select("*")
      .maybeSingle();
    if (error) {
      console.error(error);
      return res.status(500).json({ error: "Could not update ticket type" });
    }
    return res.status(200).json({ ticketType: data });
  }

  const { data, error } = await supabase
    .from("event_ticket_types")
    .insert(row)
    .select("*")
    .single();
  if (error) {
    console.error(error);
    return res.status(500).json({ error: "Could not create ticket type" });
  }
  return res.status(200).json({ ticketType: data });
}

async function deleteTicketType(res, supabase, body) {
  const id = String(body.id || "").trim();
  if (!id) return res.status(400).json({ error: "Missing id" });

  const { data: paid } = await supabase
    .from("event_orders")
    .select("id")
    .eq("ticket_type_id", id)
    .in("status", ["paid", "refunded"])
    .limit(1);

  if (paid?.length) {
    return res.status(400).json({
      error:
        "Cannot delete a ticket type that has paid orders. Deactivate it instead or leave it unused.",
    });
  }

  const { data: liveTickets } = await supabase
    .from("event_tickets")
    .select("id")
    .eq("ticket_type_id", id)
    .in("status", ["valid", "used"])
    .limit(1);

  if (liveTickets?.length) {
    return res.status(400).json({
      error: "Cannot delete a ticket type with issued tickets.",
    });
  }

  await supabase
    .from("event_tickets")
    .delete()
    .eq("ticket_type_id", id)
    .in("status", ["reserved", "cancelled"]);

  // Clear pending/expired orders that only reference this type
  await supabase
    .from("event_orders")
    .delete()
    .eq("ticket_type_id", id)
    .in("status", ["pending", "expired", "cancelled"]);

  const { error } = await supabase.from("event_ticket_types").delete().eq("id", id);
  if (error) {
    console.error(error);
    return res.status(500).json({ error: "Could not delete ticket type" });
  }
  return res.status(200).json({ ok: true, deletedId: id });
}

async function addExpense(res, supabase, body) {
  const eventId = String(body.eventId || "").trim();
  const label = String(body.label || "").trim();
  const amountPence = Math.max(0, Math.round(Number(body.amountPence) || 0));
  if (!eventId || !label) {
    return res.status(400).json({ error: "eventId and label required" });
  }
  const { data, error } = await supabase
    .from("event_expenses")
    .insert({
      event_id: eventId,
      label,
      amount_pence: amountPence,
      notes: strOrNull(body.notes),
    })
    .select("*")
    .single();
  if (error) {
    console.error(error);
    return res.status(500).json({ error: "Could not add expense" });
  }
  return res.status(200).json({ expense: data });
}

async function deleteExpense(res, supabase, body) {
  const id = String(body.id || "").trim();
  if (!id) return res.status(400).json({ error: "Missing id" });
  const { error } = await supabase.from("event_expenses").delete().eq("id", id);
  if (error) {
    console.error(error);
    return res.status(500).json({ error: "Could not delete expense" });
  }
  return res.status(200).json({ ok: true });
}

async function checkInTicket(res, supabase, body) {
  const ticketRef = String(body.ticketRef || "").trim();
  if (!ticketRef) return res.status(400).json({ error: "Missing ticketRef" });

  const { data: ticket, error } = await supabase
    .from("event_tickets")
    .select("*")
    .eq("ticket_ref", ticketRef)
    .maybeSingle();

  if (error || !ticket) {
    return res.status(404).json({ error: "Ticket not found" });
  }
  if (ticket.status === "used") {
    return res.status(409).json({
      error: "Already checked in",
      checkedInAt: ticket.checked_in_at,
    });
  }
  if (ticket.status !== "valid") {
    return res.status(400).json({
      error: `Ticket status is ${ticket.status} — only valid tickets can be checked in`,
    });
  }

  const { data: updated, error: upErr } = await supabase
    .from("event_tickets")
    .update({
      status: "used",
      checked_in_at: new Date().toISOString(),
      checked_in_by: String(body.checkedInBy || "admin").slice(0, 80),
    })
    .eq("id", ticket.id)
    .eq("status", "valid")
    .select("*")
    .maybeSingle();

  if (upErr) {
    console.error(upErr);
    return res.status(500).json({ error: "Check-in failed" });
  }
  if (!updated) {
    return res.status(409).json({ error: "Already checked in (race)" });
  }
  return res.status(200).json({ ticket: updated });
}

async function markOrderRefunded(res, supabase, body) {
  const orderId = String(body.orderId || "").trim();
  if (!orderId) return res.status(400).json({ error: "Missing orderId" });

  const { data: order } = await supabase
    .from("event_orders")
    .select("*")
    .eq("id", orderId)
    .maybeSingle();
  if (!order) return res.status(404).json({ error: "Order not found" });

  const refundPence =
    body.refundPence != null
      ? Math.max(0, Math.round(Number(body.refundPence)))
      : order.total_pence;

  const { data: updated, error } = await supabase
    .from("event_orders")
    .update({
      status: "refunded",
      refund_pence: refundPence,
      updated_at: new Date().toISOString(),
      notes: body.notes
        ? `${order.notes ? order.notes + "\n" : ""}Refund: ${String(body.notes).trim()}`
        : order.notes,
    })
    .eq("id", orderId)
    .select("*")
    .maybeSingle();

  if (error) {
    console.error(error);
    return res.status(500).json({ error: "Could not mark refunded" });
  }

  await supabase
    .from("event_tickets")
    .update({ status: "refunded" })
    .eq("order_id", orderId)
    .in("status", ["valid", "reserved", "used"]);

  return res.status(200).json({ order: updated });
}
