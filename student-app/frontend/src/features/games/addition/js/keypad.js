// On-screen number keypad with Clear and Backspace. Also accepts the
// physical keyboard through handleKey(event).
import { h } from "./ui.js";

export function createKeypad({ maxLength = 7, onInput = () => {} } = {}) {
  let value = "";
  const set = (v) => { value = v; onInput(value); };
  const press = (k) => {
    if (k === "clear") set("");
    else if (k === "back") set(value.slice(0, -1));
    else if (value.length < maxLength) set(value === "0" ? k : value + k);
  };
  const key = (label, k, extra = {}) =>
    h("button", {
      type: "button", class: `key${extra.util ? " util" : ""}`, "aria-label": extra.aria || label,
      onclick: () => press(k),
      // Mouse/touch taps must not move focus onto a key: otherwise a later
      // physical Enter would re-press that key instead of checking.
      // Keyboard users still Tab to keys and activate them with Enter/Space.
      onmousedown: (e) => e.preventDefault(),
    }, label);

  const el = h("div", { class: "keypad", role: "group", "aria-label": "Number keypad" },
    ..."123456789".split("").map((d) => key(d, d)),
    key("Clear", "clear", { util: true, aria: "Clear" }),
    key("0", "0"),
    key("⌫", "back", { util: true, aria: "Delete last digit" }),
  );

  return {
    el,
    get value() { return value; },
    handleKey(e) {
      if (/^[0-9]$/.test(e.key)) { press(e.key); return true; }
      if (e.key === "Backspace") { press("back"); return true; }
      if (e.key === "Delete" || e.key === "Escape") { press("clear"); return true; }
      return false;
    },
  };
}
