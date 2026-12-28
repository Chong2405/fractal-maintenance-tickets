// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "./App";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("signs in with session proof and loads the reporter workspace", async () => {
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, options?: RequestInit) => {
      const path = String(input);
      if (path === "/api/auth/me") return new Response(null, { status: 401 });
      if (path === "/api/auth/csrf")
        return Response.json({ csrfToken: "fixture-proof" });
      if (path === "/api/auth/login") {
        expect(options?.headers).toMatchObject({
          "X-CSRF-Token": "fixture-proof",
        });
        expect(JSON.parse(String(options?.body))).toEqual({
          email: "alex@example.test",
          password: "fixture",
        });
        return Response.json({
          id: 1,
          displayName: "Alex Reed",
          role: "REPORTER",
        });
      }
      if (path === "/api/tickets" || path === "/api/notifications")
        return Response.json([]);
      return Response.json({ error: "Unexpected request" }, { status: 500 });
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  render(<App />);
  fireEvent.change(await screen.findByLabelText("Email"), {
    target: { value: "alex@example.test" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "fixture" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  await screen.findByText(/Alex Reed/);
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/tickets"));
  expect(screen.getByRole("heading", { name: "New ticket" })).toBeTruthy();
});

it("shows a safe error when sign-in fails", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/auth/me")
        return new Response(null, { status: 401 });
      if (String(input) === "/api/auth/csrf")
        return Response.json({ csrfToken: "fixture-proof" });
      return Response.json(
        { error: "Invalid email or password" },
        { status: 401 },
      );
    }),
  );
  render(<App />);
  fireEvent.change(await screen.findByLabelText("Email"), {
    target: { value: "alex@example.test" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "wrong" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  await screen.findByRole("status");
  expect(screen.getByRole("status").textContent).toContain(
    "Invalid email or password",
  );
});

it("validates blank ticket fields without sending a creation request", async () => {
  const mock = vi.fn(
    async (input: RequestInfo | URL, options?: RequestInit) => {
      if (options?.method === "POST") throw new Error("Unexpected write");
      if (String(input) === "/api/auth/me")
        return Response.json({
          id: 1,
          displayName: "Alex Reed",
          role: "REPORTER",
        });
      if (String(input) === "/api/auth/csrf")
        return Response.json({ csrfToken: "fixture-proof" });
      if (String(input) === "/api/tickets") return Response.json([]);
      return Response.json([]);
    },
  );
  vi.stubGlobal("fetch", mock);
  render(<App />);
  await screen.findByRole("button", { name: "Create ticket" });
  await waitFor(() =>
    expect(
      (
        screen.getByRole("button", {
          name: "Create ticket",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
  fireEvent.click(screen.getByRole("button", { name: "Create ticket" }));
  await waitFor(() =>
    expect(screen.getByLabelText("Title").getAttribute("aria-invalid")).toBe(
      "true",
    ),
  );
  expect(
    mock.mock.calls.some(([, options]) => options?.method === "POST"),
  ).toBe(false);
});

it("clears the workspace after the server confirms sign out", async () => {
  const mock = vi.fn(
    async (input: RequestInfo | URL, options?: RequestInit) => {
      const path = String(input);
      if (path === "/api/auth/me")
        return Response.json({
          id: 1,
          displayName: "Alex Reed",
          role: "REPORTER",
        });
      if (path === "/api/auth/csrf")
        return Response.json({ csrfToken: "fixture-proof" });
      if (path === "/api/auth/logout") {
        expect(options?.headers).toMatchObject({
          "X-CSRF-Token": "fixture-proof",
        });
        return new Response(null, { status: 204 });
      }
      return Response.json([]);
    },
  );
  vi.stubGlobal("fetch", mock);
  render(<App />);
  await screen.findByText(/Alex Reed/);
  await waitFor(() => expect(mock).toHaveBeenCalledWith("/api/auth/csrf"));
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "Sign Out" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  fireEvent.click(screen.getByRole("button", { name: "Sign Out" }));
  await screen.findByRole("button", { name: "Sign in" });
  expect(screen.queryByText(/Alex Reed/)).toBeNull();
  expect(screen.queryByRole("heading", { name: "New ticket" })).toBeNull();
});

it("clears the workspace and focuses email when a restored session expires", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path === "/api/auth/me")
        return Response.json({
          id: 1,
          displayName: "Alex Reed",
          role: "REPORTER",
        });
      if (path === "/api/auth/csrf")
        return Response.json({ csrfToken: "fixture-proof" });
      if (path === "/api/tickets")
        return Response.json(
          { error: "Authentication required" },
          { status: 401 },
        );
      return Response.json([]);
    }),
  );
  render(<App />);
  await screen.findByText("Your session has expired. Please sign in again.");
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByLabelText("Email")),
  );
  expect(screen.queryByText(/Alex Reed/)).toBeNull();
});

it("refreshes invalid CSRF proof without replaying the user's write", async () => {
  let writes = 0,
    proofs = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, options?: RequestInit) => {
      const path = String(input);
      if (path === "/api/auth/me")
        return Response.json({
          id: 1,
          displayName: "Alex Reed",
          role: "REPORTER",
        });
      if (path === "/api/auth/csrf") {
        proofs++;
        return Response.json({ csrfToken: "fixture-proof" });
      }
      if (path === "/api/tickets" && options?.method === "POST") {
        writes++;
        return Response.json({ error: "Invalid CSRF token" }, { status: 403 });
      }
      return Response.json([]);
    }),
  );
  render(<App />);
  fireEvent.change(await screen.findByLabelText("Title"), {
    target: { value: "Printer offline" },
  });
  fireEvent.change(screen.getByLabelText("Equipment or asset code"), {
    target: { value: "P-12" },
  });
  fireEvent.change(screen.getByLabelText("Description"), {
    target: { value: "Printer stops after starting." },
  });
  await waitFor(() => expect(proofs).toBeGreaterThan(0));
  await waitFor(() =>
    expect(
      (
        screen.getByRole("button", {
          name: "Create ticket",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
  fireEvent.click(screen.getByRole("button", { name: "Create ticket" }));
  await screen.findByText(
    "Your security token was refreshed. Please submit again.",
  );
  expect(writes).toBe(1);
  expect(proofs).toBeGreaterThanOrEqual(2);
  expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe(
    "Printer offline",
  );
});

it("does not restore a previous reporter's delayed tickets after account change", async () => {
  let finishOld: (response: Response) => void = () => {
    throw new Error("Missing deferred request");
  };
  let ticketReads = 0;
  const old = new Promise<Response>((resolve) => {
    finishOld = resolve;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, options?: RequestInit) => {
      const path = String(input);
      if (path === "/api/auth/me")
        return Response.json({
          id: 1,
          displayName: "Alex Reed",
          role: "REPORTER",
        });
      if (path === "/api/auth/csrf")
        return Response.json({ csrfToken: "fixture-proof" });
      if (path === "/api/auth/logout") {
        expect(options?.headers).toMatchObject({
          "X-CSRF-Token": "fixture-proof",
        });
        return new Response(null, { status: 204 });
      }
      if (path === "/api/auth/login")
        return Response.json({
          id: 2,
          displayName: "Jordan Blake",
          role: "OPERATOR",
        });
      if (path === "/api/tickets" && !options?.method) {
        ticketReads++;
        return ticketReads === 1 ? old : Response.json([]);
      }
      return Response.json([]);
    }),
  );
  render(<App />);
  await screen.findByText(/Alex Reed/);
  await waitFor(() => expect(ticketReads).toBe(1));
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "Sign Out" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  fireEvent.click(screen.getByRole("button", { name: "Sign Out" }));
  fireEvent.change(await screen.findByLabelText("Email"), {
    target: { value: "jordan@example.test" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "fixture" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  await screen.findByText(/Jordan Blake/);
  finishOld(
    Response.json([
      {
        id: 9,
        title: "Private delayed ticket",
        assetCode: "A",
        description: "Private",
        status: "PENDING",
        reporter: { id: 1, displayName: "Alex Reed", role: "REPORTER" },
        assignee: null,
        createdAt: "2026-12-27T00:00:00Z",
      },
    ]),
  );
  await waitFor(() => expect(ticketReads).toBeGreaterThanOrEqual(2));
  expect(screen.queryByText("Private delayed ticket")).toBeNull();
});

it("allows retry when session proof cannot initially be loaded", async () => {
  let proofs = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path === "/api/auth/me")
        return Response.json({
          id: 1,
          displayName: "Alex Reed",
          role: "REPORTER",
        });
      if (path === "/api/auth/csrf") {
        proofs++;
        if (proofs === 1) throw new TypeError("offline");
        return Response.json({ csrfToken: "fixture-proof" });
      }
      return Response.json([]);
    }),
  );
  render(<App />);
  await screen.findByRole("button", { name: "Retry" });
  expect(
    (screen.getByRole("button", { name: "Sign Out" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "Sign Out" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  expect(proofs).toBe(2);
});

it("submits valid Unicode code point boundaries without UTF-16 truncation", async () => {
  const symbol = String.fromCodePoint(0x1f600);
  const expected = {
    title: symbol.repeat(3),
    assetCode: symbol,
    description: symbol.repeat(10),
  };
  let payload: unknown;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, options?: RequestInit) => {
      const path = String(input);
      if (path === "/api/auth/me")
        return Response.json({
          id: 1,
          displayName: "Alex Reed",
          role: "REPORTER",
        });
      if (path === "/api/auth/csrf")
        return Response.json({ csrfToken: "fixture-proof" });
      if (path === "/api/tickets" && options?.method === "POST") {
        payload = JSON.parse(String(options.body));
        return Response.json({ id: 9 }, { status: 201 });
      }
      return Response.json([]);
    }),
  );
  render(<App />);
  fireEvent.change(await screen.findByLabelText("Title"), {
    target: { value: expected.title },
  });
  fireEvent.change(screen.getByLabelText("Equipment or asset code"), {
    target: { value: expected.assetCode },
  });
  fireEvent.change(screen.getByLabelText("Description"), {
    target: { value: expected.description },
  });
  await waitFor(() =>
    expect(
      (
        screen.getByRole("button", {
          name: "Create ticket",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
  fireEvent.click(screen.getByRole("button", { name: "Create ticket" }));
  await screen.findByText("Ticket created.");
  expect(payload).toEqual(expected);
});

it("ignores a previous user's response whose JSON finishes after account change", async () => {
  let finishJson: (value: unknown) => void = () => {
    throw new Error("Missing deferred response");
  };
  const delayed = new Promise((resolve) => {
    finishJson = resolve;
  });
  let notificationReads = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path === "/api/auth/me")
        return Response.json({
          id: 1,
          displayName: "Alex Reed",
          role: "REPORTER",
        });
      if (path === "/api/auth/csrf")
        return Response.json({ csrfToken: "fixture-proof" });
      if (path === "/api/auth/logout")
        return new Response(null, { status: 204 });
      if (path === "/api/auth/login")
        return Response.json({
          id: 2,
          displayName: "Jordan Blake",
          role: "OPERATOR",
        });
      if (path === "/api/notifications") {
        notificationReads++;
        return { ok: true, status: 200, json: () => delayed } as Response;
      }
      return Response.json([]);
    }),
  );
  render(<App />);
  await screen.findByText(/Alex Reed/);
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "Sign Out" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  fireEvent.click(screen.getByRole("button", { name: "Notifications (0)" }));
  await waitFor(() => expect(notificationReads).toBe(1));
  fireEvent.click(screen.getByRole("button", { name: "Sign Out" }));
  fireEvent.change(await screen.findByLabelText("Email"), {
    target: { value: "jordan@example.test" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "fixture" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  await screen.findByText(/Jordan Blake/);
  await act(async () => {
    finishJson([
      {
        id: "1",
        ticketId: 9,
        eventType: "STATUS_CHANGED",
        actor: { id: 1, displayName: "Private", role: "REPORTER" },
      },
    ]);
    await delayed;
  });
  expect(
    screen.getByRole("button", { name: "Notifications (0)" }),
  ).toBeTruthy();
  expect(screen.queryByText(/Private/)).toBeNull();
  expect(screen.queryByText("Request was canceled")).toBeNull();
});
