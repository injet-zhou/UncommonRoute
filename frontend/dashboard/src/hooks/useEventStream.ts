import { useEffect, useRef, useState } from "react";
import { authenticatedFetch, useAdminToken } from "../auth";

export type StreamEvent =
  | { type: "request_started"; request_id: string; timestamp: number }
  | {
      type: "request_routed";
      request_id: string;
      turn_id: string;
      tier: string;
      model: string;
      method: string;
      transport: string;
      prompt_preview: string;
    }
  | { type: "request_completed"; record: Record<string, unknown> }
  | {
      type: "feedback_updated";
      request_id: string;
      feedback_signal: string;
      feedback_ok: boolean;
      feedback_action: string;
      feedback_from_tier: string;
      feedback_to_tier: string;
      feedback_reason: string;
      feedback_submitted_at: number;
    }
  | { type: "dropped"; reason: string };

type Handler = (event: StreamEvent) => void;

const BACKOFFS_MS = [1000, 2000, 4000, 8000, 15000, 30000];

export function useEventStream(url: string, onEvent: Handler) {
  const [connected, setConnected] = useState(false);
  const { token } = useAdminToken();
  const handlerRef = useRef(onEvent);
  handlerRef.current = onEvent;

  useEffect(() => {
    let retryIndex = 0;
    let reconnectTimer: number | null = null;
    let controller: AbortController | null = null;
    let cancelled = false;
    const decoder = new TextDecoder();

    const handleBlock = (block: string) => {
      const data = block
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n");

      if (!data) return;
      try {
        const parsed = JSON.parse(data) as StreamEvent;
        handlerRef.current(parsed);
      } catch {
        // malformed payload - ignore
      }
    };

    const scheduleReconnect = () => {
      if (cancelled) return;
      setConnected(false);
      const wait = BACKOFFS_MS[Math.min(retryIndex, BACKOFFS_MS.length - 1)];
      retryIndex += 1;
      reconnectTimer = window.setTimeout(open, wait);
    };

    const open = async () => {
      if (cancelled) return;
      controller = new AbortController();
      try {
        const res = await authenticatedFetch(url, {
          headers: { Accept: "text/event-stream" },
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          scheduleReconnect();
          return;
        }
        retryIndex = 0;
        setConnected(true);

        const reader = res.body.getReader();
        let buffer = "";
        while (!cancelled) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
          let boundary = buffer.indexOf("\n\n");
          while (boundary >= 0) {
            handleBlock(buffer.slice(0, boundary));
            buffer = buffer.slice(boundary + 2);
            boundary = buffer.indexOf("\n\n");
          }
        }
        if (!cancelled) scheduleReconnect();
      } catch (error) {
        if (cancelled) return;
        if (error instanceof DOMException && error.name === "AbortError") return;
        scheduleReconnect();
      } finally {
        setConnected(false);
      }
    };

    void open();

    return () => {
      cancelled = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      controller?.abort();
    };
  }, [url, token]);

  return { connected };
}
