// Small DOM helpers shared by every screen and component.

/** Hyperscript: h("div", {class: "x", onclick: fn}, child, "text") */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === false || value == null) continue;
    if (key.startsWith("on") && typeof value === "function") el.addEventListener(key.slice(2), value);
    else if (key === "class") el.className = value;
    else if (key === "style" && typeof value === "object") Object.assign(el.style, value);
    else if (key === "html") el.innerHTML = value; // only used with trusted, static SVG strings
    else el.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function announce(text) {
  const live = document.getElementById("sr-live");
  live.textContent = "";
  setTimeout(() => { live.textContent = text; }, 30);
}

export function toast(text, ms = 3200) {
  const host = document.getElementById("toast-host");
  const t = h("div", { class: "toast", role: "status" }, text);
  host.append(t);
  setTimeout(() => t.remove(), ms);
}

const CONFETTI_COLORS = ["#7B5CFA", "#38B2F5", "#FFC83D", "#FF8A3D", "#22C493", "#FF8FB1"];

/** Gentle star/confetti shower. Skipped entirely for reduced-motion users. */
export function confetti(count = 36) {
  if (reducedMotion()) return;
  const layer = h("div", { class: "confetti", "aria-hidden": "true" });
  for (let i = 0; i < count; i++) {
    const piece = h("i", { class: i % 3 === 0 ? "star" : "" });
    piece.style.left = `${Math.random() * 100}%`;
    piece.style.background = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
    piece.style.animationDuration = `${1.8 + Math.random() * 1.6}s`;
    piece.style.animationDelay = `${Math.random() * 0.4}s`;
    layer.append(piece);
  }
  document.body.append(layer);
  setTimeout(() => layer.remove(), 4000);
}

export function progressBar(percent, { small = false, label = "" } = {}) {
  const fill = h("div", { class: "fill" });
  const bar = h("div", {
    class: `progress${small ? " progress-sm" : ""}`, role: "progressbar",
    "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(percent)),
    "aria-label": label || "Progress",
  }, fill);
  // Animate from 0 on next frame.
  requestAnimationFrame(() => requestAnimationFrame(() => { fill.style.width = `${Math.max(0, Math.min(100, percent))}%`; }));
  bar.set = (p) => { fill.style.width = `${Math.max(0, Math.min(100, p))}%`; bar.setAttribute("aria-valuenow", String(Math.round(p))); };
  return bar;
}

export function logo(large = false) {
  return h("div", { class: `logo${large ? " logo-lg" : ""}`, "aria-label": "Dinsii" },
    ..."DINSII".split("").map((c) => h("span", { "aria-hidden": "true" }, c)));
}

export const fmt = (n) => Number(n).toLocaleString("en-US");
/** Format a percentage without noisy decimals: 37.5 -> "37.5", 50 -> "50". */
export const pct = (n) => (Math.round(n * 10) / 10).toString();

/** Presentational names for the 15 operand patterns (no game logic). */
export const WORLD_NAMES = [
  "Pebble Beach", "Bubble Bay", "Candy Cliffs", "Rainbow Ridge", "Maple Meadow",
  "Comet Cove", "Jelly Jungle", "Pixel Peaks", "Cloud Castle", "Lantern Lake",
  "Rocket Ridge", "Crystal Caves", "Dragon Dunes", "Galaxy Garden", "Star Summit",
];
export const STAGE_NAMES = ["Warm-up", "Explorer", "Carry Starter", "Carry Champion"];

export function stageNames(stage) {
  const worldIndex = Math.floor((stage.number - 1) / 4);
  return {
    world: WORLD_NAMES[worldIndex],
    level: STAGE_NAMES[(stage.number - 1) % 4],
    detail: `${stage.digits_a}-digit + ${stage.digits_b}-digit · ${stage.carry_required ? "with carrying" : "no carrying"} · ${stage.tier}`,
  };
}
