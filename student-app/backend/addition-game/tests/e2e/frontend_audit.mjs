// Frontend audit driver: headless Chrome via CDP, no dependencies.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import os from "node:os";
// Usage: python tests/e2e/run_frontend_audit.py  (creates test data, starts the server, runs this)
const WORK = process.env.DINSII_AUDIT_OUT || fs.mkdtempSync(path.join(os.tmpdir(), "dinsii-audit-"));
const OUT = path.join(WORK, "shots"); fs.mkdirSync(OUT, { recursive: true });
// Student App integration: the game runs inside the Student App (Cognitive
// Games → Addition) in a same-origin iframe; the child is signed in through the
// Student App's mock session (no game login). Checks run inside the game frame.
const ORIGIN = (process.env.DINSII_AUDIT_URL || "http://127.0.0.1:8766/").replace(/\/$/, "");
const APP = `${ORIGIN}/frontend/index.html`;
const GAME_PAGE = `${ORIGIN}/frontend/src/features/games/addition/index.html`;
const API = "/api/cognitive-games/addition";
// Fictional Student App accounts for the seeded audit students (from the runner):
// sid -> { accountId, gameId, name }. The game ID is the adapter's hashed ID.
const ACCOUNTS = JSON.parse(process.env.DINSII_AUDIT_ACCOUNTS || "{}");
const gid = (sid) => ACCOUNTS[sid].gameId;
const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=9334",
  "--no-first-run", `--user-data-dir=${path.join(WORK, "profile")}`, "--hide-scrollbars", "about:blank"], { stdio: "ignore" });
let targets; for (let i = 0; i < 50; i++) { try { targets = await (await fetch("http://127.0.0.1:9334/json/list")).json(); if (targets.some((t) => t.type === "page")) break; } catch {} await sleep(200); }
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0; const pending = new Map(); const jsErrors = []; const contexts = new Map();
ws.addEventListener("message", (m) => { const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  if (msg.method === "Runtime.exceptionThrown") jsErrors.push(msg.params.exceptionDetails.exception?.description?.slice(0, 200));
  // Track each frame's main-world context, to evaluate inside the game iframe.
  if (msg.method === "Runtime.executionContextCreated" && msg.params.context.auxData?.isDefault) contexts.set(msg.params.context.auxData.frameId, msg.params.context.id);
  if (msg.method === "Runtime.executionContextDestroyed") for (const [f, c] of contexts) if (c === msg.params.executionContextId) contexts.delete(f);
  if (msg.method === "Runtime.executionContextsCleared") contexts.clear(); });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
/** The Addition iframe's main-world context id, or null while it loads. */
async function gameContext() {
  const tree = (await send("Page.getFrameTree")).result?.frameTree;
  const child = (tree?.childFrames || []).find((f) => f.frame.url.startsWith(GAME_PAGE));
  return child ? contexts.get(child.frame.id) ?? null : null;
}
// `ev` runs inside the game frame (where every game check looks); `evTop` in the Student App page.
const evIn = async (inGame, expr) => { const params = { expression: expr, awaitPromise: true, returnByValue: true };
  if (inGame) { const ctx = await gameContext(); if (!ctx) throw new Error("game frame not ready"); params.contextId = ctx; }
  const r = await send("Runtime.evaluate", params);
  if (r.result?.exceptionDetails) throw new Error("eval: " + r.result.exceptionDetails.exception?.description); return r.result?.result?.value; };
const ev = (expr) => evIn(true, expr);
const evTop = (expr) => evIn(false, expr);
const waitFor = async (sel, ms = 8000) => { for (let t = 0; t < ms; t += 100) { try { if (await ev(`!!document.querySelector(${JSON.stringify(sel)})`)) return; } catch { /* frame loading */ } await sleep(100); } throw new Error("timeout " + sel); };
/** Sign a seeded audit student in to the Student App (mock session, onboarding
 *  done) and open Cognitive Games → Addition. Replaces the old welcome screen +
 *  localStorage "Continue as" navigation. Waits until the game has loaded. */
async function openGame(sid) {
  const { accountId, name } = ACCOUNTS[sid];
  await send("Page.navigate", { url: `${ORIGIN}/frontend/src/features/auth/login-ui.html#student-login` });
  for (let t = 0; t < 100 && !(await evTop(`document.readyState === "complete"`).catch(() => false)); t++) await sleep(100);
  await evTop(`(() => {
    const all = JSON.parse(localStorage.getItem("dinsii.mock.student-accounts") || "{}");
    all[${JSON.stringify(accountId)}] = { id: ${JSON.stringify(accountId)}, onboardingComplete: true, profile: { displayName: ${JSON.stringify(name)}, classLevel: "3" } };
    localStorage.setItem("dinsii.mock.student-accounts", JSON.stringify(all));
    sessionStorage.setItem("dinsii.mock.session", JSON.stringify({ role: "student", purpose: "login", accountId: ${JSON.stringify(accountId)}, setupComplete: true, mock: true }));
    return true; })()`);
  await send("Page.navigate", { url: `${APP}#/student/cognitive/addition` });
  for (let t = 0; t < 200; t++) { try { if (await ev(`!!document.querySelector(".dash .hero, .results-card[role=alert]")`)) return; } catch { /* loading */ } await sleep(100); }
  throw new Error("timeout opening Addition for " + sid);
}
/** Page coordinates of the game frame's top-left corner (for real input events). */
const frameOffset = () => evTop(`(() => { const r = document.querySelector("iframe.ms-frame").getBoundingClientRect(); return { x: r.left, y: r.top }; })()`);
const shot = async (name) => { await sleep(500); const r = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(path.join(OUT, name + ".png"), Buffer.from(r.result.data, "base64")); };
const KEYS = { Enter: ["Enter", 13, "\r"], " ": ["Space", 32, " "], Tab: ["Tab", 9, ""], ArrowDown: ["ArrowDown", 40, ""], ArrowUp: ["ArrowUp", 38, ""] };
const key = async (k) => {
  const [code, vk, text] = KEYS[k] || [`Digit${k}`, 48 + Number(k), k];
  await send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", key: k, code, windowsVirtualKeyCode: vk, ...(text ? { text } : {}) });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk });
  await sleep(60);
};
const active = () => ev(`(() => { const a = document.activeElement; return a ? (a.className || a.tagName) + "|" + (a.getAttribute("aria-label") || a.textContent.trim().slice(0, 12)) : "none"; })()`);
/** Press Tab until the focused element matches the JS predicate source `pred` (given el). */
const tabTo = async (pred, max = 40) => {
  for (let i = 0; i < max; i++) {
    if (await ev(`(() => { const el = document.activeElement; return !!el && (${pred}); })()`)) return true;
    await key("Tab");
  }
  throw new Error("tabTo never reached: " + pred);
};
const failures = [];
await send("Runtime.enable"); await send("Page.enable");

const KIND = `(() => { const a = document.querySelector(".play-area");
  if (a.querySelector(".choices")) return "Multiple Choice"; if (a.querySelector(".tf")) return "True / False";
  if (a.querySelector(".weights")) return "Balance Scale"; if (a.querySelector(".nl")) return "Number Line";
  if (a.querySelector(".order-list")) return "Order by Size"; if (a.querySelector(".match")) return "Match Pairs";
  if (a.querySelector(".compare")) return "Compare"; if (a.querySelector(".op-buttons")) return "Missing Operator";
  if (a.querySelector(".blocks")) return "Visual Blocks"; if (a.querySelector(".pattern")) return "Number Pattern";
  return a.querySelector(".equation .slot") && a.querySelectorAll(".equation > span").length === 5 && a.querySelector(".equation").lastChild.classList.contains("slot") ? "Number Pad" : "Missing Operand"; })()`;

const AUDIT = `(() => {
  const vw = innerWidth, issues = [];
  if (document.documentElement.scrollWidth > vw + 1) issues.push("page scrolls sideways (" + document.documentElement.scrollWidth + "px > " + vw + "px)");
  const area = document.querySelector(".play-area");
  for (const el of area.querySelectorAll("*")) { const r = el.getBoundingClientRect();
    if (r.width && (r.right > vw + 1 || r.left < -1)) { issues.push("element off-screen: ." + [...el.classList].join(".") + " right=" + Math.round(r.right)); break; } }
  for (const el of area.querySelectorAll(".choice,.match-card,.expr-bubble,.order-item .text,.bead,.readout,.slot,.weight,.lbl,.block-group"))
    if (el.scrollWidth > el.clientWidth + 2) { issues.push("text clipped in ." + el.className.split(" ")[0] + ' "' + el.textContent.trim().slice(0, 20) + '"'); }
  const lbls = [...area.querySelectorAll(".nl-point .lbl")].map((e) => e.getBoundingClientRect());
  // Overlap = the label boxes intersect (labels may sit on two rows on phones).
  const hit = (p, q) => p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1;
  if (lbls.some((p, i) => lbls.some((q, j) => j > i && hit(p, q)))) issues.push("number-line labels overlap");
  for (const t of area.querySelectorAll("svg text")) { const r = t.getBoundingClientRect(), box = t.previousElementSibling?.getBoundingClientRect();
    if (box && (r.left < box.left - 1 || r.right > box.right + 1)) issues.push("balance pan text wider than its label box"); }
  const small = [...document.querySelectorAll(".play-area button, .game-bottom button, .game-top button")]
    .map((b) => b.getBoundingClientRect()).filter((r) => r.width && Math.min(r.width, r.height) < 44).map((r) => Math.round(Math.min(r.width, r.height)));
  if (small.length) issues.push("touch targets < 44px: " + small.length + " (smallest " + Math.min(...small) + "px)");
  return issues; })()`;

async function answerAnything(kind) {
  await ev(`(() => { const a = document.querySelector(".play-area"); const k = ${JSON.stringify(kind)};
    if (k === "Multiple Choice") a.querySelector(".choice").click(); else if (k === "True / False") a.querySelector(".tf-btn").click();
    else if (k === "Balance Scale") a.querySelector(".weight").click(); else if (k === "Number Line") a.querySelectorAll(".nl-point")[1].click();
    else if (k === "Order by Size") {} else if (k === "Match Pairs") { const c = a.querySelectorAll(".match-col"); for (let i = 0; i < c[0].children.length; i++) { c[0].children[i].click(); c[1].children[i].click(); } }
    else if (k === "Compare" || k === "Missing Operator") a.querySelector(".op-btn").click();
    else [...a.querySelectorAll(".key")].find((b) => b.textContent === "7").click(); })()`);
}

async function round(label, w, h, sid, opts = {}) {
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 800 });
  await send("Emulation.setTouchEmulationEnabled", { enabled: w < 800 });
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: opts.reduced ? "reduce" : "no-preference" }] });
  await openGame(sid);
  await waitFor(".dash .hero"); const dashIssues = await ev(`document.documentElement.scrollWidth > innerWidth + 1 ? ["dashboard scrolls sideways"] : []`);
  if (opts.reduced) {
    const anim = await ev(`getComputedStyle(document.querySelector(".mascot svg")).animationDuration + " / " + getComputedStyle(document.querySelector(".world.current .world-node"), "::after").animationIterationCount`);
    console.log(`  [reduced-motion] mascot animation-duration / pulse iterations: ${anim}`);
  }
  await ev(`document.querySelector(".stage-card .btn").click()`);
  const report = {};
  for (let q = 1; q <= 12; q++) {
    await waitFor(".play-area > .stack"); await sleep(250);
    const kind = await ev(KIND);
    report[kind] = await ev(AUDIT);
    if (opts.shots) await shot(`${label}-q${String(q).padStart(2, "0")}-${kind.replace(/[^a-z]/gi, "")}`);
    if (false && opts.keyboard && !opts.kbDone && ["Multiple Choice", "True / False", "Balance Scale", "Missing Operator", "Compare", "Number Line", "Number Pad", "Missing Operand", "Visual Blocks", "Number Pattern"].includes(kind)) {
      // Keyboard-only child: Tab to an answer button and press Enter.
      const sel = { "Multiple Choice": ".choice", "True / False": ".tf-btn", "Balance Scale": ".weight", "Missing Operator": ".op-btn", "Compare": ".op-btn", "Number Line": ".nl-point" }[kind] || ".key";
      await ev(`document.querySelector(".play-area ${sel}").focus()`);
      await key("Enter", "Enter", 13); await sleep(200);
      const state = await ev(`({ pressed: document.querySelector(".play-area ${sel}").getAttribute("aria-pressed"), readout: (document.querySelector(".play-area .slot, .play-area .bead.missing")||{}).textContent, feedback: !!document.querySelector(".feedback") })`);
      console.log(`  [keyboard] Enter on focused ${kind} button (${sel}) ->`, JSON.stringify(state));
      opts.kbDone = true;
      if (state.feedback) { await ev(`document.querySelector(".feedback .btn").click()`); continue; }
    }
    if (opts.drag && kind === "Order by Size") {
      const before = await ev(`[...document.querySelectorAll(".order-item")].map(li => li.dataset.value).join(" | ")`);
      const r = await ev(`(() => { const h = document.querySelector(".order-item .handle").getBoundingClientRect(); const l = document.querySelector(".order-list").getBoundingClientRect(); return [h.x + h.width/2, h.y + h.height/2, l.bottom - 5]; })()`);
      const off = await frameOffset(); r[0] += off.x; r[1] += off.y; r[2] += off.y;  // frame -> page coordinates
      if (w < 800) {
        await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: r[0], y: r[1] }] });
        for (let y = r[1]; y <= r[2]; y += 15) await send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: r[0], y }] });
        await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      } else {
        await send("Input.dispatchMouseEvent", { type: "mousePressed", x: r[0], y: r[1], button: "left", clickCount: 1 });
        for (let y = r[1]; y <= r[2]; y += 15) await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: r[0], y, button: "left", buttons: 1 });
        await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: r[0], y: r[2], button: "left", clickCount: 1 });
      }
      await sleep(200);
      const after = await ev(`[...document.querySelectorAll(".order-item")].map(li => li.dataset.value).join(" | ")`);
      console.log(`  [drag ${w < 800 ? "touch" : "mouse"}] first item dragged to bottom: ${before.split(" | ")[0]} now at position ${after.split(" | ").indexOf(before.split(" | ")[0]) + 1}/4`);
    }
    await answerAnything(kind);
    if (await ev(`document.querySelector(".btn-check").disabled`)) report[kind].push("Check stayed disabled after answering");
    await ev(`document.querySelector(".btn-check").click()`); await waitFor(".feedback");
    if (q === 1) report.__feedback = await ev(`document.querySelector(".feedback h2").textContent`);
    await ev(`document.querySelector(".feedback .btn").click()`);
  }
  await waitFor(".results-card");
  if (opts.shots) await shot(`${label}-results`);
  const resIssues = await ev(`document.documentElement.scrollWidth > innerWidth + 1 ? ["results scrolls sideways"] : []`);
  console.log(`\n== ${label} ${w}x${h} (stage 60, 5-digit + 5-digit) ==`);
  console.log("  dashboard:", dashIssues.length ? dashIssues : "ok", "| results:", resIssues.length ? resIssues : "ok", "| first feedback:", report.__feedback);
  delete report.__feedback;
  for (const [k, v] of Object.entries(report)) console.log(`  ${k.padEnd(17)} ${v.length ? v.join("; ") : "ok"}`);
}

// ---------------------------------------------------------------------------
// H4: a whole round using ONLY real key events (Tab / Space / Enter / digits).
async function keyboardRound(sid) {
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await openGame(sid);                                                       // no welcome / "Continue as" screen
  await waitFor(".dash .hero");
  await tabTo(`el.closest(".stage-card") && el.classList.contains("btn")`); await key(" "); // Space activates
  console.log("\n== keyboard-only round (Tab / Space / Enter / digits; no clicks) ==");
  const SINGLE = { "Multiple Choice": ".choice", "True / False": ".tf-btn", "Balance Scale": ".weight", "Missing Operator": ".op-btn", "Compare": ".op-btn", "Number Line": ".nl-point" };
  for (let q = 1; q <= 12; q++) {
    await waitFor(".play-area > .stack"); await sleep(200);
    const kind = await ev(KIND);
    const notes = [];
    if (!(await ev(`document.activeElement === document.querySelector(".play-area")`))) notes.push("focus not on question at start: " + await active());
    if (SINGLE[kind]) {
      const sel = SINGLE[kind];
      await tabTo(`el.matches(".play-area ${sel}")`);
      const ring = await ev(`(() => { const s = getComputedStyle(document.activeElement); return s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2; })()`);
      if (!ring) notes.push("no visible focus ring on " + sel);
      await key(q % 2 ? " " : "Enter");                                       // select with Space or Enter
      if (await ev(`document.activeElement.getAttribute("aria-pressed")`) !== "true") notes.push(`${q % 2 ? "Space" : "Enter"} did not select`);
      await key("Enter");                                                     // Enter again = Check
    } else if (kind === "Order by Size") {
      await tabTo(`el.matches(".play-area .order-item .handle")`);
      const first = await ev(`document.activeElement.closest(".order-item").dataset.value`);
      await key("ArrowDown");
      if (await ev(`[...document.querySelectorAll(".order-item")].findIndex(li => li.dataset.value === ${JSON.stringify(first)}) !== 1`)) notes.push("ArrowDown on handle did not move item");
      await tabTo(`el.matches(".play-area .order-item .mv") && !el.disabled`); await key("Enter");
      await tabTo(`el.classList.contains("btn-check")`); await key("Enter");
    } else if (kind === "Match Pairs") {
      for (let i = 0; i < 4; i++) {
        await tabTo(`el.matches(".match-col:first-child .match-card") && !el.classList.contains("paired")`); await key(" ");
        await tabTo(`el.matches(".match-col:last-child .match-card") && !el.classList.contains("paired")`); await key("Enter");
      }
      if (await ev(`document.querySelectorAll(".match-card.paired").length`) !== 8) notes.push("pairs not all matched by keyboard");
      await tabTo(`el.classList.contains("btn-check")`); await key("Enter");
    } else {
      // Number entry: type on the keyboard, then also use an on-screen key via Tab+Enter.
      await key("4"); await key("2");
      await tabTo(`el.matches(".play-area .key") && el.textContent === "7"`); await key("Enter"); await key(" ");
      const shown = await ev(`(document.querySelector(".play-area .slot, .play-area .bead.missing") || {}).textContent`);
      if (shown.replace(/,/g, "") !== "4277") notes.push(`typed 4,2 + key 7 (Enter, Space) shows "${shown}"`);
      await tabTo(`el.classList.contains("btn-check")`); await key("Enter");
    }
    try { await waitFor(".feedback", 3000); } catch { notes.push("answer could not be submitted by keyboard"); console.log(`  Q${q} ${kind.padEnd(17)} FAIL ${notes.join("; ")}`); failures.push(`keyboard ${kind}`); return; }
    if (!(await ev(`document.activeElement === document.querySelector(".feedback .btn")`))) notes.push("focus not moved to Next");
    console.log(`  Q${q} ${kind.padEnd(17)} ${notes.length ? "FAIL " + notes.join("; ") : "ok"}`);
    if (notes.length) failures.push(`keyboard ${kind}: ${notes.join("; ")}`);
    await key("Enter");                                                         // Next via keyboard
  }
  await waitFor(".results-card");
  console.log("  results reached by keyboard: yes");
}

// ---------------------------------------------------------------------------
// C1: the progress file is held open by another process (like OneDrive) while
// the last answer is saved. Nothing may claim success until it really saved.
async function saveFailureScenario(sid) {
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await openGame(sid);
  await waitFor(".dash .hero");
  const before = await ev(`fetch("${API}/students/${gid(sid)}").then(r => r.json()).then(s => s.stage_progress)`);
  await ev(`document.querySelector(".stage-card .btn").click()`);
  for (let q = 1; q <= 12; q++) {
    await waitFor(".play-area > .stack"); await sleep(150);
    const kind = await ev(KIND);
    let holder = null;
    if (q === 12) {
      const { spawn: sp } = await import("node:child_process");
      holder = sp(process.env.DINSII_PYTHON || "python", ["-c",
        `import sys,time; f=open(sys.argv[1],'rb'); print('held',flush=True); time.sleep(45); f.close()`, process.env.DINSII_PROGRESS_FILE]);
      await new Promise((r) => holder.stdout.once("data", r));
    }
    await answerAnything(kind);
    await ev(`document.querySelector(".btn-check").click()`); await waitFor(".feedback", 15000);
    await ev(`document.querySelector(".feedback .btn").click()`);
    if (holder) {
      await waitFor(".results-card", 90000);
      const screenText = await ev(`document.querySelector(".results-card").innerText`);
      await shot("c1-save-failed");
      const claims = /mastery|stage mastered|unlocked|next stage/i.test(screenText) || await ev(`!!document.querySelector(".stars, .big-score")`);
      console.log("\n== C1: file locked by another process during the final save ==");
      console.log(`  screen while unsaved: "${screenText.replace(/\s+/g, " ").slice(0, 120)}…"`);
      console.log("  claims success / shows mastery while unsaved:", claims);
      if (claims || !/couldn't save/i.test(screenText)) failures.push("C1: unsaved round shown as success");
      const during = await ev(`fetch("${API}/students/${gid(sid)}").then(r => r.json()).then(s => s.stage_progress)`);
      await new Promise((r) => holder.on("exit", r));                           // OneDrive lets go
      await ev(`[...document.querySelectorAll(".results-card .btn")].find(b => /try saving/i.test(b.textContent)).click()`);
      await waitFor(".results-card .big-score", 30000);
      const after = await ev(`fetch("${API}/students/${gid(sid)}").then(r => r.json()).then(s => s.stage_progress)`);
      const shownMastery = await ev(`document.querySelector(".mastery-row strong").textContent`);
      await shot("c1-saved-after-retry");
      console.log(`  progress on server: before=${before} while-locked=${during} after-retry=${after}; screen shows ${shownMastery}`);
      if (during !== before) failures.push("C1: progress changed while save failed");
      if (after === before && !/0%/.test(shownMastery)) failures.push("C1: retry did not persist");
      if (`${Math.round(after * 10) / 10}%` !== shownMastery) failures.push(`C1: screen ${shownMastery} != server ${after}`);
    }
  }
}

// H5: a quarantined profile gets a clear explanation and is never re-registered.
async function quarantineScenario(sid) {
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false });
  await openGame(sid);
  await waitFor(".results-card[role=alert]");
  const text = await ev(`document.querySelector(".results-card").innerText`);
  await shot("h5-quarantined");
  console.log("\n== H5: quarantined profile ==");
  console.log(`  remembered-student screen: "${text.replace(/\s+/g, " ").slice(0, 140)}"`);
  if (!/grown-up/i.test(text) || !/Nothing has been deleted/i.test(text)) failures.push("H5: no clear quarantine explanation");
  // Student App integration: there is no game login to type the ID into. The
  // child goes back to Cognitive Games and opens Addition again (signed in as
  // the same student): it must explain again and never offer a new profile.
  await ev(`[...document.querySelectorAll(".results-card .btn")].find(b => /Back to Cognitive Games/i.test(b.textContent)).click()`);
  for (let t = 0; t < 50 && (await evTop("location.hash")) !== "#/student/cognitive"; t++) await sleep(100);
  const backed = (await evTop("location.hash")) === "#/student/cognitive";
  await openGame(sid);
  await waitFor(".results-card[role=alert]");
  const err = await ev(`document.querySelector(".results-card").innerText`);
  const registerShown = await ev(`!!document.querySelector("#sid, #sname, .dash")`);
  console.log(`  back to Cognitive Games: ${backed} | reopened message: "${err.replace(/\s+/g, " ").slice(0, 80)}…" | register/map shown: ${registerShown}`);
  if (!backed || !/grown-up/i.test(err) || registerShown) failures.push("H5: reopening did not explain quarantine");
  const health = await ev(`fetch("${API}/health").then(r => r.json())`);
  console.log("  health quarantined_profiles:", health.quarantined_profiles);
  if (health.quarantined_profiles !== 1) failures.push("H5: health count wrong");
}

// H3: the server is killed and restarted (runner handshake).
async function restartServer() {
  const req = path.join(WORK, "restart.req"), done = path.join(WORK, "restart.done");
  fs.rmSync(done, { force: true }); fs.writeFileSync(req, "1");
  for (let t = 0; t < 900 && !fs.existsSync(done); t++) await sleep(100);
  if (!fs.existsSync(done)) throw new Error("server restart timed out");
}
async function openDashboard(sid) {
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await openGame(sid);
  await waitFor(".dash .hero");
}
async function answerShown() {
  await waitFor(".play-area > .stack"); await sleep(200);
  await answerAnything(await ev(KIND));
  await ev(`document.querySelector(".btn-check").click()`); await waitFor(".feedback", 15000);
  await ev(`document.querySelector(".feedback .btn").click()`);
}
const qText = () => ev(`document.querySelector(".q-count").textContent + " | " + document.querySelector(".play-area").innerText.replace(/\\s+/g, " ")`);
const serverStudent = (sid) => ev(`fetch("${API}/students/${gid(sid)}").then(r => r.json())`);

async function restartMidRound(sid) {
  console.log("\n== H3: server killed and restarted after question 6 ==");
  await openDashboard(sid);
  await ev(`document.querySelector(".stage-card .btn").click()`);
  for (let q = 1; q <= 6; q++) await answerShown();
  await waitFor(".play-area > .stack"); await sleep(300);
  const before = await qText();
  await restartServer();
  await openDashboard(sid);  // the child reloads the page
  await ev(`document.querySelector(".stage-card .btn").click()`);
  await waitFor(".play-area > .stack"); await sleep(300);
  const after = await qText();
  console.log(`  before restart: ${before.slice(0, 70)}`);
  console.log(`  after restart:  ${after.slice(0, 70)}`);
  if (!before.startsWith("7 / 12") || after !== before) failures.push("H3: round did not resume at the same question 7");
  for (let q = 7; q <= 12; q++) await answerShown();
  await waitFor(".results-card .big-score", 30000);
  const s = await serverStudent(sid);
  const shown = await ev(`document.querySelector(".mastery-row strong").textContent`);
  console.log(`  finished after restart: total_attempts=${s.total_attempts}, server mastery=${s.stage_progress}, screen ${shown}`);
  if (s.total_attempts !== 1 || `${Math.round(s.stage_progress * 10) / 10}%` !== shown) failures.push("H3: resumed round not saved exactly once");
  await shot("h3-resumed-results");
}

async function pendingSaveThenRestart(sid) {
  console.log("\n== H3: save pending (file locked), server killed, restarted, then saved ==");
  await openDashboard(sid);
  await ev(`document.querySelector(".stage-card .btn").click()`);
  for (let q = 1; q <= 11; q++) await answerShown();
  const { spawn: sp } = await import("node:child_process");
  const holder = sp(process.env.DINSII_PYTHON || "python", ["-c",
    `import sys,time; f=open(sys.argv[1],'rb'); print('held',flush=True); time.sleep(600)`, process.env.DINSII_PROGRESS_FILE]);
  await new Promise((r) => holder.stdout.once("data", r));
  await answerShown();
  await waitFor(".results-card", 90000);
  const unsaved = await ev(`document.querySelector(".results-card").innerText`);
  const s0 = await serverStudent(sid);
  console.log(`  while locked: "${unsaved.replace(/\s+/g, " ").slice(0, 60)}…" total_attempts=${s0.total_attempts}`);
  if (!/couldn't save/i.test(unsaved) || s0.total_attempts !== 0) failures.push("H3: pending save shown as saved");
  await restartServer();  // killed while the save is pending; startup retry also fails (still locked)
  const health = await ev(`fetch("${API}/health").then(r => r.json())`);
  console.log("  after restart, still locked: pending_saves =", health.pending_saves);
  if (health.pending_saves !== 1) failures.push("H3: pending save lost in restart");
  holder.kill(); await new Promise((r) => holder.on("exit", r));
  await ev(`[...document.querySelectorAll(".results-card .btn")].find(b => /try saving/i.test(b.textContent)).click()`);
  await waitFor(".results-card .big-score", 30000);
  const s1 = await serverStudent(sid);
  const shown = await ev(`document.querySelector(".mastery-row strong").textContent`);
  await restartServer();  // and once more: nothing may be applied twice
  const s2 = await serverStudent(sid);
  console.log(`  after retry: total_attempts=${s1.total_attempts} (${shown}); after another restart: ${s2.total_attempts}`);
  if (s1.total_attempts !== 1 || s2.total_attempts !== 1 || s2.stage_progress !== s1.stage_progress) failures.push("H3: pending round not saved exactly once");
  await shot("h3-pending-saved");
}

// H1: record every "x + y" the page actually shows at Stages 1, 2, 3 and 60;
// the runner checks each one with the engine's stage_accepts rule.
async function alignmentRounds() {
  const seen = [];
  for (const [sid, stage] of [["al1", 1], ["al2", 2], ["al3", 3], ["hi2", 60]]) {
    await openDashboard(sid);
    await ev(`(() => { if (!window.__qlog) { window.__qlog = []; const f = window.fetch;
      window.fetch = async (...args) => { const r = await f(...args);
        if (String(args[0]).endsWith("/question")) r.clone().json().then((j) => window.__qlog.push(j)); return r; }; } })()`);
    await ev(`document.querySelector(".stage-card .btn").click()`);
    for (let q = 1; q <= 12; q++) {
      await waitFor(".play-area > .stack"); await sleep(250);
      const kind = await ev(KIND);
      const dom = await ev(`[...document.querySelector(".play-area").innerText.matchAll(/(\\d[\\d,]*)\\s*\\+\\s*(\\d[\\d,]*)/g)].map((m) => [Number(m[1].replace(/,/g, "")), Number(m[2].replace(/,/g, ""))])`);
      const items = await ev(`document.querySelectorAll(".order-item, .match-col:first-child > *").length`);
      const payload = await ev(`window.__qlog[window.__qlog.length - 1]`);
      seen.push({ stage, q, kind, dom, items, format: payload.format_name, display: payload.display });
      if (stage === 2 && (kind === "Order by Size" || kind === "Match Pairs")) await shot(`h1-stage2-${kind.replace(/ /g, "-")}`);
      await answerAnything(kind);
      await ev(`document.querySelector(".btn-check").click()`); await waitFor(".feedback", 15000);
      await ev(`document.querySelector(".feedback .btn").click()`);
    }
    await waitFor(".results-card", 30000);
  }
  fs.writeFileSync(path.join(WORK, "displayed.json"), JSON.stringify(seen));
  const s2 = seen.filter((x) => x.stage === 2 && (x.kind === "Order by Size" || x.kind === "Match Pairs"));
  console.log("\n== H1: expressions displayed at Stages 1, 2, 3, 60 ==");
  console.log(`  questions recorded: ${seen.length}; expressions read from the page: ${seen.reduce((n, x) => n + x.dom.length, 0)}`);
  console.log(`  Stage 2 Order by Size / Match Pairs items on screen: ${s2.map((x) => x.kind + "=" + x.items).join(", ")}`);
  if (s2.length !== 2 || s2.some((x) => x.items !== 3)) failures.push("H1: Stage 2 should show 3 items");
}

await quarantineScenario("badq");
await alignmentRounds();
await restartMidRound("rs1");
await pendingSaveThenRestart("rs2");
await round("mobile", 360, 740, "hi1", { shots: true, drag: true, reduced: true });
await keyboardRound("kb");
await saveFailureScenario("save1");
await round("desktop", 1280, 860, "hi3", { drag: true, shots: false });

// XSS: a student name containing HTML must render as text.
await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false });
await openGame("xss"); await waitFor(".dash .hero");
console.log("\n[xss] script executed:", await ev(`window.__xss === 1`), "| heading shows:", await ev(`document.querySelector(".hero h1").textContent`));
console.log("[js errors]", jsErrors.length ? jsErrors : "none");
if (jsErrors.length) failures.push("JS errors");
if (await ev(`window.__xss === 1`)) failures.push("XSS");
console.log("\nMUST-PASS CHECKS:", failures.length ? "FAILED -> " + failures.join(" | ") : "all passed");
console.log("[screenshots]", OUT);
ws.close(); chrome.kill(); process.exit(failures.length ? 1 : 0);
