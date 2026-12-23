// Runs Google Lighthouse on every SATAT screen, one at a time.
//
//   node scripts/test-screens.mjs --public     screens that need no sign-in
//   node scripts/test-screens.mjs              signed-in screens (you sign in once)
//
// Start the app first (npm run build, then npm start). Only loads pages: it
// never clicks, saves, pays or uses AI. Works against this computer only.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const BASE = process.env.SCREENS_URL || "http://localhost:3000";
if (!/^http:\/\/localhost:\d+$/.test(BASE)) {
  console.error("This test only runs against localhost.");
  process.exit(1);
}
const isPublic = process.argv.includes("--public");
const SCREENS = isPublic
  ? { Landing: "/", Pricing: "/pricing", Privacy: "/privacy", Terms: "/terms", Credits: "/credits", "Under 18": "/onboarding/under-18" }
  : {
      Today: "/dashboard", Plan: "/dashboard/tasks", Fuel: "/dashboard/diet", Train: "/dashboard/workout",
      Orbit: "/dashboard/orbit", Settings: "/dashboard/settings", "Pricing (signed in)": "/pricing",
      "Onboarding (update setup)": "/onboarding?mode=update",
    };
const OUT = "screen-reports";
const PORT = 9333;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = [process.env.CHROME_PATH, "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome"].find((p) => p && existsSync(p));
if (!chrome) { console.error("Google Chrome was not found."); process.exit(1); }
if (!(await fetch(BASE).catch(() => null))?.ok) { console.error(`SATAT is not running at ${BASE}. Run "npm start" first.`); process.exit(1); }

// A separate, temporary Chrome profile. It holds your sign-in, so it is deleted at the end.
const profile = mkdtempSync(join(tmpdir(), "satat-screens-"));
const browser = spawn(chrome, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--no-first-run",
  "--no-default-browser-check", ...(isPublic ? ["--headless=new"] : []), isPublic ? "about:blank" : BASE], { stdio: "ignore" });
const tabs = () => fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json()).catch(() => []);

const results = [];
try {
  for (let i = 0; i < 20 && !(await tabs()).length; i++) await wait(500);
  if (!isPublic) {
    console.log("\nA new Chrome window is open. Sign in there, press Skip if the welcome video shows,\nand wait for the Today screen. The test then starts by itself (10 minutes to sign in).\n");
    let ready = false;
    for (let i = 0; i < 300 && !ready; i++) {
      await wait(2000);
      ready = (await tabs()).some((t) => t.type === "page" && t.url.startsWith(`${BASE}/dashboard`));
    }
    if (!ready) throw new Error("Nobody signed in, so nothing was tested.");
    console.log("Signed in. Waiting 20 seconds so you can press Skip on the welcome video...");
    await wait(20000);
  }
  mkdirSync(OUT, { recursive: true });
  for (const [name, path] of Object.entries(SCREENS)) {
    process.stdout.write(`Testing ${name}...`);
    const file = join(OUT, `${isPublic ? "public" : "signed-in"}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, "")}`);
    for (const ext of [".report.json", ".report.html"]) rmSync(file + ext, { force: true });
    spawnSync(`npx --yes lighthouse ${BASE}${path} --port=${PORT} --disable-storage-reset --only-categories=performance,accessibility,best-practices --output=json --output=html --output-path=${file} --quiet`, { shell: true, stdio: "ignore", timeout: 120000 });
    if (!existsSync(file + ".report.json")) { results.push({ Screen: name, Result: "could not be tested" }); console.log(" failed"); continue; }
    const r = JSON.parse(readFileSync(file + ".report.json", "utf8"));
    const landed = new URL(r.finalDisplayedUrl).pathname;
    const score = (k) => (r.categories[k]?.score == null ? "-" : Math.round(r.categories[k].score * 100));
    results.push({ Screen: name, Speed: score("performance"), Accessibility: score("accessibility"), "Best practices": score("best-practices"),
      "Main content": r.audits["largest-contentful-paint"]?.displayValue?.replace(/\u00a0/g, " ") ?? "-",
      Result: landed === new URL(path, BASE).pathname ? "tested" : `sent to ${landed}, NOT tested` });
    console.log(" done");
  }
} catch (e) {
  console.error("\n" + e.message);
  process.exitCode = 1;
} finally {
  // Ask Chrome to close, then remove the temporary profile and the sign-in with it.
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(browser.pid), "/t", "/f"], { stdio: "ignore" });
  else browser.kill();
  await wait(1500);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 500 }); }
  catch { console.error(`Please delete this folder, it holds your test sign-in: ${profile}`); }
}
if (results.length) {
  console.table(results);
  writeFileSync(join(OUT, isPublic ? "summary-public.json" : "summary-signed-in.json"), JSON.stringify(results, null, 2));
  console.log(`Full reports are in the ${OUT} folder.`);
}
