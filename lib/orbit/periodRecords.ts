// lib/orbit/periodRecords.ts
/** Task lines for Orbit's prompt: every title, with what happened to it and when. */
interface TaskLike { title?: string; status?: string; dueDate?: string; completedAt?: number | string; priority?: string }

const MAX_TASKS = 40;

export function formatPeriodTasks(tasks: TaskLike[] | undefined | null, timezone = "Asia/Kolkata"): string {
  const list = (tasks ?? []).filter(t => t && typeof t.title === "string" && t.title.trim());
  if (list.length === 0) return "No tasks in this period.";

  const dayOf = (v: number | string | undefined): string | null => {
    if (v === undefined || v === null || v === "") return null;
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-CA", { timeZone: timezone });
  };

  const lines = list.slice(0, MAX_TASKS).map(t => {
    const title = t.title!.trim().replace(/\s+/g, " ").slice(0, 140);
    const done = t.status === "completed";
    const doneOn = done ? dayOf(t.completedAt) : null;
    const state = done ? (doneOn ? `completed on ${doneOn}` : "completed") : "not done yet";
    const due = t.dueDate ? `, due ${t.dueDate}` : "";
    const priority = t.priority ? `, ${t.priority} priority` : "";
    return `- "${title}": ${state}${due}${priority}`;
  });
  if (list.length > MAX_TASKS) lines.push(`(and ${list.length - MAX_TASKS} more not shown)`);
  return lines.join("\n");
}
