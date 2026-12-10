import { bindToNode, getState, setPlan } from '../../shared/state/student-store.js';
import { button, confetti, el, sfx, toast } from '../../shared/components/ui.js';

/** Sample plans and prices. Demo only: no billing is connected. */
export const PLANS = {
  free: { name: 'Free', icon: '🌱', monthly: 0, yearly: 0, features: ['Learning trail in all subjects', 'Streaks, XP and leaderboards', 'Basic progress stats'] },
  plus: { name: 'Plus', icon: '⭐', monthly: 199, yearly: 1499, tag: 'MOST POPULAR', features: ['Everything in Free', 'Unlimited practice runs', 'Full brain and skill reports', '2 streak freezes every month'] },
  family: { name: 'Family', icon: '👨‍👩‍👧', monthly: 349, yearly: 2499, features: ['Everything in Plus', 'Up to 4 learners', 'Weekly parent report', 'Family league'] },
};

export function monthlyPrice(planId, cycle) {
  const plan = PLANS[planId];
  return cycle === 'yearly' ? Math.round(plan.yearly / 12) : plan.monthly;
}

const inr = (value) => `₹${value.toLocaleString('en-IN')}`;

export function renderSubscriptionPage() {
  const page = el('section', 'sub-page ds-page');
  page.setAttribute('aria-labelledby', 'sub-title');
  let cycle = 'yearly';
  let confirmFree = false;

  const draw = () => {
    const state = getState();
    const back = el('a', 'ds-back', '← Back to profile');
    back.href = '#/student/profile';
    const current = PLANS[state.plan];
    const hero = el('div', 'ds-hero');
    const top = el('div', 'ds-hero__top');
    const text = el('div');
    const title = el('h1', '', `${current.name} plan`);
    title.id = 'sub-title';
    text.append(el('small', 'ds-eyebrow', 'YOUR SUBSCRIPTION'), title, el('p', '', state.plan === 'free' ? 'Free forever. Upgrade any time.' : 'Demo plan: no payment was taken.'));
    top.append(el('span', 'sub-hero__icon', current.icon), text);
    hero.append(top);

    const tabs = el('div', 'ds-tabs');
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', 'Billing period');
    for (const [id, label] of [['monthly', 'Monthly'], ['yearly', 'Yearly · save up to 40%']]) {
      const tab = button(label, '', () => { cycle = id; sfx('tap'); draw(); });
      tab.setAttribute('aria-pressed', String(cycle === id));
      tabs.append(tab);
    }

    const plans = el('div', 'sub-plans');
    for (const [id, plan] of Object.entries(PLANS)) {
      const card = el('article', `sub-plan sub-plan--${id}${state.plan === id ? ' is-current' : ''}`);
      if (state.plan === id || plan.tag) card.append(el('span', 'sub-plan__tag', state.plan === id ? 'CURRENT' : plan.tag));
      const price = el('p', 'sub-plan__price');
      price.append(el('b', '', inr(monthlyPrice(id, cycle))), el('small', '', ' / month'));
      const list = el('ul');
      for (const feature of plan.features) list.append(el('li', '', `✓ ${feature}`));
      const choose = button(state.plan === id ? 'YOUR PLAN' : id === 'free' ? (confirmFree ? 'TAP AGAIN TO CONFIRM' : 'SWITCH TO FREE') : `CHOOSE ${plan.name.toUpperCase()}`, 'ds-btn', () => {
        if (id === 'free' && !confirmFree) { confirmFree = true; sfx('lock'); draw(); return; }
        confirmFree = false;
        setPlan(id);
        if (id === 'free') { sfx('tap'); toast('Switched to Free. You can upgrade any time.'); return; }
        sfx('level');
        confetti(innerWidth / 2, innerHeight * 0.35, 80);
        toast(`🎉 Welcome to ${plan.name}! (demo, no payment taken)`);
      });
      choose.disabled = state.plan === id;
      card.append(el('h2', '', `${plan.icon} ${plan.name}`), price, el('p', 'ds-muted', id === 'free' ? 'Free forever' : cycle === 'yearly' ? `Billed ${inr(plan.yearly)} a year` : `Billed monthly · or ${inr(plan.yearly)} a year`), list, choose);
      plans.append(card);
    }

    const faq = el('div', 'ds-card');
    faq.append(el('h2', '', '❓ Good to know'));
    for (const [question, answer] of [
      ['Can I cancel any time?', 'Yes. In the real app your plan would stay active until the end of the billing period.'],
      ['What happens to my progress on Free?', 'Your XP, streak, badges and trophies always stay with you.'],
      ['Is this real billing?', 'No. This is a frontend demo, so no payment is taken.'],
    ]) {
      const item = el('details', 'sub-faq');
      item.append(el('summary', '', question), el('p', 'ds-muted', answer));
      faq.append(item);
    }
    page.replaceChildren(back, hero, tabs, plans, faq);
  };
  draw();
  bindToNode(page, (state, change) => { if (change.type === 'plan') draw(); });
  return page;
}
