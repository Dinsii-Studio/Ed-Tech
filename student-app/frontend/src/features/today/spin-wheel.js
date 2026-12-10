/** Daily lucky spin (demo). One free spin per session; prizes go to the mock store. */
import { nextSticker, pickSpinPrize, spinPrizes } from './today-data.js';
import { addRewards, getState, markSpinUsed } from '../../shared/state/student-store.js';
import { button, celebrate, confetti, el, openSheet, prefersReducedMotion, sfx, toast } from '../../shared/components/ui.js';

const SEGMENT = 360 / spinPrizes.length;

export function renderWheel(className = 'spin-wheel') {
  const wheel = el('div', className);
  wheel.style.background = `conic-gradient(${spinPrizes
    .map((prize, index) => `${prize.color} ${index * SEGMENT}deg ${(index + 1) * SEGMENT}deg`)
    .join(',')})`;
  spinPrizes.forEach((prize, index) => {
    const slice = el('span', 'spin-wheel__slice');
    slice.style.transform = `rotate(${index * SEGMENT + SEGMENT / 2}deg)`;
    slice.append(el('i', '', prize.icon), el('b', '', prize.label));
    wheel.append(slice);
  });
  wheel.setAttribute('aria-hidden', 'true');
  return wheel;
}

export function openSpinWheel({ onDone } = {}) {
  if (getState().spinUsed) {
    toast('You used today’s free spin. Come back tomorrow! 🎡');
    return;
  }
  openSheet({
    title: '🎡 Spin & win!',
    className: 'spin-sheet',
    render(body, close) {
      const stage = el('div', 'spin-stage');
      const pointer = el('span', 'spin-stage__pointer', '▼');
      pointer.setAttribute('aria-hidden', 'true');
      const wheel = renderWheel();
      const hub = el('span', 'spin-stage__hub', 'SPIN');
      stage.append(pointer, wheel, hub);

      const legend = el('ul', 'spin-legend');
      for (const prize of spinPrizes) legend.append(el('li', '', `${prize.icon} ${prize.label}`));
      const result = el('div', 'spin-result');
      result.setAttribute('aria-live', 'polite');

      const spin = button('SPIN!', 'ds-btn ds-btn--gold', () => {
        spin.disabled = true;
        const { prize, index } = pickSpinPrize();
        const turns = 6 * 360;
        const target = turns + (360 - (index * SEGMENT + SEGMENT / 2));
        const duration = prefersReducedMotion() ? 0 : 4200;
        wheel.style.transition = `transform ${duration}ms cubic-bezier(.1,.7,.12,1)`;
        wheel.style.transform = `rotate(${target}deg)`;
        sfx('open');
        const ticker = duration ? setInterval(() => sfx('tap'), 280) : null;
        setTimeout(() => {
          clearInterval(ticker);
          const sticker = prize.kind === 'sticker' ? nextSticker(getState().stickers) : null;
          markSpinUsed(prize);
          const rewards = { xp: prize.xp, diamonds: prize.diamonds };
          const level = rewards.xp || rewards.diamonds ? addRewards({ ...rewards, reason: 'spin' }) : null;
          result.replaceChildren(
            el('span', 'spin-result__icon', prize.icon),
            el('small', 'ds-eyebrow', 'YOU WON'),
            el('h3', '', prize.kind === 'freeze' ? 'A streak freeze!' : prize.kind === 'sticker' ? (sticker ? `${sticker.icon} ${sticker.name} sticker + 5 XP!` : 'Album complete! +5 XP') : prize.label),
          );
          const collect = button('COLLECT', 'ds-btn', () => { close(); onDone?.(prize); });
          result.append(collect);
          result.classList.add('is-on');
          stage.classList.add('is-done');
          collect.focus({ preventScroll: true });
          celebrate(result, rewards, level);
          confetti(innerWidth / 2, innerHeight * 0.4, 70);
        }, duration + 150);
      });
      spin.setAttribute('autofocus', '');
      body.append(el('p', 'ds-muted', 'Free every day. Win XP, diamonds, stickers or a streak freeze!'), stage, legend, spin, result);
    },
  });
}
