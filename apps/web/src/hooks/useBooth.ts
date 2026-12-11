"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { BoothState } from "@game-studio/types";
import { apiFetch } from "@/lib/api";
import { useWebSocket } from "./useWebSocket";

export function useBooth() {
  const [state, setState] = useState<BoothState | null>(null);
  const [connectionError, setConnectionError] = useState("");
  const generation = useRef(0);

  const refresh = useRef<() => void>(() => {});
  useWebSocket(event => {
    if (event.type === "booth:attempt") refresh.current();
  });

  const accept = useCallback((snapshot: BoothState) => {
    generation.current++;
    setState(snapshot);
    setConnectionError("");
  }, []);

  const invalidate = useCallback(() => {
    generation.current++;
    setState(null);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let fetching = false;
    let requestedAgain = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      clearTimeout(timer);
      if (fetching) {
        requestedAgain = true;
        return;
      }
      fetching = true;
      const requested = generation.current;
      try {
        const next = await apiFetch<BoothState>("/api/factory/booth", {
          signal: controller.signal,
          cache: "no-store",
        }, 5_000);
        if (!controller.signal.aborted && requested === generation.current) accept(next);
      } catch {
        if (!controller.signal.aborted && requested === generation.current) setConnectionError("Connection interrupted. Reconnecting…");
      } finally {
        fetching = false;
        if (!controller.signal.aborted) timer = setTimeout(poll, requestedAgain ? 0 : 1000);
        requestedAgain = false;
      }
    }
    refresh.current = poll;
    void poll();
    return () => {
      refresh.current = () => {};
      controller.abort();
      clearTimeout(timer);
    };
  }, [accept]);
  return { state, accept, invalidate, connectionError };
}
