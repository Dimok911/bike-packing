import { API_BASE } from "../config/constants.js";

// This channel carries no records. Each invalidation reuses the normal revision
// check, including the existing conflict and offline protections.
export function createListEvents({
  current, busy, refresh, catalog = () => {}, connect = url => new WebSocket(url),
  later = setTimeout, cancel = clearTimeout, random = Math.random
}) {
  let active = null;
  let delay = 1000;
  let retry = null;

  function stop() {
    cancel(retry);
    retry = null;
    const prev = active;
    active = null;
    if (!prev) return;
    if (prev.open) catalog("closed");
    cancel(prev.timer);
    cancel(prev.deadline);
    cancel(prev.stable);
    if (prev.ws) {
      prev.ws.onclose = prev.ws.onopen = prev.ws.onmessage = null;
      prev.ws.close();
    }
  }

  function disconnected(entry) {
    if (entry !== active) return;
    stop();
    retry = later(() => {
      retry = null;
      update();
    }, delay + Math.round(random() * 500));
    delay = Math.min(delay * 2, 30000);
  }

  function schedule(entry, wait = 50) {
    if (entry !== active) return;
    entry.pending = true;
    if (entry.timer || entry.running) return;
    entry.timer = later(async () => {
      entry.timer = null;
      if (entry !== active) return;
      if (!same(entry, current())) return update();
      if (busy()) return schedule(entry, 500);
      entry.running = true;
      entry.pending = false;
      try {
        await refresh();
      } catch {
        // The normal periodic check can retry transport errors.
      } finally {
        entry.running = false;
        // A dialog can open while the revision or payload is in flight.
        // In that case the caller discarded the response. Check again on close.
        if (active === entry && (entry.pending || busy())) schedule(entry);
      }
    }, wait);
  }

  function same(a, b) {
    return a?.userId === b?.userId && a?.listId === b?.listId;
  }

  function update() {
    const target = current();
    if (!target?.userId || typeof target.listId !== "string" || !/^[a-zA-Z0-9._:-]{1,191}$/.test(target.listId) ||
        [".",".."].includes(target.listId)) {
      stop();
      delay = 1000;
      return;
    }
    if (same(active, target) || retry) return;
    stop();
    const entry = active = { ...target };
    const url = new URL(API_BASE + "/bike-packing/lists/" + target.listId + "/events");
    url.protocol = "wss:";
    try {
      const ws = entry.ws = connect(url.href);
      entry.deadline = later(() => disconnected(entry), 10000);
      ws.onclose = () => disconnected(entry);
      ws.onopen = () => {
        if (active !== entry) return;
        entry.open = true;
        catalog("ready");
        cancel(entry.deadline);
        entry.stable = later(() => { if (entry === active) delay = 1000; }, 15000);
        schedule(entry); // Cover writes between initial load and subscription.
      };
      ws.onmessage = event => {
        if (entry !== active || !same(entry,current())) return;
        if (event.data === "projects") catalog("projects");
        if (event.data === "changed") schedule(entry);
      };
    } catch { disconnected(entry); }
  }
  return { update, stop, connected: () => Boolean(active?.open && same(active,current())) };
}
