import { h, progressBar, stageNames, confetti, announce, toast } from "../ui.js";
import { api } from "../api.js";
import { mascot } from "../mascot.js";
import { renderFormat } from "../formats.js";



export function gameScreen(app, studentId, attempt) {
  const total = attempt.total_questions;
  const names = stageNames(attempt.stage);
  const bar = progressBar(((attempt.current_question - 1) / total) * 100, { label: "Round progress" });
  const count = h("span", { class: "q-count", "aria-live": "polite" });
  const buddy = mascot("happy", { size: "sm" });
  const speech = h("p", { class: "speech" });
  // Focusable container: each new question moves focus here, so typed digits
  // and Enter go to the question instead of re-pressing an on-screen key.
  const playArea = h("div", { class: "play-area", tabindex: "-1", role: "group", "aria-label": "Question" });
  const hintSlot = h("div");
  const hintBtn = h("button", { class: "btn btn-ghost", type: "button", "aria-label": "Get a hint" }, "💡 Hint");
  const checkBtn = h("button", { class: "btn btn-lg btn-mint btn-check", type: "button", disabled: true }, "Check");
  const bottom = h("div", { class: "game-bottom" }, h("div", { class: "game-bottom-inner" }, hintBtn, checkBtn));

  const screen = h("section", { class: "screen game" },
    h("div", { class: "game-top" },
      h("button", { class: "btn-icon", "aria-label": "Pause and go back to the map", onclick: pause }, "✕"),
      bar, count),
    h("div", { class: "game-sub" },
      h("span", { class: "chip" }, `Stage ${attempt.stage.number}`),
      h("span", { class: "chip chip-sky" }, `${names.world} · ${names.level}`)),
    h("div", { class: "game-main" },
      h("div", { class: "prompt-row" }, buddy, speech),
      hintSlot, playArea),
    bottom);

  let question = null;
  let component = null;
  let feedback = null;
  let busy = false;

  function pause() {
    toast("Round paused. Your answers are kept — continue any time!");
    app.openDashboard(studentId);
  }

  async function load() {
    busy = true;
    feedback?.remove();
    feedback = null;
    hintSlot.replaceChildren();
    hintBtn.disabled = false;
    checkBtn.disabled = true;
    playArea.inert = false;
    playArea.replaceChildren(h("div", { class: "spinner", role: "status", "aria-label": "Loading question" }));
    try {
      question = await api.getQuestion(attempt.attempt_id);
    } catch (ex) {
      busy = false;
      if (ex.status === 409) return showResults();
      toast(ex.message);
      return app.openDashboard(studentId);
    }
    count.textContent = `${question.question_number} / ${total}`;
    bar.set(((question.question_number - 1) / total) * 100);
    speech.textContent = question.instruction;
    buddy.setMood("happy", "bob");
    component = renderFormat(question, { changed: () => { checkBtn.disabled = busy || !component || component.getAnswer() == null; } });
    playArea.replaceChildren(component.el);
    busy = false;
    checkBtn.disabled = component.getAnswer() == null;
    playArea.setAttribute("aria-label", `Question ${question.question_number} of ${total}: ${question.instruction}`);
    announce(`Question ${question.question_number} of ${total}. ${question.instruction}`);
    playArea.focus({ preventScroll: true });
  }

  async function check() {
    if (busy || !component) return;
    const answer = component.getAnswer();
    if (answer == null) return;
    busy = true;
    checkBtn.disabled = true;
    hintBtn.disabled = true;
    let res;
    try {
      res = await api.answer(attempt.attempt_id, question.question_number, answer);
    } catch (ex) {
      busy = false;
      if (ex.status === 409) { toast("That one was already answered. Let's keep going!"); return load(); }
      toast(ex.message);
      // The round expired or no longer exists: retrying Check can never work.
      if (ex.status === 404) return app.openDashboard(studentId);
      checkBtn.disabled = false;
      hintBtn.disabled = hintSlot.childElementCount > 0; // usable again unless already shown
      return;
    }
    playArea.inert = true;
    bar.set((res.question_number / total) * 100);
    component.reveal?.(res.correct);
    showFeedback(res);
  }

  function showFeedback(res) {
    const ok = res.correct;
    buddy.setMood(ok ? "excited" : "encourage", ok ? "bounce" : "wiggle");
    if (ok) confetti(24);
    const next = h("button", { class: `btn btn-lg ${ok ? "btn-mint" : "btn-sun"}`, onclick: advance },
      res.finished ? "See my results 🎉" : "Next question →");
    feedback = h("div", { class: `feedback ${ok ? "ok" : "try"}`, role: "status" },
      h("div", { class: "feedback-inner" },
        mascot(ok ? "excited" : "encourage", { size: "sm", motion: ok ? "bounce" : "wiggle" }),
        h("div", {},
          h("h2", {}, res.message),
          ok ? null : h("p", { class: "explain" }, `Let's see: ${res.explanation}`)),
        next));
    screen.append(feedback);
    announce(ok ? res.message : `${res.message} ${res.explanation}`);
    next.focus();
    busy = false;
    feedback.finished = res.finished;
  }

  function advance() {
    if (!feedback) return;
    if (feedback.finished) showResults();
    else load();
  }

  async function showResults() {
    app.showResults(studentId, attempt.attempt_id);
  }

  async function showHint() {
    hintBtn.disabled = true;
    try {
      const { hint } = await api.getHint(attempt.attempt_id);
      const box = h("div", { class: "hint-box", role: "note", tabindex: "-1" }, h("span", { "aria-hidden": "true" }, "💡"), h("span", {}, hint));
      hintSlot.replaceChildren(box);
      box.focus({ preventScroll: true }); // the Hint button is now disabled; keep focus visible
      buddy.setMood("thinking", "bounce");
    } catch (ex) {
      toast(ex.message);
      if (ex.status === 404) return app.openDashboard(studentId);
      hintBtn.disabled = busy || !!feedback; // let the child ask again
    }
  }

  // Keyboard model (audit H4):
  //  * Enter / Space on ANY focused button activate that button (native) —
  //    answer cards, keypad keys, match cards, move buttons, Check, Next.
  //  * Enter on an answer that is already selected submits it
  //    (select with Enter/Space, press Enter again to check).
  //  * Enter while focus is not on a button (e.g. after typing digits) = Check.
  //  * Shortcuts (digits, + - * /, < = >, T/F, 1-4, arrows) via component.onKey.
  function onKey(e) {
    if (e.target.tagName === "INPUT" || e.ctrlKey || e.metaKey || e.altKey) return;
    const active = document.activeElement;
    const onButton = active?.tagName === "BUTTON";
    if (feedback) {
      if (e.key === "Enter" && !onButton) { e.preventDefault(); advance(); }
      return;
    }
    if (e.key === "Enter" || e.key === " ") {
      if (onButton) {
        const selectedAnswer = playArea.contains(active) && active.hasAttribute("data-single")
          && active.getAttribute("aria-pressed") === "true";
        if (e.key === "Enter" && selectedAnswer) { e.preventDefault(); check(); }
        return; // otherwise let the browser activate the focused button
      }
      if (e.key === "Enter") { e.preventDefault(); check(); }
      return;
    }
    if (component?.onKey?.(e)) e.preventDefault();
  }

  checkBtn.addEventListener("click", check);
  hintBtn.addEventListener("click", showHint);
  document.addEventListener("keydown", onKey);
  screen.cleanup = () => document.removeEventListener("keydown", onKey);

  if (attempt.resumed && attempt.current_question > 1) toast(`Welcome back! Let's carry on from question ${attempt.current_question}.`);
  load();
  return screen;
}
