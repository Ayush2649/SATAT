export interface OrbitTip { text: string; question: string }

export const ORBIT_TIPS: OrbitTip[] = [
  { text: "Any doubt about your workout? Form, weight, rest: ask me.", question: "Which workout should I do today, and how heavy should I start?" },
  { text: "An exercise feels too hard? I can find you an easier one.", question: "One of my exercises is too hard for me. What is an easier version?" },
  { text: "Short on time today? I can shorten your workout.", question: "I only have 20 minutes today. Which exercises should I keep?" },
];

/** Shown this many times in all, then the user knows. */
export const MAX_TIPS = 6;
const MAX_CLOSED = 2;
interface Seen { day: string; shown: number; closed: number }

const keyOf = (userId: string) => `satat:orbit-tips:v1:${userId}`;
function read(userId: string): Seen {
  try {
    const s = JSON.parse(window.localStorage.getItem(keyOf(userId)) ?? "null");
    if (s && typeof s.shown === "number") return { day: String(s.day ?? ""), shown: s.shown, closed: Number(s.closed) || 0 };
  } catch { /* private mode or a broken value: start again */ }
  return { day: "", shown: 0, closed: 0 };
}
function write(userId: string, seen: Seen) {
  try { window.localStorage.setItem(keyOf(userId), JSON.stringify(seen)); } catch { /* not kept */ }
}

/** The tip to show now: one a day, a different one each time. */
export function nextTip(userId: string, today: string): OrbitTip | null {
  const seen = read(userId);
  if (seen.day === today || seen.shown >= MAX_TIPS || seen.closed >= MAX_CLOSED) return null;
  return ORBIT_TIPS[seen.shown % ORBIT_TIPS.length];
}
export function tipShown(userId: string, today: string) {
  const seen = read(userId);
  write(userId, { ...seen, day: today, shown: seen.shown + 1 });
}
export function tipClosed(userId: string) {
  const seen = read(userId);
  write(userId, { ...seen, closed: seen.closed + 1 });
}

export const askOrbitHref = (question: string) => `/dashboard/orbit?q=${encodeURIComponent(question)}`;
