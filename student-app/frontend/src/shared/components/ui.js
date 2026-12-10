/**
 * Small DOM and feedback helpers shared by the student app:
 * element creation, bottom sheets, toasts, sound, and reward celebrations.
 */
import { getState } from '../state/student-store.js';

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

export function button(label, className, onClick) {
  const node = el('button', className, label);
  node.type = 'button';
  if (onClick) node.addEventListener('click', onClick);
  return node;
}

export const prefersReducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  || getState().settings.calmMode;

/* ---------- sound (Web Audio, synthesised, no files) ---------- */
let audio;
function tone(frequency, start, duration, type = 'sine', volume = 0.12) {
  if (!getState().settings.sound) return;
  const AudioContext = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AudioContext) return;
  audio ??= new AudioContext();
  if (audio.state === 'suspended') audio.resume();
  const at = audio.currentTime + start;
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, at);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(at);
  oscillator.stop(at + duration + 0.05);
}
const note = (n) => 440 * 2 ** ((n - 69) / 12);
const sounds = {
  tap: () => tone(note(76), 0, 0.08, 'triangle', 0.1),
  open: () => { tone(note(72), 0, 0.1); tone(note(79), 0.06, 0.14); },
  right: () => [72, 76, 79, 84].forEach((n, i) => tone(note(n), i * 0.08, 0.2, 'triangle', 0.13)),
  wrong: () => { tone(230, 0, 0.2, 'sawtooth', 0.06); tone(170, 0.15, 0.25, 'sawtooth', 0.06); },
  coin: () => { tone(note(88), 0, 0.1, 'square', 0.05); tone(note(95), 0.05, 0.16, 'triangle', 0.06); },
  level: () => [72, 76, 79, 84, 88, 91].forEach((n, i) => tone(note(n), i * 0.09, 0.3, 'triangle', 0.13)),
  lock: () => { tone(190, 0, 0.13, 'square', 0.06); tone(150, 0.11, 0.15, 'square', 0.06); },
};
export function sfx(name) {
  try { sounds[name]?.(); } catch { /* audio is optional */ }
}

/* ---------- toast ---------- */
let toastNode;
let toastTimer;
export function toast(message) {
  if (!toastNode || !toastNode.isConnected) {
    toastNode = el('div', 'ds-toast');
    toastNode.setAttribute('role', 'status');
    toastNode.setAttribute('aria-live', 'polite');
    document.body.append(toastNode);
  }
  toastNode.textContent = message;
  toastNode.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastNode.classList.remove('is-on'), 2600);
}

/* ---------- bottom sheet / modal ---------- */
const openSheets = [];

/**
 * Opens an accessible bottom sheet. `render(body, close)` fills it.
 * Closes on backdrop click, the close button, Escape, or a route change.
 */
export function openSheet({ title, className = '', render, onClose, label }) {
  const opener = document.activeElement;
  const layer = el('div', `ds-sheet-layer ${className}`.trim());
  const backdrop = el('div', 'ds-sheet-backdrop');
  const sheet = el('section', 'ds-sheet');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  const head = el('div', 'ds-sheet__head');
  const heading = el('h2', 'ds-sheet__title', title);
  heading.id = `ds-sheet-${Date.now()}`;
  if (title) sheet.setAttribute('aria-labelledby', heading.id);
  else sheet.setAttribute('aria-label', label ?? 'Dialog');
  const body = el('div', 'ds-sheet__body');
  let closed = false;

  const close = () => {
    if (closed) return;
    closed = true;
    layer.classList.remove('is-on');
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('hashchange', close);
    openSheets.splice(openSheets.indexOf(close), 1);
    if (!openSheets.length) document.body.classList.remove('ds-locked');
    setTimeout(() => layer.remove(), prefersReducedMotion() ? 0 : 260);
    onClose?.();
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
  };
  const onKey = (event) => {
    if (event.key === 'Escape' && openSheets.at(-1) === close) close();
  };

  const closeButton = button('✕', 'ds-sheet__close', () => { sfx('tap'); close(); });
  closeButton.setAttribute('aria-label', 'Close');
  head.append(el('span', 'ds-sheet__grab'), heading, closeButton);
  if (!title) heading.hidden = true;
  sheet.append(head, body);
  layer.append(backdrop, sheet);
  backdrop.addEventListener('click', close);
  document.addEventListener('keydown', onKey);
  window.addEventListener('hashchange', close);
  document.body.append(layer);
  document.body.classList.add('ds-locked');
  openSheets.push(close);
  render(body, close);
  requestAnimationFrame(() => {
    layer.classList.add('is-on');
    (sheet.querySelector('[autofocus]') ?? closeButton).focus({ preventScroll: true });
  });
  sfx('open');
  return close;
}

/* ---------- celebrations ---------- */
const CONFETTI = ['#ffc93a', '#ff4f9a', '#4cc3ff', '#2ed47a', '#8a3ffc', '#ff8a1f'];
export function confetti(x = innerWidth / 2, y = innerHeight / 3, count = 40) {
  if (prefersReducedMotion()) return;
  for (let index = 0; index < count; index += 1) {
    const piece = el('i', 'ds-confetti');
    piece.style.left = `${x}px`;
    piece.style.top = `${y}px`;
    piece.style.background = CONFETTI[index % CONFETTI.length];
    document.body.append(piece);
    const angle = Math.random() * Math.PI * 2;
    const speed = 80 + Math.random() * 200;
    piece.animate([
      { transform: 'translate(0,0) rotate(0)', opacity: 1 },
      { transform: `translate(${Math.cos(angle) * speed}px, ${Math.sin(angle) * speed + 220}px) rotate(${Math.random() * 720}deg)`, opacity: 0 },
    ], { duration: 900 + Math.random() * 500, easing: 'cubic-bezier(.2,.7,.4,1)' }).onfinish = () => piece.remove();
  }
}

/** Floats a "+20 XP" label up from an element. */
export function floatLabel(anchor, text) {
  if (!anchor?.getBoundingClientRect) return;
  const rect = anchor.getBoundingClientRect();
  const label = el('div', 'ds-float', text);
  label.style.left = `${rect.left + rect.width / 2}px`;
  label.style.top = `${rect.top}px`;
  document.body.append(label);
  const done = () => label.remove();
  if (prefersReducedMotion()) { setTimeout(done, 900); return; }
  label.animate([
    { transform: 'translate(-50%, 0) scale(.6)', opacity: 0 },
    { transform: 'translate(-50%, -30px) scale(1.15)', opacity: 1, offset: 0.3 },
    { transform: 'translate(-50%, -70px) scale(1)', opacity: 0 },
  ], { duration: 1200, easing: 'ease-out' }).onfinish = done;
}

export function levelUpBanner(level) {
  const banner = el('div', 'ds-levelup', `⭐ LEVEL ${level}!`);
  banner.setAttribute('role', 'status');
  document.body.append(banner);
  sfx('level');
  confetti(innerWidth / 2, innerHeight * 0.35, 90);
  setTimeout(() => banner.remove(), 2100);
}

/** Shows the reward feedback after an addRewards() result. */
export function celebrate(anchor, { xp = 0, diamonds = 0 }, result) {
  const parts = [xp && `+${xp} XP`, diamonds && `+${diamonds} 💎`].filter(Boolean);
  if (parts.length) floatLabel(anchor, parts.join('  '));
  sfx('coin');
  if (result?.levelUp) setTimeout(() => levelUpBanner(result.level), 450);
}

export function progressBar(percent, label, className = '') {
  const track = el('div', `ds-bar ${className}`.trim());
  track.setAttribute('role', 'progressbar');
  track.setAttribute('aria-valuemin', '0');
  track.setAttribute('aria-valuemax', '100');
  track.setAttribute('aria-valuenow', String(Math.round(percent)));
  if (label) track.setAttribute('aria-label', label);
  const fill = el('i');
  fill.style.width = `${Math.max(0, Math.min(100, percent))}%`;
  track.append(fill);
  return track;
}

export function shuffle(items, random = Math.random) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}
