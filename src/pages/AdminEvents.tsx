import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { Link } from "react-router-dom";
import SEO from "../components/SEO";
import PageHeader from "../components/PageHeader";

const origin = () =>
  typeof window !== "undefined" ? window.location.origin : "";
const fetchOpts: RequestInit = { credentials: "include" };

type Tab = "details" | "tickets" | "orders" | "door" | "finance";

type EventSummary = {
  id: string;
  slug: string;
  title: string;
  location_city: string;
  event_date: string;
  status: string;
  venue_name: string | null;
  start_time: string | null;
  ticketsRemaining?: number;
  ticketCapacity?: number;
  paidRevenuePence?: number;
};

type TicketType = {
  id: string;
  name: string;
  description: string | null;
  price_pence: number;
  capacity: number;
  max_per_order: number | null;
  remaining?: number;
  active: boolean;
  kind?: string;
};

type OrderRow = {
  id: string;
  order_ref: string;
  buyer_name: string;
  email: string;
  phone: string;
  quantity: number;
  adult_quantity?: number;
  total_pence: number;
  status: string;
  refund_pence: number | null;
  promo_consent?: boolean;
  created_at: string;
};

type TicketRow = {
  id: string;
  ticket_ref: string;
  attendee_name: string | null;
  attendee_age: string | null;
  status: string;
  checked_in_at: string | null;
};

type ExpenseRow = {
  id: string;
  label: string;
  amount_pence: number;
};

type Finance = {
  ticketRevenuePence: number;
  refundPence: number;
  feePence: number;
  expensePence: number;
  profitPence: number;
};

type EventForm = {
  title: string;
  slug: string;
  summary: string;
  description: string;
  bannerImageUrl: string;
  cardImageUrl: string;
  locationCity: string;
  venueName: string;
  venueAddress: string;
  eventDate: string;
  startTime: string;
  endTime: string;
  durationMinutes: string;
  ageGuidance: string;
  adultsRequired: boolean;
  adultAdmissionNotes: string;
  babiesComeFree: boolean;
  adultTicketsEnabled: boolean;
  adultPriceGbp: string;
  adultCapacity: string;
  adultMaxPerOrder: string;
  adultNoMax: boolean;
  activitiesText: string;
  terms: string;
  cancellationPolicy: string;
};

const emptyForm = (): EventForm => ({
  title: "",
  slug: "",
  summary: "",
  description: "",
  bannerImageUrl: "",
  cardImageUrl: "",
  locationCity: "",
  venueName: "",
  venueAddress: "",
  eventDate: "",
  startTime: "",
  endTime: "",
  durationMinutes: "120",
  ageGuidance: "",
  adultsRequired: true,
  adultAdmissionNotes:
    "Accompanying adults are required to stay for the duration of the event.",
  babiesComeFree: false,
  adultTicketsEnabled: false,
  adultPriceGbp: "",
  adultCapacity: "",
  adultMaxPerOrder: "6",
  adultNoMax: false,
  activitiesText: "",
  terms: "",
  cancellationPolicy: "Tickets are not refundable.",
});

function pounds(pence: number) {
  return `£${(Number(pence) / 100).toFixed(2)}`;
}

function formFromEvent(e: Record<string, unknown>): EventForm {
  const acts = Array.isArray(e.activities) ? (e.activities as string[]) : [];
  return {
    title: String(e.title ?? ""),
    slug: String(e.slug ?? ""),
    summary: String(e.summary ?? ""),
    description: String(e.description ?? ""),
    bannerImageUrl: String(e.banner_image_url ?? ""),
    cardImageUrl: String(e.card_image_url ?? ""),
    locationCity: String(e.location_city ?? ""),
    venueName: String(e.venue_name ?? ""),
    venueAddress: String(e.venue_address ?? ""),
    eventDate: String(e.event_date ?? ""),
    startTime: String(e.start_time ?? ""),
    endTime: String(e.end_time ?? ""),
    durationMinutes: String(e.duration_minutes ?? 120),
    ageGuidance: String(e.age_guidance ?? ""),
    adultsRequired: e.adults_required !== false,
    adultAdmissionNotes: String(e.adult_admission_notes ?? ""),
    babiesComeFree: Boolean(e.babies_come_free),
    adultTicketsEnabled: Boolean(e.adult_tickets_enabled),
    adultPriceGbp:
      e.adult_price_pence != null && e.adult_price_pence !== ""
        ? String(Number(e.adult_price_pence) / 100)
        : "",
    adultCapacity:
      e.adult_capacity != null && e.adult_capacity !== ""
        ? String(e.adult_capacity)
        : "",
    adultMaxPerOrder:
      e.adult_max_per_order == null || e.adult_max_per_order === ""
        ? "6"
        : String(e.adult_max_per_order),
    adultNoMax: e.adult_max_per_order == null || e.adult_max_per_order === "",
    activitiesText: acts.join("\n"),
    terms: String(e.terms ?? ""),
    cancellationPolicy: String(e.cancellation_policy ?? ""),
  };
}

function payloadFromForm(f: EventForm) {
  return {
    title: f.title.trim(),
    slug: f.slug.trim() || undefined,
    summary: f.summary.trim() || null,
    description: f.description.trim() || null,
    bannerImageUrl: f.bannerImageUrl.trim() || null,
    // Only send when set — avoids errors if card_image_url column not migrated yet
    ...(f.cardImageUrl.trim()
      ? { cardImageUrl: f.cardImageUrl.trim() }
      : {}),
    locationCity: f.locationCity.trim(),
    venueName: f.venueName.trim() || null,
    venueAddress: f.venueAddress.trim() || null,
    eventDate: f.eventDate.trim(),
    startTime: f.startTime.trim() || null,
    endTime: f.endTime.trim() || null,
    durationMinutes: Number(f.durationMinutes) || 120,
    ageGuidance: f.ageGuidance.trim() || null,
    adultsRequired: f.adultsRequired,
    adultAdmissionNotes: f.adultAdmissionNotes.trim() || null,
    babiesComeFree: f.babiesComeFree,
    adultTicketsEnabled: f.adultTicketsEnabled,
    // Adult price/capacity/max are edited on the Adult ticket type row —
    // don't overwrite them when saving admission checkboxes.
    activities: f.activitiesText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean),
    terms: f.terms.trim() || null,
    cancellationPolicy: f.cancellationPolicy.trim() || null,
  };
}

function statusBadge(status: string) {
  const map: Record<string, string> = {
    draft: "bg-amber-50 text-amber-900",
    published: "bg-emerald-50 text-emerald-800",
    cancelled: "bg-red-50 text-red-800",
    completed: "bg-ink/10 text-ink",
  };
  return map[status] || "bg-pinkSoft/50 text-pinkDeep";
}

export default function AdminEvents() {
  const [sessionChecked, setSessionChecked] = useState(false);
  const [authed, setAuthed] = useState(false);
  const [passwordInput, setPasswordInput] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);

  const [events, setEvents] = useState<EventSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState<EventForm>(emptyForm());
  const [ticketTypes, setTicketTypes] = useState<TicketType[]>([]);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [finance, setFinance] = useState<Finance | null>(null);
  const [eventStatus, setEventStatus] = useState("draft");
  const [tab, setTab] = useState<Tab>("details");

  const [flash, setFlash] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );
  const [busy, setBusy] = useState(false);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [listError, setListError] = useState<string | null>(null);

  const [checkInRef, setCheckInRef] = useState("");
  const [expenseLabel, setExpenseLabel] = useState("");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [ttName, setTtName] = useState("Child ticket");
  const [ttPrice, setTtPrice] = useState("20");
  const [ttCapacity, setTtCapacity] = useState("40");
  const [ttMax, setTtMax] = useState("6");
  const [ttNoMax, setTtNoMax] = useState(false);
  const [ttKind, setTtKind] = useState<"child" | "adult">("child");
  const [editingTicketId, setEditingTicketId] = useState<string | null>(null);
  const [resendOrderId, setResendOrderId] = useState<string | null>(null);
  const [resendEmailTo, setResendEmailTo] = useState("");

  const visibleTicketTypes = useMemo(() => {
    return ticketTypes.filter((t) => {
      if ((t.kind || "child") === "adult") {
        return form.adultTicketsEnabled || t.active;
      }
      return true;
    });
  }, [ticketTypes, form.adultTicketsEnabled]);

  const resetTicketForm = () => {
    setEditingTicketId(null);
    setTtName("Child ticket");
    setTtPrice("20");
    setTtCapacity("40");
    setTtMax("6");
    setTtNoMax(false);
    setTtKind("child");
  };

  const canPublish = Boolean(form.venueName.trim() && form.startTime.trim());

  const showFlash = useCallback((type: "ok" | "err", text: string) => {
    setFlash({ type, text });
  }, []);

  const loadList = useCallback(async () => {
    setListError(null);
    const r = await fetch(`${origin()}/api/admin/events`, fetchOpts);
    if (r.status === 401) {
      setAuthed(false);
      return;
    }
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      setListError(j.error || "Could not load events");
      return;
    }
    const j = (await r.json()) as { events?: EventSummary[] };
    setEvents(j.events ?? []);
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    setLoadingId(id);
    try {
      const r = await fetch(
        `${origin()}/api/admin/events?id=${encodeURIComponent(id)}`,
        fetchOpts
      );
      if (r.status === 401) {
        setAuthed(false);
        return;
      }
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        showFlash("err", j.error || "Could not load event");
        return;
      }
      const j = await r.json();
      startTransition(() => {
        setSelectedId(id);
        setForm(formFromEvent(j.event));
        setEventStatus(String(j.event.status || "draft"));
        setTicketTypes(j.ticketTypes ?? []);
        setOrders(j.orders ?? []);
        setTickets(j.tickets ?? []);
        setExpenses(j.expenses ?? []);
        setFinance(j.finance ?? null);
        setEditingTicketId(null);
      });
    } finally {
      setLoadingId(null);
    }
  }, [showFlash]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const r = await fetch(`${origin()}/api/admin/me`, fetchOpts);
        const j = (await r.json().catch(() => ({}))) as { ok?: boolean };
        if (!cancelled && j.ok) {
          setAuthed(true);
          await loadList();
        }
      } catch {
        /* show login */
      } finally {
        if (!cancelled) setSessionChecked(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadList]);

  const login = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setLoginError(null);
    const r = await fetch(`${origin()}/api/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ password: passwordInput }),
    });
    if (!r.ok) {
      setLoginError("Incorrect password");
      return;
    }
    setAuthed(true);
    setPasswordInput("");
    await loadList();
  };

  const logout = async () => {
    await fetch(`${origin()}/api/admin/logout`, { method: "POST", ...fetchOpts });
    setAuthed(false);
    setSelectedId(null);
  };

  const postAction = async (body: Record<string, unknown>) => {
    const r = await fetch(`${origin()}/api/admin/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) {
      setAuthed(false);
      return null;
    }
    if (!r.ok) {
      showFlash("err", j.error || "Action failed");
      return null;
    }
    return j;
  };

  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } catch {
      showFlash("err", "Network error — try again");
    } finally {
      setBusy(false);
    }
  };

  const selectEvent = (id: string) => {
    if (loadingId === id) return;
    setTab("details");
    void loadDetail(id);
  };

  const startNew = () => {
    setSelectedId(null);
    setForm(emptyForm());
    setTicketTypes([]);
    setOrders([]);
    setTickets([]);
    setExpenses([]);
    setFinance(null);
    setEventStatus("draft");
    setTab("details");
    setEditingTicketId(null);
    setFlash(null);
  };

  const saveEvent = () =>
    run(async () => {
      const payload = payloadFromForm(form);
      if (!payload.title || !payload.locationCity || !payload.eventDate) {
        showFlash("err", "Title, city and date are required");
        return;
      }

      if (!selectedId) {
        const j = await postAction({
          action: "create",
          ...payload,
          ticketType: {
            name: "Child ticket",
            pricePence: 2000,
            capacity: 40,
            maxPerOrder: 6,
          },
        });
        if (j?.event) {
          await loadList();
          await loadDetail(j.event.id);
          showFlash("ok", "Draft event created");
        }
        return;
      }

      const j = await postAction({
        action: "update",
        id: selectedId,
        ...payload,
      });
      if (j?.event) {
        await loadList();
        await loadDetail(selectedId);
        showFlash("ok", "Changes saved");
      }
    });

  const tabs = useMemo(
    () =>
      [
        { id: "details" as const, label: "Details" },
        { id: "tickets" as const, label: "Tickets" },
        { id: "orders" as const, label: "Orders" },
        { id: "door" as const, label: "Check-in" },
        { id: "finance" as const, label: "Finance" },
      ] as const,
    []
  );

  if (!sessionChecked) {
    return (
      <section className="section-pad bg-white">
        <div className="container-px max-w-xl mx-auto text-sm text-inkSoft">
          Loading…
        </div>
      </section>
    );
  }

  if (!authed) {
    return (
      <>
        <SEO title="Admin — Events" path="/admin/events" noindex />
        <PageHeader
          eyebrow="Staff"
          title="Admin sign-in"
          subtitle="Same password as party bookings admin."
        />
        <section className="section-pad bg-white">
          <form
            onSubmit={login}
            className="container-px max-w-md mx-auto card-magical p-8 space-y-4"
          >
            {loginError && (
              <p className="text-sm text-pinkDeep" role="alert">
                {loginError}
              </p>
            )}
            <label className="block text-sm font-medium text-ink">Password</label>
            <input
              type="password"
              autoComplete="current-password"
              className="input-magical"
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
            />
            <button type="submit" className="btn-primary w-full justify-center">
              Sign in
            </button>
            <p className="text-xs text-inkSoft text-center">
              Or open{" "}
              <Link to="/admin/bookings" className="text-pinkDeep underline">
                party bookings
              </Link>{" "}
              if you already signed in there.
            </p>
          </form>
        </section>
      </>
    );
  }

  return (
    <>
      <SEO title="Admin — Events" path="/admin/events" noindex />
      <PageHeader
        eyebrow="Staff"
        title="Events"
        subtitle="Public ticketed events — separate from private party bookings."
      />

      <section className="section-pad bg-white pb-24">
        <div className="container-px max-w-6xl mx-auto space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              <Link to="/admin/bookings" className="btn-secondary text-sm">
                Party bookings
              </Link>
              <button
                type="button"
                className="btn-secondary text-sm"
                disabled={busy}
                onClick={() => void run(loadList)}
              >
                Refresh list
              </button>
              <button
                type="button"
                className="btn-primary text-sm"
                disabled={busy}
                onClick={startNew}
              >
                New event
              </button>
            </div>
            <button
              type="button"
              className="text-sm text-pinkDeep font-medium"
              onClick={() => void logout()}
            >
              Log out
            </button>
          </div>

          {flash && (
            <div
              role="status"
              className={`rounded-xl px-4 py-3 text-sm ${
                flash.type === "ok"
                  ? "bg-emerald-50 text-emerald-900 border border-emerald-100"
                  : "bg-red-50 text-red-900 border border-red-100"
              }`}
            >
              {flash.text}
            </div>
          )}

          {listError && (
            <p className="text-sm text-pinkDeep" role="alert">
              {listError}
            </p>
          )}

          <div className="grid lg:grid-cols-[260px_minmax(0,1fr)] gap-6 lg:gap-8 items-start">
            <aside className="rounded-2xl border border-pinkSoft/70 bg-pinkSoft/15 p-4 space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-pinkDeep">
                All events
              </h2>
              <ul className="space-y-2 max-h-[70vh] overflow-y-auto pr-1">
                {events.map((ev) => (
                  <li key={ev.id}>
                    <button
                      type="button"
                      disabled={loadingId === ev.id}
                      onClick={() => selectEvent(ev.id)}
                      className={`w-full text-left rounded-xl px-3 py-2.5 text-sm border transition-colors ${
                        selectedId === ev.id
                          ? "border-pinkDeep bg-white shadow-soft"
                          : "border-transparent bg-white/60 hover:bg-white"
                      } ${loadingId === ev.id || (isPending && selectedId === ev.id) ? "opacity-70" : ""}`}
                    >
                      <div className="font-medium text-ink leading-snug">
                        {ev.title}
                      </div>
                      <div className="text-xs text-inkSoft mt-1">
                        {ev.event_date} · {ev.location_city}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <span
                          className={`text-[10px] uppercase tracking-wide font-semibold px-2 py-0.5 rounded-full ${statusBadge(ev.status)}`}
                        >
                          {ev.status}
                        </span>
                        <span className="text-[11px] text-inkSoft">
                          {ev.ticketsRemaining ?? "—"}/{ev.ticketCapacity ?? "—"} ·{" "}
                          {pounds(ev.paidRevenuePence ?? 0)}
                        </span>
                      </div>
                    </button>
                  </li>
                ))}
                {events.length === 0 && (
                  <li className="text-sm text-inkSoft py-2">No events yet.</li>
                )}
              </ul>
            </aside>

            <div className="space-y-5 min-w-0">
              <div className="rounded-2xl border border-pinkSoft/70 bg-white p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="heading-display text-xl sm:text-2xl text-ink">
                      {selectedId ? "Edit event" : "Create event"}
                    </h2>
                    {selectedId && (
                      <p className="text-sm text-inkSoft mt-1">
                        Status:{" "}
                        <span
                          className={`inline-flex text-xs uppercase tracking-wide font-semibold px-2 py-0.5 rounded-full ${statusBadge(eventStatus)}`}
                        >
                          {eventStatus}
                        </span>
                      </p>
                    )}
                  </div>
                </div>

                {selectedId && (
                  <div className="flex flex-wrap gap-1 border-b border-pinkSoft/60 pb-1">
                    {tabs.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setTab(t.id)}
                        className={`px-3 py-2 text-sm rounded-t-lg font-medium transition-colors ${
                          tab === t.id
                            ? "text-pinkDeep bg-pinkSoft/50"
                            : "text-inkSoft hover:text-ink hover:bg-pinkSoft/20"
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                )}

                {(tab === "details" || !selectedId) && (
                  <div className="space-y-4">
                    <div className="grid sm:grid-cols-2 gap-3">
                      <Field
                        label="Title"
                        value={form.title}
                        onChange={(v) => setForm({ ...form, title: v })}
                      />
                      <Field
                        label="URL slug"
                        value={form.slug}
                        onChange={(v) => setForm({ ...form, slug: v })}
                        hint="Leave blank to auto-generate"
                      />
                      <Field
                        label="City"
                        value={form.locationCity}
                        onChange={(v) => setForm({ ...form, locationCity: v })}
                      />
                      <Field
                        label="Date"
                        type="date"
                        value={form.eventDate}
                        onChange={(v) => setForm({ ...form, eventDate: v })}
                      />
                      <Field
                        label="Venue name"
                        value={form.venueName}
                        onChange={(v) => setForm({ ...form, venueName: v })}
                        hint="Required before publish"
                      />
                      <Field
                        label="Venue address"
                        value={form.venueAddress}
                        onChange={(v) => setForm({ ...form, venueAddress: v })}
                      />
                      <Field
                        label="Start time"
                        type="time"
                        value={form.startTime}
                        onChange={(v) => setForm({ ...form, startTime: v })}
                        hint="Required before publish"
                      />
                      <Field
                        label="End time"
                        type="time"
                        value={form.endTime}
                        onChange={(v) => setForm({ ...form, endTime: v })}
                      />
                      <Field
                        label="Duration (minutes)"
                        value={form.durationMinutes}
                        onChange={(v) => setForm({ ...form, durationMinutes: v })}
                      />
                      <Field
                        label="Age guidance"
                        value={form.ageGuidance}
                        onChange={(v) => setForm({ ...form, ageGuidance: v })}
                        placeholder="e.g. Ages 3–8"
                      />
                      <div className="sm:col-span-2">
                        <Field
                          label="Banner image URL"
                          value={form.bannerImageUrl}
                          onChange={(v) => setForm({ ...form, bannerImageUrl: v })}
                          placeholder="/events/princess-christmas-party-2026-hq.jpg"
                          hint="Wide image on the event detail page"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <Field
                          label="Card image URL"
                          value={form.cardImageUrl}
                          onChange={(v) => setForm({ ...form, cardImageUrl: v })}
                          placeholder="/events/princess-christmas-party-2026-square.jpg"
                          hint="Square poster on the Events list (falls back to banner)"
                        />
                      </div>
                    </div>

                    <Area
                      label="Summary"
                      value={form.summary}
                      onChange={(v) => setForm({ ...form, summary: v })}
                      rows={2}
                    />
                    <Area
                      label="Description"
                      value={form.description}
                      onChange={(v) => setForm({ ...form, description: v })}
                      rows={4}
                    />
                    <Area
                      label="Activities (one per line)"
                      value={form.activitiesText}
                      onChange={(v) => setForm({ ...form, activitiesText: v })}
                      rows={6}
                    />
                    <Area
                      label="Terms"
                      value={form.terms}
                      onChange={(v) => setForm({ ...form, terms: v })}
                      rows={3}
                    />
                    <Area
                      label="Cancellation policy"
                      value={form.cancellationPolicy}
                      onChange={(v) =>
                        setForm({ ...form, cancellationPolicy: v })
                      }
                      rows={3}
                    />

                    <div className="pt-2 border-t border-pinkSoft/50 space-y-3">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={busy}
                          onClick={() => void saveEvent()}
                        >
                          {busy
                            ? "Working…"
                            : selectedId
                              ? "Save changes"
                              : "Create draft"}
                        </button>
                        {selectedId && (
                          <>
                            <button
                              type="button"
                              className="btn-secondary"
                              disabled={busy || !canPublish || eventStatus === "published"}
                              title={
                                canPublish
                                  ? undefined
                                  : "Set venue name and start time first"
                              }
                              onClick={() =>
                                void run(async () => {
                                  if (!canPublish) {
                                    showFlash(
                                      "err",
                                      "Set venue name and start time before publishing"
                                    );
                                    return;
                                  }
                                  const j = await postAction({
                                    action: "publish",
                                    id: selectedId,
                                  });
                                  if (j) {
                                    await loadDetail(selectedId);
                                    await loadList();
                                    showFlash("ok", "Event published");
                                  }
                                })
                              }
                            >
                              Publish
                            </button>
                            <button
                              type="button"
                              className="btn-secondary"
                              disabled={busy || eventStatus === "draft"}
                              onClick={() =>
                                void run(async () => {
                                  const j = await postAction({
                                    action: "unpublish",
                                    id: selectedId,
                                  });
                                  if (j) {
                                    await loadDetail(selectedId);
                                    await loadList();
                                    showFlash("ok", "Unpublished (back to draft)");
                                  }
                                })
                              }
                            >
                              Unpublish
                            </button>
                            <button
                              type="button"
                              className="btn-secondary"
                              disabled={busy}
                              onClick={() =>
                                void run(async () => {
                                  const j = await postAction({
                                    action: "duplicate",
                                    id: selectedId,
                                  });
                                  if (j?.event) {
                                    await loadList();
                                    await loadDetail(j.event.id);
                                    setTab("details");
                                    showFlash("ok", "Duplicated as draft");
                                  }
                                })
                              }
                            >
                              Duplicate
                            </button>
                            <button
                              type="button"
                              className="text-sm text-pinkDeep font-medium px-3 py-2"
                              disabled={busy || eventStatus === "cancelled"}
                              onClick={() =>
                                void run(async () => {
                                  if (
                                    !window.confirm(
                                      "Cancel this event? Refund paid orders from the Orders tab."
                                    )
                                  ) {
                                    return;
                                  }
                                  const j = await postAction({
                                    action: "cancelEvent",
                                    id: selectedId,
                                  });
                                  if (j) {
                                    await loadDetail(selectedId);
                                    await loadList();
                                    showFlash("ok", "Event cancelled");
                                  }
                                })
                              }
                            >
                              Cancel event
                            </button>
                            <button
                              type="button"
                              className="text-sm text-red-700 font-medium px-3 py-2"
                              disabled={busy}
                              onClick={() =>
                                void run(async () => {
                                  if (
                                    !window.confirm(
                                      "Permanently delete this event? Only allowed if there are no paid/refunded orders."
                                    )
                                  ) {
                                    return;
                                  }
                                  const j = await postAction({
                                    action: "deleteEvent",
                                    id: selectedId,
                                  });
                                  if (j) {
                                    startNew();
                                    await loadList();
                                    showFlash("ok", "Event deleted");
                                  }
                                })
                              }
                            >
                              Delete event
                            </button>
                          </>
                        )}
                      </div>
                      {!canPublish && selectedId && (
                        <p className="text-xs text-inkSoft">
                          Publish stays disabled until venue name and start time are
                          set — leave as draft until details are confirmed.
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {selectedId && tab === "tickets" && (
                  <div className="space-y-5">
                    <div className="rounded-xl border border-pinkSoft/60 bg-pinkSoft/15 p-4 space-y-3">
                      <h3 className="text-sm font-semibold text-ink">
                        Admission rules
                      </h3>
                      <label className="flex items-center gap-2 text-sm text-ink">
                        <input
                          type="checkbox"
                          checked={form.adultsRequired}
                          onChange={(e) =>
                            setForm({ ...form, adultsRequired: e.target.checked })
                          }
                        />
                        Accompanying adults required to stay
                      </label>
                      <label className="flex items-center gap-2 text-sm text-ink">
                        <input
                          type="checkbox"
                          checked={form.babiesComeFree}
                          onChange={(e) =>
                            setForm({ ...form, babiesComeFree: e.target.checked })
                          }
                        />
                        Babies come free up to 1 year old (shown publicly)
                      </label>
                      <label className="flex items-center gap-2 text-sm font-medium text-ink">
                        <input
                          type="checkbox"
                          checked={form.adultTicketsEnabled}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              adultTicketsEnabled: e.target.checked,
                            })
                          }
                        />
                        Sell adult tickets (charge per adult)
                      </label>
                      <Area
                        label="Adult admission notes"
                        value={form.adultAdmissionNotes}
                        onChange={(v) =>
                          setForm({ ...form, adultAdmissionNotes: v })
                        }
                        rows={2}
                      />
                      <button
                        type="button"
                        className="btn-secondary text-sm"
                        disabled={busy}
                        onClick={() => void saveEvent()}
                      >
                        Save admission rules
                      </button>
                    </div>

                    <ul className="divide-y divide-pinkSoft/50 rounded-xl border border-pinkSoft/60 overflow-hidden">
                      {visibleTicketTypes.map((t) => (
                        <li
                          key={t.id}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-white text-sm"
                        >
                          <div>
                            <div className="font-medium text-ink">
                              {t.name}
                              {(t.kind || "child") === "adult" ? (
                                <span className="ml-2 text-[10px] uppercase tracking-wide text-inkSoft">
                                  adult
                                </span>
                              ) : null}
                            </div>
                            <div className="text-xs text-inkSoft mt-0.5">
                              {pounds(t.price_pence)} · capacity {t.capacity} ·{" "}
                              {t.remaining ?? "?"} left
                              {t.max_per_order == null
                                ? " · no max/order"
                                : ` · max ${t.max_per_order}/order`}
                            </div>
                          </div>
                          <div className="flex gap-3">
                            <button
                              type="button"
                              className="text-xs font-medium text-pinkDeep underline"
                              onClick={() => {
                                setEditingTicketId(t.id);
                                setTtName(t.name);
                                setTtPrice(String(t.price_pence / 100));
                                setTtCapacity(String(t.capacity));
                                setTtMax(
                                  t.max_per_order == null
                                    ? "6"
                                    : String(t.max_per_order)
                                );
                                setTtNoMax(t.max_per_order == null);
                                setTtKind(
                                  (t.kind || "child") === "adult"
                                    ? "adult"
                                    : "child"
                                );
                              }}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="text-xs font-medium text-red-700 underline"
                              disabled={busy}
                              onClick={() =>
                                void run(async () => {
                                  const isAdult =
                                    (t.kind || "child") === "adult";
                                  if (
                                    !window.confirm(
                                      isAdult
                                        ? `Turn off adult tickets (“${t.name}”)?`
                                        : `Delete “${t.name}”? This cannot be undone if unused.`
                                    )
                                  ) {
                                    return;
                                  }
                                  const j = await postAction({
                                    action: "deleteTicketType",
                                    id: t.id,
                                  });
                                  if (j) {
                                    if (editingTicketId === t.id) {
                                      resetTicketForm();
                                    }
                                    if (isAdult) {
                                      setForm((f) => ({
                                        ...f,
                                        adultTicketsEnabled: false,
                                      }));
                                    }
                                    await loadDetail(selectedId);
                                    void loadList();
                                    showFlash(
                                      "ok",
                                      isAdult
                                        ? "Adult tickets turned off"
                                        : "Ticket type deleted"
                                    );
                                  }
                                })
                              }
                            >
                              {(t.kind || "child") === "adult"
                                ? "Turn off"
                                : "Delete"}
                            </button>
                          </div>
                        </li>
                      ))}
                      {visibleTicketTypes.length === 0 && (
                        <li className="px-4 py-6 text-sm text-inkSoft">
                          No ticket types yet — add one below.
                        </li>
                      )}
                    </ul>

                    <div className="rounded-xl bg-pinkSoft/20 p-4 space-y-3">
                      <h3 className="text-sm font-semibold text-ink">
                        {editingTicketId ? "Edit ticket" : "Add ticket"}
                      </h3>
                      <div className="grid sm:grid-cols-2 gap-3">
                        <Field
                          label="Name"
                          value={ttName}
                          onChange={setTtName}
                        />
                        <Field
                          label="Price (£)"
                          value={ttPrice}
                          onChange={setTtPrice}
                        />
                        <Field
                          label="Capacity"
                          value={ttCapacity}
                          onChange={setTtCapacity}
                        />
                        <Field
                          label="Max per order"
                          value={ttMax}
                          onChange={setTtMax}
                          disabled={ttNoMax}
                        />
                      </div>
                      <label className="flex items-center gap-2 text-sm text-ink">
                        <input
                          type="checkbox"
                          checked={ttNoMax}
                          onChange={(e) => setTtNoMax(e.target.checked)}
                        />
                        No max per order
                      </label>
                      {!editingTicketId && (
                        <label className="flex items-center gap-2 text-sm text-ink">
                          <input
                            type="checkbox"
                            checked={ttKind === "adult"}
                            onChange={(e) => {
                              const adult = e.target.checked;
                              setTtKind(adult ? "adult" : "child");
                              if (adult && ttName === "Child ticket") {
                                setTtName("Adult ticket");
                              }
                              if (!adult && ttName === "Adult ticket") {
                                setTtName("Child ticket");
                              }
                            }}
                          />
                          This is an adult ticket
                        </label>
                      )}
                      {editingTicketId && ttKind === "adult" && (
                        <p className="text-xs text-inkSoft">
                          Saving updates adult checkout price, capacity and max.
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="btn-primary text-sm"
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              const wasEdit = Boolean(editingTicketId);
                              const j = await postAction({
                                action: "upsertTicketType",
                                id: editingTicketId || undefined,
                                eventId: selectedId,
                                name: ttName,
                                pricePence: Math.round(Number(ttPrice) * 100),
                                capacity: Math.round(Number(ttCapacity) || 0),
                                maxPerOrder: ttNoMax
                                  ? null
                                  : Math.max(1, Math.round(Number(ttMax) || 6)),
                                kind: editingTicketId ? undefined : ttKind,
                              });
                              if (j) {
                                if (!wasEdit && ttKind === "adult") {
                                  setForm((f) => ({
                                    ...f,
                                    adultTicketsEnabled: true,
                                  }));
                                }
                                resetTicketForm();
                                await loadDetail(selectedId);
                                void loadList();
                                showFlash(
                                  "ok",
                                  wasEdit
                                    ? "Ticket saved"
                                    : "Ticket added"
                                );
                              }
                            })
                          }
                        >
                          {editingTicketId ? "Save changes" : "Add ticket"}
                        </button>
                        {editingTicketId && (
                          <button
                            type="button"
                            className="btn-secondary text-sm"
                            onClick={resetTicketForm}
                          >
                            Cancel edit
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {selectedId && tab === "orders" && (
                  <div className="space-y-4">
                    <div className="flex justify-end">
                      <button
                        type="button"
                        className="btn-secondary text-sm"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            const r = await fetch(
                              `${origin()}/api/admin/events?exportAttendees=${encodeURIComponent(selectedId)}`,
                              fetchOpts
                            );
                            if (!r.ok) {
                              showFlash("err", "Export failed");
                              return;
                            }
                            const blob = await r.blob();
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement("a");
                            a.href = url;
                            a.download = `attendees-${selectedId.slice(0, 8)}.csv`;
                            a.click();
                            URL.revokeObjectURL(url);
                            showFlash("ok", "Attendee CSV downloaded");
                          })
                        }
                      >
                        Export attendees CSV
                      </button>
                    </div>
                    <div className="space-y-3">
                      {orders.map((o) => (
                        <div
                          key={o.id}
                          className="rounded-2xl border border-pinkSoft/70 bg-white p-4 sm:p-5 shadow-sm"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <code className="text-xs sm:text-sm font-mono bg-pinkSoft/25 px-2 py-0.5 rounded">
                                  {o.order_ref}
                                </code>
                                <span className="text-[11px] uppercase tracking-wide font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800">
                                  {o.status}
                                </span>
                              </div>
                              <div className="text-base font-medium text-ink">
                                {o.buyer_name}
                              </div>
                              <div className="text-sm text-inkSoft break-all">
                                {o.email}
                              </div>
                              <div className="text-sm text-ink/80 pt-1">
                                {o.quantity} child
                                {(o.adult_quantity ?? 0) > 0
                                  ? ` · ${o.adult_quantity} adult`
                                  : ""}
                                <span className="text-inkSoft"> · </span>
                                {pounds(o.total_pence)}
                                <span className="text-inkSoft"> · Consent: </span>
                                {o.promo_consent ? "Yes" : "No"}
                              </div>
                            </div>
                          </div>

                          {o.status === "paid" && (
                            <div className="mt-4 pt-4 border-t border-pinkSoft/50 space-y-3">
                              {resendOrderId === o.id ? (
                                <div className="rounded-xl bg-pinkSoft/20 border border-pinkSoft/60 p-3 space-y-3">
                                  <p className="text-sm font-medium text-ink">
                                    Resend ticket email
                                  </p>
                                  <p className="text-xs text-inkSoft">
                                    Defaults to the checkout email. Change it if
                                    the customer used the wrong address.
                                  </p>
                                  <label className="block text-sm">
                                    <span className="font-medium text-ink">
                                      Send to
                                    </span>
                                    <input
                                      type="email"
                                      className="input-magical mt-1"
                                      value={resendEmailTo}
                                      onChange={(e) =>
                                        setResendEmailTo(e.target.value)
                                      }
                                      placeholder={o.email}
                                      autoComplete="email"
                                    />
                                  </label>
                                  <div className="flex flex-wrap gap-2">
                                    <button
                                      type="button"
                                      className="btn-primary text-sm"
                                      disabled={busy}
                                      onClick={() =>
                                        void run(async () => {
                                          const to =
                                            resendEmailTo.trim() || o.email;
                                          const j = await postAction({
                                            action: "resendOrderEmails",
                                            orderId: o.id,
                                            toEmail: to,
                                          });
                                          if (j) {
                                            setResendOrderId(null);
                                            setResendEmailTo("");
                                            showFlash(
                                              "ok",
                                              `Tickets emailed to ${j.emailed || to}`
                                            );
                                          }
                                        })
                                      }
                                    >
                                      Send tickets
                                    </button>
                                    <button
                                      type="button"
                                      className="btn-secondary text-sm"
                                      onClick={() => {
                                        setResendOrderId(null);
                                        setResendEmailTo("");
                                      }}
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    className="btn-secondary text-sm"
                                    disabled={busy}
                                    onClick={() => {
                                      setResendOrderId(o.id);
                                      setResendEmailTo(o.email);
                                    }}
                                  >
                                    Resend email
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-secondary text-sm text-red-800 border-red-200"
                                    disabled={busy}
                                    onClick={() =>
                                      void run(async () => {
                                        if (
                                          !window.confirm(
                                            `Remove ${o.order_ref} and free those tickets?\n\nThis does not refund in Stripe — do that separately if needed.`
                                          )
                                        ) {
                                          return;
                                        }
                                        const j = await postAction({
                                          action: "cancelOrder",
                                          orderId: o.id,
                                        });
                                        if (j) {
                                          await loadDetail(selectedId);
                                          void loadList();
                                          showFlash(
                                            "ok",
                                            "Order removed — tickets available again"
                                          );
                                        }
                                      })
                                    }
                                  >
                                    Remove / free tickets
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-secondary text-sm"
                                    disabled={busy}
                                    onClick={() =>
                                      void run(async () => {
                                        if (
                                          !window.confirm(
                                            `Mark ${o.order_ref} as refunded?`
                                          )
                                        ) {
                                          return;
                                        }
                                        const j = await postAction({
                                          action: "markOrderRefunded",
                                          orderId: o.id,
                                        });
                                        if (j) {
                                          await loadDetail(selectedId);
                                          void loadList();
                                          showFlash(
                                            "ok",
                                            "Order marked refunded"
                                          );
                                        }
                                      })
                                    }
                                  >
                                    Mark refunded
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                      {orders.length === 0 && (
                        <p className="text-sm text-inkSoft px-1 py-6">
                          No paid orders yet.
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {selectedId && tab === "door" && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap gap-2">
                      <input
                        className="input-magical flex-1 min-w-[200px]"
                        placeholder="Ticket ref e.g. PD-EVT-…"
                        value={checkInRef}
                        onChange={(e) => setCheckInRef(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            (
                              e.currentTarget
                                .nextElementSibling as HTMLButtonElement | null
                            )?.click();
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={busy || !checkInRef.trim()}
                        onClick={() =>
                          void run(async () => {
                            const j = await postAction({
                              action: "checkIn",
                              ticketRef: checkInRef.trim(),
                            });
                            if (j?.ticket) {
                              setCheckInRef("");
                              await loadDetail(selectedId);
                              showFlash(
                                "ok",
                                `Checked in ${j.ticket.ticket_ref}`
                              );
                            }
                          })
                        }
                      >
                        Check in
                      </button>
                    </div>
                    <ul className="max-h-72 overflow-y-auto rounded-xl border border-pinkSoft/60 divide-y divide-pinkSoft/40 text-sm">
                      {tickets
                        .filter((t) => t.status === "valid" || t.status === "used")
                        .map((t) => (
                          <li
                            key={t.id}
                            className="flex justify-between gap-3 px-4 py-2"
                          >
                            <span>
                              <span className="font-mono text-xs">
                                {t.ticket_ref}
                              </span>
                              {" — "}
                              {t.attendee_name || "Guest"}
                            </span>
                            <span className="text-inkSoft text-xs shrink-0">
                              {t.status === "used"
                                ? `In ${
                                    t.checked_in_at
                                      ? new Date(t.checked_in_at).toLocaleTimeString(
                                          "en-GB"
                                        )
                                      : ""
                                  }`
                                : "valid"}
                            </span>
                          </li>
                        ))}
                    </ul>
                  </div>
                )}

                {selectedId && tab === "finance" && (
                  <div className="space-y-5">
                    {finance && (
                      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
                        <Stat
                          label="Ticket revenue"
                          value={pounds(finance.ticketRevenuePence)}
                        />
                        <Stat
                          label="Refunds"
                          value={pounds(finance.refundPence)}
                        />
                        <Stat
                          label="Fees recorded"
                          value={pounds(finance.feePence)}
                        />
                        <Stat
                          label="Expenses"
                          value={pounds(finance.expensePence)}
                        />
                        <Stat
                          label="Profit"
                          value={pounds(finance.profitPence)}
                        />
                      </div>
                    )}

                    <div className="space-y-3">
                      <h3 className="text-sm font-semibold text-ink">Expenses</h3>
                      <ul className="rounded-xl border border-pinkSoft/60 divide-y divide-pinkSoft/40">
                        {expenses.map((ex) => (
                          <li
                            key={ex.id}
                            className="flex justify-between gap-3 px-4 py-2.5 text-sm"
                          >
                            <span>
                              {ex.label} — {pounds(ex.amount_pence)}
                            </span>
                            <button
                              type="button"
                              className="text-xs text-pinkDeep underline"
                              disabled={busy}
                              onClick={() =>
                                void run(async () => {
                                  const j = await postAction({
                                    action: "deleteExpense",
                                    id: ex.id,
                                  });
                                  if (j) {
                                    await loadDetail(selectedId);
                                    showFlash("ok", "Expense removed");
                                  }
                                })
                              }
                            >
                              Remove
                            </button>
                          </li>
                        ))}
                        {expenses.length === 0 && (
                          <li className="px-4 py-4 text-sm text-inkSoft">
                            No expenses recorded.
                          </li>
                        )}
                      </ul>
                      <div className="flex flex-wrap gap-2">
                        <input
                          className="input-magical"
                          placeholder="Label"
                          value={expenseLabel}
                          onChange={(e) => setExpenseLabel(e.target.value)}
                        />
                        <input
                          className="input-magical w-28"
                          placeholder="£"
                          value={expenseAmount}
                          onChange={(e) => setExpenseAmount(e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={busy || !expenseLabel.trim()}
                          onClick={() =>
                            void run(async () => {
                              const j = await postAction({
                                action: "addExpense",
                                eventId: selectedId,
                                label: expenseLabel.trim(),
                                amountPence: Math.round(
                                  Number(expenseAmount) * 100
                                ),
                              });
                              if (j) {
                                setExpenseLabel("");
                                setExpenseAmount("");
                                await loadDetail(selectedId);
                                showFlash("ok", "Expense added");
                              }
                            })
                          }
                        >
                          Add expense
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  hint,
  placeholder,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  hint?: string;
  placeholder?: string;
  disabled?: boolean;
}) {
  return (
    <label className={`block text-sm ${disabled ? "opacity-60" : ""}`}>
      <span className="font-medium text-ink">{label}</span>
      <input
        type={type}
        className="input-magical mt-1"
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
      {hint && <span className="block text-[11px] text-inkSoft mt-1">{hint}</span>}
    </label>
  );
}

function Area({
  label,
  value,
  onChange,
  rows = 3,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
}) {
  return (
    <label className="block text-sm">
      <span className="font-medium text-ink">{label}</span>
      <textarea
        className="input-magical mt-1"
        rows={rows}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-pinkSoft/25 px-3 py-2.5">
      <div className="text-[11px] uppercase tracking-wide text-pinkDeep">
        {label}
      </div>
      <div className="font-display text-lg text-ink mt-0.5">{value}</div>
    </div>
  );
}
