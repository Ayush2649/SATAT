"use client";
import { useState, useEffect, useCallback, useId, useRef } from "react";
import { Copy, Check, RefreshCw, Send, Loader2, Apple, Smartphone, Watch, ChevronDown, ChevronUp, AlertCircle } from "lucide-react";
import Sheet from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";

/**
 * "Test link" sends a dry run: the server checks the token and writes nothing.
 * Exported for tests.
 */
export async function testSyncLink(token: string, fetchImpl: typeof fetch = fetch): Promise<{ ok: boolean; msg: string }> {
  try {
    const res = await fetchImpl("/api/health/ingest?dryRun=1", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: "{}",
    });
    const d = await res.json().catch(() => ({} as any));
    if (res.ok && d?.ok && d?.dryRun) {
      return { ok: true, msg: "Your sync link works. Nothing was saved." };
    }
    if (res.status === 401) {
      return { ok: false, msg: "This link no longer works. Tap Regenerate to get a new one." };
    }
    return { ok: false, msg: d?.error || "The link didn't respond as expected. Try again." };
  } catch {
    return { ok: false, msg: "Couldn't reach SATAT. Check your connection." };
  }
}

/** The shared shortcut's iCloud link, or null when it isn't set or isn't an iCloud shortcut link. */
export function shortcutUrl(
  env: Record<string, string | undefined> = { NEXT_PUBLIC_STEPS_SHORTCUT_URL: process.env.NEXT_PUBLIC_STEPS_SHORTCUT_URL },
): string | null {
  const raw = (env.NEXT_PUBLIC_STEPS_SHORTCUT_URL ?? "").trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.hostname !== "www.icloud.com" || !url.pathname.startsWith("/shortcuts/")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export const ANDROID_NOTE = "Automatic sync on Android is coming with the SATAT app. For now, add your steps on Home.";

/** "Last synced: 16 Dec, 6,240 steps", from the newest day a watch sent. */
export function lastSyncLabel(last: { date: string; steps: number } | null): string {
  if (!last) return "Not synced yet";
  const [, m, d] = last.date.split("-").map(Number);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `Last synced: ${d} ${months[m - 1] ?? ""}, ${last.steps.toLocaleString("en-IN")} steps`;
}

function B({ children }: { children: React.ReactNode }) {
  return <span className="font-semibold" style={{ color: "var(--text-1)" }}>{children}</span>;
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2.5">
      <span
        className="w-5 h-5 rounded-full flex items-center justify-center text-xs font-black flex-shrink-0 mt-0.5"
        style={{ background: "var(--accent-soft)", color: "var(--text-1)" }}
      >
        {n}
      </span>
      <p className="text-xs leading-relaxed" style={{ color: "var(--text-2)" }}>{children}</p>
    </div>
  );
}

function Collapsible({
  icon: Icon, label, hint, defaultOpen = false, children,
}: { icon: typeof Apple; label: string; hint: string; defaultOpen?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();
  return (
    <div className="rounded-xl overflow-hidden" style={{ border: "1px solid var(--border)" }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={panelId}
        className="w-full min-h-11 flex items-center gap-3 px-4 py-3 text-left transition-colors"
        style={{ background: open ? "var(--surface-2)" : "var(--surface-1)" }}
      >
        <div className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: "var(--surface-3)" }}>
          <Icon aria-hidden="true" className="w-4 h-4" style={{ color: "var(--text-1)" }} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-xs font-bold" style={{ color: "var(--text-1)" }}>{label}</p>
          <p className="text-xs mt-0.5" style={{ color: "var(--text-3)" }}>{open ? "Tap to collapse" : hint}</p>
        </div>
        {open
          ? <ChevronUp aria-hidden="true" className="w-4 h-4 flex-shrink-0" style={{ color: "var(--text-3)" }} />
          : <ChevronDown aria-hidden="true" className="w-4 h-4 flex-shrink-0" style={{ color: "var(--text-3)" }} />}
      </button>
      {open && (
        <div id={panelId} className="px-4 pb-4 pt-2 space-y-3" style={{ background: "var(--surface-1)" }}>
          {children}
        </div>
      )}
    </div>
  );
}

/** The actions that make up the shortcut, for building it by hand. */
function BuildSteps() {
  return (
    <>
      <Step n={1}>Open <B>Shortcuts</B>, tap <B>+</B> and name it <B>SATAT Sync</B>.</Step>
      <Step n={2}>Add <B>Text</B> and paste your sync link into it.</Step>
      <Step n={3}>Add <B>Date</B> (Current Date), then <B>Format Date</B> with the custom format <B>yyyy-MM-dd</B>.</Step>
      <Step n={4}>Add <B>Find Health Samples</B>: Type is <B>Steps</B>, Start Date <B>is today</B>.</Step>
      <Step n={5}>Add <B>Calculate Statistics</B> set to <B>Sum</B>, then <B>Round Number</B>.</Step>
      <Step n={6}>Add <B>Get Contents of URL</B>: URL is the Text from step 2, Method <B>POST</B>, Request Body <B>JSON</B>.</Step>
      <Step n={7}>In that JSON add <B>date</B> (Text, the formatted date) and <B>steps</B> (Number, the rounded number).</Step>
      <Step n={8}>Tap <B>Done</B>, run it once and allow Health access.</Step>
    </>
  );
}

/** iPhone setup: any watch that writes to Apple Health is covered. Exported for tests. */
export function IphoneGuide({ shortcutLink }: { shortcutLink: string | null }) {
  return (
    <div className="space-y-3">
      <Step n={1}>Copy your sync link above.</Step>
      <Step n={2}>
        {shortcutLink
          ? <>Tap <B>Add the SATAT shortcut</B> and paste the link when asked.</>
          : <>Build the shortcut in Apple&apos;s <B>Shortcuts</B> app using the list below.</>}
      </Step>
      {shortcutLink && (
        <a
          href={shortcutLink}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-primary text-xs min-h-11 px-4 inline-flex items-center gap-1.5"
        >
          Add the SATAT shortcut
        </a>
      )}
      <Step n={3}>
        Run it once and allow Health access. Then in Shortcuts, open <B>Automation</B>, add <B>App</B>, pick an app
        you open every day, choose <B>Is Opened</B> and <B>Run Immediately</B>, then choose <B>SATAT Sync</B>.
      </Step>
      <p className="text-xs leading-relaxed" style={{ color: "var(--text-3)" }}>
        iPhone can&apos;t read Health while it&apos;s locked, so a timed automation is skipped on a locked phone.
        Running it when you open an app avoids that. You can also press and hold the shortcut and choose
        <B> Add to Home Screen</B> to sync with one tap.
      </p>
      <p className="text-xs leading-relaxed" style={{ color: "var(--text-3)" }}>
        It sends today&apos;s step count from Apple Health, so any watch that shows up in the Health app works.
      </p>
      {!shortcutLink && (
        <div className="rounded-xl px-3 py-3 space-y-3" style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
          <p className="text-xs font-bold" style={{ color: "var(--text-1)" }}>Build the shortcut yourself</p>
          <BuildSteps />
        </div>
      )}
    </div>
  );
}

function WorkoutsGuide() {
  return (
    <>
      <Step n={1}>Install <B>Health Auto Export</B> from the App Store. Its REST API feature is a one-time purchase.</Step>
      <Step n={2}>Open it, tap <B>Automations</B>, then <B>New Automation</B>, and choose <B>REST API</B>.</Step>
      <Step n={3}>Paste your sync link into <B>URL</B>. Method <B>POST</B>, format <B>JSON</B>.</Step>
      <Step n={4}>Under <B>Data</B>, turn on <B>Workouts</B>.</Step>
      <Step n={5}>Set the schedule to <B>Every Hour</B> or <B>Daily</B>, save, and tap <B>Run Now</B> once. Your cardio workouts appear on the Train page.</Step>
    </>
  );
}

export default function HealthSyncSettings() {
  const { toast } = useToast();
  const [token, setToken] = useState("");
  const [origin, setOrigin] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [regenerating, setRegenerating] = useState(false);
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const busyRef = useRef(false);
  const [lastSync, setLastSync] = useState<{ date: string; steps: number } | null | undefined>(undefined);

  const loadToken = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const r = await fetch("/api/health/token");
      const d = r.ok ? await r.json().catch(() => ({})) : {};
      if (r.ok && typeof d?.token === "string" && d.token) setToken(d.token);
      else setLoadError(true);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setOrigin(window.location.origin);
    loadToken();
  }, [loadToken]);

  // When a watch last sent steps. A failed read just hides the line.
  useEffect(() => {
    let stale = false;
    fetch("/api/health/activity?lastSync=1", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (stale || !d) return;
        const last = d.lastSync;
        setLastSync(last && typeof last.date === "string" && typeof last.steps === "number" ? last : null);
      })
      .catch(() => {});
    return () => { stale = true; };
  }, []);

  const ingestUrl = token ? `${origin}/api/health/ingest?token=${token}` : "";

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
      toast("Sync link copied", "success");
    } catch {
      toast("Couldn't copy. Press and hold the link to copy it.", "error");
    }
  };

  const regenerate = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setRegenerating(true);
    setTestResult(null);
    try {
      const r = await fetch("/api/health/token", { method: "POST" });
      const d = r.ok ? await r.json().catch(() => ({})) : {};
      if (!r.ok || typeof d?.token !== "string" || !d.token) throw new Error("regenerate failed");
      setToken(d.token);
      setLoadError(false);
      setConfirmRegenerate(false);
      toast("New sync link ready. Update it on your devices.", "success");
    } catch {
      toast("Couldn't make a new link. Your old link still works. Try again.", "error");
    } finally {
      busyRef.current = false;
      setRegenerating(false);
    }
  };

  const sendTest = async () => {
    if (!token || busyRef.current) return;
    busyRef.current = true;
    setTesting(true);
    setTestResult(null);
    try {
      setTestResult(await testSyncLink(token));
    } finally {
      busyRef.current = false;
      setTesting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-10" role="status" aria-label="Loading your sync link">
        <Loader2 className="w-5 h-5 animate-spin" style={{ color: "var(--text-3)" }} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Intro */}
      <div className="rounded-[20px] px-4 py-4" style={{ background: "var(--surface-1)", border: "1px solid var(--border)" }}>
        <p className="text-sm font-bold" style={{ color: "var(--text-1)" }}>Sync your watch &amp; health data</p>
        <p className="text-xs mt-1 leading-relaxed" style={{ color: "var(--text-3)" }}>
          Send steps, weight and workouts from your phone&apos;s health app into SATAT.
          This is your private sync link; keep it secret.
        </p>
      </div>

      {/* Sync link */}
      <div className="rounded-[20px] px-4 py-4" style={{ background: "var(--surface-1)", border: "1px solid var(--border)" }}>
        <p className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--text-3)" }}>
          Your sync link
        </p>

        {loadError || !token ? (
          <div role="alert" className="mt-2 flex flex-wrap items-center gap-3 rounded-xl px-3 py-3 text-xs text-[#B8432F]" style={{ background: "var(--surface-3)", border: "1px solid var(--border)" }}>
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="flex-1 min-w-[160px] font-semibold">Couldn&apos;t load your sync link. Check your connection.</span>
            <button type="button" onClick={loadToken} className="btn-secondary text-xs min-h-11 px-4 inline-flex items-center gap-1.5">
              <RefreshCw className="w-3.5 h-3.5" /> Retry
            </button>
          </div>
        ) : (
          <>
            <div className="mt-2 flex items-center gap-2">
              <code
                className="flex-1 min-w-0 truncate text-xs px-3 py-2.5 rounded-xl font-mono slashed-zero"
                style={{ background: "var(--surface-3)", color: "var(--text-2)", border: "1px solid var(--border)" }}
              >
                {ingestUrl}
              </code>
              <button
                type="button"
                onClick={() => copy(ingestUrl, "url")}
                className="press min-h-11 min-w-11 flex items-center justify-center rounded-xl flex-shrink-0"
                style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
                aria-label="Copy sync link"
              >
                {copied === "url" ? <Check key="done" className="icon-in w-4 h-4" /> : <Copy key="copy" className="icon-in w-4 h-4" />}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 mt-3">
              <button
                type="button"
                onClick={sendTest}
                disabled={testing || regenerating}
                className="btn-primary text-xs min-h-11 flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                {testing ? "Testing…" : "Test link"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmRegenerate(true)}
                disabled={regenerating || testing}
                className="btn-secondary text-xs min-h-11 flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {regenerating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                Regenerate
              </button>
            </div>
            <p className="text-xs mt-2" style={{ color: "var(--text-3)" }}>
              Test link checks the link works. It doesn&apos;t add any data.
            </p>

            {lastSync !== undefined && (
              <p className="text-xs mt-2 font-semibold" style={{ color: "var(--text-2)" }}>{lastSyncLabel(lastSync)}</p>
            )}

            {testResult && (
              <p
                role={testResult.ok ? "status" : "alert"}
                className={`text-xs mt-3 font-semibold ${testResult.ok ? "text-[#2D6A4F] dark:text-[#34D399]" : "text-[#B8432F]"}`}
              >
                {testResult.ok ? "✓ " : "✗ "}{testResult.msg}
              </p>
            )}
          </>
        )}
      </div>

      {/* How to connect */}
      <div className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-wider px-1" style={{ color: "var(--text-3)" }}>
          Connect your watch
        </p>
        <Collapsible icon={Apple} label="iPhone (any watch)" hint="3-step setup" defaultOpen>
          <IphoneGuide shortcutLink={shortcutUrl()} />
        </Collapsible>
        <Collapsible icon={Watch} label="Workouts from Apple Watch (optional)" hint="5-step setup with Health Auto Export">
          <WorkoutsGuide />
        </Collapsible>
        <div className="rounded-xl px-4 py-3 flex items-start gap-3" style={{ background: "var(--surface-1)", border: "1px solid var(--border)" }}>
          <div className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: "var(--surface-3)" }}>
            <Smartphone aria-hidden="true" className="w-4 h-4" style={{ color: "var(--text-1)" }} />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold" style={{ color: "var(--text-1)" }}>Android</p>
            <p className="text-xs mt-0.5 leading-relaxed" style={{ color: "var(--text-2)" }}>{ANDROID_NOTE}</p>
          </div>
        </div>
      </div>

      {confirmRegenerate && (
        <Sheet
          variant="dialog"
          title="Make a new sync link?"
          onClose={() => { if (!regenerating) setConfirmRegenerate(false); }}
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmRegenerate(false)} disabled={regenerating} className="btn-secondary text-xs min-h-11 px-4">
                Cancel
              </button>
              <button type="button" onClick={regenerate} disabled={regenerating} className="btn-primary text-xs min-h-11 px-4 inline-flex items-center gap-1.5 disabled:opacity-50">
                {regenerating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {regenerating ? "Making link…" : "Make new link"}
              </button>
            </div>
          }
        >
          <p className="text-sm" style={{ color: "var(--text-2)" }}>
            Your current link will stop working. You&apos;ll need to paste the new link into any connected app.
          </p>
        </Sheet>
      )}
    </div>
  );
}
