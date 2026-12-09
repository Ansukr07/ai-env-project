import { useCallback, useEffect, useRef } from "react";

export function useFreshData(load, { enabled = true, debounceMs = 400, focusDebounceMs = 2000, busy = false } = {}) {
  const loadRef = useRef(load);
  const busyRef = useRef(busy);
  const timer = useRef(0);
  const inflight = useRef(null);
  const trailing = useRef(false);
  const running = useRef(false);
  loadRef.current = load;
  busyRef.current = busy;

  const run = useCallback(async () => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    if (busyRef.current) { trailing.current = true; return; }
    inflight.current?.abort();
    const controller = new AbortController();
    inflight.current = controller;
    running.current = true;
    try {
      await loadRef.current({ signal: controller.signal });
    } catch (error) {
      if (error?.name !== "AbortError") throw error;
    } finally {
      running.current = false;
    }
  }, []);

  useEffect(() => {
    if (!busy && trailing.current && !running.current) {
      trailing.current = false;
      run().catch(() => {});
    }
  }, [busy, run]);

  const schedule = useCallback((delay) => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { run().catch(() => {}); }, delay);
  }, [run]);

  useEffect(() => {
    if (!enabled) return undefined;
    run().catch(() => {});
    const onVisibility = () => { if (document.visibilityState === "visible") schedule(debounceMs); };
    const onPageShow = (event) => { if (event.persisted || document.visibilityState !== "hidden") schedule(debounceMs); };
    const onFocus = () => { if (document.visibilityState === "visible") schedule(focusDebounceMs); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("focus", onFocus);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("focus", onFocus);
      window.clearTimeout(timer.current);
      inflight.current?.abort();
    };
  }, [enabled, run, schedule, debounceMs, focusDebounceMs]);

  return { reload: () => run().catch(() => {}) };
}
