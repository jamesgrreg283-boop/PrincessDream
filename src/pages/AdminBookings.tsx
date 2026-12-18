import { useCallback, useEffect, useMemo, useState, Fragment } from "react";
import { Link } from "react-router-dom";
import SEO from "../components/SEO";
import PageHeader from "../components/PageHeader";
import { PACKAGES } from "../data/packages";
import { CHARACTERS, characterLabelForSlug } from "../data/characters";

const origin = () =>
  typeof window !== "undefined" ? window.location.origin : "";

const fetchOpts: RequestInit = { credentials: "include" };

const PARTY_START_TIMES: { value: string; label: string }[] = (() => {
  const opts: { value: string; label: string }[] = [];
  for (let m = 9 * 60; m <= 18 * 60; m += 15) {
    const h24 = Math.floor(m / 60);
    const min = m % 60;
    const value = `${String(h24).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
    const period = h24 >= 12 ? "pm" : "am";
    const h12 = ((h24 + 11) % 12) + 1;
    opts.push({ value, label: `${h12}:${String(min).padStart(2, "0")} ${period}` });
  }
  return opts;
})();

/** Matches server “full bookable day” block (9am–6pm grid). */
const BLOCK_WHOLE_DAY_START = "09:00";
const BLOCK_WHOLE_DAY_END = "18:00";
/** Whole-day blocks saved before hours were extended. */
const LEGACY_BLOCK_WHOLE_DAY_END = "16:00";

function blockIsWholeDay(bl: BlockRow): boolean {
  return (
    bl.party_start_time === BLOCK_WHOLE_DAY_START &&
    (bl.party_end_time === BLOCK_WHOLE_DAY_END ||
      bl.party_end_time === LEGACY_BLOCK_WHOLE_DAY_END)
  );
}

function formatBlockWhen(bl: BlockRow): string {
  if (bl.party_end_date && bl.party_end_date !== bl.party_date) {
    return `${bl.party_date} → ${bl.party_end_date}`;
  }
  return bl.party_date;
}

function formatBlockCoverage(bl: BlockRow): string {
  if (blockIsWholeDay(bl)) return "Whole day (unbookable)";
  if (!bl.party_end_time || bl.party_end_time === bl.party_start_time) {
    return `${bl.party_start_time} only`;
  }
  return `${bl.party_start_time} – ${bl.party_end_time}`;
}

type BookingRow = {
  id: string;
  parent_name: string;
  email: string;
  phone: string;
  child_name: string;
  child_age: string;
  party_date: string;
  party_start_time: string;
  address: string;
  postcode: string | null;
  selected_character: string;
  extra_character: string | null;
  num_children: number | null;
  selected_package: string;
  total_price: number;
  deposit_amount: number;
  remaining_balance: number;
  notes: string | null;
  status: string;
  stripe_session_id: string | null;
  stripe_payment_intent_id: string | null;
  created_at: string;
};

type BlockRow = {
  id: string;
  party_date: string;
  party_end_date: string | null;
  party_start_time: string;
  party_end_time: string | null;
  notes: string | null;
  created_at: string;
};

type ManualForm = {
  parentName: string;
  email: string;
  phone: string;
  childName: string;
  childAge: string;
  partyDate: string;
  partyTime: string;
  address: string;
  postcode: string;
  character: string;
  extraCharacter: string;
  packageSlug: string;
  numChildren: string;
  specialRequests: string;
  adminNotes: string;
};

const emptyManual: ManualForm = {
  parentName: "",
  email: "",
  phone: "",
  childName: "",
  childAge: "",
  partyDate: "",
  partyTime: "",
  address: "",
  postcode: "",
  character: "",
  extraCharacter: "",
  packageSlug: PACKAGES[1]?.slug ?? "1-hour-party",
  numChildren: "",
  specialRequests: "",
  adminNotes: "",
};

type EditForm = Omit<ManualForm, "specialRequests" | "adminNotes"> & { notes: string };

function editFormFromBooking(b: BookingRow): EditForm {
  return {
    parentName: b.parent_name ?? "",
    email: b.email ?? "",
    phone: b.phone ?? "",
    childName: b.child_name ?? "",
    childAge: b.child_age === "—" ? "" : (b.child_age ?? ""),
    partyDate: b.party_date ?? "",
    partyTime: b.party_start_time ?? "",
    address: b.address ?? "",
    postcode: b.postcode ?? "",
    character: b.selected_character ?? "",
    extraCharacter: b.extra_character ?? "",
    packageSlug: b.selected_package ?? "",
    numChildren: b.num_children != null ? String(b.num_children) : "",
    notes: b.notes ?? "",
  };
}

function paymentLabel(b: BookingRow): string {
  if (b.status === "cancelled") return "—";
  if (b.status === "confirmed") {
    return b.stripe_payment_intent_id ? "Stripe payment received" : "Confirmed (manual)";
  }
  if (b.stripe_session_id) return "Awaiting payment";
  return "Pending hold";
}

function gbp(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(Number(n))) return "—";
  return `£${Number(n)}`;
}

function packageName(slug: string): string {
  return PACKAGES.find((p) => p.slug === slug)?.name ?? slug;
}

function formatPartyDate(iso: string): string {
  if (!iso) return "—";
  try {
    return new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function partyKey(b: BookingRow): string {
  return `${b.party_date}T${b.party_start_time || "00:00"}`;
}

export default function AdminBookings() {
  const [sessionChecked, setSessionChecked] = useState(false);
  const [authed, setAuthed] = useState(false);
  const [passwordInput, setPasswordInput] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [bookings, setBookings] = useState<BookingRow[] | null>(null);
  const [blocks, setBlocks] = useState<BlockRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [manual, setManual] = useState<ManualForm>(emptyManual);
  const [manualMsg, setManualMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusDrafts, setStatusDrafts] = useState<Record<string, string>>({});
  const [blockForm, setBlockForm] = useState({
    partyDate: "",
    partyEndDate: "",
    partyTime: "",
    partyEndTime: "",
    notes: "",
    wholeDays: true,
  });
  const [blockMsg, setBlockMsg] = useState<string | null>(null);
  const [bookingDeleteConfirmId, setBookingDeleteConfirmId] = useState<string | null>(null);
  const [crmFilter, setCrmFilter] = useState<"upcoming" | "past" | "cancelled" | "all">(
    "upcoming"
  );
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<EditForm | null>(null);
  const [editMsg, setEditMsg] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);

  const [testPkg, setTestPkg] = useState("30-minute-appearance");
  const [testEmail, setTestEmail] = useState("");
  const [testBookingId, setTestBookingId] = useState("");
  const [testMarkSent, setTestMarkSent] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  const characterOptions = useMemo(
    () => [
      ...CHARACTERS.map((c) => ({ value: c.slug, label: c.name })),
      { value: "surprise", label: "Surprise me!" },
    ],
    []
  );

  const today = todayISO();

  const sortedBookings = useMemo(() => {
    const list = [...(bookings ?? [])];
    list.sort((a, b) => {
      const ka = partyKey(a);
      const kb = partyKey(b);
      if (ka !== kb) return ka.localeCompare(kb);
      return a.created_at.localeCompare(b.created_at);
    });
    return list;
  }, [bookings]);

  const filteredBookings = useMemo(() => {
    return sortedBookings.filter((b) => {
      if (crmFilter === "cancelled") return b.status === "cancelled";
      if (crmFilter === "upcoming") {
        return b.status !== "cancelled" && b.party_date >= today;
      }
      if (crmFilter === "past") {
        return b.status !== "cancelled" && b.party_date < today;
      }
      return true;
    });
  }, [sortedBookings, crmFilter, today]);

  const stats = useMemo(() => {
    const upcomingConfirmed = sortedBookings.filter(
      (b) => b.status === "confirmed" && b.party_date >= today
    );
    const upcomingAll = sortedBookings.filter(
      (b) => b.status !== "cancelled" && b.party_date >= today
    );
    const deposits = upcomingConfirmed.reduce((s, b) => s + (Number(b.deposit_amount) || 0), 0);
    const due = upcomingConfirmed.reduce((s, b) => s + (Number(b.remaining_balance) || 0), 0);
    return {
      upcomingCount: upcomingAll.length,
      confirmedUpcoming: upcomingConfirmed.length,
      deposits,
      due,
      expected: deposits + due,
    };
  }, [sortedBookings, today]);

  const loadAll = useCallback(async () => {
    setLoadError(null);
    setBookings(null);
    setBlocks(null);
    try {
      const [rb, rs] = await Promise.all([
        fetch(`${origin()}/api/bookings`, { ...fetchOpts }),
        fetch(`${origin()}/api/blocked-slots`, { ...fetchOpts }),
      ]);
      if (!rb.ok) {
        const j = (await rb.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error || `Bookings HTTP ${rb.status}`);
      }
      if (!rs.ok) {
        const j = (await rs.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error || `Blocks HTTP ${rs.status}`);
      }
      const bJson = (await rb.json()) as { bookings: BookingRow[] };
      const sJson = (await rs.json()) as { blocks: BlockRow[] };
      const list = bJson.bookings ?? [];
      setBookings(list);
      const drafts: Record<string, string> = {};
      for (const b of list) drafts[b.id] = b.status;
      setStatusDrafts(drafts);
      setBlocks(sJson.blocks ?? []);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Failed to load");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const r = await fetch(`${origin()}/api/admin/me`, { ...fetchOpts });
        const j = (await r.json()) as { ok?: boolean };
        if (!cancelled && j.ok) setAuthed(true);
      } catch {
        /* */
      } finally {
        if (!cancelled) setSessionChecked(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!authed) return;
    const id = requestAnimationFrame(() => {
      void loadAll();
    });
    return () => cancelAnimationFrame(id);
  }, [authed, loadAll]);

  const login = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setLoginError(null);
    try {
      const r = await fetch(`${origin()}/api/admin/login`, {
        method: "POST",
        ...fetchOpts,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: passwordInput }),
      });
      if (!r.ok) {
        setLoginError("Incorrect password.");
        return;
      }
      setPasswordInput("");
      setAuthed(true);
      void loadAll();
    } catch {
      setLoginError("Could not reach server.");
    }
  };

  const logout = async () => {
    try {
      await fetch(`${origin()}/api/admin/logout`, { method: "POST", ...fetchOpts });
    } catch {
      /* still clear UI */
    }
    setAuthed(false);
    setBookings(null);
    setBlocks(null);
  };

  const saveStatus = async (id: string) => {
    const status = statusDrafts[id];
    if (!status) return;
    try {
      const r = await fetch(`${origin()}/api/bookings`, {
        method: "PATCH",
        ...fetchOpts,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        window.alert(j.error || `Update failed (${r.status})`);
        return;
      }
      void loadAll();
    } catch {
      window.alert("Network error");
    }
  };

  const startEdit = (b: BookingRow) => {
    setEditingId(b.id);
    setEditForm(editFormFromBooking(b));
    setEditMsg(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditForm(null);
    setEditMsg(null);
  };

  const saveEdit = async (ev: React.FormEvent, force = false) => {
    ev.preventDefault();
    if (!editingId || !editForm) return;
    setEditMsg(null);
    setEditSaving(true);
    try {
      const r = await fetch(`${origin()}/api/bookings`, {
        method: "PATCH",
        ...fetchOpts,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: editingId, details: editForm, force }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string; conflict?: boolean };
      if (r.status === 409 && j.conflict && !force) {
        if (
          window.confirm(
            `${j.error ?? "That slot clashes with another booking."}\n\nSave the change anyway?`
          )
        ) {
          setEditSaving(false);
          await saveEdit(ev, true);
        }
        return;
      }
      if (!r.ok) {
        setEditMsg(j.error || `Could not save (${r.status})`);
        return;
      }
      cancelEdit();
      void loadAll();
    } catch {
      setEditMsg("Network error.");
    } finally {
      setEditSaving(false);
    }
  };

  const resendEmail = async (id: string) => {
    try {
      const r = await fetch(`${origin()}/api/send-confirmation-email`, {
        method: "POST",
        ...fetchOpts,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: id }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        window.alert(j.error || `Send failed (${r.status})`);
        return;
      }
      window.alert("Confirmation emails sent.");
    } catch {
      window.alert("Network error");
    }
  };

  const sendTestConfirmationEmail = async () => {
    const em = testEmail.trim();
    if (!em) {
      window.alert("Enter a test customer email.");
      return;
    }
    setTestBusy(true);
    setTestResult(null);
    try {
      const bid = testBookingId.trim();
      const r = await fetch(`${origin()}/api/send-confirmation-email`, {
        method: "POST",
        ...fetchOpts,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "test",
          customerEmail: em,
          ...(bid ? { bookingId: bid } : { packageSlug: testPkg }),
          markAsSent: testMarkSent && Boolean(bid),
        }),
      });
      const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
      setTestResult(JSON.stringify(j, null, 2));
    } catch {
      setTestResult(JSON.stringify({ error: "Network error" }, null, 2));
    } finally {
      setTestBusy(false);
    }
  };

  const submitManual = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setManualMsg(null);
    setSaving(true);
    try {
      const res = await fetch(`${origin()}/api/bookings`, {
        method: "POST",
        ...fetchOpts,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          parentName: manual.parentName,
          email: manual.email,
          phone: manual.phone,
          childName: manual.childName,
          childAge: manual.childAge,
          partyDate: manual.partyDate,
          partyTime: manual.partyTime,
          address: manual.address,
          postcode: manual.postcode,
          character: manual.character,
          extraCharacter: manual.extraCharacter,
          packageSlug: manual.packageSlug,
          numChildren: manual.numChildren,
          specialRequests: manual.specialRequests,
          notes: manual.adminNotes || undefined,
        }),
      });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setManualMsg(j.error || `Could not save (${res.status})`);
        return;
      }
      setManualMsg("Booking saved.");
      setManual(emptyManual);
      void loadAll();
    } catch {
      setManualMsg("Network error.");
    } finally {
      setSaving(false);
    }
  };

  const deleteBooking = async (id: string) => {
    try {
      const r = await fetch(`${origin()}/api/bookings?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
        ...fetchOpts,
      });
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        window.alert(j.error || `Delete failed (${r.status})`);
        return;
      }
      setBookingDeleteConfirmId(null);
      void loadAll();
    } catch {
      window.alert("Network error");
    }
  };

  const addBlock = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setBlockMsg(null);
    const whole = blockForm.wholeDays;
    let partyTime: string;
    let partyEndTime: string | undefined;
    if (whole) {
      partyTime = BLOCK_WHOLE_DAY_START;
      partyEndTime = BLOCK_WHOLE_DAY_END;
    } else {
      partyTime = blockForm.partyTime;
      if (!partyTime) {
        setBlockMsg("Choose a start time, or turn on “Block whole days”.");
        return;
      }
      partyEndTime = blockForm.partyEndTime.trim() || undefined;
    }
    try {
      const r = await fetch(`${origin()}/api/blocked-slots`, {
        method: "POST",
        ...fetchOpts,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          partyDate: blockForm.partyDate,
          partyEndDate: blockForm.partyEndDate.trim() || undefined,
          partyTime,
          partyEndTime,
          notes: blockForm.notes || undefined,
        }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        setBlockMsg(j.error || `Could not block (${r.status})`);
        return;
      }
      setBlockMsg("Saved. Those dates/times are hidden on the public booking form.");
      setBlockForm({
        partyDate: "",
        partyEndDate: "",
        partyTime: "",
        partyEndTime: "",
        notes: "",
        wholeDays: true,
      });
      void loadAll();
    } catch {
      setBlockMsg("Network error.");
    }
  };

  const deleteBlock = async (id: string) => {
    if (!window.confirm("Remove this block?")) return;
    try {
      const r = await fetch(`${origin()}/api/blocked-slots?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
        ...fetchOpts,
      });
      if (!r.ok) {
        window.alert("Could not remove block");
        return;
      }
      void loadAll();
    } catch {
      window.alert("Network error");
    }
  };

  if (!sessionChecked) {
    return (
      <section className="section-pad bg-white">
        <div className="container-px max-w-xl mx-auto text-sm text-inkSoft">Loading…</div>
      </section>
    );
  }

  if (!authed) {
    return (
      <>
        <SEO
          title="Admin — Bookings"
          description="Staff-only booking list."
          path="/admin/bookings"
          noindex
        />
        <PageHeader
          eyebrow="Staff"
          title="Admin sign-in"
          subtitle="Enter the admin password configured on the server (ADMIN_PASSWORD)."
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
            <label className="block text-sm font-medium text-ink mb-2">Password</label>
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
          </form>
        </section>
      </>
    );
  }

  return (
    <>
      <SEO
        title="Admin — Bookings"
        description="Staff-only booking list."
        path="/admin/bookings"
        noindex
      />
      <PageHeader
        eyebrow="Staff"
        title="Bookings"
        subtitle="Upcoming parties, revenue, and full booking details — plus manual entries, blocked dates, and test emails."
      />

      <section className="section-pad bg-white space-y-12 pb-24">
        <div className="container-px max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary" onClick={() => void loadAll()}>
              Refresh
            </button>
            <Link to="/admin/events" className="btn-secondary">
              Events management
            </Link>
          </div>
          <button
            type="button"
            className="btn-ghost text-pinkDeep font-medium"
            onClick={() => void logout()}
          >
            Log out
          </button>
        </div>

        <div className="container-px max-w-6xl mx-auto card-magical p-6 sm:p-8 space-y-4 border-2 border-dashed border-pinkSoft/70 bg-pinkSoft/15">
          <h2 className="heading-display text-xl text-ink">Test confirmation emails</h2>
          <p className="text-sm text-inkSoft max-w-2xl">
            Sends the <strong>same</strong> admin and customer templates as the live Stripe webhook via
            Resend, with <strong className="text-ink">[TEST]</strong> in the subject lines. No payment and
            no booking status change. Optional: set <code className="text-xs bg-white/80 px-1 rounded">confirmation_emails_sent_at</code> only when using an existing booking ID and the checkbox below.
          </p>
          <div className="grid sm:grid-cols-2 gap-4 max-w-3xl">
            <div className="space-y-2">
              <label className="block text-sm font-medium text-ink">Package (synthetic data)</label>
              <select
                className="input-magical w-full"
                value={testPkg}
                disabled={Boolean(testBookingId.trim())}
                onChange={(e) => setTestPkg(e.target.value)}
              >
                {PACKAGES.map((p) => (
                  <option key={p.slug} value={p.slug}>
                    {p.name}
                  </option>
                ))}
              </select>
              <p className="text-xs text-inkSoft">
                Disabled when an existing booking ID is set — that row supplies the package.
              </p>
            </div>
            <div className="space-y-2">
              <label className="block text-sm font-medium text-ink">Test customer email</label>
              <input
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                className="input-magical w-full"
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
              />
            </div>
          </div>
          <div className="max-w-3xl space-y-2">
            <label className="block text-sm font-medium text-ink">
              Existing booking ID <span className="font-normal text-inkSoft">(optional)</span>
            </label>
            <input
              type="text"
              placeholder="uuid from table above — leave empty for synthetic sample"
              className="input-magical w-full font-mono text-sm"
              value={testBookingId}
              onChange={(e) => setTestBookingId(e.target.value)}
            />
          </div>
          <label className="flex items-start gap-2 max-w-3xl cursor-pointer">
            <input
              type="checkbox"
              className="mt-1 rounded border-pinkSoft"
              checked={testMarkSent}
              onChange={(e) => setTestMarkSent(e.target.checked)}
              disabled={!testBookingId.trim()}
            />
            <span className="text-sm text-inkSoft">
              Set <strong className="text-ink">confirmation_emails_sent_at</strong> on this booking after
              both emails succeed (only when an existing booking ID is used).
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="btn-primary"
              disabled={testBusy}
              onClick={() => void sendTestConfirmationEmail()}
            >
              {testBusy ? "Sending…" : "Send test confirmation email"}
            </button>
          </div>
          {testResult && (
            <pre className="text-xs bg-ink/5 border border-pinkSoft/40 rounded-xl p-4 overflow-x-auto max-h-80 text-ink">
              {testResult}
            </pre>
          )}
        </div>

        {loadError && (
          <div className="container-px max-w-6xl mx-auto p-4 rounded-xl bg-red-50 border border-red-200 text-red-900 text-sm">
            {loadError}
          </div>
        )}

        <div className="container-px max-w-7xl mx-auto">
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-4">
            <div>
              <h2 className="heading-display text-xl">Bookings CRM</h2>
              <p className="text-sm text-inkSoft mt-1">
                Upcoming parties first by date. Open a row for full contact, address, and payment
                details.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["upcoming", "Upcoming"],
                  ["past", "Past"],
                  ["cancelled", "Cancelled"],
                  ["all", "All"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setCrmFilter(id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                    crmFilter === id
                      ? "bg-pinkDeep text-white border-pinkDeep"
                      : "bg-white text-inkSoft border-pinkSoft hover:border-pinkDeep"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
            <div className="card-magical p-4">
              <p className="text-[11px] uppercase tracking-wider text-inkSoft font-cinzel">
                Upcoming parties
              </p>
              <p className="font-display text-3xl text-ink mt-1">{stats.upcomingCount}</p>
              <p className="text-xs text-inkSoft mt-1">
                {stats.confirmedUpcoming} confirmed
              </p>
            </div>
            <div className="card-magical p-4">
              <p className="text-[11px] uppercase tracking-wider text-inkSoft font-cinzel">
                Paid online
              </p>
              <p className="font-display text-3xl text-ink mt-1">{gbp(stats.deposits)}</p>
              <p className="text-xs text-inkSoft mt-1">Confirmed upcoming</p>
            </div>
            <div className="card-magical p-4">
              <p className="text-[11px] uppercase tracking-wider text-inkSoft font-cinzel">
                Cash to entertainer
              </p>
              <p className="font-display text-3xl text-ink mt-1">{gbp(stats.due)}</p>
                <p className="text-xs text-inkSoft mt-1">Due on the day</p>
            </div>
            <div className="card-magical p-4">
              <p className="text-[11px] uppercase tracking-wider text-inkSoft font-cinzel">
                Expected total
              </p>
              <p className="font-display text-3xl accent-text mt-1">{gbp(stats.expected)}</p>
              <p className="text-xs text-inkSoft mt-1">Deposits + remaining</p>
            </div>
          </div>

          <div className="overflow-x-auto card-magical p-4 sm:p-6">
            <table className="min-w-full text-sm text-left">
              <thead>
                <tr className="border-b border-pinkSoft text-inkSoft">
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Time</th>
                  <th className="py-2 pr-3">Family</th>
                  <th className="py-2 pr-3">Package</th>
                  <th className="py-2 pr-3">Princess</th>
                  <th className="py-2 pr-3">Kids</th>
                  <th className="py-2 pr-3">Due</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredBookings.map((b) => {
                  const open = expandedId === b.id;
                  const extra = b.extra_character
                    ? characterLabelForSlug(b.extra_character)
                    : null;
                  return (
                    <Fragment key={b.id}>
                      <tr className="border-b border-pinkSoft/60 align-top">
                        <td className="py-2 pr-3 whitespace-nowrap">
                          {formatPartyDate(b.party_date)}
                        </td>
                        <td className="py-2 pr-3 whitespace-nowrap">{b.party_start_time}</td>
                        <td className="py-2 pr-3">
                          <div className="font-medium">{b.parent_name}</div>
                          <div className="text-xs text-inkSoft">{b.child_name}</div>
                        </td>
                        <td className="py-2 pr-3 text-xs">{packageName(b.selected_package)}</td>
                        <td className="py-2 pr-3 text-xs">
                          {characterLabelForSlug(b.selected_character)}
                          {extra && (
                            <div className="text-pinkDeep mt-0.5">+ {extra}</div>
                          )}
                        </td>
                        <td className="py-2 pr-3">{b.num_children ?? "—"}</td>
                        <td className="py-2 pr-3 whitespace-nowrap">
                          <div className="font-medium">{gbp(b.remaining_balance)}</div>
                          <div className="text-[11px] text-inkSoft">
                            Total {gbp(b.total_price)} · Dep {gbp(b.deposit_amount)}
                          </div>
                        </td>
                        <td className="py-2 pr-3">
                          <select
                            className="input-magical py-2 text-xs min-w-[8rem]"
                            value={statusDrafts[b.id] ?? b.status}
                            onChange={(e) =>
                              setStatusDrafts((d) => ({ ...d, [b.id]: e.target.value }))
                            }
                          >
                            <option value="pending">pending</option>
                            <option value="confirmed">confirmed</option>
                            <option value="cancelled">cancelled</option>
                          </select>
                          <div className="text-[11px] text-inkSoft mt-1">{paymentLabel(b)}</div>
                        </td>
                        <td className="py-2 pr-3 space-y-1">
                          <button
                            type="button"
                            className="block text-xs text-pinkDeep underline"
                            onClick={() => setExpandedId(open ? null : b.id)}
                          >
                            {open ? "Hide details" : "Details"}
                          </button>
                          <button
                            type="button"
                            className="block text-xs text-pinkDeep underline"
                            onClick={() => (editingId === b.id ? cancelEdit() : startEdit(b))}
                          >
                            {editingId === b.id ? "Close edit" : "Edit details"}
                          </button>
                          <button
                            type="button"
                            className="block text-xs text-pinkDeep underline"
                            onClick={() => void saveStatus(b.id)}
                          >
                            Save status
                          </button>
                          {b.status === "confirmed" && (
                            <button
                              type="button"
                              className="block text-xs text-inkSoft underline"
                              onClick={() => void resendEmail(b.id)}
                            >
                              Resend emails
                            </button>
                          )}
                          {bookingDeleteConfirmId === b.id ? (
                            <div className="mt-2 pt-2 border-t border-pinkSoft/50 space-y-1">
                              <p className="text-xs text-amber-900 font-medium">
                                Delete this booking?
                              </p>
                              <div className="flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  className="text-xs font-semibold text-red-700 underline"
                                  onClick={() => void deleteBooking(b.id)}
                                >
                                  Confirm delete
                                </button>
                                <button
                                  type="button"
                                  className="text-xs text-inkSoft underline"
                                  onClick={() => setBookingDeleteConfirmId(null)}
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="block text-xs text-red-700/90 underline mt-1"
                              onClick={() => setBookingDeleteConfirmId(b.id)}
                            >
                              Delete booking
                            </button>
                          )}
                        </td>
                      </tr>
                      {open && (
                        <tr className="bg-pinkSoft/20 border-b border-pinkSoft/60">
                          <td colSpan={9} className="py-3 px-3 text-xs text-ink">
                            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                              <p>
                                <span className="text-inkSoft">Phone: </span>
                                <a href={`tel:${b.phone}`} className="text-pinkDeep underline">
                                  {b.phone}
                                </a>
                              </p>
                              <p>
                                <span className="text-inkSoft">Email: </span>
                                <a href={`mailto:${b.email}`} className="text-pinkDeep underline break-all">
                                  {b.email}
                                </a>
                              </p>
                              <p>
                                <span className="text-inkSoft">Address: </span>
                                {[b.address, b.postcode].filter(Boolean).join(", ") || "—"}
                              </p>
                              <p>
                                <span className="text-inkSoft">Extra princess: </span>
                                {extra ?? "None"}
                              </p>
                              <p>
                                <span className="text-inkSoft">Payment: </span>
                                {paymentLabel(b)}
                              </p>
                              <p>
                                <span className="text-inkSoft">Booked: </span>
                                {b.created_at
                                  ? new Date(b.created_at).toLocaleString("en-GB")
                                  : "—"}
                              </p>
                              {b.notes && (
                                <p className="sm:col-span-2 lg:col-span-3 whitespace-pre-wrap">
                                  <span className="text-inkSoft">Notes: </span>
                                  {b.notes}
                                </p>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                      {editingId === b.id && editForm && (
                        <tr className="bg-white border-b border-pinkSoft/60">
                          <td colSpan={9} className="py-4 px-3">
                            <form
                              onSubmit={(ev) => void saveEdit(ev)}
                              className="space-y-4 max-w-4xl"
                              noValidate
                            >
                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <h3 className="font-display text-lg">Edit booking details</h3>
                                <p className="text-xs text-inkSoft">
                                  Online payment stays at {gbp(b.deposit_amount)}. Changing the package or
                                  extra princess recalculates the cash due to the entertainer.
                                </p>
                              </div>
                              {editMsg && (
                                <p className="text-sm text-pinkDeep" role="status">
                                  {editMsg}
                                </p>
                              )}
                              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                <EditField label="Party date">
                                  <input
                                    type="date"
                                    className="input-magical py-2 text-sm"
                                    value={editForm.partyDate}
                                    onChange={(e) =>
                                      setEditForm((f) => f && { ...f, partyDate: e.target.value })
                                    }
                                  />
                                </EditField>
                                <EditField label="Start time">
                                  <select
                                    className="input-magical py-2 text-sm"
                                    value={editForm.partyTime}
                                    onChange={(e) =>
                                      setEditForm((f) => f && { ...f, partyTime: e.target.value })
                                    }
                                  >
                                    {!PARTY_START_TIMES.some((t) => t.value === editForm.partyTime) && (
                                      <option value={editForm.partyTime}>{editForm.partyTime}</option>
                                    )}
                                    {PARTY_START_TIMES.map((t) => (
                                      <option key={t.value} value={t.value}>
                                        {t.label}
                                      </option>
                                    ))}
                                  </select>
                                </EditField>
                                <EditField label="Package">
                                  <select
                                    className="input-magical py-2 text-sm"
                                    value={editForm.packageSlug}
                                    onChange={(e) =>
                                      setEditForm((f) => f && { ...f, packageSlug: e.target.value })
                                    }
                                  >
                                    {PACKAGES.map((p) => (
                                      <option key={p.slug} value={p.slug}>
                                        {p.name} — £{p.price}
                                      </option>
                                    ))}
                                  </select>
                                </EditField>
                                <EditField label="Princess">
                                  <select
                                    className="input-magical py-2 text-sm"
                                    value={editForm.character}
                                    onChange={(e) =>
                                      setEditForm((f) => {
                                        if (!f) return f;
                                        const character = e.target.value;
                                        const extraCharacter =
                                          f.extraCharacter === character ? "" : f.extraCharacter;
                                        return { ...f, character, extraCharacter };
                                      })
                                    }
                                  >
                                    {characterOptions.map((c) => (
                                      <option key={c.value} value={c.value}>
                                        {c.label}
                                      </option>
                                    ))}
                                  </select>
                                </EditField>
                                <EditField label="Extra princess">
                                  <select
                                    className="input-magical py-2 text-sm"
                                    value={editForm.extraCharacter}
                                    onChange={(e) =>
                                      setEditForm((f) => f && { ...f, extraCharacter: e.target.value })
                                    }
                                  >
                                    <option value="">None</option>
                                    {characterOptions
                                      .filter((c) => c.value !== editForm.character)
                                      .map((c) => (
                                        <option key={`edit-extra-${c.value}`} value={c.value}>
                                          {c.label}
                                        </option>
                                      ))}
                                  </select>
                                </EditField>
                                <EditField label="# children">
                                  <input
                                    type="number"
                                    min={1}
                                    className="input-magical py-2 text-sm"
                                    value={editForm.numChildren}
                                    onChange={(e) =>
                                      setEditForm((f) => f && { ...f, numChildren: e.target.value })
                                    }
                                  />
                                </EditField>
                                <EditField label="Parent name">
                                  <input
                                    className="input-magical py-2 text-sm"
                                    value={editForm.parentName}
                                    onChange={(e) =>
                                      setEditForm((f) => f && { ...f, parentName: e.target.value })
                                    }
                                  />
                                </EditField>
                                <EditField label="Email">
                                  <input
                                    type="email"
                                    className="input-magical py-2 text-sm"
                                    value={editForm.email}
                                    onChange={(e) =>
                                      setEditForm((f) => f && { ...f, email: e.target.value })
                                    }
                                  />
                                </EditField>
                                <EditField label="Phone">
                                  <input
                                    className="input-magical py-2 text-sm"
                                    value={editForm.phone}
                                    onChange={(e) =>
                                      setEditForm((f) => f && { ...f, phone: e.target.value })
                                    }
                                  />
                                </EditField>
                                <EditField label="Child name">
                                  <input
                                    className="input-magical py-2 text-sm"
                                    value={editForm.childName}
                                    onChange={(e) =>
                                      setEditForm((f) => f && { ...f, childName: e.target.value })
                                    }
                                  />
                                </EditField>
                                <EditField label="Child age">
                                  <input
                                    className="input-magical py-2 text-sm"
                                    value={editForm.childAge}
                                    onChange={(e) =>
                                      setEditForm((f) => f && { ...f, childAge: e.target.value })
                                    }
                                  />
                                </EditField>
                                <EditField label="Postcode">
                                  <input
                                    className="input-magical py-2 text-sm"
                                    value={editForm.postcode}
                                    onChange={(e) =>
                                      setEditForm((f) => f && { ...f, postcode: e.target.value })
                                    }
                                  />
                                </EditField>
                                <div className="sm:col-span-2 lg:col-span-3">
                                  <EditField label="Address">
                                    <input
                                      className="input-magical py-2 text-sm"
                                      value={editForm.address}
                                      onChange={(e) =>
                                        setEditForm((f) => f && { ...f, address: e.target.value })
                                      }
                                    />
                                  </EditField>
                                </div>
                                <div className="sm:col-span-2 lg:col-span-3">
                                  <EditField label="Notes">
                                    <textarea
                                      rows={4}
                                      className="input-magical py-2 text-sm"
                                      value={editForm.notes}
                                      onChange={(e) =>
                                        setEditForm((f) => f && { ...f, notes: e.target.value })
                                      }
                                    />
                                  </EditField>
                                </div>
                              </div>
                              <p className="text-xs text-inkSoft">
                                A note recording what changed (e.g. old date → new date) is added
                                automatically. Use &ldquo;Resend emails&rdquo; afterwards if the
                                customer should get updated confirmation details.
                              </p>
                              <div className="flex flex-wrap gap-3">
                                <button
                                  type="submit"
                                  disabled={editSaving}
                                  className="btn-primary text-sm py-2.5 px-6 disabled:opacity-60"
                                >
                                  {editSaving ? "Saving…" : "Save changes"}
                                </button>
                                <button
                                  type="button"
                                  onClick={cancelEdit}
                                  className="btn-secondary text-sm py-2.5 px-6"
                                >
                                  Cancel
                                </button>
                              </div>
                            </form>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
            {bookings && filteredBookings.length === 0 && (
              <p className="text-inkSoft text-sm py-6 text-center">
                No bookings in this view.
              </p>
            )}
          </div>
        </div>

        <div className="container-px max-w-6xl mx-auto">
          <h2 className="heading-display text-xl mb-3">Block dates on the public form</h2>
          <p className="text-sm text-inkSoft mb-4 max-w-xl">
            <strong className="text-ink">Whole days</strong> is the default: pick the first day, optionally
            a last day for a holiday week, and save — no times needed. Turn it off only if you need to
            block part of a day (e.g. one afternoon).
          </p>
          <div className="grid lg:grid-cols-2 gap-8">
            <form onSubmit={addBlock} className="card-magical p-6 space-y-4 max-w-md">
              <h3 className="font-display text-lg">Add a block</h3>
              {blockMsg && <p className="text-sm text-pinkDeep">{blockMsg}</p>}

              <label className="flex items-start gap-3 cursor-pointer rounded-xl border border-pinkSoft/80 bg-pinkSoft/10 p-3">
                <input
                  type="checkbox"
                  className="mt-1 w-4 h-4 rounded border-pinkBlush text-pinkDeep"
                  checked={blockForm.wholeDays}
                  onChange={(e) =>
                    setBlockForm((f) => ({
                      ...f,
                      wholeDays: e.target.checked,
                      ...(e.target.checked ? { partyTime: "", partyEndTime: "" } : {}),
                    }))
                  }
                />
                <span className="text-sm text-ink leading-snug">
                  <strong className="font-semibold">Block whole days</strong> — the same hours the
                  booking form normally offers (9:00 am–6:00 pm) are closed on every day in the range.
                </span>
              </label>

              <div>
                <label className="block text-xs font-medium text-inkSoft mb-1">First day</label>
                <input
                  type="date"
                  required
                  className="input-magical"
                  value={blockForm.partyDate}
                  onChange={(e) => setBlockForm((f) => ({ ...f, partyDate: e.target.value }))}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-inkSoft mb-1">
                  Last day <span className="font-normal text-inkSoft">(leave blank = one day only)</span>
                </label>
                <input
                  type="date"
                  className="input-magical"
                  min={blockForm.partyDate || undefined}
                  value={blockForm.partyEndDate}
                  onChange={(e) => setBlockForm((f) => ({ ...f, partyEndDate: e.target.value }))}
                />
              </div>

              {!blockForm.wholeDays && (
                <div className="space-y-3 pt-1 border-t border-pinkSoft/60">
                  <p className="text-xs text-inkSoft">Part of the day only:</p>
                  <div>
                    <label className="block text-xs font-medium text-inkSoft mb-1">From</label>
                    <select
                      required={!blockForm.wholeDays}
                      className="input-magical"
                      value={blockForm.partyTime}
                      onChange={(e) => setBlockForm((f) => ({ ...f, partyTime: e.target.value }))}
                    >
                      <option value="">Select start</option>
                      {PARTY_START_TIMES.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-inkSoft mb-1">
                      To <span className="font-normal">(optional — one slot if empty)</span>
                    </label>
                    <select
                      className="input-magical"
                      value={blockForm.partyEndTime}
                      onChange={(e) => setBlockForm((f) => ({ ...f, partyEndTime: e.target.value }))}
                    >
                      <option value="">Same as “From”</option>
                      {PARTY_START_TIMES.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-inkSoft mb-1">Note (optional)</label>
                <input
                  className="input-magical"
                  placeholder="e.g. Summer break"
                  value={blockForm.notes}
                  onChange={(e) => setBlockForm((f) => ({ ...f, notes: e.target.value }))}
                />
              </div>
              <button type="submit" className="btn-secondary w-full sm:w-auto">
                Save block
              </button>
            </form>

            <div className="card-magical p-6 overflow-x-auto">
              <h3 className="font-display text-lg mb-3">Current blocks</h3>
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="border-b border-pinkSoft text-inkSoft text-left">
                    <th className="py-2 pr-2">When</th>
                    <th className="py-2 pr-2">What’s blocked</th>
                    <th className="py-2 pr-2">Note</th>
                    <th className="py-2 pr-2" />
                  </tr>
                </thead>
                <tbody>
                  {(blocks ?? []).map((bl) => (
                    <tr key={bl.id} className="border-b border-pinkSoft/50">
                      <td className="py-2 pr-2 whitespace-nowrap align-top">{formatBlockWhen(bl)}</td>
                      <td className="py-2 pr-2 align-top text-ink">{formatBlockCoverage(bl)}</td>
                      <td className="py-2 pr-2 text-inkSoft text-xs max-w-[12rem] align-top">
                        {bl.notes ?? "—"}
                      </td>
                      <td className="py-2 pr-2 align-top">
                        <button
                          type="button"
                          className="text-xs text-pinkDeep underline"
                          onClick={() => void deleteBlock(bl.id)}
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {blocks && blocks.length === 0 && (
                <p className="text-inkSoft text-sm py-4">No manual blocks.</p>
              )}
            </div>
          </div>
        </div>

        <div className="container-px max-w-6xl mx-auto">
          <h2 className="heading-display text-xl mb-4">Add manual booking</h2>
          <form
            onSubmit={submitManual}
            className="card-magical p-6 sm:p-8 space-y-4 max-w-3xl"
            noValidate
          >
            {manualMsg && (
              <p className="text-sm text-pinkDeep" role="status">
                {manualMsg}
              </p>
            )}
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-ink mb-2">Parent name</label>
                <input
                  className="input-magical"
                  value={manual.parentName}
                  onChange={(e) => setManual((m) => ({ ...m, parentName: e.target.value }))}
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-ink mb-2">Email</label>
                <input
                  type="email"
                  className="input-magical"
                  value={manual.email}
                  onChange={(e) => setManual((m) => ({ ...m, email: e.target.value }))}
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-ink mb-2">Phone</label>
                <input
                  className="input-magical"
                  value={manual.phone}
                  onChange={(e) => setManual((m) => ({ ...m, phone: e.target.value }))}
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-ink mb-2">Child name</label>
                <input
                  className="input-magical"
                  value={manual.childName}
                  onChange={(e) => setManual((m) => ({ ...m, childName: e.target.value }))}
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-ink mb-2">Child age</label>
                <input
                  className="input-magical"
                  value={manual.childAge}
                  onChange={(e) => setManual((m) => ({ ...m, childAge: e.target.value }))}
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-ink mb-2">Party date</label>
                <input
                  type="date"
                  className="input-magical"
                  value={manual.partyDate}
                  onChange={(e) => setManual((m) => ({ ...m, partyDate: e.target.value }))}
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-ink mb-2">Start time</label>
                <select
                  className="input-magical"
                  value={manual.partyTime}
                  onChange={(e) => setManual((m) => ({ ...m, partyTime: e.target.value }))}
                  required
                >
                  <option value="">Select time</option>
                  {PARTY_START_TIMES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-ink mb-2">Princess</label>
                <select
                  className="input-magical"
                  value={manual.character}
                  onChange={(e) =>
                    setManual((m) => {
                      const character = e.target.value;
                      const extraCharacter =
                        m.extraCharacter === character ? "" : m.extraCharacter;
                      return { ...m, character, extraCharacter };
                    })
                  }
                  required
                >
                  <option value="">Choose</option>
                  {characterOptions.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-ink mb-2">
                  Extra princess (optional / required if &gt;20 children)
                </label>
                <select
                  className="input-magical"
                  value={manual.extraCharacter}
                  onChange={(e) => setManual((m) => ({ ...m, extraCharacter: e.target.value }))}
                >
                  <option value="">None</option>
                  {characterOptions
                    .filter((c) => c.value !== manual.character)
                    .map((c) => (
                    <option key={`extra-${c.value}`} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-ink mb-2">Package</label>
                <select
                  className="input-magical"
                  value={manual.packageSlug}
                  onChange={(e) => setManual((m) => ({ ...m, packageSlug: e.target.value }))}
                  required
                >
                  {PACKAGES.map((p) => (
                    <option key={p.slug} value={p.slug}>
                      {p.name} — £{p.price}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-ink mb-2">Address</label>
                <input
                  className="input-magical"
                  value={manual.address}
                  onChange={(e) => setManual((m) => ({ ...m, address: e.target.value }))}
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-ink mb-2">Postcode</label>
                <input
                  className="input-magical"
                  placeholder="e.g. CV2 5EJ"
                  value={manual.postcode}
                  onChange={(e) => setManual((m) => ({ ...m, postcode: e.target.value }))}
                  required
                />
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-ink mb-2"># children (optional)</label>
                <input
                  className="input-magical"
                  value={manual.numChildren}
                  onChange={(e) => setManual((m) => ({ ...m, numChildren: e.target.value }))}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-ink mb-2">Admin notes</label>
                <input
                  className="input-magical"
                  placeholder="e.g. Booked via Instagram"
                  value={manual.adminNotes}
                  onChange={(e) => setManual((m) => ({ ...m, adminNotes: e.target.value }))}
                />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-ink mb-2">Special requests (optional)</label>
              <textarea
                className="input-magical resize-none"
                rows={3}
                value={manual.specialRequests}
                onChange={(e) => setManual((m) => ({ ...m, specialRequests: e.target.value }))}
              />
            </div>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving ? "Saving…" : "Save manual booking"}
            </button>
          </form>
        </div>
      </section>
    </>
  );
}

function EditField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-inkSoft mb-1">{label}</span>
      {children}
    </label>
  );
}
