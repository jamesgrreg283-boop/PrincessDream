import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import SEO from "../components/SEO";
import Sparkles from "../components/Sparkles";
import { SITE, absoluteSiteUrl } from "../data/site";

type TicketType = {
  id: string;
  name: string;
  description: string | null;
  pricePence: number;
  priceGbp: number;
  maxPerOrder: number | null;
  remaining: number;
  soldOut: boolean;
};

type Faq = { q?: string; question?: string; a?: string; answer?: string };

type EventDetail = {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  description: string | null;
  bannerImageUrl: string | null;
  locationCity: string;
  venueName: string | null;
  venueAddress: string | null;
  eventDate: string;
  eventDateLabel: string;
  startTime: string | null;
  endTime: string | null;
  startTimeLabel: string;
  endTimeLabel: string;
  durationMinutes: number;
  ageGuidance: string | null;
  adultsRequired: boolean;
  adultAdmissionNotes: string | null;
  babiesComeFree: boolean;
  adultTicketsEnabled: boolean;
  adultPricePence: number | null;
  adultPriceGbp: number | null;
  adultMaxPerOrder: number | null;
  adultSoldOut: boolean;
  activities: string[];
  faqs: Faq[];
  terms: string | null;
  cancellationPolicy: string | null;
  availability: string;
  availabilityLabel: string;
  ticketsRemaining: number;
  ticketTypes: TicketType[];
};

type Attendee = { name: string; age: string };
type AdultAttendee = { name: string };

function pounds(pence: number) {
  return `£${(pence / 100).toFixed(2)}`;
}

export default function EventDetail() {
  const { slug } = useParams<{ slug: string }>();
  const [search] = useSearchParams();
  const canceled = search.get("canceled") === "1";

  const [event, setEvent] = useState<EventDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);

  const [ticketTypeId, setTicketTypeId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [adultQuantity, setAdultQuantity] = useState(0);
  const [adultAttendees, setAdultAttendees] = useState<AdultAttendee[]>([]);
  const [promoConsent, setPromoConsent] = useState(false);
  const [buyerName, setBuyerName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [attendees, setAttendees] = useState<Attendee[]>([{ name: "", age: "" }]);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch(
          `${window.location.origin}/api/events?slug=${encodeURIComponent(slug)}`
        );
        if (r.status === 404) {
          if (!cancelled) setNotFound(true);
          return;
        }
        if (!r.ok) throw new Error("load failed");
        const j = (await r.json()) as { event?: EventDetail };
        if (cancelled || !j.event) return;
        setEvent(j.event);
        const first = j.event.ticketTypes.find((t) => !t.soldOut) || j.event.ticketTypes[0];
        if (first) {
          setTicketTypeId(first.id);
          setQuantity(1);
          setAttendees([{ name: "", age: "" }]);
        }
        // Adult tickets on sale → start at 1 (required at checkout)
        if (j.event.adultTicketsEnabled && !j.event.adultSoldOut) {
          setAdultQuantity(1);
          setAdultAttendees([{ name: "" }]);
        } else {
          setAdultQuantity(0);
          setAdultAttendees([]);
        }
      } catch {
        if (!cancelled) setLoadError("Could not load this event.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const selectedType = useMemo(
    () => event?.ticketTypes.find((t) => t.id === ticketTypeId) ?? null,
    [event, ticketTypeId]
  );

  const maxQty = selectedType
    ? Math.min(
        selectedType.maxPerOrder ?? Number.POSITIVE_INFINITY,
        Math.max(0, selectedType.remaining)
      )
    : 1;

  // Cap UI by max-per-order only; remaining adult capacity is enforced on the server.
  // Soft UI cap when "no max" so the stepper stays usable.
  const maxAdultQty = event?.adultTicketsEnabled
    ? event.adultSoldOut
      ? 0
      : event.adultMaxPerOrder ?? 30
    : 0;

  const adultPence =
    event?.adultTicketsEnabled && event.adultPricePence != null
      ? event.adultPricePence * adultQuantity
      : 0;

  const totalPence = (selectedType ? selectedType.pricePence * quantity : 0) + adultPence;

  const setQty = (n: number) => {
    const q = Math.max(1, Math.min(maxQty || 1, n));
    setQuantity(q);
    setAttendees((prev) => {
      const next = [...prev];
      while (next.length < q) next.push({ name: "", age: "" });
      return next.slice(0, q);
    });
  };

  const setAdultQty = (n: number) => {
    // When adult tickets are sold, at least 1 adult is required
    const minAdult = event?.adultTicketsEnabled && !event.adultSoldOut ? 1 : 0;
    const q = Math.max(minAdult, Math.min(maxAdultQty || 0, n));
    setAdultQuantity(q);
    setAdultAttendees((prev) => {
      const next = [...prev];
      while (next.length < q) next.push({ name: "" });
      return next.slice(0, q);
    });
  };

  const adultsOnSale = Boolean(event?.adultTicketsEnabled);
  const adultsUnavailable = adultsOnSale && Boolean(event?.adultSoldOut);
  const hasRequiredAdult =
    !adultsOnSale || adultsUnavailable ? !adultsUnavailable : adultQuantity >= 1;

  const canCheckout =
    event?.availability === "tickets_available" &&
    selectedType &&
    !selectedType.soldOut &&
    maxQty > 0 &&
    hasRequiredAdult;

  const onCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!event || !selectedType || !canCheckout) return;
    if (adultsOnSale && adultQuantity < 1) {
      setCheckoutError("Please select at least 1 adult ticket.");
      return;
    }
    setCheckoutError(null);
    setSubmitting(true);
    try {
      const idempotencyKey =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `evt-${Date.now()}`;
      const r = await fetch(`${window.location.origin}/api/create-event-checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventSlug: event.slug,
          ticketTypeId: selectedType.id,
          quantity,
          adultQuantity: event.adultTicketsEnabled ? adultQuantity : 0,
          adultAttendees: event.adultTicketsEnabled
            ? adultAttendees.slice(0, adultQuantity)
            : [],
          promoConsent,
          buyerName,
          email,
          phone,
          attendees: attendees.slice(0, quantity),
          returnOrigin: window.location.origin,
          idempotencyKey,
        }),
      });
      const j = (await r.json()) as { url?: string; error?: string };
      if (!r.ok || !j.url) {
        setCheckoutError(j.error || "Checkout failed. Please try again.");
        return;
      }
      window.location.href = j.url;
    } catch {
      setCheckoutError("Network error — please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (notFound) {
    return (
      <section className="section-pad bg-white text-center">
        <SEO title="Event not found" path={`/events/${slug || ""}`} noindex />
        <h1 className="heading-display text-3xl">Event not found</h1>
        <p className="mt-3 text-inkSoft">This event isn’t available or isn’t on sale yet.</p>
        <Link to="/events" className="btn-primary mt-8 inline-flex">
          Back to Events
        </Link>
      </section>
    );
  }

  if (loadError) {
    return (
      <section className="section-pad bg-white text-center">
        <p className="text-pinkDeep">{loadError}</p>
        <Link to="/events" className="btn-secondary mt-6 inline-flex">
          Back to Events
        </Link>
      </section>
    );
  }

  if (!event) {
    return (
      <section className="section-pad bg-white">
        <p className="container-px max-w-3xl mx-auto text-inkSoft">Loading event…</p>
      </section>
    );
  }

  const eventSchema = {
    "@context": "https://schema.org",
    "@type": "Event",
    name: event.title,
    description: event.summary || event.description || undefined,
    startDate: event.startTime
      ? `${event.eventDate}T${event.startTime.length === 5 ? event.startTime + ":00" : event.startTime}`
      : event.eventDate,
    endDate: event.endTime
      ? `${event.eventDate}T${event.endTime.length === 5 ? event.endTime + ":00" : event.endTime}`
      : undefined,
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    eventStatus:
      event.availability === "cancelled"
        ? "https://schema.org/EventCancelled"
        : event.availability === "sold_out"
          ? "https://schema.org/EventScheduled"
          : "https://schema.org/EventScheduled",
    location: {
      "@type": "Place",
      name: event.venueName || event.locationCity,
      address: {
        "@type": "PostalAddress",
        addressLocality: event.locationCity,
        streetAddress: event.venueAddress || undefined,
        addressCountry: "GB",
      },
    },
    organizer: {
      "@type": "Organization",
      name: SITE.name,
      url: absoluteSiteUrl("/"),
    },
    image: event.bannerImageUrl
      ? [absoluteSiteUrl(event.bannerImageUrl)]
      : undefined,
    offers:
      selectedType || event.ticketTypes[0]
        ? {
            "@type": "Offer",
            url: absoluteSiteUrl(`/events/${event.slug}`),
            priceCurrency: "GBP",
            price: String(
              ((selectedType || event.ticketTypes[0]).pricePence / 100).toFixed(2)
            ),
            availability:
              event.availability === "tickets_available"
                ? "https://schema.org/InStock"
                : event.availability === "sold_out"
                  ? "https://schema.org/SoldOut"
                  : "https://schema.org/PreOrder",
          }
        : undefined,
  };

  return (
    <>
      <SEO
        title={`${event.title} | Events`}
        description={
          event.summary ||
          `${event.title} in ${event.locationCity} — book tickets with ${SITE.name}.`
        }
        path={`/events/${event.slug}`}
        image={event.bannerImageUrl || undefined}
        schema={eventSchema}
      />

      {event.bannerImageUrl ? (
        <section className="relative overflow-hidden bg-white">
          <div className="relative min-h-[36vh] sm:min-h-[44vh]">
            <img
              src={event.bannerImageUrl}
              alt=""
              className="absolute inset-0 w-full h-full object-cover"
            />
          </div>
        </section>
      ) : null}

      <section className="section-pad bg-white relative overflow-hidden">
        <Sparkles count={18} variant="gold" className="opacity-30" />
        <div className="container-px max-w-6xl mx-auto grid lg:grid-cols-[1.2fr_0.8fr] gap-10 lg:gap-14 relative z-10">
          <div className="space-y-10">
            <div>
              <p className="text-xs uppercase tracking-[0.2em] text-pinkDeep font-medium">
                {event.availabilityLabel}
              </p>
              <h1 className="heading-display text-3xl sm:text-4xl lg:text-5xl mt-2 text-ink">
                {event.title}
              </h1>
              <p className="mt-3 text-inkSoft text-base sm:text-lg max-w-2xl">
                {event.eventDateLabel}
                {event.startTimeLabel !== "Time TBC"
                  ? ` · ${event.startTimeLabel}`
                  : ""}
                {event.endTimeLabel !== "Time TBC"
                  ? ` – ${event.endTimeLabel}`
                  : ""}
                {" · "}
                {event.venueName || event.locationCity}
              </p>
            </div>

            {canceled && (
              <p className="text-sm text-amber-900 bg-amber-50 border border-amber-100 rounded-xl px-4 py-3">
                Checkout was cancelled. Your tickets were not charged — you can try again below.
              </p>
            )}

            {event.description && (
              <div>
                <h2 className="heading-display text-2xl text-ink">About this event</h2>
                <p className="mt-3 text-ink/85 leading-relaxed whitespace-pre-line">
                  {event.description}
                </p>
              </div>
            )}

            <div className="grid sm:grid-cols-2 gap-4 text-sm">
              <Info label="Date" value={event.eventDateLabel} />
              <Info
                label="Time"
                value={
                  event.startTime
                    ? `${event.startTimeLabel}${event.endTime ? ` – ${event.endTimeLabel}` : ""}`
                    : "To be confirmed"
                }
              />
              <Info
                label="Venue"
                value={
                  event.venueName
                    ? [event.venueName, event.venueAddress, event.locationCity]
                        .filter(Boolean)
                        .join(", ")
                    : `${event.locationCity} (venue to be confirmed)`
                }
              />
              <Info
                label="Duration"
                value={`${event.durationMinutes} minutes`}
              />
              <Info
                label="Age guidance"
                value={event.ageGuidance || "To be confirmed"}
              />
              <Info
                label="Adults"
                value={
                  event.adultAdmissionNotes ||
                  (event.adultsRequired
                    ? "Accompanying adults are required to stay"
                    : "See event details")
                }
              />
              {event.babiesComeFree && (
                <Info label="Babies" value="Babies come free up to 1 year old" />
              )}
            </div>

            {event.activities?.length > 0 && (
              <div>
                <h2 className="heading-display text-2xl text-ink">What’s included</h2>
                <ul className="mt-4 grid sm:grid-cols-2 gap-2">
                  {event.activities.map((a) => (
                    <li
                      key={a}
                      className="flex gap-2 text-sm text-ink/85 before:content-['✦'] before:text-pinkDeep before:shrink-0"
                    >
                      {a}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {event.faqs?.length > 0 && (
              <div>
                <h2 className="heading-display text-2xl text-ink">FAQs</h2>
                <dl className="mt-4 space-y-4">
                  {event.faqs.map((f, i) => (
                    <div key={i}>
                      <dt className="font-medium text-ink">
                        {f.q || f.question || "Question"}
                      </dt>
                      <dd className="mt-1 text-sm text-inkSoft leading-relaxed">
                        {f.a || f.answer || ""}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            <div className="text-sm text-inkSoft space-y-3 border-t border-pinkSoft/60 pt-8">
              <div>
                <h3 className="font-medium text-ink">Refunds</h3>
                <p className="mt-1">Tickets are not refundable.</p>
              </div>
              {event.terms && (
                <div>
                  <h3 className="font-medium text-ink">Terms</h3>
                  <p className="mt-1 whitespace-pre-line">{event.terms}</p>
                </div>
              )}
              {event.cancellationPolicy && (
                <div>
                  <h3 className="font-medium text-ink">Cancellation policy</h3>
                  <p className="mt-1 whitespace-pre-line">{event.cancellationPolicy}</p>
                </div>
              )}
            </div>
          </div>

          <motion.aside
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            className="lg:sticky lg:top-24 h-fit rounded-3xl border border-pinkSoft/70 bg-gradient-to-b from-pinkSoft/30 to-white p-6 sm:p-7 shadow-soft"
          >
            <h2 className="heading-display text-xl text-ink">Book tickets</h2>
            <p className="mt-1 text-sm text-inkSoft">{event.availabilityLabel}</p>

            {!canCheckout ? (
              <div className="mt-6 space-y-4">
                <p className="text-sm text-ink/80">
                  {event.availability === "sold_out"
                    ? "This event is sold out."
                    : "Tickets aren’t on sale yet. Venue, times and age guidance will be confirmed before booking opens."}
                </p>
                <Link to="/events" className="btn-secondary w-full justify-center">
                  See all events
                </Link>
              </div>
            ) : (
              <form className="mt-5 space-y-4" onSubmit={onCheckout}>
                {event.ticketTypes.length > 1 && (
                  <label className="block text-sm">
                    <span className="font-medium text-ink">Ticket type</span>
                    <select
                      className="input-magical mt-1"
                      value={ticketTypeId}
                      onChange={(e) => {
                        setTicketTypeId(e.target.value);
                        setQty(1);
                      }}
                    >
                      {event.ticketTypes.map((t) => (
                        <option key={t.id} value={t.id} disabled={t.soldOut}>
                          {t.name} — {pounds(t.pricePence)}
                          {t.soldOut ? " (sold out)" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {selectedType?.description && (
                  <p className="text-xs text-inkSoft">{selectedType.description}</p>
                )}

                <label className="block text-sm">
                  <span className="font-medium text-ink">
                    {selectedType?.name || "Child tickets"}
                  </span>
                  <div className="mt-1 flex items-center gap-3">
                    <button
                      type="button"
                      className="btn-secondary px-3 py-2"
                      onClick={() => setQty(quantity - 1)}
                      disabled={quantity <= 1}
                      aria-label="Fewer child tickets"
                    >
                      −
                    </button>
                    <span className="font-display text-xl w-8 text-center">{quantity}</span>
                    <button
                      type="button"
                      className="btn-secondary px-3 py-2"
                      onClick={() => setQty(quantity + 1)}
                      disabled={quantity >= maxQty}
                      aria-label="More child tickets"
                    >
                      +
                    </button>
                  </div>
                  <span className="text-xs text-inkSoft mt-1 block">
                    {selectedType ? pounds(selectedType.pricePence) : ""} each ·{" "}
                    {selectedType?.remaining ?? 0} left
                    {selectedType?.maxPerOrder != null
                      ? ` · max ${selectedType.maxPerOrder} per order`
                      : " · no max per order"}
                  </span>
                </label>

                {event.adultTicketsEnabled && (
                  <div className="block text-sm space-y-2">
                    <span className="font-medium text-ink">
                      Adult tickets{" "}
                      <span className="text-pinkDeep font-normal">(required)</span>
                    </span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        className="btn-secondary px-3 py-2"
                        onClick={() => setAdultQty(adultQuantity - 1)}
                        disabled={adultQuantity <= 1 || event.adultSoldOut}
                        aria-label="Fewer adult tickets"
                      >
                        −
                      </button>
                      <span className="font-display text-xl w-8 text-center">
                        {adultQuantity}
                      </span>
                      <button
                        type="button"
                        className="btn-secondary px-3 py-2"
                        onClick={() => setAdultQty(adultQuantity + 1)}
                        disabled={adultQuantity >= maxAdultQty || event.adultSoldOut}
                        aria-label="More adult tickets"
                      >
                        +
                      </button>
                    </div>
                    <span className="text-xs text-inkSoft block">
                      {event.adultPriceGbp != null
                        ? `£${event.adultPriceGbp.toFixed(2)} each`
                        : ""}
                      {event.adultSoldOut ? " · currently unavailable" : ""}
                      {!event.adultSoldOut
                        ? " · at least 1 adult ticket required"
                        : ""}
                      {!event.adultSoldOut &&
                        (event.adultMaxPerOrder != null
                          ? ` · max ${event.adultMaxPerOrder} per order`
                          : " · no max per order")}
                    </span>
                  </div>
                )}

                <p className="text-lg font-display text-ink">
                  Total {pounds(totalPence)}
                </p>

                <label className="block text-sm">
                  <span className="font-medium text-ink">Your name</span>
                  <input
                    className="input-magical mt-1"
                    required
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                    autoComplete="name"
                  />
                </label>
                <label className="block text-sm">
                  <span className="font-medium text-ink">Email</span>
                  <input
                    type="email"
                    className="input-magical mt-1"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                  />
                </label>
                <label className="block text-sm">
                  <span className="font-medium text-ink">Phone</span>
                  <input
                    type="tel"
                    className="input-magical mt-1"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    autoComplete="tel"
                  />
                </label>

                <div className="space-y-3 pt-2 border-t border-pinkSoft/50">
                  <p className="text-sm font-medium text-ink">Child attendees</p>
                  {attendees.map((a, i) => (
                    <div key={i} className="grid grid-cols-2 gap-2">
                      <input
                        className="input-magical"
                        placeholder={`Child ${i + 1} name`}
                        required
                        value={a.name}
                        onChange={(e) => {
                          const next = [...attendees];
                          next[i] = { ...next[i], name: e.target.value };
                          setAttendees(next);
                        }}
                      />
                      <input
                        className="input-magical"
                        placeholder="Age (optional)"
                        value={a.age}
                        onChange={(e) => {
                          const next = [...attendees];
                          next[i] = { ...next[i], age: e.target.value };
                          setAttendees(next);
                        }}
                      />
                    </div>
                  ))}
                </div>

                {event.adultTicketsEnabled && adultQuantity > 0 && (
                  <div className="space-y-3 pt-2 border-t border-pinkSoft/50">
                    <p className="text-sm font-medium text-ink">Adult attendees</p>
                    <p className="text-xs text-inkSoft">
                      Please name each adult so we can manage entry on the day.
                    </p>
                    {adultAttendees.map((a, i) => (
                      <input
                        key={i}
                        className="input-magical"
                        placeholder={`Adult ${i + 1} full name`}
                        required
                        value={a.name}
                        onChange={(e) => {
                          const next = [...adultAttendees];
                          next[i] = { name: e.target.value };
                          setAdultAttendees(next);
                        }}
                      />
                    ))}
                  </div>
                )}

                {event.adultsRequired && (
                  <p className="text-xs text-inkSoft">
                    Accompanying adults are required to stay for this event.
                    {!event.adultTicketsEnabled &&
                      " Adult admission details are shown in the event notes."}
                  </p>
                )}

                <label className="flex items-start gap-3 text-sm text-ink/90 cursor-pointer">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={promoConsent}
                    onChange={(e) => setPromoConsent(e.target.checked)}
                  />
                  <span>
                    I give permission for photos/videos of my child at this event to
                    be used by PrincessDream for promotional content on our website
                    and social media.{" "}
                    <span className="text-inkSoft">(Optional — untick if you prefer not to.)</span>
                  </span>
                </label>

                {checkoutError && (
                  <p className="text-sm text-pinkDeep" role="alert">
                    {checkoutError}
                  </p>
                )}

                <button
                  type="submit"
                  className="btn-primary w-full justify-center"
                  disabled={submitting}
                >
                  {submitting ? "Starting checkout…" : "Secure checkout"}
                </button>
                <p className="text-[11px] text-inkSoft text-center">
                  Paid in full online. No account required. Tickets are not
                  refundable.
                </p>
              </form>
            )}
          </motion.aside>
        </div>
      </section>
    </>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-pinkSoft/25 px-4 py-3">
      <div className="text-[11px] uppercase tracking-wide text-pinkDeep font-medium">
        {label}
      </div>
      <div className="mt-1 text-ink/90">{value}</div>
    </div>
  );
}
