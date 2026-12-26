import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { App } from "@/App";

it("renders the maintenance heading inside the main landmark", () => {
  const html = renderToStaticMarkup(<App />);
  expect(html).toContain("<main");
  expect(html).toMatch(/<h1\b.*Maintenance tickets<\/h1>/s);
});
