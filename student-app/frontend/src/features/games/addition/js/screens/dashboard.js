import { h, logo, progressBar, stageNames, toast, pct, WORLD_NAMES } from "../ui.js";
import { api } from "../api.js";
import { mascot } from "../mascot.js";

const PATH_X = [0, 70, 110, 70, 0, -70, -110, -70];

function mascotLine(s) {
  if (s.all_completed) return "You finished ALL 60 stages. You are a true number superstar! 🌟";
  if (s.total_attempts === 0) return "Let's start our very first adventure together!";
  if (s.stage_progress >= 50) return "So close! One more great round could master this stage!";
  if (s.stage_progress > 0) return "You're getting stronger every round. Let's keep going!";
  return "A new stage is waiting for you. Let's explore!";
}

export async function dashboardScreen(app, studentId) {
  const data = await api.getProgress(studentId);
  const s = data.student;
  app.remember(s);

  const top = h("header", { class: "topbar" }, logo(),
    h("div", { class: "student-chip" },
      h("span", { class: "who" }, s.student_name),
      h("span", { class: "avatar", "aria-hidden": "true" }, s.student_name.trim().charAt(0).toUpperCase() || "?")));
  // Student App integration: no "Switch" button; the Student App session decides who plays.

  const continueBtn = h("button", { class: "btn btn-lg btn-block btn-sun", onclick: () => app.startGame(s.student_id) },
    s.total_attempts ? "Continue Learning ▶" : "Start my first round ▶");

  let stageBlock;
  if (s.all_completed) {
    stageBlock = h("div", { class: "card stage-card" }, h("h2", { class: "title" }, "🏆 All 60 stages mastered!"));
  } else {
    const names = stageNames(s.current_stage);
    stageBlock = h("div", { class: "card stage-card" },
      h("div", { class: "stage-meta" },
        h("span", { class: "chip" }, `Stage ${s.stage_number} of ${s.total_stages}`),
        h("span", { class: "chip chip-sky" }, names.world),
        h("span", { class: "chip chip-orange" }, names.level)),
      h("h2", { class: "title" }, `${names.world}: ${names.level}`),
      h("p", { class: "muted" }, names.detail),
      h("div", { class: "mastery-row" }, h("span", {}, "Stage mastery"), h("strong", {}, `${pct(s.stage_progress)}%`)),
      progressBar(s.stage_progress, { label: "Stage mastery" }),
      h("p", { class: "muted", style: { fontSize: "var(--text-sm)" } }, "Reach 100% to unlock the next stage. A perfect round gives 50%!"),
      continueBtn);
  }

  const stats = h("div", { class: "stats" },
    h("div", { class: "stat" }, h("div", { class: "v" }, `${s.completed_stages}/${s.total_stages}`), h("div", { class: "k" }, "Stages done")),
    h("div", { class: "stat" }, h("div", { class: "v" }, String(s.total_attempts)), h("div", { class: "k" }, "Rounds played")),
    h("div", { class: "stat" }, h("div", { class: "v" }, String(s.attempts_in_stage)), h("div", { class: "k" }, "This stage")));

  // Learning journey: 15 worlds along a winding path, 4 stages each.
  const journey = h("div", { class: "journey", role: "list", "aria-label": "Your learning journey" });
  data.worlds.forEach((w, i) => {
    const statuses = w.stages.map((st) => st.status);
    const state = statuses.every((x) => x === "completed") ? "done" : statuses.includes("current") ? "current" : "locked";
    const doneCount = statuses.filter((x) => x === "completed").length;
    const label = `${WORLD_NAMES[i]}, ${w.digits_a}-digit plus ${w.digits_b}-digit. ` +
      (state === "done" ? "Completed." : state === "current" ? `You are here. ${doneCount} of 4 stages done.` : "Locked.");
    const node = h("button", {
      class: "world-node", "aria-label": label,
      onclick: () => {
        if (state === "current") app.startGame(s.student_id);
        else if (state === "done") toast(`You mastered ${WORLD_NAMES[i]}! ⭐`);
        else toast("Finish the stages before this one to unlock it 🔒");
      },
    }, `${w.digits_a}+${w.digits_b}`,
      h("span", { class: "badge", "aria-hidden": "true" }, state === "done" ? "⭐" : state === "current" ? "▶" : "🔒"));

    const world = h("div", { class: `world ${state}`, role: "listitem", style: { "--x": PATH_X[i % PATH_X.length] } },
      node,
      h("div", { class: "world-name" }, WORLD_NAMES[i]),
      h("div", { class: "world-sub" }, `${w.digits_a}-digit + ${w.digits_b}-digit`),
      h("div", { class: "pips", "aria-hidden": "true" }, w.stages.map((st) => h("span", { class: `pip ${st.status}` }))));
    if (state === "current") {
      world.append(h("div", { class: "world-stages" }, w.stages.map((st, k) =>
        h("div", { class: `stage-pill ${st.status}` }, h("span", { class: "dot" }),
          ["Warm-up", "Explorer", "Carry Starter", "Carry Champion"][k]))));
      world.append(h("div", { class: "journey-mascot" }, mascot("happy", { size: "sm" })));
    }
    journey.append(world);
  });

  const screen = h("section", { class: "screen dash" }, top,
    h("div", { class: "container stack" },
      h("div", { class: "card hero" },
        mascot(s.all_completed ? "celebrate" : "happy", { size: "md" }),
        h("div", { class: "hero-body" },
          h("h1", {}, `Hey, ${s.student_name}!`),
          h("p", { class: "speech" }, mascotLine(s)))),
      stageBlock,
      stats,
      h("h2", { class: "section-title" }, "🗺️ Your adventure map"),
      journey));
  return screen;
}
