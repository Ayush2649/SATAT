import { describe, it, expect } from "vitest";
import fs from "node:fs";

const read = (p: string) => fs.readFileSync(p, "utf8");

describe("reminder settings have no off switches", () => {
  const src = read("components/settings/NotificationSettings.tsx");
  it("renders no switch and saves no on/off flag", () => {
    expect(src).not.toContain('role="switch"');
    expect(src).not.toContain("onToggle");
    expect(src).not.toMatch(/update\(\{\s*(meal|workout|task)Reminders/);
  });
  it("keeps all five reminder times editable, never disabled by a flag", () => {
    for (const k of ["breakfastTime", "lunchTime", "dinnerTime", "workoutTime", "taskReminderTime"]) {
      expect(src).toContain(`update({ ${k}: v })`);
    }
    expect(src).not.toMatch(/disabled=\{controlsDisabled \|\| !prefs\./);
  });
  it("tells the user reminders are skipped for things already logged", () => {
    expect(src).toContain("You only get a reminder for something you haven&apos;t logged yet.");
  });
});

describe("the open app no longer sends its own copy of reminders", () => {
  it("useNotifications schedules no timers and shows no notifications itself", () => {
    const hook = read("hooks/useNotifications.ts");
    expect(hook).not.toContain("setTimeout");
    expect(hook).not.toContain("displayNotification(");
    expect(hook).toContain('navigator.serviceWorker.register("/sw.js")');
  });
  it("NotificationScheduler downloads no workouts, tasks or settings", () => {
    const sched = read("components/NotificationScheduler.tsx");
    for (const gone of ["getWorkoutSessions", "getAllTasks", "onSnapshot", "firebase/firestore"]) expect(sched).not.toContain(gone);
  });
});
