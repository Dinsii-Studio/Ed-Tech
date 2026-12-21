// Student App integration browser test: Cognitive Games → Addition.
// Headless Chromium (Chrome or Edge) via CDP, no dependencies. Started by
// run_student_app_e2e.py, which runs the launcher on a temporary progress file.
// Fictional students and fictional phone numbers only.
//
// Scenarios:
//   1. open Addition from Cognitive Games: no ID/login screen, Student App frame, Cognitive tab
//   2. a full 12-question round is played and saved
//   3. reload during a round resumes the same question
//   4. two signed-in students only see their own progress
//   5. opening Addition while signed out goes to the Student App login
// plus screenshots of the map, a question and the results at 375, 820 and 1280 px.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const WORK = process.env.DINSII_E2E_OUT || fs.mkdtempSync(path.join(os.tmpdir(), "dinsii-studio-e2e-"));
const OUT = path.join(WORK, "shots"); fs.mkdirSync(OUT, { recursive: true });
const ORIGIN = (process.env.DINSII_E2E_URL || "http://127.0.0.1:8767").replace(/\/$/, "");
const APP = `${ORIGIN}/frontend/index.html`;
const GAME_PAGE = `${ORIGIN}/frontend/src/features/games/addition/index.html`;
const API = "/api/cognitive-games/addition";
const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const VIEWPORTS = [["phone", 375, 812], ["tablet", 820, 1180], ["desktop", 1280, 860]];
const STUDENTS = {
  mira: { accountId: "9000000001", name: "Mira", classLevel: "4" },
  kabir: { accountId: "9000000002", name: "Kabir", classLevel: "3" },
};
const gameId = (accountId) => `m${createHash("sha256").update(`dinsii-addition:mock-v1:${accountId}`).digest("hex").slice(0, 31)}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=9335", "--no-first-run",
  `--user-data-dir=${path.join(WORK, "profile")}`, "--hide-scrollbars", "about:blank"], { stdio: "ignore" });
let targets; for (let i = 0; i < 75; i++) { try { targets = await (await fetch("http://127.0.0.1:9335/json/list")).json(); if (targets.some((t) => t.type === "page")) break; } catch {} await sleep(200); }
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));

let seq = 0; const pending = new Map(); const jsErrors = []; const contexts = new Map();
ws.addEventListener("message", (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  if (msg.method === "Runtime.exceptionThrown") jsErrors.push(msg.params.exceptionDetails.exception?.description?.slice(0, 200));
  if (msg.method === "Runtime.executionContextCreated" && msg.params.context.auxData?.isDefault) contexts.set(msg.params.context.auxData.frameId, msg.params.context.id);
  if (msg.method === "Runtime.executionContextDestroyed") for (const [f, c] of contexts) if (c === msg.params.executionContextId) contexts.delete(f);
  if (msg.method === "Runtime.executionContextsCleared") contexts.clear();
});
const send = (method, params = {}) => new Promise((r) => { const i = ++seq; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });

/** The Addition iframe's main-world context, or null while it is loading. */
async function gameContext() {
  const tree = (await send("Page.getFrameTree")).result?.frameTree;
  const child = (tree?.childFrames || []).find((f) => f.frame.url.startsWith(GAME_PAGE));
  return child ? contexts.get(child.frame.id) ?? null : null;
}
async function evalIn(where, expr) {
  const params = { expression: expr, awaitPromise: true, returnByValue: true };
  if (where === "game") { const id = await gameContext(); if (!id) throw new Error("game frame not ready"); params.contextId = id; }
  const r = await send("Runtime.evaluate", params);
  if (r.result?.exceptionDetails) throw new Error("eval: " + r.result.exceptionDetails.exception?.description);
  return r.result?.result?.value;
}
const top = (expr) => evalIn("top", expr);
const game = (expr) => evalIn("game", expr);
async function waitFor(where, expr, ms = 15000) {
  for (let t = 0; t < ms; t += 100) { try { if (await evalIn(where, expr)) return; } catch { /* loading */ } await sleep(100); }
  throw new Error(`timeout (${where}): ${expr}`);
}
const waitGame = (sel, ms) => waitFor("game", `!!document.querySelector(${JSON.stringify(sel)})`, ms);
const shot = async (name) => { await sleep(600); const r = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(r.result.data, "base64")); };
async function viewport(w, h) {
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 800 });
  await send("Emulation.setTouchEmulationEnabled", { enabled: w < 800 });
}
async function go(url) { await send("Page.navigate", { url }); await sleep(300); await waitFor("top", `document.readyState === "complete"`); }

const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); console.log(`  ${ok ? "ok  " : "FAIL"} ${message}`); };

/** Signs a fictional student in through the real Student App login (mobile + mock OTP 1234).
 *  Get Details is marked finished in the mock account registry first, as it would be for a returning child. */
async function signIn({ accountId, name, classLevel }) {
  await go(`${ORIGIN}/frontend/src/features/auth/login-ui.html#student-login`);
  await top(`(() => { const all = JSON.parse(localStorage.getItem("dinsii.mock.student-accounts") || "{}");
    all[${JSON.stringify(accountId)}] = { id: ${JSON.stringify(accountId)}, onboardingComplete: true,
      profile: { displayName: ${JSON.stringify(name)}, classLevel: ${JSON.stringify(classLevel)} }, updatedAt: new Date().toISOString() };
    localStorage.setItem("dinsii.mock.student-accounts", JSON.stringify(all)); return true; })()`);
  await waitFor("top", `!!document.querySelector("#slph") && !!document.querySelector("#slgo")`);
  await top(`(() => { const i = document.querySelector("#slph"); i.value = ${JSON.stringify(accountId)}; i.dispatchEvent(new Event("input", { bubbles: true })); document.querySelector("#slgo").click(); return true; })()`);
  await waitFor("top", `[...document.querySelectorAll("#boxes input")].some((i) => i.offsetParent !== null)`);
  await top(`(() => { [...document.querySelectorAll("#boxes input")].forEach((b, k) => { b.value = "1234"[k]; b.dispatchEvent(new Event("input", { bubbles: true })); }); document.querySelector("#vgo").click(); return true; })()`);
  await waitFor("top", `location.hash === "#/student/today"`, 20000);
}
/** Student App Profile → Log out (the app's own sign-out). */
async function signOut() {
  await go(`${APP}#/student/profile`);
  await waitFor("top", `!!document.querySelector(".profile-logout")`);
  await top(`document.querySelector(".profile-logout").click(), true`);
  await waitFor("top", `location.pathname.endsWith("/login-ui.html")`);
}
async function openFromCognitive() {
  await go(`${APP}#/student/cognitive`);
  await waitFor("top", `!![...document.querySelectorAll("button.cg-t")].find((b) => b.getAttribute("aria-label") === "Addition")`);
  await top(`[...document.querySelectorAll("button.cg-t")].find((b) => b.getAttribute("aria-label") === "Addition").scrollIntoView(), true`);
  await top(`[...document.querySelectorAll("button.cg-t")].find((b) => b.getAttribute("aria-label") === "Addition").click(), true`);
  await waitFor("top", `location.hash === "#/student/cognitive/addition"`);
  await waitGame(".dash .hero", 20000);
}
const serverStudent = (sid) => game(`fetch("${API}/students/${sid}").then((r) => r.json())`);

/* -------- answering (any answer; the engine decides right or wrong) -------- */
const KIND = `(() => { const a = document.querySelector(".play-area");
  if (a.querySelector(".choices")) return "Multiple Choice"; if (a.querySelector(".tf")) return "True / False";
  if (a.querySelector(".weights")) return "Balance Scale"; if (a.querySelector(".nl")) return "Number Line";
  if (a.querySelector(".order-list")) return "Order by Size"; if (a.querySelector(".match")) return "Match Pairs";
  if (a.querySelector(".compare")) return "Compare"; if (a.querySelector(".op-buttons")) return "Missing Operator";
  if (a.querySelector(".blocks")) return "Visual Blocks"; if (a.querySelector(".pattern")) return "Number Pattern";
  return a.querySelector(".equation .slot") && a.querySelectorAll(".equation > span").length === 5 && a.querySelector(".equation").lastChild.classList.contains("slot") ? "Number Pad" : "Missing Operand"; })()`;
async function answerOne() {
  await waitGame(".play-area > .stack"); await sleep(200);
  const kind = await game(KIND);
  await game(`(() => { const a = document.querySelector(".play-area"); const k = ${JSON.stringify(kind)};
    if (k === "Multiple Choice") a.querySelector(".choice").click(); else if (k === "True / False") a.querySelector(".tf-btn").click();
    else if (k === "Balance Scale") a.querySelector(".weight").click(); else if (k === "Number Line") a.querySelectorAll(".nl-point")[1].click();
    else if (k === "Order by Size") {} else if (k === "Match Pairs") { const c = a.querySelectorAll(".match-col"); for (let i = 0; i < c[0].children.length; i++) { c[0].children[i].click(); c[1].children[i].click(); } }
    else if (k === "Compare" || k === "Missing Operator") a.querySelector(".op-btn").click();
    else [...a.querySelectorAll(".key")].find((b) => b.textContent === "7").click(); return true; })()`);
  await game(`document.querySelector(".btn-check").click(), true`); await waitGame(".feedback");
  await game(`document.querySelector(".feedback .btn").click(), true`);
  return kind;
}
const qText = () => game(`document.querySelector(".q-count").textContent + " | " + document.querySelector(".play-area").innerText.replace(/\\s+/g, " ")`);

await send("Runtime.enable"); await send("Page.enable");

// ---------------------------------------------------------------- 5. signed out
console.log("\n== 5. Opening Addition while signed out ==");
await viewport(1280, 860);
await go(`${APP}#/student/cognitive/addition`);
await waitFor("top", `location.pathname.endsWith("/login-ui.html")`);
check(await top(`location.pathname.endsWith("/features/auth/login-ui.html") && location.hash === "#student-login"`), "signed out: app route goes to the Student App student login");
check(await gameContext() === null, "signed out: the game never loads");
await go(GAME_PAGE);
await waitFor("top", `location.pathname.endsWith("/login-ui.html")`);
check(await top(`location.hash === "#student-login"`), "signed out: opening the game page directly also ends at the Student App login");
await shot("5-signed-out-redirect-1280");

// ------------------------------------------------- 1. open from Cognitive Games
console.log("\n== 1. Cognitive Games → Addition (no ID screen) ==");
await signIn(STUDENTS.mira);
for (const [, w, h] of VIEWPORTS) {
  await viewport(w, h);
  await openFromCognitive();
  const noLogin = await game(`!document.querySelector("#sid, #sname, #sclass, .welcome, .login-card")`);
  check(noLogin, `${w}px: Journey Map opens with no ID, name or class screen`);
  check(await game(`document.querySelector(".hero h1").textContent`) === "Hey, Mira!", `${w}px: greets the signed-in Student App student`);
  check(await game(`!document.querySelector(".student-chip .btn-text")`), `${w}px: no Switch button`);
  check(await top(`document.querySelector('.student-nav a[aria-current="page"]')?.getAttribute("href")`) === "#/student/cognitive", `${w}px: Cognitive tab stays highlighted`);
  check(await top(`!!document.querySelector(".ms-back") && document.querySelector(".ms-title").textContent.includes("Addition")`), `${w}px: Student App back bar shown`);
  check(await top(`document.documentElement.scrollWidth <= innerWidth + 1`), `${w}px: Student App page has no sideways scroll`);
  check(await game(`document.documentElement.scrollWidth <= innerWidth + 1`), `${w}px: Journey Map has no sideways scroll`);
  const frameBox = await top(`(() => { const f = document.querySelector("iframe.ms-frame").getBoundingClientRect(); const n = document.querySelector(".student-nav").getBoundingClientRect(); return { bottom: Math.round(f.bottom), navTop: Math.round(n.top), width: Math.round(f.width) }; })()`);
  check(frameBox.bottom <= frameBox.navTop + 1, `${w}px: game frame stays above the bottom nav (${frameBox.bottom} <= ${frameBox.navTop})`);
  await shot(`1-journey-map-${w}`);
}
check(await top(`localStorage.getItem("dinsii.student") === null`), "the game stored no remembered student");
const miraId = gameId(STUDENTS.mira.accountId);
check(!(await top(`JSON.stringify(performance.getEntriesByType("resource").map((e) => e.name))`)).includes(STUDENTS.mira.accountId), "the raw mobile number never appears in any request URL");

// Back button returns to Cognitive Games
await top(`document.querySelector(".ms-back").click(), true`);
await waitFor("top", `location.hash === "#/student/cognitive"`);
check(true, "back bar returns to Cognitive Games");

// ------------------------------------------------- 2. full round, saved
console.log("\n== 2. Full 12-question round saved ==");
// Screenshots of questions at each size: Q1 desktop, Q5 tablet, Q9 phone.
const SHOT_AT = { 1: VIEWPORTS[2], 5: VIEWPORTS[1], 9: VIEWPORTS[0] };
await viewport(1280, 860);
await openFromCognitive();
const before = await serverStudent(miraId);
await game(`document.querySelector(".stage-card .btn").click(), true`);
const kinds = [];
for (let q = 1; q <= 12; q++) {
  if (SHOT_AT[q]) {
    const [, w, h] = SHOT_AT[q];
    await viewport(w, h); await waitGame(".play-area > .stack"); await sleep(300);
    check(await game(`document.documentElement.scrollWidth <= innerWidth + 1`), `${w}px: question ${q} has no sideways scroll`);
    await shot(`2-question-${String(q).padStart(2, "0")}-${w}`);
  }
  kinds.push(await answerOne());
}
await waitGame(".results-card .big-score", 30000);
const after = await serverStudent(miraId);
check(new Set(kinds).size === 12, `all 12 question formats appeared once (${new Set(kinds).size} distinct)`);
check(after.total_attempts === before.total_attempts + 1, `round saved: total_attempts ${before.total_attempts} → ${after.total_attempts}`);
const shown = await game(`document.querySelector(".mastery-row strong").textContent`);
check(`${Math.round(after.stage_progress * 10) / 10}%` === shown, `results screen mastery ${shown} matches saved progress ${after.stage_progress}`);
for (const [, w, h] of VIEWPORTS) {
  await viewport(w, h); await sleep(300);
  check(await game(`document.documentElement.scrollWidth <= innerWidth + 1`), `${w}px: results have no sideways scroll`);
  await shot(`2-results-${w}`);
}

// ------------------------------------------------- 3. reload mid-round resumes
console.log("\n== 3. Reload during a round resumes it ==");
await viewport(820, 1180);
await openFromCognitive();
const startCount = (await serverStudent(miraId)).total_attempts;
await game(`document.querySelector(".stage-card .btn").click(), true`);
for (let q = 1; q <= 4; q++) await answerOne();
await waitGame(".play-area > .stack"); await sleep(300);
const beforeReload = await qText();
await send("Page.reload"); await sleep(500);
await waitFor("top", `location.hash === "#/student/cognitive/addition"`);
await waitGame(".dash .hero", 20000);
check(true, "after reload the game reopens inside the Student App on the Journey Map");
await game(`document.querySelector(".stage-card .btn").click(), true`);
await waitGame(".play-area > .stack"); await sleep(300);
const afterReload = await qText();
check(beforeReload.startsWith("5 / 12") && afterReload === beforeReload, `resumed at the same question: "${afterReload.slice(0, 40)}…"`);
await shot("3-resumed-question-820");
for (let q = 5; q <= 12; q++) await answerOne();
await waitGame(".results-card .big-score", 30000);
check((await serverStudent(miraId)).total_attempts === startCount + 1, "resumed round saved exactly once");

// ------------------------------------------------- 4. two students
console.log("\n== 4. Two students on one device ==");
const miraNow = await serverStudent(miraId);
await signOut();
await signIn(STUDENTS.kabir);
await viewport(1280, 860);
await openFromCognitive();
const kabirId = gameId(STUDENTS.kabir.accountId);
check(await game(`document.querySelector(".hero h1").textContent`) === "Hey, Kabir!", "second student sees their own name");
const stats = await game(`[...document.querySelectorAll(".stat")].map((s) => s.querySelector(".k").textContent + "=" + s.querySelector(".v").textContent).join(", ")`);
check(/Rounds played=0/.test(stats), `second student starts fresh (${stats})`);
check(kabirId !== miraId, "different students get different game IDs");
check((await serverStudent(kabirId)).total_attempts === 0, "second student's saved progress is their own");
check((await serverStudent(miraId)).total_attempts === miraNow.total_attempts, "first student's progress is unchanged");
check(!(await top(`document.querySelector("iframe.ms-frame").contentDocument.body.innerText`)).includes("Mira"), "nothing of the first student is shown or offered");
await shot("4-second-student-1280");
// Switching back shows the first student's own progress again.
await signOut();
await signIn(STUDENTS.mira);
await openFromCognitive();
const miraStats = await game(`[...document.querySelectorAll(".stat")].map((s) => s.querySelector(".v").textContent)[1]`);
check(miraStats === String(miraNow.total_attempts), `first student sees their own ${miraNow.total_attempts} rounds again`);

console.log("\n[js errors]", jsErrors.length ? jsErrors : "none");
if (jsErrors.length) failures.push("JS errors");
console.log("\nINTEGRATION CHECKS:", failures.length ? "FAILED -> " + failures.join(" | ") : "all passed");
console.log("[screenshots]", OUT);
ws.close(); chrome.kill(); process.exit(failures.length ? 1 : 0);
