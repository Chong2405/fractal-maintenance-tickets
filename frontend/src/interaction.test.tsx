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

const identities = [
  { key: "alex", id: 1, displayName: "Alex Reed", role: "REPORTER" },
  { key: "casey", id: 2, displayName: "Casey Park", role: "REPORTER" },
  { key: "jordan", id: 3, displayName: "Jordan Blake", role: "OPERATOR" },
  { key: "morgan", id: 4, displayName: "Morgan Lee", role: "OPERATOR" },
];
function bootstrap(index = 0) {
  return Response.json({
    user: identities[index],
    identities,
    csrfToken: "proof",
  });
}

it("opens directly with four choices and no credentials", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) =>
      String(input) === "/api/demo/session" ? bootstrap() : Response.json([]),
    ),
  );
  render(<App />);
  const selector = await screen.findByLabelText(/Viewing as/);
  expect((selector as HTMLSelectElement).value).toBe("alex");
  expect(
    screen
      .getAllByRole("option")
      .filter((o) => o.closest("select") === selector),
  ).toHaveLength(4);
  expect(screen.queryByLabelText("Password")).toBeNull();
  await screen.findByText("My tickets");
});

it("restores the operator board", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) =>
      String(input) === "/api/demo/session" ? bootstrap(2) : Response.json([]),
    ),
  );
  render(<App />);
  await screen.findByText("All tickets");
  expect(screen.queryByLabelText("Title")).toBeNull();
});
it("offers recovery when bootstrap fails", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(null, { status: 503 })),
  );
  render(<App />);
  await screen.findByRole("button", { name: "Retry connection" });
});
it("sends only the selected key and the current proof on switch", async () => {
  const mock = vi.fn(
    async (input: RequestInfo | URL, options?: RequestInit) => {
      if (String(input) === "/api/demo/session") return bootstrap();
      if (options?.method === "PUT") return new Response(null, { status: 503 });
      return Response.json([]);
    },
  );
  vi.stubGlobal("fetch", mock);
  render(<App />);
  fireEvent.change(await screen.findByLabelText(/Viewing as/), {
    target: { value: "jordan" },
  });
  await screen.findByRole("button", { name: "Retry connection" });
  expect(mock).toHaveBeenCalledWith(
    "/api/demo/identity",
    expect.objectContaining({
      method: "PUT",
      body: JSON.stringify({ identity: "jordan" }),
      headers: expect.objectContaining({ "X-CSRF-Token": "proof" }),
    }),
  );
});
it("validates blank ticket fields without sending a creation request", async () => {
  const mock = vi.fn(
    async (input: RequestInfo | URL, options?: RequestInit) => {
      if (options?.method === "POST") throw new Error("Unexpected write");
      if (String(input) === "/api/demo/session") return bootstrap();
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
      if (path === "/api/demo/session") return bootstrap();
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
