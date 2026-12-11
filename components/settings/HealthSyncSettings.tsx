"use client";
import { useState, useEffect, useCallback, useId, useRef } from "react";
import { Copy, Check, RefreshCw, Send, Loader2, Apple, Smartphone, ChevronDown, ChevronUp, AlertCircle } from "lucide-react";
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

function Step({ n, text }: { n: number; text: string }) {
  return (
    <div className="flex items-start gap-2.5">
      <span
        className="w-5 h-5 rounded-full flex items-center justify-center text-xs font-black flex-shrink-0 mt-0.5"
        style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
      >
        {n}
      </span>
      <p className="text-xs leading-relaxed" style={{ color: "var(--text-2)" }} dangerouslySetInnerHTML={{ __html: text }} />
    </div>
  );
}

function PlatformGuide({ platform }: { platform: "apple" | "mi" }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  const appleSteps = [
    `On your iPhone, install <span class="font-semibold" style="color: var(--text-1)">Health Auto Export</span> from the App Store (it's free with a one-time purchase for REST API).`,
    `Open the app → tap <span class="font-semibold" style="color: var(--text-1)">Automations</span> → <span class="font-semibold" style="color: var(--text-1)">+ New Automation</span>.`,
    `Choose <span class="font-semibold" style="color: var(--text-1)">REST API</span> as the export type.`,
    `Paste your sync link into the <span class="font-semibold" style="color: var(--text-1)">URL</span> field. Method: <span class="font-semibold" style="color: var(--text-1)">POST</span>. Format: <span class="font-semibold" style="color: var(--text-1)">JSON</span>.`,
    `Under <span class="font-semibold" style="color: var(--text-1)">Data</span>, enable: <span class="font-semibold" style="color: var(--text-1)">Workouts</span>, <span class="font-semibold" style="color: var(--text-1)">Body Mass</span>, <span class="font-semibold" style="color: var(--text-1)">Steps</span>.`,
    `Set the <span class="font-semibold" style="color: var(--text-1)">Key Mapping</span> → workouts array key: <span class="font-mono text-xs px-1 rounded" style="background: var(--surface-3); color: var(--text-1); border: 1px solid var(--border)">workouts</span>, body mass key: <span class="font-mono text-xs px-1 rounded" style="background: var(--surface-3); color: var(--text-1); border: 1px solid var(--border)">bodyWeightKg</span>, steps key: <span class="font-mono text-xs px-1 rounded" style="background: var(--surface-3); color: var(--text-1); border: 1px solid var(--border)">steps</span>.`,
    `Set schedule to <span class="font-semibold" style="color: var(--text-1)">Every Hour</span> (or Daily). Tap <span class="font-semibold" style="color: var(--text-1)">Save</span>.`,
    `Tap <span class="font-semibold" style="color: var(--text-1)">Run Now</span> once to send your data. Your workouts, weight and steps will appear on the Train and Fuel pages.`,
  ];

  const miSteps = [
    `<span class="font-semibold" style="color: var(--text-1)">iPhone users:</span> Mi Fitness on iPhone syncs directly to <span class="font-semibold" style="color: var(--text-1)">Apple Health</span> — skip to the Apple Watch guide above. Health Auto Export reads from Apple Health, so it picks up your Mi Watch data automatically.`,
    `<span class="font-semibold" style="color: var(--text-1)">Android users:</span> Install <span class="font-semibold" style="color: var(--text-1)">Health Connect</span> from the Play Store (free, by Google).`,
    `Open <span class="font-semibold" style="color: var(--text-1)">Mi Fitness</span> → Profile → Settings → <span class="font-semibold" style="color: var(--text-1)">Health Connect</span> → Enable sync. Allow all permissions (workouts, body weight, steps).`,
    `Install <span class="font-semibold" style="color: var(--text-1)">MacroDroid</span> (free) from the Play Store — the easiest way to send data to a webhook on Android.`,
    `MacroDroid → <span class="font-semibold" style="color: var(--text-1)">Macros</span> → + → Trigger: <span class="font-semibold" style="color: var(--text-1)">Timer</span> → Repeat every 1 hour.`,
    `Add Action → <span class="font-semibold" style="color: var(--text-1)">Networking</span> → <span class="font-semibold" style="color: var(--text-1)">HTTP Request</span>. Method: POST. URL: paste your sync link.`,
    `Headers: <span class="font-mono text-xs px-1 rounded" style="background: var(--surface-3); color: var(--text-1); border: 1px solid var(--border)">Content-Type: application/json</span>. Body: <span class="font-mono text-xs px-1 rounded" style="background: var(--surface-3); color: var(--text-1); border: 1px solid var(--border)">{"steps":STEPS,"bodyWeightKg":WEIGHT}</span> — replace STEPS and WEIGHT with MacroDroid's Health Connect variables so your real numbers are sent.`,
    `Save and run once manually. Your steps and weight will appear on the Train and Fuel pages.`,
  ];

  const steps = platform === "apple" ? appleSteps : miSteps;
  const label = platform === "apple" ? "Apple Watch / iPhone" : "Mi Watch / Android";
  const Icon = platform === "apple" ? Apple : Smartphone;
  const color = platform === "apple" ? "var(--text-1)" : "var(--status-success)";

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
        <div
          className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0"
          style={{ background: "var(--surface-3)" }}
        >
          <Icon className="w-4 h-4" style={{ color }} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-xs font-bold" style={{ color: "var(--text-1)" }}>{label}</p>
          <p className="text-xs mt-0.5" style={{ color: "var(--text-3)" }}>
            {open ? "Tap to collapse" : `${steps.length}-step setup guide`}
          </p>
        </div>
        {open
          ? <ChevronUp className="w-4 h-4 flex-shrink-0" style={{ color: "var(--text-3)" }} />
          : <ChevronDown className="w-4 h-4 flex-shrink-0" style={{ color: "var(--text-3)" }} />
        }
      </button>

      {open && (
        <div id={panelId} className="px-4 pb-4 pt-2 space-y-3" style={{ background: "var(--surface-1)" }}>
          {steps.map((text, i) => (
            <Step key={i} n={i + 1} text={text} />
          ))}
        </div>
      )}
    </div>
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
      <div className="rounded-2xl px-4 py-4" style={{ background: "var(--surface-1)", border: "1px solid var(--border)" }}>
        <p className="text-sm font-bold" style={{ color: "var(--text-1)" }}>Sync your watch &amp; health data</p>
        <p className="text-xs mt-1 leading-relaxed" style={{ color: "var(--text-3)" }}>
          Push workouts, body weight and steps into SATAT from any device that can send data to a web address —
          they&apos;ll auto-appear on your Workout and Diet pages. This is your private sync link; keep it secret.
        </p>
      </div>

      {/* Sync link */}
      <div className="rounded-2xl px-4 py-4" style={{ background: "var(--surface-1)", border: "1px solid var(--border)" }}>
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
                className="flex-1 min-w-0 truncate text-xs px-3 py-2.5 rounded-xl font-mono"
                style={{ background: "var(--surface-3)", color: "var(--text-2)", border: "1px solid var(--border)" }}
              >
                {ingestUrl}
              </code>
              <button
                type="button"
                onClick={() => copy(ingestUrl, "url")}
                className="min-h-11 min-w-11 flex items-center justify-center rounded-xl flex-shrink-0 active:scale-90 transition-all"
                style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
                aria-label="Copy sync link"
              >
                {copied === "url" ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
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
        <PlatformGuide platform="apple" />
        <PlatformGuide platform="mi" />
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
