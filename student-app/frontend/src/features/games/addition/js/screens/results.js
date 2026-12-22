import { h, logo, progressBar, confetti, pct, stageNames, announce } from "../ui.js";
import { api } from "../api.js";
import { mascot } from "../mascot.js";

const STAR = (cls) => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z" fill="CURRENT" stroke="#DFA000" stroke-width="1.2" stroke-linejoin="round"/></svg>`;

function headline(r) {
  if (r.all_stages_completed) return ["You finished every stage!", "celebrate"];
  if (r.stage_completed) return ["Stage mastered! 🎉", "celebrate"];
  if (r.score === r.total_questions) return ["Perfect score! Superstar!", "celebrate"];
  if (r.score >= 9) return ["You're getting stronger!", "excited"];
  if (r.score >= 6) return ["Nice work! Keep going!", "happy"];
  return ["Every try makes your brain stronger!", "encourage"];
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Save (if needed) and fetch results, retrying while storage is busy.
 *  Returns null if the round still could not be saved. */
async function saveAndLoad(attemptId) {
  for (const wait of [0, 1500, 3000, 5000]) {
    if (wait) await sleep(wait);
    try {
      return await api.finalize(attemptId);
    } catch (ex) {
      if (ex.status !== 503) throw ex; // only storage problems are retried
    }
  }
  return null;
}

/** Shown while a finished round is NOT saved. No score, mastery or unlocks:
 *  nothing here may suggest the progress is safe yet (audit C1). */
function savingProblemScreen(app, studentId, attemptId) {
  const retry = h("button", { class: "btn btn-lg btn-mint", onclick: () => app.showResults(studentId, attemptId) }, "Try saving again ↻");
  return h("section", { class: "screen results" },
    h("header", { class: "topbar" }, logo()),
    h("div", { class: "container" },
      h("div", { class: "card results-card", role: "alert" },
        mascot("encourage", { size: "md", motion: "wiggle" }),
        h("h1", {}, "You finished the round!"),
        h("p", { class: "unlock no" }, "We couldn't save your stars yet. Please keep this page open and tap “Try saving again”. If it keeps happening, ask a grown-up to check the computer."),
        h("div", { class: "actions" }, retry,
          h("button", { class: "btn btn-lg btn-ghost", onclick: () => app.openDashboard(studentId) }, "Back to map")))));
}

const NOT_SAVED_TEXT = {
  "stage-changed": "This round wasn't added because your progress changed on another computer. Let's go back to the map!",
  "student-missing": "We couldn't find your profile, so this round wasn't saved. Please ask a grown-up.",
  "abandoned": "This round was replaced by a newer one, so it wasn't added.",
  "not-in-progress-file": "This round isn't in your progress book any more, so it isn't counted. Please ask a grown-up.",
  "already-saved": "This round was already saved earlier. Your stars are safe!",
};

export async function resultsScreen(app, studentId, attemptId) {
  const r = await saveAndLoad(attemptId);
  if (!r) {
    announce("We couldn't save your stars yet. Tap Try saving again.");
    return savingProblemScreen(app, studentId, attemptId);
  }
  const [title, mood] = r.saved ? headline(r) : ["Round finished", "encourage"];
  const starCount = r.score >= 11 ? 3 : r.score >= 8 ? 2 : 1; // always at least one star for trying
  const stars = h("div", { class: "stars", role: "img", "aria-label": `${starCount} of 3 stars`, html:
    [0, 1, 2].map((i) => STAR(i === 1 ? "s2" : "").replace("CURRENT", i < starCount ? "#FFC83D" : "#EEE4D3")).join("") });

  const masteryLabel = h("div", { class: "mastery-row", style: { width: "100%" } },
    h("span", {}, "Stage mastery"), h("strong", {}, r.saved ? `${pct(r.mastery_after)}%` : ""));
  const bar = r.saved ? progressBar(r.mastery_before, { label: "Stage mastery" }) : null;
  if (bar) setTimeout(() => bar.set(r.mastery_after), 700);

  let unlock;
  if (!r.saved) {
    unlock = h("div", { class: "unlock no" }, NOT_SAVED_TEXT[r.note] || "This round wasn't added to your progress.");
  } else if (r.all_stages_completed) {
    unlock = h("div", { class: "unlock yes" }, "🏆 You have mastered all 60 addition stages!");
  } else if (r.stage_completed) {
    const n = stageNames(r.next_stage);
    unlock = h("div", { class: "unlock yes" }, `🔓 New stage unlocked: ${n.world} · ${n.level}!`);
  } else {
    unlock = h("div", { class: "unlock no" }, `${pct(r.mastery_remaining)}% more to master this stage. Keep practising — you can do it!`);
  }

  const primary = !r.saved
    ? h("button", { class: "btn btn-lg btn-sun", onclick: () => app.openDashboard(studentId) }, "Back to my map")
    : r.stage_completed && !r.all_stages_completed
    ? h("button", { class: "btn btn-lg btn-mint", onclick: () => app.startGame(studentId) }, "Next Stage →")
    : r.all_stages_completed
      ? null
      : h("button", { class: "btn btn-lg btn-sun", onclick: () => app.startGame(studentId) }, "Practise Again ↻");

  const screen = h("section", { class: "screen results" },
    h("header", { class: "topbar" }, logo()),
    h("div", { class: "container" },
      h("div", { class: "card results-card" },
        mascot(mood, { size: "md", motion: "bounce" }),
        r.saved ? stars : null,
        h("h1", {}, title),
        h("div", { class: "big-score", "aria-label": `${r.score} out of ${r.total_questions} correct` }, `${r.score}/${r.total_questions}`),
        h("p", { class: "muted", style: { fontWeight: 800, marginTop: "-10px" } }, "correct answers"),
        h("div", { class: "result-stats" },
          h("div", { class: "stat" }, h("div", { class: "v" }, `${pct(r.accuracy_percent)}%`), h("div", { class: "k" }, "Accuracy")),
          h("div", { class: "stat" }, h("div", { class: "v" }, `${r.average_response_seconds.toFixed(1)}s`), h("div", { class: "k" }, "Avg. time")),
          h("div", { class: "stat" }, h("div", { class: "v" }, `${r.stage.number}`), h("div", { class: "k" }, "Stage")),
          r.saved
            ? h("div", { class: "stat" }, h("div", { class: "v" }, `+${pct(r.mastery_gained)}%`), h("div", { class: "k" }, "Mastery earned"))
            : h("div", { class: "stat" }, h("div", { class: "v" }, "—"), h("div", { class: "k" }, "Not added"))),
        r.saved ? masteryLabel : null,
        r.saved ? bar : null,
        unlock,
        h("div", { class: "q-dots", "aria-label": "Question by question" },
          r.question_results.map((q) => h("span", {
            class: `q-dot ${q.correct ? "ok" : "try"}`, title: q.format_name,
            "aria-label": `Question ${q.question_number}, ${q.format_name}: ${q.correct ? "correct" : "keep practising"}`,
          }, q.correct ? "✓" : "•"))),
        h("div", { class: "actions" },
          primary,
          r.saved ? h("button", { class: "btn btn-lg btn-ghost", onclick: () => app.openDashboard(studentId) }, "Back to map 🗺️") : null))));

  if (r.saved && (r.score >= 9 || r.stage_completed)) setTimeout(() => confetti(r.stage_completed ? 60 : 36), 300);
  announce(r.saved
    ? `${title} ${r.score} out of ${r.total_questions} correct. You earned ${pct(r.mastery_gained)} percent mastery.`
    : `${title}. ${NOT_SAVED_TEXT[r.note] || "This round wasn't added to your progress."}`);
  return screen;
}
