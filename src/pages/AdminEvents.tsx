import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import SEO from "../components/SEO";
import PageHeader from "../components/PageHeader";

const origin = () =>
  typeof window !== "undefined" ? window.location.origin : "";
const fetchOpts: RequestInit = { credentials: "include" };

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
  max_per_order: number;
  remaining?: number;
  active: boolean;
};

type OrderRow = {
  id: string;
  order_ref: string;
  buyer_name: string;
  email: string;
  phone: string;
  quantity: number;
  total_pence: number;
  status: string;
  refund_pence: number | null;
  created_at: string;
};

type TicketRow = {
  id: string;
  ticket_ref: string;
  attendee_name: string | null;
  attendee_age: string | null;
  status: string;
  checked_in_at: string | null;
  order_id: string;
};

type ExpenseRow = {
  id: string;
  label: string;
  amount_pence: number;
  notes: string | null;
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
  locationCity: "",
  venueName: "",
  venueAddress: "",
  eventDate: "",
  startTime: "",
  endTime: "",
  durationMinutes: "120",
  ageGuidance: "",
  adultsRequired: true,
  adultAdmissionNotes: "Accompanying adults are required to stay for the duration of the event.",
  activitiesText: "",
  terms: "",
  cancellationPolicy: "",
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
    activitiesText: acts.join("\n"),
    terms: String(e.terms ?? ""),
    cancellationPolicy: String(e.cancellation_policy ?? ""),
  };
}

function payloadFromForm(f: EventForm) {
  return {
    title: f.title,
    slug: f.slug || undefined,
    summary: f.summary || null,
    description: f.description || null,
    bannerImageUrl: f.bannerImageUrl || null,
    locationCity: f.locationCity,
    venueName: f.venueName || null,
    venueAddress: f.venueAddress || null,
    eventDate: f.eventDate,
    startTime: f.startTime || null,
    endTime: f.endTime || null,
    durationMinutes: Number(f.durationMinutes) || 120,
    ageGuidance: f.ageGuidance || null,
    adultsRequired: f.adultsRequired,
    adultAdmissionNotes: f.adultAdmissionNotes || null,
    activities: f.activitiesText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean),
    terms: f.terms || null,
    cancellationPolicy: f.cancellationPolicy || null,
  };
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
  const [message, setMessage] = useState<string | null>(null);
  const [checkInRef, setCheckInRef] = useState("");
  const [expenseLabel, setExpenseLabel] = useState("");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [ttName, setTtName] = useState("Child ticket");
  const [ttPrice, setTtPrice] = useState("20");
  const [ttCapacity, setTtCapacity] = useState("40");
  const [editingTicketId, setEditingTicketId] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    const r = await fetch(`${origin()}/api/admin/events`, fetchOpts);
    if (r.status === 401) {
      setAuthed(false);
      return;
    }
    if (!r.ok) return;
    const j = (await r.json()) as { events?: EventSummary[] };
    setEvents(j.events ?? []);
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    const r = await fetch(
      `${origin()}/api/admin/events?id=${encodeURIComponent(id)}`,
      fetchOpts
    );
    if (!r.ok) return;
    const j = await r.json();
    setSelectedId(id);
    setForm(formFromEvent(j.event));
    setEventStatus(j.event.status);
    setTicketTypes(j.ticketTypes ?? []);
    setOrders(j.orders ?? []);
    setTickets(j.tickets ?? []);
    setExpenses(j.expenses ?? []);
    setFinance(j.finance ?? null);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch(`${origin()}/api/admin/me`, fetchOpts);
        setAuthed(r.ok);
        if (r.ok) await loadList();
      } finally {
        setSessionChecked(true);
      }
    })();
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
    if (!r.ok) {
      setMessage(j.error || "Action failed");
      return null;
    }
    setMessage(null);
    return j;
  };

  const saveEvent = async () => {
    if (!selectedId) {
      const j = await postAction({
        action: "create",
        ...payloadFromForm(form),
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
        setMessage("Event created as draft");
      }
      return;
    }
    const j = await postAction({
      action: "update",
      id: selectedId,
      ...payloadFromForm(form),
    });
    if (j?.event) {
      await loadList();
      await loadDetail(selectedId);
      setMessage("Saved");
    }
  };

  if (!sessionChecked) {
    return (
      <section className="section-pad bg-white">
        <div className="container-px text-inkSoft text-sm">Loading…</div>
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
            <label className="block text-sm font-medium">Password</label>
            <input
              type="password"
              className="input-magical"
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
            />
            <button type="submit" className="btn-primary w-full justify-center">
              Sign in
            </button>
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

      <section className="section-pad bg-white space-y-10 pb-24">
        <div className="container-px max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            <Link to="/admin/bookings" className="btn-secondary text-sm">
              Party bookings
            </Link>
            <button type="button" className="btn-secondary text-sm" onClick={() => void loadList()}>
              Refresh
            </button>
            <button
              type="button"
              className="btn-primary text-sm"
              onClick={() => {
                setSelectedId(null);
                setForm(emptyForm());
                setTicketTypes([]);
                setOrders([]);
                setTickets([]);
                setExpenses([]);
                setFinance(null);
                setEventStatus("draft");
              }}
            >
              New event
            </button>
          </div>
          <button type="button" className="btn-ghost text-pinkDeep" onClick={() => void logout()}>
            Log out
          </button>
        </div>

        {message && (
          <p className="container-px max-w-6xl mx-auto text-sm text-pinkDeep">{message}</p>
        )}

        <div className="container-px max-w-6xl mx-auto grid lg:grid-cols-[280px_1fr] gap-8">
          <aside className="space-y-2">
            <h2 className="text-sm font-semibold text-ink uppercase tracking-wide">
              All events
            </h2>
            <ul className="space-y-2">
              {events.map((ev) => (
                <li key={ev.id}>
                  <button
                    type="button"
                    onClick={() => void loadDetail(ev.id)}
                    className={`w-full text-left rounded-xl px-3 py-2.5 text-sm border transition-colors ${
                      selectedId === ev.id
                        ? "border-pinkDeep bg-pinkSoft/50"
                        : "border-pinkSoft/60 hover:bg-pinkSoft/30"
                    }`}
                  >
                    <div className="font-medium text-ink">{ev.title}</div>
                    <div className="text-xs text-inkSoft mt-0.5">
                      {ev.event_date} · {ev.location_city} · {ev.status}
                    </div>
                    <div className="text-xs text-inkSoft">
                      {ev.ticketsRemaining ?? "—"}/{ev.ticketCapacity ?? "—"} tickets ·{" "}
                      {pounds(ev.paidRevenuePence ?? 0)}
                    </div>
                  </button>
                </li>
              ))}
              {events.length === 0 && (
                <li className="text-sm text-inkSoft">No events yet.</li>
              )}
            </ul>
          </aside>

          <div className="space-y-8">
            <div className="card-magical p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="heading-display text-xl">
                  {selectedId ? "Edit event" : "Create event"}
                </h2>
                {selectedId && (
                  <span className="text-xs uppercase tracking-wide text-inkSoft">
                    Status: {eventStatus}
                  </span>
                )}
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                {(
                  [
                    ["title", "Title"],
                    ["slug", "Slug (URL)"],
                    ["locationCity", "City"],
                    ["eventDate", "Date (YYYY-MM-DD)"],
                    ["venueName", "Venue name"],
                    ["venueAddress", "Venue address"],
                    ["startTime", "Start time (HH:MM)"],
                    ["endTime", "End time (HH:MM)"],
                    ["durationMinutes", "Duration (minutes)"],
                    ["ageGuidance", "Age guidance"],
                    ["bannerImageUrl", "Banner image URL"],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="block text-sm sm:col-span-1">
                    <span className="font-medium text-ink">{label}</span>
                    <input
                      className="input-magical mt-1"
                      value={form[key]}
                      onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                    />
                  </label>
                ))}
              </div>

              <label className="block text-sm">
                <span className="font-medium">Summary</span>
                <textarea
                  className="input-magical mt-1 min-h-[60px]"
                  value={form.summary}
                  onChange={(e) => setForm({ ...form, summary: e.target.value })}
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium">Description</span>
                <textarea
                  className="input-magical mt-1 min-h-[100px]"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium">Activities (one per line)</span>
                <textarea
                  className="input-magical mt-1 min-h-[120px]"
                  value={form.activitiesText}
                  onChange={(e) => setForm({ ...form, activitiesText: e.target.value })}
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium">Adult admission notes</span>
                <textarea
                  className="input-magical mt-1 min-h-[60px]"
                  value={form.adultAdmissionNotes}
                  onChange={(e) =>
                    setForm({ ...form, adultAdmissionNotes: e.target.value })
                  }
                />
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.adultsRequired}
                  onChange={(e) =>
                    setForm({ ...form, adultsRequired: e.target.checked })
                  }
                />
                Accompanying adults required to stay
              </label>
              <label className="block text-sm">
                <span className="font-medium">Terms</span>
                <textarea
                  className="input-magical mt-1 min-h-[60px]"
                  value={form.terms}
                  onChange={(e) => setForm({ ...form, terms: e.target.value })}
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium">Cancellation policy</span>
                <textarea
                  className="input-magical mt-1 min-h-[60px]"
                  value={form.cancellationPolicy}
                  onChange={(e) =>
                    setForm({ ...form, cancellationPolicy: e.target.value })
                  }
                />
              </label>

              <div className="flex flex-wrap gap-2 pt-2">
                <button type="button" className="btn-primary" onClick={() => void saveEvent()}>
                  {selectedId ? "Save changes" : "Create draft"}
                </button>
                {selectedId && (
                  <>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={async () => {
                        const j = await postAction({ action: "publish", id: selectedId });
                        if (j) {
                          await loadDetail(selectedId);
                          await loadList();
                          setMessage("Published");
                        }
                      }}
                    >
                      Publish
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={async () => {
                        const j = await postAction({ action: "unpublish", id: selectedId });
                        if (j) {
                          await loadDetail(selectedId);
                          await loadList();
                          setMessage("Unpublished (draft)");
                        }
                      }}
                    >
                      Unpublish
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={async () => {
                        const j = await postAction({ action: "duplicate", id: selectedId });
                        if (j?.event) {
                          await loadList();
                          await loadDetail(j.event.id);
                          setMessage("Duplicated as draft");
                        }
                      }}
                    >
                      Duplicate
                    </button>
                    <button
                      type="button"
                      className="btn-ghost text-pinkDeep"
                      onClick={async () => {
                        if (!window.confirm("Cancel this event? Manage refunds on paid orders below."))
                          return;
                        const j = await postAction({ action: "cancelEvent", id: selectedId });
                        if (j) {
                          await loadDetail(selectedId);
                          await loadList();
                          setMessage("Event cancelled");
                        }
                      }}
                    >
                      Cancel event
                    </button>
                  </>
                )}
              </div>
              <p className="text-xs text-inkSoft">
                Publish requires venue name and start time. Leave draft until details are confirmed.
              </p>
            </div>

            {selectedId && (
              <>
                <div className="card-magical p-6 space-y-4">
                  <h3 className="heading-display text-lg">Ticket types</h3>
                  <ul className="text-sm space-y-2">
                    {ticketTypes.map((t) => (
                      <li
                        key={t.id}
                        className="flex flex-wrap justify-between gap-2 border-b border-pinkSoft/40 pb-2"
                      >
                        <span>
                          {t.name} · {pounds(t.price_pence)} · cap {t.capacity} ·{" "}
                          {t.remaining ?? "?"} left
                        </span>
                        <button
                          type="button"
                          className="text-pinkDeep text-xs underline"
                          onClick={() => {
                            setEditingTicketId(t.id);
                            setTtName(t.name);
                            setTtPrice(String(t.price_pence / 100));
                            setTtCapacity(String(t.capacity));
                          }}
                        >
                          Edit
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className="grid sm:grid-cols-3 gap-2">
                    <input
                      className="input-magical"
                      placeholder="Name"
                      value={ttName}
                      onChange={(e) => setTtName(e.target.value)}
                    />
                    <input
                      className="input-magical"
                      placeholder="Price £"
                      value={ttPrice}
                      onChange={(e) => setTtPrice(e.target.value)}
                    />
                    <input
                      className="input-magical"
                      placeholder="Capacity"
                      value={ttCapacity}
                      onChange={(e) => setTtCapacity(e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    className="btn-secondary text-sm"
                    onClick={async () => {
                      const j = await postAction({
                        action: "upsertTicketType",
                        id: editingTicketId || undefined,
                        eventId: selectedId,
                        name: ttName,
                        pricePence: Math.round(Number(ttPrice) * 100),
                        capacity: Math.round(Number(ttCapacity) || 0),
                        maxPerOrder: 6,
                      });
                      if (j) {
                        setEditingTicketId(null);
                        await loadDetail(selectedId);
                      }
                    }}
                  >
                    {editingTicketId ? "Update ticket type" : "Add ticket type"}
                  </button>
                </div>

                {finance && (
                  <div className="card-magical p-6 grid sm:grid-cols-2 lg:grid-cols-5 gap-3 text-sm">
                    <Stat label="Ticket revenue" value={pounds(finance.ticketRevenuePence)} />
                    <Stat label="Refunds" value={pounds(finance.refundPence)} />
                    <Stat label="Fees recorded" value={pounds(finance.feePence)} />
                    <Stat label="Expenses" value={pounds(finance.expensePence)} />
                    <Stat label="Profit" value={pounds(finance.profitPence)} />
                  </div>
                )}

                <div className="card-magical p-6 space-y-3">
                  <div className="flex flex-wrap justify-between gap-2">
                    <h3 className="heading-display text-lg">Orders</h3>
                    <button
                      type="button"
                      className="btn-secondary text-sm"
                      onClick={async () => {
                        const r = await fetch(
                          `${origin()}/api/admin/events?exportAttendees=${encodeURIComponent(selectedId)}`,
                          fetchOpts
                        );
                        if (!r.ok) {
                          setMessage("Export failed");
                          return;
                        }
                        const blob = await r.blob();
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = `attendees-${selectedId.slice(0, 8)}.csv`;
                        a.click();
                        URL.revokeObjectURL(url);
                      }}
                    >
                      Export attendees CSV
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="text-inkSoft border-b border-pinkSoft/50">
                          <th className="py-2 pr-2">Ref</th>
                          <th className="py-2 pr-2">Buyer</th>
                          <th className="py-2 pr-2">Qty</th>
                          <th className="py-2 pr-2">Total</th>
                          <th className="py-2 pr-2">Status</th>
                          <th className="py-2">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {orders.map((o) => (
                          <tr key={o.id} className="border-b border-pinkSoft/30">
                            <td className="py-2 pr-2 font-mono text-xs">{o.order_ref}</td>
                            <td className="py-2 pr-2">
                              {o.buyer_name}
                              <div className="text-xs text-inkSoft">{o.email}</div>
                            </td>
                            <td className="py-2 pr-2">{o.quantity}</td>
                            <td className="py-2 pr-2">{pounds(o.total_pence)}</td>
                            <td className="py-2 pr-2">{o.status}</td>
                            <td className="py-2">
                              {o.status === "paid" && (
                                <button
                                  type="button"
                                  className="text-xs text-pinkDeep underline"
                                  onClick={async () => {
                                    if (!window.confirm(`Mark ${o.order_ref} as refunded?`))
                                      return;
                                    const j = await postAction({
                                      action: "markOrderRefunded",
                                      orderId: o.id,
                                    });
                                    if (j) await loadDetail(selectedId);
                                  }}
                                >
                                  Mark refunded
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {orders.length === 0 && (
                      <p className="text-sm text-inkSoft">No orders yet.</p>
                    )}
                  </div>
                </div>

                <div className="card-magical p-6 space-y-3">
                  <h3 className="heading-display text-lg">Check-in</h3>
                  <div className="flex flex-wrap gap-2">
                    <input
                      className="input-magical flex-1 min-w-[200px]"
                      placeholder="Ticket ref e.g. PD-EVT-…"
                      value={checkInRef}
                      onChange={(e) => setCheckInRef(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={async () => {
                        const j = await postAction({
                          action: "checkIn",
                          ticketRef: checkInRef.trim(),
                        });
                        if (j) {
                          setCheckInRef("");
                          setMessage(`Checked in ${j.ticket.ticket_ref}`);
                          await loadDetail(selectedId);
                        }
                      }}
                    >
                      Check in
                    </button>
                  </div>
                  <ul className="text-xs max-h-48 overflow-y-auto space-y-1">
                    {tickets
                      .filter((t) => t.status === "valid" || t.status === "used")
                      .map((t) => (
                        <li key={t.id} className="flex justify-between gap-2">
                          <span>
                            {t.ticket_ref} — {t.attendee_name || "Guest"}
                          </span>
                          <span className="text-inkSoft">
                            {t.status === "used"
                              ? `In ${t.checked_in_at ? new Date(t.checked_in_at).toLocaleTimeString("en-GB") : ""}`
                              : "valid"}
                          </span>
                        </li>
                      ))}
                  </ul>
                </div>

                <div className="card-magical p-6 space-y-3">
                  <h3 className="heading-display text-lg">Expenses</h3>
                  <ul className="text-sm space-y-1">
                    {expenses.map((ex) => (
                      <li key={ex.id} className="flex justify-between gap-2">
                        <span>
                          {ex.label} — {pounds(ex.amount_pence)}
                        </span>
                        <button
                          type="button"
                          className="text-xs text-pinkDeep underline"
                          onClick={async () => {
                            await postAction({ action: "deleteExpense", id: ex.id });
                            await loadDetail(selectedId);
                          }}
                        >
                          Remove
                        </button>
                      </li>
                    ))}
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
                      onClick={async () => {
                        const j = await postAction({
                          action: "addExpense",
                          eventId: selectedId,
                          label: expenseLabel,
                          amountPence: Math.round(Number(expenseAmount) * 100),
                        });
                        if (j) {
                          setExpenseLabel("");
                          setExpenseAmount("");
                          await loadDetail(selectedId);
                        }
                      }}
                    >
                      Add expense
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </section>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-pinkSoft/25 px-3 py-2">
      <div className="text-[11px] uppercase tracking-wide text-pinkDeep">{label}</div>
      <div className="font-display text-lg text-ink mt-0.5">{value}</div>
    </div>
  );
}
