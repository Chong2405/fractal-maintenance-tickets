// @vitest-environment jsdom
import {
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
  fireEvent.click(screen.getByRole("button", { name: "Sign Out" }));
  await screen.findByRole("button", { name: "Sign in" });
  expect(screen.queryByText(/Alex Reed/)).toBeNull();
  expect(screen.queryByRole("heading", { name: "New ticket" })).toBeNull();
});
