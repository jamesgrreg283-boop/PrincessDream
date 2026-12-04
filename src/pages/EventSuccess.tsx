import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import SEO from "../components/SEO";
import PageHeader from "../components/PageHeader";
import {
  fireGoogleAdsEventTicketConversion,
  isGoogleAdsEventConversionConfigured,
} from "../lib/googleAds";

type Ticket = {
  ticketRef: string;
  attendeeName: string | null;
  attendeeAge: string | null;
  attendeeKind?: string;
  status: string;
};

type OrderPayload = {
  status?: string;
  orderRef?: string;
  quantity?: number;
  adultQuantity?: number;
  totalGbp?: number;
  eventTitle?: string | null;
  eventSlug?: string | null;
  tickets?: Ticket[];
};

export default function EventSuccess() {
  const [params] = useSearchParams();
  const sessionId = params.get("session_id");
  const [payload, setPayload] = useState<OrderPayload | null>(null);
  const [slow, setSlow] = useState(false);
  const conversionFired = useRef(false);

  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    let attempts = 0;

    const poll = async () => {
      if (cancelled || attempts >= 30) {
        if (!cancelled && attempts >= 30) setSlow(true);
        return;
      }
      attempts += 1;
      try {
        const r = await fetch(
          `${window.location.origin}/api/event-order-status?session_id=${encodeURIComponent(sessionId)}`
        );
        if (!r.ok) {
          setTimeout(poll, 2000);
          return;
        }
        const j = (await r.json()) as OrderPayload;
        if (cancelled) return;
        setPayload(j);
        if (j.status === "paid") {
          if (
            !conversionFired.current &&
            sessionId &&
            typeof j.totalGbp === "number" &&
            isGoogleAdsEventConversionConfigured()
          ) {
            conversionFired.current = true;
            fireGoogleAdsEventTicketConversion({
              value: j.totalGbp,
              transactionId: sessionId,
            });
          }
          return;
        }
        setTimeout(poll, 2000);
      } catch {
        setTimeout(poll, 2000);
      }
    };

    void poll();
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  const paid = payload?.status === "paid";

  return (
    <>
      <SEO
        title="Ticket confirmation"
        description="Your PrincessDream event tickets."
        path="/event-success"
        noindex
      />
      <PageHeader
        eyebrow="Tickets"
        title={paid ? "You’re booked!" : "Confirming your tickets…"}
        subtitle={
          paid
            ? "A confirmation email with your ticket references is on its way."
            : "We’re confirming your payment — this usually takes a few seconds."
        }
      />

      <section className="section-pad bg-white">
        <div className="container-px max-w-xl mx-auto space-y-6">
          {!sessionId && (
            <p className="text-inkSoft text-sm">
              Missing checkout session. If you paid, check your email for ticket confirmation.
            </p>
          )}

          {sessionId && !paid && (
            <p className="text-inkSoft text-sm">
              {slow
                ? "Still waiting for confirmation. You’ll receive an email when it’s ready — you can also refresh this page."
                : "Waiting for payment confirmation…"}
            </p>
          )}

          {paid && payload && (
            <div className="rounded-3xl border border-pinkSoft/70 bg-pinkSoft/20 p-6 space-y-4">
              {payload.eventTitle && (
                <h2 className="heading-display text-2xl text-ink">{payload.eventTitle}</h2>
              )}
              <p className="text-sm text-ink/80">
                Order <strong>{payload.orderRef}</strong>
                {typeof payload.totalGbp === "number"
                  ? ` · £${payload.totalGbp.toFixed(2)}`
                  : ""}
              </p>
              <p className="text-sm text-ink/80">
                {[
                  payload.quantity
                    ? `${payload.quantity} child ticket${
                        payload.quantity === 1 ? "" : "s"
                      }`
                    : null,
                  payload.adultQuantity
                    ? `${payload.adultQuantity} adult ticket${
                        payload.adultQuantity === 1 ? "" : "s"
                      }`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ") || "Tickets confirmed"}
              </p>
              {payload.tickets && payload.tickets.length > 0 && (
                <ul className="text-sm space-y-2">
                  {payload.tickets.map((t) => (
                    <li key={t.ticketRef} className="flex justify-between gap-3">
                      <span>
                        <span className="text-[11px] uppercase tracking-wide text-inkSoft mr-1.5">
                          {(t.attendeeKind || "child") === "adult"
                            ? "Adult"
                            : "Child"}
                        </span>
                        {t.attendeeName || "Guest"}
                        {t.attendeeAge ? ` (age ${t.attendeeAge})` : ""}
                      </span>
                      <code className="text-xs bg-white/80 px-2 py-0.5 rounded">
                        {t.ticketRef}
                      </code>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-3">
            <Link to="/events" className="btn-secondary">
              Back to Events
            </Link>
            <Link to="/" className="btn-primary">
              Home
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
