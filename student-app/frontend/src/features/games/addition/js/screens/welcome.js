import { h, logo } from "../ui.js";
import { mascot } from "../mascot.js";

const FLOATERS = [
  { t: "1", x: 8, y: 14, s: 64, c: "var(--purple)", r: -12 },
  { t: "+", x: 84, y: 10, s: 72, c: "var(--orange)", r: 8 },
  { t: "7", x: 90, y: 58, s: 58, c: "var(--sky)", r: 10 },
  { t: "3", x: 5, y: 70, s: 56, c: "var(--mint)", r: -6 },
  { t: "=", x: 18, y: 42, s: 48, c: "var(--sun-700)", r: 0 },
  { t: "9", x: 72, y: 82, s: 50, c: "var(--purple)", r: -10 },
  { t: "★", x: 30, y: 8, s: 34, c: "var(--sun)", r: 0 },
  { t: "★", x: 68, y: 26, s: 26, c: "var(--pink)", r: 0 },
  { t: "★", x: 24, y: 88, s: 30, c: "var(--sky)", r: 0 },
  { t: "5", x: 50, y: 92, s: 40, c: "var(--orange)", r: 6 },
];

export function welcomeScreen(app) {
  const floaters = h("div", { class: "floaters", "aria-hidden": "true" },
    FLOATERS.map((f, i) => h("span", {
      class: "floater",
      style: { left: `${f.x}%`, top: `${f.y}%`, fontSize: `${f.s}px`, color: f.c, animationDelay: `${i * 0.6}s`, "--r": `${f.r}deg` },
    }, f.t)),
    h("span", { class: "floater shape", style: { left: "78%", top: "40%", width: "26px", height: "26px", background: "var(--mint-100)" } }),
    h("span", { class: "floater shape", style: { left: "12%", top: "28%", width: "18px", height: "18px", background: "var(--orange-100)", animationDelay: "1s" } }));

  const remembered = app.rememberedStudent();
  const actions = h("div", { class: "actions" },
    h("button", { class: "btn btn-lg btn-sun", onclick: () => app.go("login"), autofocus: true }, "Start Learning ✨"));
  if (remembered) {
    actions.append(h("button", { class: "btn-text", onclick: () => app.openDashboard(remembered.id) },
      `Continue as ${remembered.name} →`));
  }

  return h("section", { class: "screen welcome" }, floaters,
    h("div", { class: "welcome-inner" },
      logo(true),
      mascot("excited", { size: "lg" }),
      h("h1", {}, "Ready for a Maths Adventure?"),
      h("p", { class: "subtitle" }, "Learn, play, and become a number superstar!"),
      actions));
}
