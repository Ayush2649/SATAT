import { describe, it, expect } from "vitest";
import fs from "node:fs";

const src = fs.readFileSync("components/tasks/TaskBoard.tsx", "utf8").replace(/\r\n/g, "\n");

describe("Plan page state bugs", () => {
  it("opens the project a sidebar workspace link points to", () => {
    expect(src).toMatch(/const project = searchParams\?\.get\("project"\);\s*if \(project\) \{\s*setActiveProjectId\(project\);/);
  });

  it("files a new task under General unless a project is chosen, and lets you pick General", () => {
    expect(src).not.toContain("projects[0]?.id");
    expect(src).toMatch(/: \(activeProjectId \|\| ""\);/);
    expect(src).toContain('selectedProjectId={activeProjectId || ""}');
    expect(src).toMatch(/onClick=\{\(\) => setActiveProjectId\(""\)\}[\s\S]{0,800}General/);
  });

  it("never dates a new task in the past when a past day is selected", () => {
    expect(src).toContain("const addDate = selectedDate < today ? today : selectedDate;");
    expect(src).toContain("defaultDate={addDate}");
    expect(src).toContain("await handleAddTask(title, desc, addDate, priority);");
  });

  it("locks the focus length while a block is running or paused part-way", () => {
    expect(src).toContain("const timerMidBlock = isTimerRunning || (secondsRemaining > 0 && secondsRemaining < targetMinutes * 60);");
    expect((src.match(/onClick=\{\(\) => handleSelectDuration\(mins\)\}\s*disabled=\{timerMidBlock\}/g) || []).length).toBe(2);
  });

  it("forgets the focused task once it is done, deleted or the timer is reset", () => {
    expect(src).toMatch(/const clearFocusIf = \(taskId: string\) => setActiveFocusTask\(\(f\) => \(f\?\.id === taskId \? null : f\)\);/);
    expect(src).toMatch(/handleToggleTask = async \(task: Task\) => \{\s*if \(task\.status !== "completed"\) clearFocusIf\(task\.id\);/);
    expect(src).toMatch(/handleDeleteTask = async \(taskId: string\) => \{\s*clearFocusIf\(taskId\);/);
    expect(src).toContain("const resetFocus = () => { resetFlowTimer(); setActiveFocusTask(null); };");
    expect(src).not.toContain("onClick={resetFlowTimer}");
    expect((src.match(/onClick=\{resetFocus\}\s*disabled=\{!timerTouched\}/g) || []).length).toBe(2);
  });

  it("does not let rituals be ticked for a day that hasn't happened", () => {
    expect(src).toContain("const ritualsLocked = selectedDate > today;");
    expect((src.match(/onClick=\{\(\) => \{ if \(!ritualsLocked\) toggleRitual\(ritual\.id\); \}\}/g) || []).length).toBe(2);
    expect((src.match(/aria-disabled=\{ritualsLocked\}/g) || []).length).toBe(2);
  });
});
