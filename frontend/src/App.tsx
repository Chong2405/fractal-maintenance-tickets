import { useEffect, useRef, useState, type FormEvent } from "react";
import { Wrench } from "lucide-react";

type User = { id: number; displayName: string; role: "REPORTER" | "OPERATOR" };
type Ticket = {
  id: number;
  title: string;
  assetCode: string;
  description: string;
  status: string;
  reporter: User;
  assignee: User | null;
  createdAt: string;
};
type Event = {
  id: string;
  ticketId: number;
  eventType: string;
  actor: User;
  occurredAt: string;
  previousStatus: string | null;
  newStatus: string | null;
  previousAssignee: User | null;
  newAssignee: User | null;
  comment: string | null;
  diagnosis: string | null;
};

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState("");
  const [message, setMessage] = useState("");
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [selected, setSelected] = useState<Ticket | null>(null);
  const [events, setEvents] = useState<Event[]>([]);
  const [operators, setOperators] = useState<User[]>([]);
  const [title, setTitle] = useState("");
  const [assetCode, setAsset] = useState("");
  const [description, setDescription] = useState("");
  const [comment, setComment] = useState("");
  const [diagnosis, setDiagnosis] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [statusFilter, setStatusFilter] = useState("");
  const [from, setFrom] = useState("");
  const [before, setBefore] = useState("");
  const [notifications, setNotifications] = useState<Event[]>([]);
  const [showBell, setShowBell] = useState(false);
  const [tab, setTab] = useState("PENDING");
  const [startNote, setStartNote] = useState("");
  const [showStart, setShowStart] = useState(false);
  const [assigneeChoice, setAssigneeChoice] = useState("");
  const generation = useRef(0);
  async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
    const response = await fetch("/api" + path, options);
    if (!response.ok) {
      const error = (await response
        .json()
        .catch(() => ({ error: "Request failed" }))) as { error: string };
      if (
        response.status === 401 &&
        path !== "/auth/login" &&
        path !== "/auth/me"
      ) {
        generation.current++;
        setUser(null);
        setTickets([]);
        setSelected(null);
        setEvents([]);
        setToken("");
        setOperators([]);
        setNotifications([]);
        setTitle("");
        setAsset("");
        setDescription("");
        setComment("");
        setDiagnosis("");
        setStatusFilter("");
        setFrom("");
        setBefore("");
        setMessage("Your session has expired. Please sign in again.");
        throw new Error("Your session has expired. Please sign in again.");
      }
      throw new Error(error.error);
    }
    return response.status === 204
      ? (undefined as T)
      : (response.json() as Promise<T>);
  }
  async function proof() {
    const p = await api<{ csrfToken: string }>("/auth/csrf");
    setToken(p.csrfToken);
    return p.csrfToken;
  }
  async function write<T>(
    path: string,
    method: string,
    body: object,
    csrf = token,
  ) {
    try {
      return await api<T>(path, {
        method,
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
        body: JSON.stringify(body),
      });
    } catch (error) {
      if (error instanceof Error && error.message === "Invalid CSRF token") {
        await proof();
        throw new Error(
          "Your security token was refreshed. Please submit again.",
          { cause: error },
        );
      }
      throw error;
    }
  }
  async function refresh(clear = false) {
    const current = generation.current;
    const params = new URLSearchParams();
    if (!clear && statusFilter) params.set("status", statusFilter);
    if (!clear && from)
      params.set("createdFrom", new Date(from + "T00:00:00").toISOString());
    if (!clear && before) {
      const d = new Date(before + "T00:00:00");
      d.setDate(d.getDate() + 1);
      params.set("createdBefore", d.toISOString());
    }
    const [rows, bell] = await Promise.all([
      api<Ticket[]>("/tickets?" + params),
      api<Event[]>("/notifications"),
    ]);
    if (current === generation.current) {
      setTickets(rows);
      setNotifications(bell);
    }
  }
  async function open(ticket: Ticket) {
    const current = generation.current;
    setSelected(ticket);
    const [fresh, history] = await Promise.all([
      api<Ticket>(`/tickets/${ticket.id}`),
      api<Event[]>(`/tickets/${ticket.id}/history`),
    ]);
    if (current === generation.current) {
      setSelected(fresh);
      setEvents(history);
    }
  }
  useEffect(() => {
    let alive = true;
    fetch("/api/auth/me")
      .then(async (r) => {
        if (r.ok) {
          const u = (await r.json()) as User;
          if (alive) setUser(u);
        } else if (r.status !== 401)
          throw new Error("Unable to restore session");
      })
      .catch(() => {
        if (alive) setMessage("Unable to connect. Please try again.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    if (!user) return;
    let alive = true;
    async function load<T>(path: string): Promise<T> {
      const response = await fetch("/api" + path);
      if (!response.ok) throw new Error("Unable to load workspace");
      return response.json() as Promise<T>;
    }
    void Promise.all([
      load<{ csrfToken: string }>("/auth/csrf"),
      load<Ticket[]>("/tickets"),
      user.role === "OPERATOR"
        ? load<User[]>("/operators")
        : Promise.resolve([]),
    ])
      .then(([p, rows, candidates]) => {
        if (alive) {
          setToken(p.csrfToken);
          setTickets(rows);
          setOperators(candidates);
        }
      })
      .catch(() => {
        if (alive) setMessage("Unable to load workspace");
      });
    return () => {
      alive = false;
    };
  }, [user]);
  async function login(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const p = await proof();
      const u = await write<User>(
        "/auth/login",
        "POST",
        { email, password },
        p,
      );
      setPassword("");
      generation.current++;
      setUser(u);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    setBusy(true);
    try {
      await write("/auth/logout", "POST", {});
      generation.current++;
      setUser(null);
      setToken("");
      setTickets([]);
      setSelected(null);
      setEvents([]);
      setOperators([]);
      setNotifications([]);
      setTitle("");
      setAsset("");
      setDescription("");
      setComment("");
      setDiagnosis("");
      setStatusFilter("");
      setFrom("");
      setBefore("");
      setShowBell(false);
      setShowStart(false);
      setStartNote("");
      setAssigneeChoice("");
      setEmail("");
      setPassword("");
      setMessage("");
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function create(e: FormEvent) {
    e.preventDefault();
    if (
      !title.trim() ||
      Array.from(title).length < 3 ||
      Array.from(title).length > 150 ||
      !assetCode.trim() ||
      Array.from(assetCode).length > 100 ||
      !description.trim() ||
      Array.from(description).length < 10 ||
      Array.from(description).length > 2000
    ) {
      setMessage("Check the title, equipment code and description lengths.");
      return;
    }
    setBusy(true);
    try {
      await write("/tickets", "POST", { title, assetCode, description });
      setTitle("");
      setAsset("");
      setDescription("");
      setStatusFilter("");
      setFrom("");
      setBefore("");
      setTab("PENDING");
      await refresh(true);
      setMessage("Ticket created.");
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function action(path: string, method: string, body: object) {
    if (!selected) return;
    setBusy(true);
    try {
      const outcome = await write<{ changed?: boolean }>(path, method, body);
      await refresh();
      const updated = await api<Ticket>(`/tickets/${selected.id}`);
      await open(updated);
      setComment("");
      setDiagnosis("");
      setStartNote("");
      setShowStart(false);
      setMessage(
        outcome?.changed === false
          ? "Already assigned to this operator."
          : "Changes saved.",
      );
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const labels: Record<string, string> = {
    PENDING: "Pending",
    IN_PROGRESS: "In Progress",
    RESOLVED: "Resolved",
  };
  return (
    <main>
      <header className="flex justify-between p-6 bg-white">
        <h1 className="flex gap-3 text-xl">
          <Wrench aria-hidden="true" />
          Maintenance tickets
        </h1>
        {user && (
          <div>
            <button
              type="button"
              onClick={() => {
                setShowBell(!showBell);
                void api<Event[]>("/notifications")
                  .then(setNotifications)
                  .catch((e: Error) => setMessage(e.message));
              }}
            >
              Notifications ({notifications.length})
            </button>{" "}
            {user.displayName} · {user.role}{" "}
            <button disabled={busy} onClick={() => void logout()}>
              Sign Out
            </button>
          </div>
        )}
      </header>
      {message && <p role="status">{message}</p>}
      {loading ? (
        <p>Loading...</p>
      ) : !user ? (
        <section className="max-w-md mx-auto p-8">
          <h2>Sign in</h2>
          <p>Use your local demo account credentials.</p>
          <form onSubmit={(e) => void login(e)}>
            <label>
              Email
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label>
              Password
              <input
                required
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
            >
              {showPassword ? "Hide" : "Show"} password
            </button>
            <button disabled={busy}>Sign in</button>
          </form>
        </section>
      ) : (
        <div
          className="p-6"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              if (showStart) setShowStart(false);
              else setSelected(null);
            }
          }}
        >
          {showBell && (
            <aside aria-label="Notifications">
              {notifications.length ? (
                notifications.map((n) => (
                  <button
                    key={n.id}
                    onClick={() =>
                      void api<Ticket>(`/tickets/${n.ticketId}`)
                        .then(open)
                        .then(() => setShowBell(false))
                        .catch((e: Error) => setMessage(e.message))
                    }
                  >
                    {n.eventType.replaceAll("_", " ")} · {n.actor.displayName}
                  </button>
                ))
              ) : (
                <p>No recent notifications</p>
              )}
            </aside>
          )}
          <h2>Tickets</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (from && before && from > before) {
                setMessage("Start date must not be after end date");
                return;
              }
              void refresh().catch((error: Error) => setMessage(error.message));
            }}
          >
            <label>
              Status
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">All statuses</option>
                {Object.entries(labels).map(([s, l]) => (
                  <option key={s} value={s}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label>
              From
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </label>
            <label>
              Through
              <input
                type="date"
                value={before}
                onChange={(e) => setBefore(e.target.value)}
              />
            </label>
            <button>Apply filters</button>
          </form>
          <div className="mobile-tabs">
            {Object.entries(labels).map(([s, l]) => (
              <button
                key={s}
                onClick={() => setTab(s)}
                aria-pressed={tab === s}
              >
                {l}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-5">
            {user.role === "REPORTER" && (
              <form onSubmit={(e) => void create(e)}>
                <h2>New ticket</h2>
                <label>
                  Title
                  <input
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </label>
                <label>
                  Equipment code
                  <input
                    required
                    value={assetCode}
                    onChange={(e) => setAsset(e.target.value)}
                  />
                </label>
                <label>
                  Description
                  <textarea
                    required
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </label>
                <button disabled={busy}>Create ticket</button>
              </form>
            )}
            {Object.entries(labels).map(([s, label]) => (
              <section
                className={`ticket-lane flex-1 min-w-60 bg-slate-100 p-4 ${(statusFilter || tab) === s ? "active" : ""}`}
                key={s}
              >
                <h3>
                  {label} ({tickets.filter((t) => t.status === s).length})
                </h3>
                {tickets
                  .filter((t) => t.status === s)
                  .map((t) => (
                    <button
                      className="block bg-white p-4 my-3 w-full text-left"
                      key={t.id}
                      onClick={() =>
                        void open(t).catch((e: Error) => setMessage(e.message))
                      }
                    >
                      #{t.id} · {t.title}
                      <br />
                      {t.assetCode} ·{" "}
                      {new Date(t.createdAt).toLocaleDateString()}
                      {user.role === "OPERATOR" && (
                        <>
                          <br />
                          {t.reporter.displayName}
                        </>
                      )}
                      <br />
                      {t.assignee?.displayName ?? "Unassigned"}
                      {t.assignee?.id === user.id ? " (you)" : ""}
                    </button>
                  ))}
                {!tickets.some((t) => t.status === s) && <p>No tickets here</p>}
              </section>
            ))}
          </div>
          {selected && (
            <aside
              className="fixed inset-y-0 right-0 bg-white p-8 shadow-xl overflow-auto"
              role="dialog"
              aria-label="Ticket details"
            >
              <button onClick={() => setSelected(null)}>Close</button>
              <h2>
                #{selected.id} {selected.title}
              </h2>
              <p>
                {labels[selected.status]} · {selected.assetCode}
              </p>
              <p>{selected.description}</p>
              <p>Created: {new Date(selected.createdAt).toLocaleString()}</p>
              <p>Reporter: {selected.reporter.displayName}</p>
              <p>Assignee: {selected.assignee?.displayName ?? "Unassigned"}</p>
              {user.role === "OPERATOR" && selected.status !== "RESOLVED" && (
                <label>
                  Assign operator
                  <select
                    value={assigneeChoice}
                    onChange={(e) => setAssigneeChoice(e.target.value)}
                  >
                    <option value="" disabled>
                      Select operator
                    </option>
                    {operators.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.displayName}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={busy || !assigneeChoice}
                    onClick={() =>
                      void action(`/tickets/${selected.id}/assignee`, "PUT", {
                        operatorId: Number(assigneeChoice),
                      })
                    }
                  >
                    Confirm assignment
                  </button>
                </label>
              )}
              {user.id === selected.assignee?.id &&
                selected.status === "PENDING" && (
                  <button disabled={busy} onClick={() => setShowStart(true)}>
                    Start Work
                  </button>
                )}
              {showStart && (
                <div role="dialog" aria-label="Start work">
                  <label>
                    Optional start note
                    <textarea
                      value={startNote}
                      onChange={(e) => setStartNote(e.target.value)}
                    />
                  </label>
                  <button onClick={() => setShowStart(false)}>Cancel</button>
                  <button
                    disabled={busy}
                    onClick={() =>
                      void action(
                        `/tickets/${selected.id}/transitions`,
                        "POST",
                        {
                          targetStatus: "IN_PROGRESS",
                          ...(startNote.trim() ? { comment: startNote } : {}),
                        },
                      )
                    }
                  >
                    Confirm start
                  </button>
                </div>
              )}
              {user.id === selected.assignee?.id &&
                selected.status === "IN_PROGRESS" && (
                  <div>
                    <label>
                      Diagnosis
                      <textarea
                        value={diagnosis}
                        onChange={(e) => setDiagnosis(e.target.value)}
                      />
                    </label>
                    <button
                      disabled={busy || diagnosis.trim().length < 5}
                      onClick={() =>
                        void action(
                          `/tickets/${selected.id}/transitions`,
                          "POST",
                          { targetStatus: "RESOLVED", diagnosis },
                        )
                      }
                    >
                      Resolve Ticket
                    </button>
                  </div>
                )}
              <h3>History</h3>
              <ol>
                {events.map((event) => (
                  <li key={event.id}>
                    <strong>{event.eventType.replaceAll("_", " ")}</strong> ·{" "}
                    {event.actor.displayName}
                    <p>{event.comment || event.diagnosis}</p>
                    <p>
                      {new Date(event.occurredAt).toLocaleString()}{" "}
                      {event.previousStatus} {event.newStatus}{" "}
                      {event.previousAssignee?.displayName}{" "}
                      {event.newAssignee?.displayName}
                    </p>
                  </li>
                ))}
              </ol>
              <label>
                Comment
                <textarea
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                />
              </label>
              <button
                disabled={busy || !comment.trim()}
                onClick={() =>
                  void action(`/tickets/${selected.id}/comments`, "POST", {
                    comment,
                  })
                }
              >
                Add comment
              </button>
            </aside>
          )}
        </div>
      )}
    </main>
  );
}
