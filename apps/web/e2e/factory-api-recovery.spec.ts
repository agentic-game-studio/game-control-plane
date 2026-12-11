import { expect, test } from "@playwright/test";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { apiFetch, API_BASE } from "../src/lib/api";

test("factory receipt reads retry a timed-out request and factory writes run once", async () => {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    requests.push(req.method!);
    if (requests.length === 2) {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ success: true, data: "receipt" }));
    }
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (url, options) => originalFetch(String(url).replace(API_BASE, origin), options);
    try {
      const result = await apiFetch("/api/factory/projects/example/latest", {}, 200);
      expect(result).toBe("receipt");
      await expect(apiFetch("/api/factory/runs", { method: "POST" }, 200)).rejects.toThrow("timed out");
      expect(requests).toEqual(["GET", "GET", "POST"]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
