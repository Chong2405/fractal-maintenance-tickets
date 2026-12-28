import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  Wrench,
  Bell,
  Clock,
  CircleDashed,
  CircleCheck,
  Tag,
  ChevronRight,
  Inbox,
  Plus,
} from "lucide-react";
import { localDayBounds } from "./date-filters";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query";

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
type TicketInput = { title: string; assetCode: string; description: string };
class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
class StaleRequest extends Error {}
function bounded(min: number, max: number) {
  return z
    .string()
    .refine(
      (value) =>
        !!value.trim() &&
        Array.from(value).length >= min &&
        Array.from(value).length <= max,
      { message: `Enter ${min} to ${max} nonblank characters` },
    );
}
const createSchema = z.strictObject({
  title: bounded(3, 150),
  assetCode: bounded(1, 100),
  description: bounded(10, 2000),
});
function trapDialogFocus(event: ReactKeyboardEvent<HTMLElement>) {
  if (event.key !== "Tab") return;
  const options = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex="0"]',
    ),
  );
  const first = options[0],
    last = options.at(-1);
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first?.focus();
  }
  event.stopPropagation();
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false },
    mutations: { retry: false },
  },
});
export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Workspace />
    </QueryClientProvider>
  );
}

function Workspace() {
  const queries = useQueryClient();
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
  const {
    register,
    handleSubmit,
    reset,
    setError,
    control,
    formState: { errors },
  } = useForm<TicketInput>({
    defaultValues: { title: "", assetCode: "", description: "" },
  });
  const titleLength = Array.from(
    useWatch({ control, name: "title" }) ?? "",
  ).length;
  const assetLength = Array.from(
    useWatch({ control, name: "assetCode" }) ?? "",
  ).length;
  const descriptionLength = Array.from(
    useWatch({ control, name: "description" }) ?? "",
  ).length;
  const [comment, setComment] = useState("");
  const [diagnosis, setDiagnosis] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [statusFilter, setStatusFilter] = useState("");
  const [from, setFrom] = useState("");
  const [before, setBefore] = useState("");
  const [applied, setApplied] = useState({ status: "", from: "", before: "" });
  const [notifications, setNotifications] = useState<Event[]>([]);
  const [showBell, setShowBell] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [tab, setTab] = useState("PENDING");
  const [startNote, setStartNote] = useState("");
  const [showStart, setShowStart] = useState(false);
  const [showAssign, setShowAssign] = useState(false);
  const [assigneeChoice, setAssigneeChoice] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [filterTarget, setFilterTarget] = useState<"status" | "from">("status");
  const filterDialog = useRef<HTMLFormElement>(null);
  const createDialog = useRef<HTMLFormElement>(null);
  const [retryRestore, setRetryRestore] = useState(0);
  const [workspaceRetry, setWorkspaceRetry] = useState(0);
  const generation = useRef(0);
  const selectionGeneration = useRef(0);
  const drawer = useRef<HTMLElement>(null);
  const boardHeading = useRef<HTMLHeadingElement>(null);
  const emailInput = useRef<HTMLInputElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  function showError(error: unknown) {
    if (!(error instanceof StaleRequest))
      setMessage(error instanceof Error ? error.message : "Request failed");
  }
  async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
    const current = generation.current;
    const response = await fetch("/api" + path, options);
    if (current !== generation.current) throw new StaleRequest();
    if (!response.ok) {
      const error = (await response
        .json()
        .catch(() => ({ error: "Request failed" }))) as { error: string };
      if (current !== generation.current) throw new StaleRequest();
      if (
        response.status === 401 &&
        path !== "/auth/login" &&
        path !== "/auth/me"
      ) {
        generation.current++;
        void queries.cancelQueries();
        queries.clear();
        setUser(null);
        setTickets([]);
        setSelected(null);
        setEvents([]);
        setToken("");
        setOperators([]);
        setNotifications([]);
        reset();
        setComment("");
        setDiagnosis("");
        setStatusFilter("");
        setFrom("");
        setBefore("");
        setApplied({ status: "", from: "", before: "" });
        setShowBell(false);
        setShowAccount(false);
        setShowFilters(false);
        setShowStart(false);
        setShowAssign(false);
        setStartNote("");
        setAssigneeChoice("");
        setPassword("");
        setCreateOpen(false);
        setMessage("Your session has expired. Please sign in again.");
        throw new Error("Your session has expired. Please sign in again.");
      }
      throw new ApiError(response.status, error.error);
    }
    if (response.status === 204) return undefined as T;
    const data = (await response.json()) as T;
    if (current !== generation.current) throw new StaleRequest();
    return data;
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
  async function refresh(clear = false, filters = applied) {
    const current = generation.current;
    const params = new URLSearchParams();
    if (!clear && filters.status) params.set("status", filters.status);
    if (!clear) {
      const bounds = localDayBounds(filters.from, filters.before);
      if (bounds.createdFrom) params.set("createdFrom", bounds.createdFrom);
      if (bounds.createdBefore)
        params.set("createdBefore", bounds.createdBefore);
    }
    const [rows, bell] = await Promise.all([
      queries.fetchQuery({
        queryKey: ["tickets", user?.id, current, params.toString()],
        queryFn: ({ signal }) =>
          api<Ticket[]>("/tickets?" + params, { signal }),
      }),
      queries.fetchQuery({
        queryKey: ["notifications", user?.id, current],
        queryFn: ({ signal }) => api<Event[]>("/notifications", { signal }),
      }),
    ]);
    if (current === generation.current) {
      setTickets(rows);
      setNotifications(bell);
    }
  }
  async function open(ticket: Ticket) {
    const current = generation.current;
    const selection = ++selectionGeneration.current;
    if (!selected && document.activeElement instanceof HTMLElement)
      previousFocus.current = document.activeElement;
    setSelected(ticket);
    const [fresh, history] = await Promise.all([
      queries.fetchQuery({
        queryKey: ["ticket", user?.id, current, ticket.id],
        queryFn: ({ signal }) =>
          api<Ticket>(`/tickets/${ticket.id}`, { signal }),
      }),
      queries.fetchQuery({
        queryKey: ["history", user?.id, current, ticket.id],
        queryFn: ({ signal }) =>
          api<Event[]>(`/tickets/${ticket.id}/history`, { signal }),
      }),
    ]);
    if (
      current === generation.current &&
      selection === selectionGeneration.current
    ) {
      setSelected(fresh);
      setEvents(history);
    }
  }
  const selectedId = selected?.id;
  useEffect(() => {
    if (!selectedId) return;
    const heading = boardHeading.current;
    const prior = previousFocus.current;
    drawer.current?.querySelector<HTMLButtonElement>("button")?.focus();
    return () => {
      if (prior?.isConnected) prior.focus();
      else heading?.focus();
    };
  }, [selectedId]);
  useEffect(() => {
    if (!showAssign && !showStart) return;
    const prior = document.activeElement;
    const nested =
      drawer.current?.querySelector<HTMLElement>('[role="dialog"]');
    nested?.querySelector<HTMLElement>("select, textarea, button")?.focus();
    return () => {
      if (prior instanceof HTMLElement && prior.isConnected) prior.focus();
    };
  }, [showAssign, showStart]);
  useEffect(() => {
    if (!showFilters) return;
    const prior = document.activeElement;
    filterDialog.current
      ?.querySelector<HTMLElement>(`[name="${filterTarget}"]`)
      ?.focus();
    return () => {
      if (prior instanceof HTMLElement && prior.isConnected) prior.focus();
    };
  }, [showFilters, filterTarget]);
  useEffect(() => {
    if (!createOpen) return;
    const prior = document.activeElement;
    createDialog.current
      ?.querySelector<HTMLInputElement>('input[name="title"]')
      ?.focus();
    return () => {
      if (prior instanceof HTMLElement && prior.isConnected) prior.focus();
    };
  }, [createOpen]);
  useEffect(() => {
    if (!selectedId) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (showAssign) setShowAssign(false);
        else if (showStart) setShowStart(false);
        else {
          selectionGeneration.current++;
          setSelected(null);
        }
      }
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [selectedId, showStart, showAssign]);
  useEffect(() => {
    if (
      !loading &&
      !user &&
      message === "Your session has expired. Please sign in again."
    )
      emailInput.current?.focus();
  }, [loading, user, message]);
  useEffect(() => {
    if (
      ![
        "Ticket created.",
        "Changes saved.",
        "Already assigned to this operator.",
      ].includes(message)
    )
      return;
    const timer = window.setTimeout(() => setMessage(""), 3500);
    return () => window.clearTimeout(timer);
  }, [message]);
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
  }, [retryRestore]);
  useEffect(() => {
    if (!user) return;
    let alive = true;
    async function load<T>(path: string): Promise<T> {
      const response = await fetch("/api" + path);
      if (response.status === 401 && alive) {
        generation.current++;
        queries.clear();
        setUser(null);
        setToken("");
        setTickets([]);
        selectionGeneration.current++;
        setSelected(null);
        setEvents([]);
        setOperators([]);
        setNotifications([]);
        reset();
        setComment("");
        setDiagnosis("");
        setStatusFilter("");
        setFrom("");
        setBefore("");
        setApplied({ status: "", from: "", before: "" });
        setShowBell(false);
        setShowAccount(false);
        setShowFilters(false);
        setShowStart(false);
        setShowAssign(false);
        setStartNote("");
        setCreateOpen(false);
        throw new Error("Your session has expired. Please sign in again.");
      }
      if (!response.ok) throw new Error("Unable to load workspace");
      return response.json() as Promise<T>;
    }
    const failed = (error: Error) => {
      if (alive)
        setMessage(
          error instanceof TypeError
            ? "Unable to load workspace"
            : error.message,
        );
    };
    void load<{ csrfToken: string }>("/auth/csrf")
      .then((p) => {
        if (alive) setToken(p.csrfToken);
      })
      .catch(failed);
    void load<Ticket[]>("/tickets")
      .then((rows) => {
        if (alive) setTickets(rows);
      })
      .catch(failed);
    if (user.role === "OPERATOR")
      void load<User[]>("/operators")
        .then((rows) => {
          if (alive) setOperators(rows);
        })
        .catch(failed);
    return () => {
      alive = false;
    };
  }, [user, queries, reset, workspaceRetry]);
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
      showError(e);
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    setBusy(true);
    try {
      await write("/auth/logout", "POST", {});
      generation.current++;
      await queries.cancelQueries();
      queries.clear();
      setUser(null);
      setToken("");
      setTickets([]);
      setSelected(null);
      setEvents([]);
      setOperators([]);
      setNotifications([]);
      reset();
      setComment("");
      setDiagnosis("");
      setStatusFilter("");
      setFrom("");
      setBefore("");
      setApplied({ status: "", from: "", before: "" });
      setShowBell(false);
      setShowAccount(false);
      setShowFilters(false);
      setShowStart(false);
      setShowAssign(false);
      setCreateOpen(false);
      setStartNote("");
      setAssigneeChoice("");
      setEmail("");
      setPassword("");
      setMessage("");
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }
  async function create(input: TicketInput) {
    const parsed = createSchema.safeParse(input);
    if (!parsed.success) {
      let first = true;
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (
          field === "title" ||
          field === "assetCode" ||
          field === "description"
        ) {
          setError(field, { message: issue.message }, { shouldFocus: first });
          first = false;
        }
      }
      return;
    }
    setBusy(true);
    try {
      await write("/tickets", "POST", parsed.data);
      reset();
      setStatusFilter("");
      setFrom("");
      setBefore("");
      setApplied({ status: "", from: "", before: "" });
      setTab("PENDING");
      setCreateOpen(false);
      await refresh(true);
      setMessage("Ticket created.");
    } catch (e) {
      if (e instanceof StaleRequest) return;
      if (e instanceof TypeError) {
        try {
          await refresh();
        } catch {
          /* Keep the draft for manual recovery. */
        }
        setMessage(
          "The result is uncertain. Check the ticket list before submitting again.",
        );
      } else showError(e);
    } finally {
      setBusy(false);
    }
  }
  async function action(path: string, method: string, body: object) {
    if (!selected) return;
    const selection = selectionGeneration.current;
    setBusy(true);
    try {
      const outcome = await write<{ changed?: boolean }>(path, method, body);
      await queries.invalidateQueries();
      await refresh();
      const updated = await api<Ticket>(`/tickets/${selected.id}`);
      if (selection === selectionGeneration.current) await open(updated);
      setComment("");
      setDiagnosis("");
      setStartNote("");
      setShowStart(false);
      setShowAssign(false);
      setMessage(
        outcome?.changed === false
          ? "Already assigned to this operator."
          : "Changes saved.",
      );
    } catch (e) {
      if (e instanceof StaleRequest) return;
      setMessage(
        e instanceof TypeError
          ? "The result is uncertain. Review the ticket and history before retrying."
          : (e as Error).message,
      );
      if (
        (e instanceof ApiError && (e.status === 403 || e.status === 409)) ||
        e instanceof TypeError
      ) {
        try {
          await queries.invalidateQueries();
          await refresh();
          const updated = await api<Ticket>(`/tickets/${selected.id}`);
          if (selection === selectionGeneration.current) await open(updated);
        } catch {
          /* Preserve the draft and report the original error. */
        }
      }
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
          <span className="brand-icon">
            <Wrench aria-hidden="true" />
          </span>
          Maintenance tickets
        </h1>
        {user && (
          <div className="account-controls">
            <button
              type="button"
              aria-label={`Notifications (${notifications.length})`}
              onClick={() => {
                setShowBell(!showBell);
                void api<Event[]>("/notifications")
                  .then(setNotifications)
                  .catch(showError);
              }}
              className="bell-button"
            >
              <Bell aria-hidden="true" />
              <span className="bell-label">
                Notifications ({notifications.length})
              </span>
            </button>
            <span className="identity-name">
              {user.displayName} · {user.role}
            </span>
            <button
              className="account-trigger"
              aria-label={`Account menu ${user.displayName
                .split(" ")
                .map((word) => word[0])
                .join("")
                .slice(0, 2)}`}
              aria-expanded={showAccount}
              onClick={() => setShowAccount(!showAccount)}
            >
              {user.displayName
                .split(" ")
                .map((word) => word[0])
                .join("")
                .slice(0, 2)}
            </button>
            <button
              className={`sign-out ${showAccount ? "is-open" : ""}`}
              disabled={busy || !token}
              onClick={() => void logout()}
            >
              Sign Out
            </button>
          </div>
        )}
      </header>
      {message && (
        <p role="status">
          {message}{" "}
          {user && message === "Unable to load workspace" && (
            <button
              type="button"
              onClick={() => {
                setMessage("");
                setWorkspaceRetry((value) => value + 1);
              }}
            >
              Retry
            </button>
          )}
        </p>
      )}
      {loading ? (
        <p>Loading...</p>
      ) : !user ? (
        <section className="sign-in max-w-md mx-auto p-8">
          <h2>Sign in</h2>
          <p>Use your local demo account credentials.</p>
          <form onSubmit={(e) => void login(e)}>
            <label>
              Email
              <input
                ref={emailInput}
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
            <button className="sign-in-submit" disabled={busy}>
              Sign in
            </button>
          </form>
          {message === "Unable to connect. Please try again." && (
            <button
              type="button"
              onClick={() => {
                setMessage("");
                setLoading(true);
                setRetryRestore((value) => value + 1);
              }}
            >
              Retry connection
            </button>
          )}
        </section>
      ) : (
        <div
          className="p-6"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              if (showFilters) setShowFilters(false);
              else if (createOpen) setCreateOpen(false);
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
                        .catch(showError)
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
          <div className="workspace-toolbar">
            <h2 ref={boardHeading} tabIndex={-1}>
              {user.role === "REPORTER" ? "My tickets" : "All tickets"}
            </h2>
            <div>
              <button
                className="toolbar-button"
                onClick={() => {
                  setFilterTarget("status");
                  setShowFilters(true);
                }}
              >
                {applied.status ? labels[applied.status] : "All statuses"}
              </button>{" "}
              <button
                className="toolbar-button"
                onClick={() => {
                  setFilterTarget("from");
                  setShowFilters(true);
                }}
              >
                Date range
              </button>
            </div>
          </div>
          {showFilters && (
            <form
              ref={filterDialog}
              role="dialog"
              aria-modal="true"
              aria-label="Filter tickets"
              className="filter-dialog"
              onKeyDown={trapDialogFocus}
              onSubmit={(e) => {
                e.preventDefault();
                if (from && before && from > before) {
                  setMessage("Start date must not be after end date");
                  return;
                }
                const next = { status: statusFilter, from, before };
                void refresh(false, next)
                  .then(() => {
                    setApplied(next);
                    setShowFilters(false);
                  })
                  .catch(showError);
              }}
            >
              <label>
                Status
                <select
                  name="status"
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
                  name="from"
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
              <button
                type="button"
                onClick={() => {
                  const next = { status: "", from: "", before: "" };
                  setStatusFilter("");
                  setFrom("");
                  setBefore("");
                  void refresh(false, next)
                    .then(() => {
                      setApplied(next);
                      setShowFilters(false);
                    })
                    .catch(showError);
                }}
              >
                Clear filters
              </button>
              <button type="button" onClick={() => setShowFilters(false)}>
                Cancel
              </button>
            </form>
          )}
          {!applied.status && (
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
          )}
          {user.role === "REPORTER" && (
            <button
              className="creation-trigger"
              onClick={() => setCreateOpen(true)}
            >
              <Plus aria-hidden="true" /> New ticket
            </button>
          )}
          <div className="flex flex-wrap gap-5">
            {user.role === "REPORTER" && (
              <form
                ref={createDialog}
                className={`creation-form ${createOpen ? "is-open" : ""}`}
                role={createOpen ? "dialog" : undefined}
                aria-label={createOpen ? "New ticket" : undefined}
                aria-modal={createOpen ? true : undefined}
                onKeyDown={createOpen ? trapDialogFocus : undefined}
                onSubmit={(e) => void handleSubmit(create)(e)}
                noValidate
              >
                <h2>New ticket</h2>
                <button
                  className="creation-trigger"
                  type="button"
                  onClick={() => setCreateOpen(false)}
                >
                  Close
                </button>
                <label>
                  Title
                  <input
                    {...register("title")}
                    aria-label="Title"
                    aria-invalid={!!errors.title}
                    aria-describedby="title-help"
                  />
                  <small id="title-help">
                    {errors.title?.message ?? `${titleLength}/150`}
                  </small>
                </label>
                <label>
                  Equipment or asset code
                  <input
                    {...register("assetCode")}
                    aria-label="Equipment or asset code"
                    aria-invalid={!!errors.assetCode}
                    aria-describedby="asset-help"
                  />
                  <small id="asset-help">
                    {errors.assetCode?.message ?? `${assetLength}/100`}
                  </small>
                </label>
                <label>
                  Description
                  <textarea
                    {...register("description")}
                    aria-label="Description"
                    aria-invalid={!!errors.description}
                    aria-describedby="description-help"
                  />
                  <small id="description-help">
                    {errors.description?.message ?? `${descriptionLength}/2000`}
                  </small>
                </label>
                <button disabled={busy || !token}>Create ticket</button>
              </form>
            )}
            {Object.entries(labels)
              .filter(([s]) => !applied.status || s === applied.status)
              .map(([s, label]) => (
                <section
                  className={`ticket-lane flex-1 min-w-60 bg-slate-100 p-4 ${(applied.status || tab) === s ? "active" : ""}`}
                  key={s}
                >
                  <h3>
                    <span className={`status-pill status-${s}`}>
                      {s === "PENDING" ? (
                        <Clock />
                      ) : s === "IN_PROGRESS" ? (
                        <CircleDashed />
                      ) : (
                        <CircleCheck />
                      )}
                      {label}
                    </span>{" "}
                    {tickets.filter((t) => t.status === s).length}
                  </h3>
                  {tickets
                    .filter((t) => t.status === s)
                    .map((t) => (
                      <button
                        className="block bg-white p-4 my-3 w-full text-left"
                        key={t.id}
                        onClick={() => void open(t).catch(showError)}
                      >
                        <span className="card-meta">
                          <span>#{t.id}</span>
                          <span>
                            {new Date(t.createdAt).toLocaleDateString()}
                          </span>
                        </span>
                        <strong className="card-title">{t.title}</strong>
                        <span className={`asset-tag status-${s}`}>
                          <Tag aria-hidden="true" />
                          {t.assetCode}
                        </span>
                        {user.role === "OPERATOR" && (
                          <>
                            <br />
                            {t.reporter.displayName}
                          </>
                        )}
                        <span className="card-assignee">
                          {t.assignee?.displayName ?? "Unassigned"}
                          {t.assignee?.id === user.id ? " (you)" : ""}
                          <ChevronRight aria-hidden="true" />
                        </span>
                      </button>
                    ))}
                  {!tickets.some((t) => t.status === s) && (
                    <p className="empty-lane">
                      <Inbox aria-hidden="true" />
                      No tickets here
                    </p>
                  )}
                </section>
              ))}
          </div>
          {selected && (
            <aside
              ref={drawer}
              className="fixed inset-y-0 right-0 bg-white p-8 shadow-xl overflow-auto"
              role="dialog"
              aria-modal="true"
              aria-label="Ticket details"
              onKeyDown={(event) => {
                if (event.key !== "Tab") return;
                const focusable = Array.from(
                  event.currentTarget.querySelectorAll<HTMLElement>(
                    'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex="0"]',
                  ),
                );
                const first = focusable[0],
                  last = focusable.at(-1);
                if (event.shiftKey && document.activeElement === first) {
                  event.preventDefault();
                  last?.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                  event.preventDefault();
                  first?.focus();
                }
              }}
            >
              <button
                onClick={() => {
                  selectionGeneration.current++;
                  setSelected(null);
                }}
              >
                Close
              </button>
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
                <div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setShowAssign(true)}
                  >
                    Assign operator
                  </button>
                  {showAssign && (
                    <div
                      role="dialog"
                      aria-label="Assign operator"
                      aria-modal="true"
                      onKeyDown={trapDialogFocus}
                    >
                      <label>
                        Choose operator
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
                      </label>
                      <button
                        type="button"
                        onClick={() => setAssigneeChoice(String(user.id))}
                      >
                        Select me
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowAssign(false)}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={busy || !token || !assigneeChoice}
                        onClick={() =>
                          void action(
                            `/tickets/${selected.id}/assignee`,
                            "PUT",
                            {
                              operatorId: Number(assigneeChoice),
                            },
                          )
                        }
                      >
                        Confirm assignment
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={busy || !token}
                    onClick={() =>
                      void action(`/tickets/${selected.id}/assignee`, "PUT", {
                        operatorId: user.id,
                      })
                    }
                  >
                    Assign to me
                  </button>
                </div>
              )}
              {user.id === selected.assignee?.id &&
                selected.status === "PENDING" && (
                  <button disabled={busy} onClick={() => setShowStart(true)}>
                    Start Work
                  </button>
                )}
              {showStart && (
                <div
                  role="dialog"
                  aria-label="Start work"
                  aria-modal="true"
                  onKeyDown={trapDialogFocus}
                >
                  <label>
                    Optional start note
                    <textarea
                      value={startNote}
                      onChange={(e) => setStartNote(e.target.value)}
                    />
                  </label>
                  <button onClick={() => setShowStart(false)}>Cancel</button>
                  <button
                    disabled={
                      busy ||
                      !token ||
                      (!!startNote &&
                        (!startNote.trim() ||
                          Array.from(startNote).length > 1000))
                    }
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
                      disabled={
                        busy ||
                        !token ||
                        !diagnosis.trim() ||
                        Array.from(diagnosis).length < 5 ||
                        Array.from(diagnosis).length > 2000
                      }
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
                    {event.comment && <p>{event.comment}</p>}
                    {event.diagnosis && (
                      <p className="diagnosis">
                        <strong>Diagnosis</strong>
                        <br />
                        {event.diagnosis}
                      </p>
                    )}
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
                disabled={
                  busy ||
                  !token ||
                  !comment.trim() ||
                  Array.from(comment).length > 1000
                }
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
