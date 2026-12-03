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

/**
 * @param {{ order: object, event: object, tickets: object[] }} opts
 */
export async function sendEventTicketConfirmationEmails({ order, event, tickets }) {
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

  const ticketList = (tickets ?? [])
    .map(
      (t) =>
        `<li><strong>${escapeHtml(t.ticket_ref)}</strong>` +
        (t.attendee_name ? ` — ${escapeHtml(t.attendee_name)}` : "") +
        (t.attendee_age ? ` (age ${escapeHtml(t.attendee_age)})` : "") +
        `</li>`
    )
    .join("");

  const when = `${ukDateLabel(event.event_date)}${
    event.start_time ? `, ${formatTimeLabel(event.start_time)}` : ""
  }`;
  const where = [event.venue_name, event.venue_address, event.location_city]
    .filter(Boolean)
    .join(", ");

  const customerHtml = `
    <div style="font-family:Georgia,serif;color:#2d1b24;line-height:1.5">
      <h1 style="color:#db2777">You're booked!</h1>
      <p>Hi ${escapeHtml(order.buyer_name)},</p>
      <p>Thank you for booking <strong>${escapeHtml(event.title)}</strong> with ${SITE_NAME}.</p>
      <p><strong>Order:</strong> ${escapeHtml(order.order_ref)}<br/>
      <strong>When:</strong> ${escapeHtml(when)}<br/>
      <strong>Where:</strong> ${escapeHtml(where || event.location_city)}<br/>
      <strong>Tickets:</strong> ${order.quantity} × ${pounds(order.unit_price_pence)} = ${pounds(order.total_pence)}</p>
      <h2>Your ticket references</h2>
      <ul>${ticketList}</ul>
      <p>Please bring this email (or your ticket references) on the day. ${
        event.adults_required
          ? "Accompanying adults are required to stay for the event."
          : ""
      }</p>
      <p>Questions? Email <a href="mailto:${SITE_EMAIL}">${SITE_EMAIL}</a></p>
    </div>
  `;

  const adminHtml = `
    <div style="font-family:sans-serif;line-height:1.45">
      <h2>New event ticket order</h2>
      <p><strong>${escapeHtml(event.title)}</strong> · ${escapeHtml(order.order_ref)}</p>
      <p>${escapeHtml(order.buyer_name)} · ${escapeHtml(order.email)} · ${escapeHtml(order.phone)}</p>
      <p>${order.quantity} tickets · ${pounds(order.total_pence)} paid</p>
      <ul>${ticketList}</ul>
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
      { idempotencyKey: `event-admin-${order.id}` }
    );
  } catch (e) {
    errors.push(String(e?.message || e));
  }

  try {
    toCustomer = await resend.emails.send(
      {
        from,
        to: order.email,
        subject: `Your tickets — ${event.title} (${order.order_ref})`,
        html: customerHtml,
      },
      { idempotencyKey: `event-customer-${order.id}` }
    );
  } catch (e) {
    errors.push(String(e?.message || e));
  }

  return { skipped: false, toAdmin, toCustomer, errors };
}

export async function markEventOrderConfirmationEmailsSent(supabase, orderId) {
  const { error } = await supabase
    .from("event_orders")
    .update({ confirmation_emails_sent_at: new Date().toISOString() })
    .eq("id", orderId)
    .is("confirmation_emails_sent_at", null);
  return !error;
}
