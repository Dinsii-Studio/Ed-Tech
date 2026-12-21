// The 12 interaction formats as reusable components.
//
// Contract — every component is a function (display, ctx) returning:
//   el           : the DOM element to show
//   getAnswer()  : the answer string in the ENGINE's expected format, or null
//                  while the child hasn't answered yet
//   onKey?(e)    : optional physical-keyboard handler, returns true if used
//   reveal?(ok)  : optional animation after the server has marked the answer
// ctx.changed() must be called whenever getAnswer() may have changed.
//
// Components never know the correct answer — the server validates everything.
import { h, fmt } from "./ui.js";
import { createKeypad } from "./keypad.js";

/* ---------- shared bits ---------- */
const OP_LABEL = { "+": "+", "-": "−", "*": "×", "/": "÷" };

function equation(...parts) {
  return h("div", { class: "equation" }, ...parts.map((p) => {
    if (p instanceof Node) return p;
    if (p === "+" || p === "−") return h("span", { class: "op", "aria-label": "plus" }, p);
    if (p === "=") return h("span", { class: "eq", "aria-label": "equals" }, "=");
    return h("span", {}, typeof p === "number" ? fmt(p) : p);
  }));
}

function slot(label = "missing number") {
  const el = h("span", { class: "slot empty", "aria-live": "polite", "aria-label": label });
  el.set = (text) => {
    el.textContent = text;
    el.classList.toggle("empty", !text);
    el.classList.toggle("filled", !!text);
  };
  return el;
}

/** A row of toggle buttons where exactly one can be chosen. */
function pickOne(buttons, onPick) {
  let chosen = null;
  buttons.forEach((btn) => {
    btn.setAttribute("aria-pressed", "false");
    btn.setAttribute("data-single", ""); // Enter on the selected answer = Check
    btn.addEventListener("click", () => {
      buttons.forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      chosen = btn.dataset.value;
      onPick(chosen, btn);
    });
  });
  return { get value() { return chosen; }, pick: (i) => buttons[i] && buttons[i].click() };
}

/** Number-entry component: some visual + a keypad bound to a slot. */
function numberEntry(visual, target, ctx) {
  const pad = createKeypad({ onInput: (v) => { target.set(v ? fmt(v) : ""); ctx.changed(); } });
  return {
    el: h("div", { class: "stack center" }, visual, pad.el),
    getAnswer: () => pad.value || null,
    onKey: (e) => pad.handleKey(e),
  };
}

/* ---------- 1. Multiple Choice ---------- */
function multipleChoice(d, ctx) {
  const buttons = d.choices.map((c, i) =>
    h("button", { type: "button", class: "choice", "data-value": c, "aria-label": `Answer ${fmt(c)}` },
      fmt(c), h("span", { class: "k", "aria-hidden": "true" }, `key ${i + 1}`)));
  const group = pickOne(buttons, () => ctx.changed());
  return {
    el: h("div", { class: "stack center" },
      equation(d.a, "+", d.b, "=", h("span", { class: "slot empty", "aria-label": "answer" })),
      h("div", { class: "choices", role: "group", "aria-label": "Answer choices" }, buttons)),
    getAnswer: () => group.value,
    onKey: (e) => { const i = Number(e.key) - 1; if (i >= 0 && i < buttons.length) { group.pick(i); return true; } return false; },
  };
}

/* ---------- 2. Number Pad ---------- */
function numberPad(d, ctx) {
  const target = slot("your answer");
  return numberEntry(equation(d.a, "+", d.b, "=", target), target, ctx);
}

/* ---------- 3. Missing Operand ---------- */
function missingOperand(d, ctx) {
  const target = slot();
  const left = d.left == null ? target : d.left;
  const right = d.right == null ? target : d.right;
  return numberEntry(equation(left, "+", right, "=", d.total), target, ctx);
}

/* ---------- 4. Missing Operator ---------- */
function missingOperator(d, ctx) {
  const target = slot("missing sign");
  const names = { "+": "plus", "-": "minus", "*": "times", "/": "divide" };
  const buttons = d.operators.map((op) =>
    h("button", { type: "button", class: "op-btn", "data-value": op, "aria-label": names[op] },
      OP_LABEL[op], h("small", { "aria-hidden": "true" }, names[op])));
  const group = pickOne(buttons, (v) => { target.set(OP_LABEL[v]); ctx.changed(); });
  const keyMap = { "+": 0, "-": 1, "*": 2, x: 2, "/": 3 };
  return {
    el: h("div", { class: "stack center" },
      equation(d.a, target, d.b, "=", d.total),
      h("div", { class: "op-buttons", role: "group", "aria-label": "Signs" }, buttons)),
    getAnswer: () => group.value,
    onKey: (e) => { const i = keyMap[e.key]; if (i != null) { group.pick(i); return true; } return false; },
  };
}

/* ---------- 5. Compare ---------- */
function compare(d, ctx) {
  const target = slot("comparison sign");
  const words = { "<": "is less than", "=": "is equal to", ">": "is greater than" };
  const buttons = d.symbols.map((s) =>
    h("button", { type: "button", class: "op-btn compare-btn", "data-value": s, "aria-label": words[s] },
      s, h("small", { "aria-hidden": "true" }, s === "<" ? "smaller" : s === ">" ? "bigger" : "same")));
  const group = pickOne(buttons, (v) => { target.set(v); ctx.changed(); });
  return {
    el: h("div", { class: "stack center", style: { width: "100%" } },
      h("div", { class: "compare" },
        h("div", { class: "expr-bubble" }, `${fmt(d.left[0])} + ${fmt(d.left[1])}`),
        target,
        h("div", { class: "expr-bubble alt" }, `${fmt(d.right[0])} + ${fmt(d.right[1])}`)),
      h("div", { class: "op-buttons", role: "group", "aria-label": "Compare signs" }, buttons)),
    getAnswer: () => group.value,
    onKey: (e) => { const i = d.symbols.indexOf(e.key); if (i >= 0) { group.pick(i); return true; } return false; },
  };
}

/* ---------- 6. True / False ---------- */
function trueFalse(d, ctx) {
  const wrap = h("div", { class: "tf", role: "group", "aria-label": "True or false" });
  const buttons = [
    h("button", { type: "button", class: "tf-btn true", "data-value": "true" }, h("span", { class: "ico", "aria-hidden": "true" }, "✓"), "True"),
    h("button", { type: "button", class: "tf-btn false", "data-value": "false" }, h("span", { class: "ico", "aria-hidden": "true" }, "✗"), "False"),
  ];
  wrap.append(...buttons);
  const group = pickOne(buttons, () => { wrap.classList.add("has-choice"); ctx.changed(); });
  return {
    el: h("div", { class: "stack center", style: { width: "100%" } }, equation(d.a, "+", d.b, "=", d.shown), wrap),
    getAnswer: () => group.value,
    onKey: (e) => {
      const k = e.key.toLowerCase();
      if (k === "t") { group.pick(0); return true; }
      if (k === "f") { group.pick(1); return true; }
      return false;
    },
  };
}

/* ---------- 7. Balance Scale ---------- */
function balanceScale(d, ctx) {
  const leftText = `${fmt(d.left_pan[0])} + ${fmt(d.left_pan[1])}`;
  const rightBase = `${fmt(d.right_known)} + `;
  const size = (t) => (t.length > 12 ? 22 : t.length > 9 ? 26 : 32);
  const svg = h("div", { class: "scale-wrap", html: `
    <svg viewBox="-24 0 568 290" role="img" aria-label="Balance scale. Left pan: ${leftText}. Right pan: ${rightBase} missing number.">
      <path d="M200 276 L320 276 L290 250 L230 250Z" fill="#5536D6"/>
      <rect x="252" y="92" width="16" height="164" rx="8" fill="#7B5CFA"/>
      <g class="scale-beam tilt">
        <rect x="50" y="84" width="420" height="16" rx="8" fill="#5536D6"/>
        <circle cx="260" cy="92" r="14" fill="#FFC83D" stroke="#DFA000" stroke-width="4"/>
        <line x1="80" y1="92" x2="40" y2="190" stroke="#9A93B8" stroke-width="3"/>
        <line x1="80" y1="92" x2="120" y2="190" stroke="#9A93B8" stroke-width="3"/>
        <line x1="440" y1="92" x2="400" y2="190" stroke="#9A93B8" stroke-width="3"/>
        <line x1="440" y1="92" x2="480" y2="190" stroke="#9A93B8" stroke-width="3"/>
        <rect x="6" y="122" width="148" height="56" rx="16" fill="#ECE6FF"/>
        <text x="80" y="160" text-anchor="middle" font-family="Fredoka, sans-serif" font-weight="600" font-size="${size(leftText)}" fill="#2A2250">${leftText}</text>
        <rect x="356" y="122" width="168" height="56" rx="16" fill="#E0F2FE"/>
        <text class="right-text" x="440" y="160" text-anchor="middle" font-family="Fredoka, sans-serif" font-weight="600" font-size="${size(rightBase + "?")}" fill="#168BCF">${rightBase}?</text>
        <path d="M24 190 Q80 222 136 190Z" fill="#7B5CFA"/>
        <path d="M384 190 Q440 222 496 190Z" fill="#38B2F5"/>
      </g>
    </svg>` });
  const rightText = svg.querySelector(".right-text");
  const beam = svg.querySelector(".scale-beam");
  const buttons = d.options.map((o) =>
    h("button", { type: "button", class: "weight", "data-value": o, "aria-label": `Weight ${fmt(o)}` }, fmt(o)));
  const group = pickOne(buttons, (v) => { rightText.textContent = rightBase + fmt(v); ctx.changed(); });
  return {
    el: h("div", { class: "stack center", style: { width: "100%" } }, svg,
      h("div", { class: "weights", role: "group", "aria-label": "Number weights" }, buttons)),
    getAnswer: () => group.value,
    onKey: (e) => { const i = Number(e.key) - 1; if (i >= 0 && i < buttons.length) { group.pick(i); return true; } return false; },
    reveal: (ok) => {
      beam.classList.remove("tilt");
      beam.classList.add(ok ? "level" : "wobble");
      if (!ok) setTimeout(() => { beam.classList.remove("wobble"); beam.classList.add("tilt"); }, 1000);
    },
  };
}

/* ---------- 8. Number Line ---------- */
function numberLine(d, ctx) {
  const n = d.points.length;
  const buttons = d.points.map((p, i) =>
    h("button", {
      type: "button", class: "nl-point", "data-value": String(p), "aria-label": `Point ${fmt(p)}`,
      style: { left: `${6 + (i * 88) / (n - 1)}%` },
    },
      h("span", { class: "pin", "aria-hidden": "true" }, "📍"),
      h("span", { class: "dot" }), h("span", { class: "lbl" }, fmt(p))));
  let index = -1;
  // Labels of 5+ characters (1,000 and up) collide on phone widths; CSS then
  // staggers every other label onto a second row (presentation only).
  const long = d.points.some((p) => fmt(p).length >= 5);
  const group = pickOne(buttons, (_, btn) => { index = buttons.indexOf(btn); ctx.changed(); });
  return {
    el: h("div", { class: "stack center", style: { width: "100%" } },
      h("p", { class: "display", style: { fontSize: "1.4rem" } }, "Where does this land?"),
      equation(d.a, "+", d.b),
      h("div", { class: "nl-wrap" }, h("div", { class: long ? "nl nl-long" : "nl", role: "group", "aria-label": "Number line" }, buttons))),
    getAnswer: () => group.value,
    onKey: (e) => {
      if (e.key === "ArrowRight") { group.pick(Math.min(n - 1, index + 1)); buttons[Math.max(index, 0)].focus(); return true; }
      if (e.key === "ArrowLeft") { group.pick(Math.max(0, index - 1)); buttons[Math.max(index, 0)].focus(); return true; }
      return false;
    },
  };
}

/* ---------- 9. Order by Size (drag & drop + buttons) ---------- */
function orderBySize(d, ctx) {
  const list = h("ol", { class: "order-list", "aria-label": "Sums to put in order", style: { position: "relative" } });
  const items = d.items.map((text) => {
    const li = h("li", { class: "order-item", "data-value": text });
    const handle = h("button", { type: "button", class: "handle", "aria-label": `Drag ${text}. Use arrow keys to move.` }, "⠿");
    const up = h("button", { type: "button", class: "mv", "aria-label": `Move ${text} up` }, "▲");
    const down = h("button", { type: "button", class: "mv", "aria-label": `Move ${text} down` }, "▼");
    li.append(h("span", { class: "rank", "aria-hidden": "true" }), handle,
      h("span", { class: "text" }, text.replace("+", " + ")), up, down);
    up.addEventListener("click", () => { move(li, -1); up.disabled ? down.focus() : up.focus(); });
    down.addEventListener("click", () => { move(li, 1); down.disabled ? up.focus() : down.focus(); });
    handle.addEventListener("keydown", (e) => {
      if (e.key === "ArrowUp") { move(li, -1); handle.focus(); e.preventDefault(); e.stopPropagation(); }
      if (e.key === "ArrowDown") { move(li, 1); handle.focus(); e.preventDefault(); e.stopPropagation(); }
    });
    enableDrag(li, handle);
    return li;
  });
  list.append(...items);

  function refresh() {
    [...list.children].forEach((li, i, all) => {
      li.querySelector(".rank").textContent = String(i + 1);
      const [up, down] = li.querySelectorAll(".mv");
      up.disabled = i === 0;
      down.disabled = i === all.length - 1;
    });
    ctx.changed();
  }

  function move(li, delta) {
    const all = [...list.children];
    const i = all.indexOf(li);
    const j = i + delta;
    if (j < 0 || j >= all.length) return;
    if (delta < 0) list.insertBefore(li, all[j]);
    else list.insertBefore(li, all[j].nextSibling);
    refresh();
  }

  function enableDrag(li, handle) {
    let offset = 0;
    let active = false;
    handle.addEventListener("pointerdown", (e) => {
      active = true;
      handle.setPointerCapture(e.pointerId);
      offset = e.clientY - li.getBoundingClientRect().top;
      li.classList.add("dragging");
      e.preventDefault();
    });
    handle.addEventListener("pointermove", (e) => {
      if (!active) return;
      const listTop = list.getBoundingClientRect().top;
      const centre = e.clientY - listTop - offset + li.offsetHeight / 2;
      const others = [...list.children].filter((x) => x !== li);
      const before = others.find((x) => x.offsetTop + x.offsetHeight / 2 > centre);
      if (before !== li.nextSibling) {
        list.insertBefore(li, before || null);
        // Moving the row in the DOM releases pointer capture, which ended
        // touch drags after the first swap. Take it again.
        try { handle.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
      }
      li.style.transform = `translateY(${e.clientY - listTop - offset - li.offsetTop}px)`;
    });
    const end = () => {
      if (!active) return;
      active = false;
      li.classList.remove("dragging");
      li.style.transform = "";
      refresh();
    };
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }

  refresh();
  return {
    el: h("div", { class: "stack center", style: { width: "100%" } },
      h("div", { class: "order-ends", "aria-hidden": "true" }, h("span", {}, "⬆ smallest"), h("span", {}, "drag or use the arrows")),
      list,
      h("div", { class: "order-ends", "aria-hidden": "true" }, h("span", {}, "⬇ largest"), h("span", {}, ""))),
    // Engine format: expressions smallest -> largest, comma separated.
    getAnswer: () => [...list.children].map((li) => li.dataset.value).join(","),
  };
}

/* ---------- 10. Match Pairs ---------- */
function matchPairs(d, ctx) {
  const COLORS = ["#7B5CFA", "#38B2F5", "#FF8A3D", "#22C493"];
  const pairs = new Map(); // expression index -> answer index
  let selLeft = null;
  let selRight = null;

  const left = d.expressions.map((e, i) =>
    h("button", { type: "button", class: "match-card", "aria-label": `Sum ${e.replace("+", " plus ")}`, onclick: () => pickLeft(i) }, e.replace("+", " + ")));
  const right = d.answers.map((a, j) =>
    h("button", { type: "button", class: "match-card", "aria-label": `Answer ${fmt(a)}`, onclick: () => pickRight(j) }, fmt(a)));

  const pairedLeftOf = (j) => [...pairs].find(([, r]) => r === j)?.[0];

  function pickLeft(i) {
    if (pairs.has(i)) { pairs.delete(i); selLeft = null; }
    else { selLeft = selLeft === i ? null : i; tryPair(); }
    paint();
  }
  function pickRight(j) {
    const owner = pairedLeftOf(j);
    if (owner != null) { pairs.delete(owner); selRight = null; }
    else { selRight = selRight === j ? null : j; tryPair(); }
    paint();
  }
  function tryPair() {
    if (selLeft != null && selRight != null) {
      pairs.set(selLeft, selRight);
      selLeft = selRight = null;
    }
  }
  function paint() {
    left.forEach((b, i) => {
      const paired = pairs.has(i);
      b.classList.toggle("paired", paired);
      b.classList.toggle("selected", selLeft === i);
      b.style.setProperty("--mc", COLORS[i]);
      b.setAttribute("aria-pressed", String(selLeft === i || paired));
      b.querySelector(".tag")?.remove();
      if (paired) b.append(h("span", { class: "tag", "aria-hidden": "true" }, String(i + 1)));
    });
    right.forEach((b, j) => {
      const owner = pairedLeftOf(j);
      b.classList.toggle("paired", owner != null);
      b.classList.toggle("selected", selRight === j);
      if (owner != null) b.style.setProperty("--mc", COLORS[owner]);
      b.setAttribute("aria-pressed", String(selRight === j || owner != null));
      b.querySelector(".tag")?.remove();
      if (owner != null) b.append(h("span", { class: "tag", "aria-hidden": "true" }, String(owner + 1)));
    });
    ctx.changed();
  }
  paint();
  return {
    el: h("div", { class: "stack center", style: { width: "100%" } },
      h("p", { class: "muted", style: { fontWeight: 800 } }, "Tap a sum, then tap its answer. Tap again to undo."),
      h("div", { class: "match" },
        h("div", { class: "match-col", role: "group", "aria-label": "Sums" }, left),
        h("div", { class: "match-col", role: "group", "aria-label": "Answers" }, right))),
    // Engine format: the answer for each expression, in expression order.
    getAnswer: () => (pairs.size === d.expressions.length
      ? d.expressions.map((_, i) => d.answers[pairs.get(i)]).join(",")
      : null),
  };
}

/* ---------- 11. Number Pattern ---------- */
function numberPattern(d, ctx) {
  const target = h("span", { class: "bead missing", "aria-label": "missing number", "aria-live": "polite" }, "?");
  target.set = (t) => { target.textContent = t || "?"; target.classList.toggle("filled", !!t); };
  const beads = [];
  d.sequence.forEach((v, i) => {
    if (i) beads.push(h("span", { class: "arrow", "aria-hidden": "true" }, "›"));
    beads.push(v == null ? target : h("span", { class: "bead" }, fmt(v)));
  });
  return numberEntry(h("div", { class: "pattern" }, beads), target, ctx);
}

/* ---------- 12. Visual Blocks ---------- */
const PLACE_NAMES = ["1", "10", "100", "1,000", "10,000"];

function blocksFor(n) {
  const digits = String(n).split("").reverse().map(Number);
  const rows = h("div", { class: "block-rows" });
  let delay = 0;
  for (let p = digits.length - 1; p >= 0; p--) {
    if (!digits[p]) continue;
    const place = h("div", { class: "place", "aria-hidden": "true" });
    for (let k = 0; k < digits[p]; k++) {
      const b = h("span", { class: `blk p${p}` });
      b.style.animationDelay = `${(delay++) * 25}ms`;
      place.append(b);
    }
    rows.append(place);
  }
  return { rows, places: digits.map((x, p) => (x ? p : -1)).filter((p) => p >= 0) };
}

function describe(n) {
  const words = ["ones", "tens", "hundreds", "thousands", "ten-thousands"];
  return String(n).split("").reverse().map(Number)
    .map((x, p) => (x ? `${x} ${words[p]}` : "")).filter(Boolean).reverse().join(", ");
}

function visualBlocks(d, ctx) {
  const A = blocksFor(d.a);
  const B = blocksFor(d.b);
  const used = [...new Set([...A.places, ...B.places])].sort((x, y) => y - x);
  const target = slot("total number of blocks");
  const visual = h("div", { class: "stack center", style: { width: "100%" } },
    h("div", { class: "blocks" },
      h("div", { class: "block-group", "aria-label": `${fmt(d.a)} is ${describe(d.a)}` }, h("span", { class: "num" }, fmt(d.a)), A.rows),
      h("span", { class: "block-plus", "aria-hidden": "true" }, "+"),
      h("div", { class: "block-group b", "aria-label": `${fmt(d.b)} is ${describe(d.b)}` }, h("span", { class: "num" }, fmt(d.b)), B.rows)),
    used.length > 1 || used[0] > 0
      ? h("div", { class: "legend", "aria-hidden": "true" }, used.map((p) => h("span", {}, h("span", { class: `blk p${p}` }), `= ${PLACE_NAMES[p]}`)))
      : null,
    h("div", { class: "equation", style: { fontSize: "clamp(1.6rem,5vw,2.4rem)" } }, h("span", {}, "Altogether ="), target));
  return numberEntry(visual, target, ctx);
}

/* ---------- registry ---------- */
export const FORMAT_COMPONENTS = {
  "Multiple Choice": multipleChoice,
  "Number Pad": numberPad,
  "Missing Operand": missingOperand,
  "Missing Operator": missingOperator,
  "Compare": compare,
  "True / False": trueFalse,
  "Balance Scale": balanceScale,
  "Number Line": numberLine,
  "Order by Size": orderBySize,
  "Match Pairs": matchPairs,
  "Number Pattern": numberPattern,
  "Visual Blocks": visualBlocks,
};

export function renderFormat(question, ctx) {
  const make = FORMAT_COMPONENTS[question.format_name];
  if (!make) throw new Error(`Unknown format: ${question.format_name}`);
  return make(question.display, ctx);
}
