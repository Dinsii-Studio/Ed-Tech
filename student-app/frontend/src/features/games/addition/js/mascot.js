// "Dinsii" — an original number-buddy mascot drawn in SVG.
// Moods: happy, excited, thinking, encourage, celebrate.
import { h } from "./ui.js";

const C = { body: "#7B5CFA", dark: "#5536D6", belly: "#A08BFF", ink: "#2A2250", cheek: "#FF8FB1", sun: "#FFC83D", mint: "#22C493" };

function eyes(mood) {
  if (mood === "excited" || mood === "celebrate") {
    return `<path d="M64 102 Q78 86 92 102" stroke="${C.ink}" stroke-width="7" fill="none" stroke-linecap="round"/>
            <path d="M108 102 Q122 86 136 102" stroke="${C.ink}" stroke-width="7" fill="none" stroke-linecap="round"/>`;
  }
  const dx = mood === "thinking" ? 4 : 1;
  const dy = mood === "thinking" ? -5 : 2;
  const eye = (cx) => `<circle cx="${cx}" cy="98" r="18" fill="#fff"/>
      <circle cx="${cx + dx}" cy="${98 + dy}" r="10" fill="${C.ink}"/>
      <circle cx="${cx + dx + 4}" cy="${98 + dy - 4}" r="3.6" fill="#fff"/>`;
  const brows = mood === "encourage"
    ? `<path d="M64 74 Q78 68 90 74" stroke="${C.dark}" stroke-width="5" fill="none" stroke-linecap="round"/>
       <path d="M110 74 Q122 68 136 74" stroke="${C.dark}" stroke-width="5" fill="none" stroke-linecap="round"/>`
    : "";
  return eye(78) + eye(122) + brows;
}

function mouth(mood) {
  switch (mood) {
    case "excited":
    case "celebrate":
      return `<path d="M80 124 Q100 156 120 124 Z" fill="${C.ink}"/><path d="M90 138 Q100 148 110 138 Q100 134 90 138Z" fill="#FF8FB1"/>`;
    case "thinking":
      return `<path d="M90 130 Q102 140 114 128" stroke="${C.ink}" stroke-width="5" fill="none" stroke-linecap="round"/>`;
    case "encourage":
      return `<path d="M84 128 Q100 142 116 128" stroke="${C.ink}" stroke-width="5.5" fill="none" stroke-linecap="round"/>`;
    default:
      return `<path d="M82 126 Q100 146 118 126" stroke="${C.ink}" stroke-width="6" fill="none" stroke-linecap="round"/>`;
  }
}

function arms(mood) {
  if (mood === "celebrate" || mood === "excited") {
    return `<ellipse cx="30" cy="92" rx="11" ry="22" fill="${C.body}" transform="rotate(-35 30 92)"/>
            <ellipse cx="170" cy="92" rx="11" ry="22" fill="${C.body}" transform="rotate(35 170 92)"/>`;
  }
  if (mood === "thinking") {
    return `<ellipse cx="30" cy="132" rx="11" ry="20" fill="${C.body}" transform="rotate(20 30 132)"/>
            <ellipse cx="150" cy="140" rx="11" ry="20" fill="${C.dark}" transform="rotate(-50 150 140)"/>`;
  }
  return `<ellipse cx="30" cy="130" rx="11" ry="20" fill="${C.body}" transform="rotate(20 30 130)"/>
          <ellipse cx="170" cy="130" rx="11" ry="20" fill="${C.body}" transform="rotate(-20 170 130)"/>`;
}

function sparkles(mood) {
  if (mood !== "celebrate") return "";
  const star = (x, y, s, fill) =>
    `<path transform="translate(${x} ${y}) scale(${s})" d="M0 -10 L3 -3 L10 0 L3 3 L0 10 L-3 3 L-10 0 L-3 -3Z" fill="${fill}"/>`;
  return star(14, 40, 1.3, C.sun) + star(186, 50, 1.1, C.mint) + star(180, 160, .9, C.sun) + star(20, 170, .8, "#38B2F5");
}

export function mascotSVG(mood = "happy") {
  return `<svg viewBox="0 0 200 200" role="img" aria-label="Dinsii the maths buddy, feeling ${mood}">
    <ellipse cx="100" cy="190" rx="52" ry="7" fill="rgba(42,34,80,.12)"/>
    <line x1="80" y1="48" x2="66" y2="18" stroke="${C.dark}" stroke-width="5" stroke-linecap="round"/>
    <path transform="translate(64 16)" d="M0 -13 L4 -4 L13 -3 L6 3 L8 12 L0 7 L-8 12 L-6 3 L-13 -3 L-4 -4Z" fill="${C.sun}" stroke="#DFA000" stroke-width="2" stroke-linejoin="round"/>
    <line x1="120" y1="48" x2="134" y2="18" stroke="${C.dark}" stroke-width="5" stroke-linecap="round"/>
    <circle cx="136" cy="16" r="12" fill="${C.mint}"/>
    <path d="M136 9 V23 M129 16 H143" stroke="#fff" stroke-width="4" stroke-linecap="round"/>
    ${arms(mood)}
    <ellipse cx="76" cy="182" rx="17" ry="9" fill="${C.dark}"/>
    <ellipse cx="124" cy="182" rx="17" ry="9" fill="${C.dark}"/>
    <path d="M100 40 C152 40 176 80 176 120 C176 162 146 184 100 184 C54 184 24 162 24 120 C24 80 48 40 100 40Z" fill="${C.body}"/>
    <ellipse cx="100" cy="150" rx="46" ry="28" fill="${C.belly}"/>
    <ellipse cx="78" cy="60" rx="16" ry="8" fill="#fff" opacity=".22" transform="rotate(-20 78 60)"/>
    ${eyes(mood)}
    <ellipse cx="56" cy="124" rx="11" ry="7" fill="${C.cheek}" opacity=".7"/>
    <ellipse cx="144" cy="124" rx="11" ry="7" fill="${C.cheek}" opacity=".7"/>
    ${mouth(mood)}
    ${sparkles(mood)}
  </svg>`;
}

/** Mascot element. size: sm | md | lg; motion: bob | bounce | wiggle | "" */
export function mascot(mood = "happy", { size = "", motion = "bob" } = {}) {
  const el = h("div", { class: `mascot ${size ? "mascot-" + size : ""} ${motion}`.trim(), html: mascotSVG(mood) });
  el.setMood = (m, newMotion = "bounce") => {
    el.innerHTML = mascotSVG(m);
    el.classList.remove("bob", "bounce", "wiggle");
    void el.offsetWidth; // restart animation
    if (newMotion) el.classList.add(newMotion);
  };
  return el;
}
