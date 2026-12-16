// lib/bestStreak.ts
// Home loads only recent history, so the all-time best streak is remembered on the
// device instead of being recomputed from data that is no longer downloaded.

type Store = Pick<Storage, "getItem" | "setItem">;
const KEY = "satat_best_streak_v1:";

/** Longest run of consecutive calendar days among YYYY-MM-DD strings. */
export function longestRun(dates: Iterable<string>): number {
  const days = new Set<number>();
  Array.from(dates).forEach((ds) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ds ?? ""));
    if (m) days.add(Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000));
  });
  let best = 0;
  days.forEach((d) => {
    if (days.has(d - 1)) return; // not the start of a run
    let len = 1;
    while (days.has(d + len)) len++;
    if (len > best) best = len;
  });
  return best;
}

function defaultStore(): Store | null {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
}

/** `checked` is true once the best streak has been compared with the full history. */
export function readBestStreak(userId: string, store: Store | null = defaultStore()): { best: number; checked: boolean } {
  try {
    const raw = store?.getItem(KEY + userId);
    const v = raw ? JSON.parse(raw) : null;
    const best = Number.isFinite(v?.best) && v.best > 0 ? Math.floor(v.best) : 0;
    return { best, checked: v?.checked === true };
  } catch {
    return { best: 0, checked: false };
  }
}

/** The stored best only goes up; `checked` stays true once set. */
export function rememberBestStreak(userId: string, best: number, checked: boolean, store: Store | null = defaultStore()): void {
  try {
    const prev = readBestStreak(userId, store);
    store?.setItem(KEY + userId, JSON.stringify({ best: Math.max(prev.best, Math.floor(best) || 0), checked: prev.checked || checked }));
  } catch { /* private mode or full storage: the value is recomputed next time */ }
}
