import { h, logo, toast } from "../ui.js";
import { api } from "../api.js";
import { mascot } from "../mascot.js";

const ID_RE = /^[A-Za-z0-9_-]{1,32}$/;

export function loginScreen(app) {
  const card = h("div", { class: "card login-card" });
  const screen = h("section", { class: "screen" },
    h("header", { class: "topbar" }, logo(), h("button", { class: "btn-text", onclick: () => app.go("welcome") }, "← Back")),
    h("div", { class: "login-wrap" }, card));

  function field(id, label, help, attrs = {}) {
    const input = h("input", { id, class: "input", autocomplete: "off", ...attrs });
    return { input, el: h("div", { class: "field" }, h("label", { for: id }, label), help ? h("span", { class: "help" }, help) : null, input) };
  }

  // Step 1 — who are you?
  function askId() {
    const id = field("sid", "Your Student ID", "Use the same ID every time.", { inputmode: "text", maxlength: "32", spellcheck: "false" });
    const err = h("p", { class: "form-error", role: "alert" });
    const go = h("button", { class: "btn btn-lg btn-block", type: "submit" }, "Let's go!");
    const form = h("form", { class: "stack", novalidate: true }, id.el, err, go);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const value = id.input.value.trim();
      if (!ID_RE.test(value)) {
        id.input.setAttribute("aria-invalid", "true");
        err.textContent = "Use letters, numbers, - or _ (no spaces).";
        id.input.focus();
        return;
      }
      go.disabled = true;
      try {
        const student = await api.getStudent(value);
        welcomeBack(student);
      } catch (ex) {
        if (ex.status === 404) register(value);
        else { err.textContent = ex.message; go.disabled = false; }
      }
    });
    card.replaceChildren(
      h("div", { class: "login-head" }, mascot("happy", { size: "sm" }), h("h2", {}, "Hi there! Who's playing?")),
      form);
    id.input.focus();
  }

  // Returning student
  function welcomeBack(student) {
    const start = h("button", { class: "btn btn-lg btn-block btn-mint", onclick: async () => {
      start.disabled = true;
      app.openDashboard(student.student_id);
    } }, "That's me! Let's play");
    card.replaceChildren(h("div", { class: "welcome-back" },
      mascot("excited", { size: "md", motion: "bounce" }),
      h("p", { class: "muted", style: { fontWeight: 800 } }, "Welcome back,"),
      h("p", { class: "name" }, student.student_name),
      h("p", { class: "muted" }, `Class ${student.class_level} · Stage ${Math.min(student.stage_number, 60)} of 60`),
      start,
      h("button", { class: "btn-text", onclick: askId }, "Not you? Use a different ID")));
    start.focus();
  }

  // New student
  function register(studentId) {
    const name = field("sname", "Your first name", null, { maxlength: "40", autocomplete: "given-name" });
    const cls = field("sclass", "Your class", "For example: 3 or 5B", { maxlength: "20" });
    const err = h("p", { class: "form-error", role: "alert" });
    const create = h("button", { class: "btn btn-lg btn-block btn-mint", type: "submit" }, "Create my profile");
    const form = h("form", { class: "stack", novalidate: true }, name.el, cls.el, err, create);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!name.input.value.trim()) {
        name.input.setAttribute("aria-invalid", "true");
        err.textContent = "Please tell us your name.";
        name.input.focus();
        return;
      }
      create.disabled = true;
      try {
        const res = await api.createStudent({
          student_id: studentId, student_name: name.input.value.trim(), class_level: cls.input.value.trim(),
        });
        toast(res.is_new ? `Welcome to Dinsii, ${res.student.student_name}! 🎉` : `Welcome back, ${res.student.student_name}!`);
        app.openDashboard(res.student.student_id);
      } catch (ex) { err.textContent = ex.message; create.disabled = false; }
    });
    card.replaceChildren(
      h("div", { class: "login-head" }, mascot("excited", { size: "sm" }), h("div", {},
        h("h2", {}, "Nice to meet you!"),
        h("p", { class: "muted" }, `New player · ID ${studentId}`))),
      form,
      h("button", { class: "btn-text", onclick: askId }, "← Change ID"));
    name.input.focus();
  }

  askId();
  return screen;
}
