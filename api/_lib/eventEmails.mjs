import { Resend } from "resend";
import { formatTimeLabel, ukDateLabel } from "./events.mjs";

const SITE_NAME = "PrincessDream";
const SITE_EMAIL = "princessdreamuk@gmail.com";

function pounds(pence) {
  return `£${(Number(pence) / 100).toFixed(2)}`;
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function primaryContactEmail() {
  return (
    process.env.ADMIN_BOOKING_EMAIL?.trim() ||
    process.env.ADMIN_EVENT_EMAIL?.trim() ||
    process.env.NOTIFY_EMAIL_TO?.trim() ||
    SITE_EMAIL
  );
}

function purchasedSummary(order) {
  const childQty = Number(order.quantity) || 0;
  const adultQty = Number(order.adult_quantity) || 0;
  const parts = [];
  if (childQty > 0) {
    parts.push(`${childQty} child ticket${childQty === 1 ? "" : "s"}`);
  }
  if (adultQty > 0) {
    parts.push(`${adultQty} adult ticket${adultQty === 1 ? "" : "s"}`);
  }
  return parts.join(" and ") || "tickets";
}

function ticketBreakdownHtml(order) {
  const childQty = Number(order.quantity) || 0;
  const childUnit = Number(order.unit_price_pence) || 0;
  const adultQty = Number(order.adult_quantity) || 0;
  const adultUnit = Number(order.adult_unit_price_pence) || 0;
  const lines = [];
  if (childQty > 0) {
    lines.push(
      `${childQty} × Child ticket @ ${pounds(childUnit)} = ${pounds(childQty * childUnit)}`
    );
  }
  if (adultQty > 0) {
    lines.push(
      `${adultQty} × Adult ticket @ ${pounds(adultUnit)} = ${pounds(adultQty * adultUnit)}`
    );
  }
  lines.push(`<strong>Total paid: ${pounds(order.total_pence)}</strong>`);
  return lines.map((l) => `<li>${l}</li>`).join("");
}

/**
 * @param {{ order: object, event: object, tickets: object[], forceResend?: boolean, customerEmail?: string|null }} opts
 */
export async function sendEventTicketConfirmationEmails({
  order,
  event,
  tickets,
  forceResend = false,
  customerEmail = null,
}) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey) {
    return { skipped: true, reason: "RESEND_API_KEY missing" };
  }
  if (!from) {
    return { skipped: true, reason: "RESEND_FROM_EMAIL missing" };
  }

  const adminInbox = primaryContactEmail();
  const resend = new Resend(apiKey);
  const idSuffix = forceResend ? `-${Date.now()}` : "";
  const customerTo = String(customerEmail || order.email || "")
    .trim()
    .toLowerCase();
  if (!customerTo || !/^\S+@\S+\.\S+$/.test(customerTo)) {
    return { skipped: true, reason: "Invalid customer email" };
  }

  const childTickets = (tickets ?? []).filter(
    (t) => (t.attendee_kind || "child") !== "adult"
  );
  const adultTickets = (tickets ?? []).filter(
    (t) => (t.attendee_kind || "child") === "adult"
  );

  const childList = childTickets
    .map(
      (t) =>
        `<li><strong>${escapeHtml(t.ticket_ref)}</strong>` +
        (t.attendee_name ? ` — ${escapeHtml(t.attendee_name)}` : "") +
        (t.attendee_age ? ` (age ${escapeHtml(t.attendee_age)})` : "") +
        `</li>`
    )
    .join("");

  const adultList = adultTickets
    .map(
      (t) =>
        `<li><strong>${escapeHtml(t.ticket_ref)}</strong>` +
        (t.attendee_name ? ` — ${escapeHtml(t.attendee_name)}` : "") +
        `</li>`
    )
    .join("");

  const when = `${ukDateLabel(event.event_date)}${
    event.start_time ? `, ${formatTimeLabel(event.start_time)}` : ""
  }${event.end_time ? ` – ${formatTimeLabel(event.end_time)}` : ""}`;
  const where = [event.venue_name, event.venue_address, event.location_city]
    .filter(Boolean)
    .join(", ");

  const babiesNote = event.babies_come_free
    ? "<p>Babies come free up to 1 year old.</p>"
    : "";
  const adultsNote = event.adults_required
    ? "<p>Accompanying adults are required to stay for the event.</p>"
    : "";

  const summary = purchasedSummary(order);

  const customerHtml = `
    <div style="font-family:Georgia,serif;color:#2d1b24;line-height:1.5">
      <h1 style="color:#db2777">You're booked!</h1>
      <p>Hi ${escapeHtml(order.buyer_name)},</p>
      <p>Thank you for booking <strong>${escapeHtml(event.title)}</strong> with ${SITE_NAME}.</p>
      <p><strong>You purchased:</strong> ${escapeHtml(summary)}</p>
      <p>
        <strong>Order:</strong> ${escapeHtml(order.order_ref)}<br/>
        <strong>When:</strong> ${escapeHtml(when)}<br/>
        <strong>Where:</strong> ${escapeHtml(where || event.location_city)}
      </p>
      <h2>Order summary</h2>
      <ul>${ticketBreakdownHtml(order)}</ul>
      ${
        childList
          ? `<h2>Child tickets</h2><ul>${childList}</ul>`
          : ""
      }
      ${
        adultList
          ? `<h2>Adult tickets</h2><ul>${adultList}</ul>`
          : ""
      }
      <p>Please bring this email (or your ticket references) on the day.</p>
      ${adultsNote}
      ${babiesNote}
      <p><strong>Tickets are not refundable.</strong></p>
      <p>Questions? Email <a href="mailto:${SITE_EMAIL}">${SITE_EMAIL}</a></p>
    </div>
  `;

  const adminHtml = `
    <div style="font-family:sans-serif;line-height:1.45">
      <h2>New event ticket order</h2>
      <p><strong>${escapeHtml(event.title)}</strong> · ${escapeHtml(order.order_ref)}</p>
      <p>${escapeHtml(order.buyer_name)} · ${escapeHtml(order.email)} · ${escapeHtml(order.phone)}</p>
      <p><strong>Purchased:</strong> ${escapeHtml(summary)}</p>
      <ul>${ticketBreakdownHtml(order)}</ul>
      ${childList ? `<h3>Children</h3><ul>${childList}</ul>` : ""}
      ${adultList ? `<h3>Adults</h3><ul>${adultList}</ul>` : ""}
      <p>Promo consent: ${order.promo_consent ? "Yes" : "No"}</p>
    </div>
  `;

  const errors = [];
  let toAdmin = null;
  let toCustomer = null;

  try {
    toAdmin = await resend.emails.send(
      {
        from,
        to: adminInbox,
        subject: `Event order ${order.order_ref} — ${event.title}`,
        html: adminHtml,
      },
      { idempotencyKey: `event-admin-${order.id}${idSuffix}` }
    );
  } catch (e) {
    errors.push(String(e?.message || e));
  }

  try {
    toCustomer = await resend.emails.send(
      {
        from,
        to: customerTo,
        subject: `Your tickets (${summary}) — ${event.title}`,
        html: customerHtml,
      },
      { idempotencyKey: `event-customer-${order.id}${idSuffix}` }
    );
  } catch (e) {
    errors.push(String(e?.message || e));
  }

  return { skipped: false, toAdmin, toCustomer, errors, emailedTo: customerTo };
}

export async function markEventOrderConfirmationEmailsSent(supabase, orderId) {
  const { error } = await supabase
    .from("event_orders")
    .update({ confirmation_emails_sent_at: new Date().toISOString() })
    .eq("id", orderId)
    .is("confirmation_emails_sent_at", null);
  return !error;
}
