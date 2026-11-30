// Background enrichment queue.
//
// State lives in one storage key so it survives service-worker restarts:
//   { items: [{ id, attempts, nextAt }], pausedUntil, failed: { id: error } }
//
// A failing bookmark is retried with exponential backoff and dropped after
// MAX_ATTEMPTS, so one bad item can no longer block everything behind it.
// Errors that affect every request (bad key, no quota, rate limit) pause the
// whole queue instead of burning retries on each item.

export const KEY = "queue";
export const MAX_ATTEMPTS = 4;
export const BATCH = 8;
export const BUDGET_MS = 90_000;
const BASE_DELAY = 60_000;
const MAX_FAILED = 50;

// kind: "gone" (drop silently), "skip" (drop, nothing to do),
// "pause" (stop the queue for `retryAfter` ms), anything else is retried.
export class QueueError extends Error {
  constructor(message, kind, retryAfter = 0) {
    super(message);
    this.kind = kind;
    this.retryAfter = retryAfter;
  }
}

export const backoff = (attempts) =>
  Math.min(BASE_DELAY * 2 ** (attempts - 1), 30 * 60_000);

const empty = () => ({ items: [], pausedUntil: 0, failed: {} });

export function createQueue({
  area,
  process,
  schedule,
  now = Date.now,
  onError = () => {},
}) {
  let chain = Promise.resolve();
  let running = null;

  // Serialise every read-modify-write of the queue within this context.
  function update(fn) {
    const next = chain.then(async () => {
      const state = { ...empty(), ...(await area.get(KEY))[KEY] };
      const result = await fn(state);
      await area.set({ [KEY]: state });
      return result;
    });
    chain = next.catch(() => {});
    return next;
  }

  async function reschedule() {
    const state = { ...empty(), ...(await area.get(KEY))[KEY] };
    if (!state.items.length) return;
    const due = Math.max(
      state.pausedUntil,
      Math.min(...state.items.map((x) => x.nextAt)),
    );
    await schedule(Math.max(0, due - now()));
  }

  async function add(ids, { delay = 30_000 } = {}) {
    const at = now() + delay;
    await update((state) => {
      const known = new Set(state.items.map((x) => x.id));
      for (const id of ids) {
        delete state.failed[id];
        if (!known.has(id)) state.items.push({ id, attempts: 0, nextAt: at });
        else {
          // A fresh request (edit, manual trigger) resets the retry budget.
          const item = state.items.find((x) => x.id === id);
          item.attempts = 0;
          item.nextAt = Math.min(item.nextAt, at);
        }
        known.add(id);
      }
    });
    await reschedule();
  }

  async function remove(ids) {
    const gone = new Set(ids);
    await update((state) => {
      state.items = state.items.filter((x) => !gone.has(x.id));
      for (const id of ids) delete state.failed[id];
    });
  }

  async function step() {
    const started = now();
    for (let done = 0; done < BATCH && now() - started < BUDGET_MS; done++) {
      const item = await update((state) => {
        if (state.pausedUntil > now()) return null;
        return state.items.find((x) => x.nextAt <= now()) || null;
      });
      if (!item) break;
      let outcome = "ok",
        error;
      try {
        await process(item.id);
      } catch (e) {
        error = e;
        outcome = e.kind || "retry";
        onError(e, item.id);
      }
      const stop = await update((state) => {
        const i = state.items.findIndex((x) => x.id === item.id);
        if (i < 0) return false;
        if (outcome === "pause") {
          state.pausedUntil = now() + (error.retryAfter || 5 * 60_000);
          return true;
        }
        if (outcome === "retry") {
          const cur = state.items[i];
          cur.attempts += 1;
          if (cur.attempts < MAX_ATTEMPTS) {
            cur.nextAt = now() + backoff(cur.attempts);
            // Move to the back so the next due item gets a turn.
            state.items.push(...state.items.splice(i, 1));
            return false;
          }
          state.failed[item.id] = String(error?.message || error);
          const ids = Object.keys(state.failed);
          for (const id of ids.slice(0, -MAX_FAILED)) delete state.failed[id];
        }
        state.items.splice(i, 1);
        return false;
      });
      if (stop) break;
    }
    await reschedule();
  }

  // Concurrent triggers (alarm + startup + manual) share one run.
  function drain() {
    running ||= step().finally(() => (running = null));
    return running;
  }

  async function resume() {
    await update((state) => {
      state.pausedUntil = 0;
      for (const item of state.items)
        item.nextAt = Math.min(item.nextAt, now());
    });
    await reschedule();
  }

  const status = async () => ({ ...empty(), ...(await area.get(KEY))[KEY] });

  return { add, remove, drain, resume, status };
}
