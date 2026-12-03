import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import SEO from "../components/SEO";
import PageHeader from "../components/PageHeader";
import Sparkles from "../components/Sparkles";
import { absoluteSiteUrl } from "../data/site";

type PublicEvent = {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  bannerImageUrl: string | null;
  locationCity: string;
  venueName: string | null;
  eventDate: string;
  eventDateLabel: string;
  startTimeLabel: string;
  durationMinutes: number;
  availability: string;
  availabilityLabel: string;
  fromPriceGbp: number | null;
  ticketsRemaining: number;
};

function statusClass(status: string) {
  switch (status) {
    case "sold_out":
      return "bg-ink/10 text-ink";
    case "tickets_available":
      return "bg-emerald-50 text-emerald-800";
    case "coming_soon":
      return "bg-amber-50 text-amber-900";
    default:
      return "bg-pinkSoft/60 text-pinkDeep";
  }
}

export default function Events() {
  const [events, setEvents] = useState<PublicEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch(`${window.location.origin}/api/events`);
        if (!r.ok) throw new Error("Could not load events");
        const j = (await r.json()) as { events?: PublicEvent[] };
        if (!cancelled) setEvents(j.events ?? []);
      } catch {
        if (!cancelled) setError("We couldn’t load events right now. Please try again shortly.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <SEO
        title="Events | Magical Public Princess Experiences"
        description="Join PrincessDream at ticketed public events across the UK — meet princesses, crafts, games and unforgettable memories."
        path="/events"
        schema={{
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: "Magical Events & Experiences",
          description:
            "Public ticketed princess events hosted by PrincessDream.",
          url: absoluteSiteUrl("/events"),
        }}
      />

      <PageHeader
        eyebrow="Public Events"
        title={
          <>
            Magical Events & <span className="accent-text">Experiences</span>
          </>
        }
        subtitle="From festive parties to seasonal experiences, our public ticketed events bring princess magic to venues across the United Kingdom. Book tickets online — no account needed."
      />

      <section className="section-pad bg-white relative overflow-hidden">
        <Sparkles count={20} variant="gold" className="opacity-35" />
        <div className="container-px max-w-6xl mx-auto relative z-10">
          {error && (
            <p className="text-center text-pinkDeep" role="alert">
              {error}
            </p>
          )}

          {events === null && !error && (
            <p className="text-center text-inkSoft">Loading upcoming events…</p>
          )}

          {events && events.length === 0 && (
            <div className="max-w-xl mx-auto text-center py-10 sm:py-16">
              <h2 className="heading-display text-2xl sm:text-3xl text-ink">
                More magic coming soon
              </h2>
              <p className="mt-4 text-inkSoft leading-relaxed">
                We don’t have any public events on sale right now. Check back soon, or book a
                private princess party for your little one’s special day.
              </p>
              <Link to="/book" className="btn-primary mt-8 inline-flex">
                Book a private party
              </Link>
            </div>
          )}

          {events && events.length > 0 && (
            <ul className="grid sm:grid-cols-2 gap-8 lg:gap-10">
              {events.map((ev, i) => (
                <motion.li
                  key={ev.id}
                  initial={{ opacity: 0, y: 24 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: "-40px" }}
                  transition={{ duration: 0.45, delay: i * 0.05 }}
                  className="rounded-3xl overflow-hidden bg-gradient-to-b from-pinkSoft/40 to-white border border-pinkSoft/50 shadow-soft"
                >
                  <div className="aspect-[16/10] bg-pinkSoft/30 overflow-hidden">
                    {ev.bannerImageUrl ? (
                      <img
                        src={ev.bannerImageUrl}
                        alt=""
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-pinkDeep/40 font-display text-2xl">
                        PrincessDream
                      </div>
                    )}
                  </div>
                  <div className="p-6 sm:p-7 space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-xs font-semibold uppercase tracking-wide px-2.5 py-1 rounded-full ${statusClass(ev.availability)}`}
                      >
                        {ev.availabilityLabel}
                      </span>
                      {ev.fromPriceGbp != null && (
                        <span className="text-sm text-inkSoft">
                          from £{ev.fromPriceGbp.toFixed(2)}
                        </span>
                      )}
                    </div>
                    <h2 className="heading-display text-2xl text-ink">{ev.title}</h2>
                    <ul className="text-sm text-ink/80 space-y-1">
                      <li>{ev.eventDateLabel}</li>
                      <li>
                        {ev.locationCity}
                        {ev.venueName ? ` · ${ev.venueName}` : ""}
                      </li>
                      <li>
                        {ev.durationMinutes
                          ? `${Math.round(ev.durationMinutes / 60) === ev.durationMinutes / 60 && ev.durationMinutes >= 60 ? `${ev.durationMinutes / 60} hour${ev.durationMinutes === 60 ? "" : "s"}` : `${ev.durationMinutes} minutes`}`
                          : null}
                        {ev.startTimeLabel && ev.startTimeLabel !== "Time TBC"
                          ? ` · from ${ev.startTimeLabel}`
                          : ""}
                      </li>
                    </ul>
                    {ev.summary && (
                      <p className="text-sm text-inkSoft leading-relaxed line-clamp-3">
                        {ev.summary}
                      </p>
                    )}
                    <Link
                      to={`/events/${ev.slug}`}
                      className="btn-primary mt-2 inline-flex w-full sm:w-auto justify-center"
                    >
                      View Event & Book
                    </Link>
                  </div>
                </motion.li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </>
  );
}
