// Dinsii app shell: tiny screen router.
// Student App integration: the player is the student already signed in to the
// Student App (see studio-session.js). The game's own welcome/login screens
// (screens/welcome.js, screens/login.js) are kept in the folder but are no
// longer used, and the game no longer remembers students in localStorage.
// All progress lives on the server.
import { h, toast, logo } from "./ui.js";
import { api } from "./api.js";
import { mascot } from "./mascot.js";
import { dashboardScreen } from "./screens/dashboard.js";
import { gameScreen } from "./screens/game.js";
import { resultsScreen } from "./screens/results.js";

import {
  goToCognitiveGames, goToStudentLogin, isInsideStudentApp, openInsideStudentApp, readStudioStudent,
} from "./studio-session.js";

const root = document.getElementById("app");
let current = null;

function mount(screen) {
  current?.cleanup?.();
  current = screen;
  document.querySelectorAll(".confetti").forEach((c) => c.remove());
  root.replaceChildren(screen);
  window.scrollTo({ top: 0 });
  const heading = screen.querySelector("h1, h2");
  if (heading) { heading.setAttribute("tabindex", "-1"); heading.focus({ preventScroll: true }); }
}

function loading() {
  current?.cleanup?.();
  current = null;
  root.replaceChildren(h("div", { class: "spinner", role: "status", "aria-label": "Loading" }));
}

/** Audit H5: this student's saved progress is quarantined on the server.
 *  It is kept safe and unchanged; it just can't be played until repaired. */
function profileProblemScreen(message) {
  return h("section", { class: "screen results" },
    h("header", { class: "topbar" }, logo()),
    h("div", { class: "container" },
      h("div", { class: "card results-card", role: "alert" },
        mascot("encourage", { size: "md" }),
        h("h1", {}, "Let's ask a grown-up"),
        h("p", { class: "unlock no" }, message),
        h("p", { class: "muted" }, "Nothing has been deleted."),
        h("div", { class: "actions" },
          h("button", { class: "btn btn-lg btn-ghost", onclick: () => goToCognitiveGames() }, "Back to Cognitive Games")))));
}

/** Student App integration: where the game used to fall back to its own
 *  welcome/login screens, offer a friendly way back to Cognitive Games. */
function backToCognitiveScreen(message = "Something went wrong. Let's try again in a moment.") {
  return h("section", { class: "screen results" },
    h("header", { class: "topbar" }, logo()),
    h("div", { class: "container" },
      h("div", { class: "card results-card", role: "alert" },
        mascot("encourage", { size: "md" }),
        h("h1", {}, "Let's go back for now"),
        h("p", { class: "unlock no" }, message),
        h("div", { class: "actions" },
          h("button", { class: "btn btn-lg btn-sun", onclick: () => goToCognitiveGames() }, "Back to Cognitive Games")))));
}

async function guard(promise) {
  try {
    mount(await promise);
  } catch (ex) {
    if (ex.code === "profile_invalid") { mount(profileProblemScreen(ex.message)); return; }
    toast(ex.message || "Something went wrong. Let's try again.");
    mount(backToCognitiveScreen(ex.message || undefined));
  }
}

const app = {
  // The game's own welcome/login screens are not part of the Student App
  // flow: any request for them leads back to Cognitive Games instead.
  go() {
    mount(backToCognitiveScreen("Let's open Addition again from Cognitive Games."));
  },
  openDashboard(studentId) {
    loading();
    return guard(dashboardScreen(app, studentId));
  },
  async startGame(studentId) {
    loading();
    try {
      const attempt = await api.startAttempt(studentId);
      mount(gameScreen(app, studentId, attempt));
    } catch (ex) {
      if (ex.code === "profile_invalid") { mount(profileProblemScreen(ex.message)); return; }
      toast(ex.code === "save_pending"
        ? "We're still saving your last round. Let's try again in a moment!"
        : ex.message);
      app.openDashboard(studentId);
    }
  },
  showResults(studentId, attemptId) {
    loading();
    return guard(resultsScreen(app, studentId, attemptId).catch((ex) => {
      // The ROUND is gone (expired), not the student: keep them remembered
      // and return to their map instead of the welcome screen.
      if (ex.status === 404 && ex.code === "attempt_error") {
        toast(ex.message);
        return dashboardScreen(app, studentId);
      }
      throw ex;
    }));
  },
  // Student App integration: the Student App session decides who is playing,
  // so the game never stores or offers a remembered student (a shared device
  // must never offer another child's profile). Kept as no-ops for callers.
  remember() {},
  forget() {},
  rememberedStudent() { return null; },
};

/** Startup: Student App student -> (create once / reuse) game profile -> Journey Map. */
async function start() {
  if (!isInsideStudentApp()) { openInsideStudentApp(); return; }
  let student;
  try {
    student = await readStudioStudent();
  } catch {
    mount(backToCognitiveScreen("Addition can't open on this connection. Please open Dinsii from its usual address."));
    return;
  }
  if (!student) { goToStudentLogin(); return; }
  loading();
  try {
    // Creates the game profile the first time; returns the same one afterwards.
    await api.createStudent({
      student_id: student.studentId, student_name: student.studentName, class_level: student.classLevel,
    });
  } catch (ex) {
    if (ex.code === "profile_invalid") { mount(profileProblemScreen(ex.message)); return; }
    mount(backToCognitiveScreen(ex.message || undefined));
    return;
  }
  app.openDashboard(student.studentId);
}

start();
