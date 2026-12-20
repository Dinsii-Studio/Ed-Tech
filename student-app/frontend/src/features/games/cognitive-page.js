/**
 * Cognitive Games page, reproducing the Cognitive screen of prototype_v38.html:
 * hero (brain mascot, animated title, expanding search), Daily Brain Boost,
 * category jump chips, all 11 category rows, ranked search, coming-soon
 * dialogs with reminders, the Calm Sound Garden, and the Neurobic and Habits
 * views that the header selectors open.
 */
import {
  GAME_ART,
  NO_RESULT_SUGGESTIONS,
  SEARCH_PLACEHOLDERS,
  SEARCH_SUGGESTIONS,
  calmSounds,
  cognitiveCategories,
  cognitiveExtras,
  searchGames,
  searchSounds,
  totalGames,
} from './cognitive-data.js';
import {
  BRAIN_SVG,
  brainQuotes,
  brainStateCss,
  nextTitleDesign,
  setBrainQuote,
  titleDesignNames,
  titleHTML,
} from './cognitive-brain.js';
import {
  isPlaying,
  isPreviewing,
  isSoundSupported,
  onSoundChange,
  playingSounds,
  setSleepTimer,
  setSoundVolume,
  sleepTimerMinutes,
  soundVolume,
  stopAllSounds,
  stopPreviews,
  toggleSound,
  togglePreview,
} from './cognitive-sounds.js';
import { COGNITIVE_VIEWS, getCognitiveView, onCognitiveViewChange } from './cognitive-view.js';
import { button, el, openSheet, prefersReducedMotion, sfx, toast } from '../../shared/components/ui.js';

const SEARCH_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/></svg>';
const DECO = ['⭐', '💖', '✨', '🫧', '⭐', '💜', '✨', '🫧', '🌟'];
const VIEW_PAGES = { neuro: './neurobic.html', habit: './habits.html' };
const TIMER_CHOICES = [[0, 'Off'], [5, '5 min'], [15, '15 min'], [30, '30 min']];

/* ---------- reminders (prototype ma_cg_v1) ---------- */
const REMINDER_KEY = 'ma_cg_v1';
function loadReminders() {
  try {
    const saved = JSON.parse(globalThis.localStorage?.getItem(REMINDER_KEY) ?? 'null');
    if (saved && Array.isArray(saved.rem)) return new Set(saved.rem);
  } catch { /* storage is optional */ }
  return new Set();
}
const reminders = loadReminders();
function saveReminders() {
  try { globalThis.localStorage?.setItem(REMINDER_KEY, JSON.stringify({ rem: [...reminders] })); } catch { /* storage is optional */ }
}

/* ---------- brain state CSS, injected once ---------- */
function ensureBrainCss() {
  if (document.getElementById('cg-brain-css')) return;
  const style = el('style');
  style.id = 'cg-brain-css';
  style.textContent = brainStateCss();
  document.head.append(style);
}

const artFor = (game, big = false) => {
  const holder = el('span', big ? 'cg-bg' : '');
  if (GAME_ART[game.art]) holder.innerHTML = GAME_ART[game.art];
  else {
    const emoji = el('span', big ? '' : 'cg-em', game.art);
    if (big) emoji.style.cssText = 'font-size:70px;line-height:1';
    holder.append(emoji);
  }
  return big ? holder : holder.firstChild;
};

/* ---------- dialogs ---------- */
function soonSheet(game, category) {
  if (game.link) { globalThis.location.href = game.link; return; }
  openSheet({
    label: `${game.name}, coming soon`,
    className: 'cog-sheet',
    onClose: stopPreviews,
    render(body, close) {
      const art = el('div', 'cg-sa');
      art.style.setProperty('--k', game.color);
      art.append(artFor(game, true));
      const remind = button('', 'cg-bt', () => {
        const adding = !reminders.has(game.name);
        if (adding) reminders.add(game.name);
        else reminders.delete(game.name);
        saveReminders();
        sfx('coin');
        syncRemind();
      });
      const syncRemind = () => {
        const on = reminders.has(game.name);
        remind.classList.toggle('on', on);
        remind.textContent = on ? '🔔 We will remind you!' : '🔔 Remind me when it is ready';
      };
      syncRemind();
      body.append(
        art,
        el('h3', '', game.name),
        el('span', 'cg-tag', `${category.icon} ${category.name}`),
        el('p', '', game.description),
        el('div', 'cg-cs', '🚧 Coming soon! We are building this game.'),
        remind,
      );
      if (game.preview) {
        const preview = button('', 'cg-bt', () => {
          if (!togglePreview(game.preview)) toast('Sound is not available on this device');
          sfx('tap');
        });
        preview.dataset.cs = 'prev';
        const syncPreview = () => {
          const on = isPreviewing(game.preview) || isPlaying(game.preview);
          preview.classList.toggle('on', on);
          preview.textContent = on ? '⏹ Stop preview' : '🔊 Hear a preview';
        };
        syncPreview();
        const unsubscribe = onSoundChange(() => (preview.isConnected ? syncPreview() : unsubscribe()));
        body.append(preview);
      }
      body.append(button('Got it', 'cg-bt g', () => { sfx('tap'); close(); }));
    },
  });
}

function extraSheet(key) {
  const extra = cognitiveExtras[key];
  openSheet({
    label: extra.name,
    className: 'cog-sheet',
    render(body, close) {
      const art = el('div', 'cg-sa');
      art.style.setProperty('--k', '#fde68a');
      const holder = el('div', 'cg-bg');
      const emoji = el('span', '', extra.icon);
      emoji.style.cssText = 'font-size:70px;line-height:1';
      holder.append(emoji);
      art.append(holder);
      body.append(
        art,
        el('h3', '', extra.name),
        el('p', '', extra.description),
        el('div', 'cg-cs', '🚧 Coming soon! We are building this.'),
        button('Got it', 'cg-bt g', () => { sfx('tap'); close(); }),
      );
    },
  });
}

let gardenOpen = false;
function gardenSheet(syncPlayer) {
  gardenOpen = true;
  syncPlayer();
  openSheet({
    label: 'Calm Sound Garden',
    className: 'cog-sheet',
    onClose() { gardenOpen = false; stopPreviews(); syncPlayer(); },
    render(body) {
      const grid = el('div', 'cg-sgd');
      const tiles = calmSounds.map((sound) => {
        const tile = button('', 'cg-sn', () => {
          if (!toggleSound(sound.id)) { toast('Sound is not available on this device'); return; }
          if (isPlaying(sound.id)) sfx('coin');
        });
        tile.style.setProperty('--k', sound.color);
        tile.setAttribute('aria-label', sound.name);
        const eq = el('span', 'eq');
        eq.setAttribute('aria-hidden', 'true');
        eq.append(el('i'), el('i'), el('i'), el('i'));
        tile.append(el('span', 'e', sound.icon), el('b', '', sound.name), eq);
        grid.append(tile);
        return [sound.id, tile];
      });

      const volume = el('input');
      volume.type = 'range';
      volume.min = '0';
      volume.max = '100';
      volume.value = String(Math.round(soundVolume() * 100));
      volume.setAttribute('aria-label', 'Volume');
      volume.addEventListener('input', () => setSoundVolume(Number(volume.value) / 100));
      const volumeRow = el('div', 'cg-vr');
      volumeRow.append(el('span', '', '🔈'), volume, el('span', '', '🔊'));

      const timer = el('div', 'cg-tm');
      timer.append(el('span', '', '😴 Sleep timer'));
      const timerButtons = TIMER_CHOICES.map(([minutes, label]) => {
        const choice = button(label, '', () => {
          sfx('tap');
          setSleepTimer(minutes, () => toast('😴 Sleep timer finished'));
        });
        choice.setAttribute('aria-pressed', 'false');
        timer.append(choice);
        return [minutes, choice];
      });

      const sync = () => {
        for (const [id, tile] of tiles) {
          const on = isPlaying(id) && !isPreviewing(id);
          tile.classList.toggle('on', on);
          tile.setAttribute('aria-pressed', String(on));
        }
        for (const [minutes, choice] of timerButtons) {
          const on = minutes === sleepTimerMinutes();
          choice.classList.toggle('on', on);
          choice.setAttribute('aria-pressed', String(on));
        }
      };
      sync();
      const unsubscribe = onSoundChange(() => (grid.isConnected ? sync() : unsubscribe()));

      body.append(
        el('h3', '', '🎧 Calm Sound Garden'),
        el('p', '', 'Tap sounds to mix them. Close your eyes and breathe slowly. 🌿'),
        grid,
        volumeRow,
        timer,
        button('⏹ Stop all sounds', 'cg-bt g', () => { sfx('tap'); stopAllSounds(); toast('🔇 All sounds stopped'); }),
      );
      if (!isSoundSupported()) body.append(el('p', 'ds-note', 'Sound is not available on this device.'));
    },
  });
}

/* ---------- building blocks ---------- */
function gameTile(game, category, index, withCategory = false) {
  const tile = button('', 'cg-t', () => { sfx('tap'); soonSheet(game, category); });
  tile.style.setProperty('--k', game.color);
  tile.style.setProperty('--i', String(index));
  tile.setAttribute('aria-label', `${game.name}${game.status === 'coming-soon' ? ', coming soon' : ''}`);
  const art = el('span', 'cg-ta');
  art.append(artFor(game));
  tile.append(art, el('b', '', game.name));
  if (withCategory) tile.append(el('small', '', `${category.icon} ${category.name.replace(' exercises', '')}`));
  if (game.status === 'coming-soon') tile.append(el('i', 'cg-soon', 'SOON'));
  return tile;
}

function soundTile(sound, index, openGarden) {
  const tile = button('', 'cg-t', () => { sfx('tap'); openGarden(); });
  tile.style.setProperty('--k', sound.color);
  tile.style.setProperty('--i', String(index));
  tile.setAttribute('aria-label', `${sound.name}, Calm Sound Garden`);
  const art = el('span', 'cg-ta');
  art.append(el('span', 'cg-em', sound.icon));
  tile.append(art, el('b', '', sound.name), el('small', '', '🎧 Sound Garden'));
  return tile;
}

function miniPlayer(openGarden) {
  document.getElementById('cgmp')?.remove();
  const player = el('div');
  player.id = 'cgmp';
  const open = button('', 'o', () => { sfx('tap'); openGarden(); });
  open.setAttribute('aria-label', 'Open sound garden');
  const eq = el('span', 'eq');
  eq.setAttribute('aria-hidden', 'true');
  eq.append(el('i'), el('i'), el('i'), el('i'));
  const label = el('span', 't');
  open.append(eq, label);
  const stop = button('⏹', 's', () => { sfx('tap'); stopAllSounds(); });
  stop.setAttribute('aria-label', 'Stop all sounds');
  player.append(open, stop);
  document.body.append(player);
  return { player, label };
}

/* ---------- Neurobic / Habits frames (prototype v32) ---------- */
const FRAME_CSS = {
  base: 'body{padding-bottom:calc(var(--cgnb,90px) + 24px)!important}.toast{bottom:calc(var(--cgnb,90px) + 14px)!important}.mute{bottom:calc(var(--cgnb,90px) + 10px)!important}.dock{bottom:calc(var(--cgnb,90px) + 6px)!important}',
  neuro: '.modal{padding:16px 16px calc(var(--cgnb,0px) + 16px)!important}.box{max-height:none}',
  habit: '.pov,.overlay,.chestov{padding-bottom:calc(var(--cgnb,0px) + 12px)!important}.overlay .modal{max-height:none!important;overflow:visible!important}',
};

/** Closes an embedded page's empty search when the student scrolls (prototype cgAuto). */
function autoCloseSearch(frame) {
  const win = frame.contentWindow;
  const doc = frame.contentDocument;
  let openedAt = 0;
  let startY = 0;
  let startX = 0;
  const neuroSearch = () => doc.querySelector('.srch');
  const habitPanel = () => doc.getElementById('sPanel');
  [neuroSearch(), habitPanel()].forEach((node) => {
    if (node) new win.MutationObserver(() => { if (node.classList.contains('open')) openedAt = Date.now(); }).observe(node, { attributes: true, attributeFilter: ['class'] });
  });
  const check = () => {
    if (Date.now() - openedAt < 600) return;
    const search = neuroSearch();
    const panel = habitPanel();
    const neuroInput = doc.getElementById('sin');
    const habitInput = doc.getElementById('sInput');
    if (search?.classList.contains('open') && neuroInput && !neuroInput.value.trim() && typeof win.closeS === 'function') win.closeS();
    if (panel?.classList.contains('open') && habitInput && !habitInput.value.trim()) doc.getElementById('sBtn')?.click();
  };
  win.addEventListener('scroll', check, { passive: true });
  doc.addEventListener('wheel', (event) => { if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) check(); }, { passive: true });
  doc.addEventListener('touchstart', (event) => { const touch = event.touches[0]; startY = touch.clientY; startX = touch.clientX; }, { passive: true });
  doc.addEventListener('touchmove', (event) => {
    const touch = event.touches[0];
    if (Math.abs(touch.clientY - startY) > 12 && Math.abs(touch.clientY - startY) > Math.abs(touch.clientX - startX)) check();
  }, { passive: true });
}

/** Zooms an embedded page's dialogs down so they fit above the nav (prototype cgCards). */
function fitCards(frame) {
  const win = frame.contentWindow;
  const doc = frame.contentDocument;
  let queued = 0;
  const run = () => {
    queued = 0;
    const navSpace = parseFloat(doc.documentElement.style.getPropertyValue('--cgnb')) || 0;
    const availableHeight = win.innerHeight - navSpace - 30;
    const availableWidth = win.innerWidth - 24;
    doc.querySelectorAll('.pmodal,.overlay .modal,.box').forEach((card) => {
      card.style.zoom = '';
      const height = card.offsetHeight;
      const width = card.offsetWidth;
      if (!height) return;
      const zoom = Math.max(0.45, Math.min(1, availableHeight / height, availableWidth / width));
      if (zoom < 0.999) card.style.zoom = zoom.toFixed(3);
    });
    observer.takeRecords();
  };
  const queue = () => { if (!queued) queued = win.requestAnimationFrame(run); };
  const observer = new win.MutationObserver(queue);
  observer.observe(doc.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
  win.addEventListener('resize', queue);
  frame.cgCards = queue;
}

/* ---------- page ---------- */
export function renderCognitivePage() {
  ensureBrainCss();
  const reduce = prefersReducedMotion();
  const total = totalGames();
  const page = el('section', 'cg-page on');
  page.setAttribute('aria-label', 'Cognitive games');
  const timers = new Set();
  const later = (fn, ms) => { const id = setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); return id; };

  /* floating decoration */
  const deco = el('div', 'cg-deco');
  deco.setAttribute('aria-hidden', 'true');
  DECO.forEach((emoji, i) => {
    const item = el('span', '', emoji);
    item.style.cssText = `left:${(i * 37 + 8) % 92}%;animation-delay:${-i * 2.3}s;animation-duration:${14 + (i % 4) * 3}s;font-size:${14 + (i % 3) * 6}px`;
    deco.append(item);
  });

  const wrap = el('div', 'cg-wrap');

  /* ----- hero ----- */
  const hero = el('div', 'cg-hero');
  const searchRow = el('div', 'cg-srow');
  const bubble = el('div', 'cg-bub');
  bubble.setAttribute('aria-hidden', 'true');
  const bar = el('div', 'cg-sbar');
  const searchToggle = button('', 'cg-si');
  searchToggle.innerHTML = SEARCH_ICON;
  searchToggle.setAttribute('aria-label', 'Search games');
  searchToggle.setAttribute('aria-expanded', 'false');
  const input = el('input');
  input.id = 'cgq';
  input.type = 'search';
  input.placeholder = SEARCH_PLACEHOLDERS[0];
  input.autocomplete = 'off';
  input.setAttribute('enterkeyhint', 'search');
  input.setAttribute('aria-label', 'Search games');
  const searchClose = button('✕', 'cg-sc');
  searchClose.setAttribute('aria-label', 'Close search');
  bar.append(searchToggle, input, searchClose);
  searchRow.append(bubble, bar);

  const heroBody = el('div', 'cg-hb');
  const heroInner = el('div');
  const heroRow = el('div', 'cg-hrow');
  const brainButton = button('', 'cg-hm');
  brainButton.setAttribute('aria-label', 'Tap the brain!');
  const brainWrap = el('span', 'cgw');
  brainWrap.innerHTML = BRAIN_SVG;
  brainButton.append(brainWrap);
  const brainSvg = brainWrap.querySelector('svg');

  const heroText = el('div', 'cg-ht');
  const title = el('h1', 'cg-h');
  title.id = 'cgh';
  title.setAttribute('aria-label', 'Cognitive Games!');
  title.tabIndex = 0;
  const setTitle = (n) => {
    title.className = `cg-h t${n}`;
    title.innerHTML = titleHTML();
    title.dataset.td = titleDesignNames[n];
  };
  setTitle(nextTitleDesign());
  heroText.append(title, el('p', 'cg-sub', 'Train your brain every day! 🧠✨'));
  heroRow.append(brainButton, heroText);

  const chips = el('div', 'cg-chips');
  const soundsChip = button(`🔊 ${calmSounds.length} calm sounds`);
  chips.append(el('span', '', `🗂️ ${cognitiveCategories.length} categories`), el('span', '', `🎮 ${total} games`), soundsChip);
  heroInner.append(heroRow, chips);
  heroBody.append(heroInner);
  hero.append(searchRow, heroBody);

  /* ----- daily brain boost ----- */
  const boost = button('', 'cg-boost', () => { sfx('tap'); extraSheet('boost'); });
  const boostText = el('span');
  boostText.append(el('b', '', 'Daily Brain Boost'), el('small', '', '3 quick games · earn 💎 every day'));
  boost.append(el('span', 'b1', '🌟'), boostText, el('i', '', 'SOON'));

  /* ----- jump chips + category sections ----- */
  const jump = el('div', 'cg-jump');
  jump.setAttribute('role', 'navigation');
  jump.setAttribute('aria-label', 'Jump to a category');
  const sections = [];
  const openGarden = () => gardenSheet(syncPlayer);

  cognitiveCategories.forEach((category, index) => {
    const section = el('section', 'cg-c');
    section.id = `cgc${index}`;
    section.style.setProperty('--a', category.colors[0]);
    section.style.setProperty('--b', category.colors[1]);
    section.style.setProperty('--s', category.shade);
    section.setAttribute('aria-label', category.name);
    const heading = el('h2');
    heading.append(el('span', 'cg-ce', category.icon), ` ${category.name}`);
    const panel = el('div', 'cg-p');
    const row = el('div', 'cg-s');
    category.games.forEach((game, gameIndex) => row.append(gameTile(game, category, gameIndex)));
    const progress = el('div', 'cg-pr');
    const thumb = el('u');
    progress.append(thumb);
    const syncProgress = () => {
      const width = row.scrollWidth || 1;
      thumb.style.width = `${Math.min(100, (row.clientWidth / width) * 100)}%`;
      thumb.style.marginLeft = `${(row.scrollLeft / width) * 100}%`;
    };
    row.addEventListener('scroll', syncProgress, { passive: true });
    panel.append(row, progress);
    section.append(heading, el('span', 'cg-n', `${category.games.length} games`), panel);
    if (index === 0) {
      const garden = button('', 'cg-snb', () => { sfx('tap'); openGarden(); });
      const text = el('span');
      text.append(el('b', '', 'Calm Sound Garden'), el('small', '', 'Rain, ocean, forest, fire, bowls and more'));
      garden.append(el('span', 'e', '🎧'), text, el('i', '', `${calmSounds.length} 🔊`));
      section.append(garden);
    }
    sections.push({ section, syncProgress });

    const chip = button(`${category.icon} ${category.name.replace(' exercises', '')}`, '', () => {
      sfx('tap');
      const header = document.querySelector('.student-header');
      const offset = (header?.getBoundingClientRect().bottom ?? 0) + 8;
      globalThis.scrollTo({ top: section.getBoundingClientRect().top + globalThis.scrollY - offset, behavior: reduce ? 'auto' : 'smooth' });
    });
    chip.style.setProperty('--a', category.colors[0]);
    chip.style.setProperty('--b', category.colors[1]);
    jump.append(chip);
  });

  /* ----- search results ----- */
  const results = el('div', 'cg-res');
  results.setAttribute('aria-live', 'polite');
  const suggestions = (words) => {
    const box = el('div', 'cg-sug');
    words.forEach((word, i) => {
      const suggestion = button(word, '', () => { sfx('tap'); input.value = word; renderResults(); input.focus(); });
      suggestion.style.setProperty('--i', String(i));
      box.append(suggestion);
    });
    return box;
  };
  const emptyState = (emoji, heading, text, words) => {
    const box = el('div', 'cg-no');
    box.append(el('span', 'e', emoji), el('b', '', heading), el('p', '', text), suggestions(words));
    return box;
  };
  const renderResults = () => {
    const query = input.value;
    results.replaceChildren();
    if (!query.trim()) {
      results.append(emptyState('🔎', 'What do you want to play?', 'Type a game or a skill, or tap an idea:', SEARCH_SUGGESTIONS));
      return;
    }
    const games = searchGames(query);
    const sounds = searchSounds(query);
    if (!games.length && !sounds.length) {
      results.append(emptyState('🙈', 'No games found', `We could not find “${query.trim()}”. Try another word!`, NO_RESULT_SUGGESTIONS));
      return;
    }
    const count = games.length + sounds.length;
    results.append(el('div', 'cg-rh', `${count} result${count > 1 ? 's' : ''} for “${query.trim()}”`));
    const grid = el('div', 'cg-rg');
    games.forEach(({ game, category }, i) => grid.append(gameTile(game, category, i, true)));
    sounds.forEach((sound, i) => grid.append(soundTile(sound, games.length + i, openGarden)));
    results.append(grid);
  };

  let placeholderTimer = 0;
  let placeholderIndex = 0;
  const setSearch = (open) => {
    if (open === bar.classList.contains('open')) return;
    bar.classList.toggle('open', open);
    page.classList.toggle('srch', open);
    searchToggle.setAttribute('aria-expanded', String(open));
    clearInterval(placeholderTimer);
    if (open) {
      globalThis.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
      renderResults();
      later(() => input.focus({ preventScroll: true }), 260);
      placeholderTimer = setInterval(() => {
        if (document.activeElement !== input || !input.value) input.placeholder = SEARCH_PLACEHOLDERS[++placeholderIndex % SEARCH_PLACEHOLDERS.length];
      }, 2200);
    } else {
      input.value = '';
      input.blur();
      input.placeholder = SEARCH_PLACEHOLDERS[0];
    }
  };
  searchToggle.addEventListener('click', () => {
    sfx('tap');
    if (bar.classList.contains('open')) input.focus();
    else setSearch(true);
  });
  searchClose.addEventListener('click', () => { sfx('tap'); setSearch(false); });
  input.addEventListener('input', renderResults);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      const [first] = searchGames(input.value);
      if (first) { input.blur(); soonSheet(first.game, first.category); }
    } else if (event.key === 'Escape') {
      event.stopPropagation();
      setSearch(false);
    }
  });

  const footer = el('p', 'cg-foot', `${cognitiveCategories.length} categories · ${total} games, more coming soon! 🎉`);
  wrap.append(hero, boost, jump, ...sections.map(({ section }) => section), results, footer);

  /* ----- Neurobic + Habits frames ----- */
  const frames = el('div', 'cg-frames');
  const frameFor = new Map();
  page.append(deco, wrap, frames);

  const fit = () => {
    const header = document.querySelector('.student-header');
    const nav = document.querySelector('.student-nav');
    if (header) frames.style.setProperty('--cg-top', `${Math.max(0, header.getBoundingClientRect().bottom)}px`);
    const navSpace = nav ? Math.ceil(globalThis.innerHeight - nav.getBoundingClientRect().top) : 0;
    for (const frame of frameFor.values()) {
      try {
        frame.contentDocument?.documentElement.style.setProperty('--cgnb', `${navSpace}px`);
        frame.cgCards?.();
      } catch { /* the page is still loading */ }
    }
  };

  const frame = (view) => {
    if (frameFor.has(view)) return frameFor.get(view);
    const info = COGNITIVE_VIEWS[view];
    const loading = el('div', 'cg-fl');
    const loadingInner = el('div');
    loadingInner.append(el('span', '', info.icon), el('br'), `Loading ${info.label}…`);
    loading.append(loadingInner);
    frames.append(loading);
    const node = el('iframe', 'cg-fr');
    node.title = info.label;
    node.setAttribute('allow', 'autoplay');
    node.addEventListener('load', () => {
      loading.remove();
      try {
        const doc = node.contentDocument;
        const style = doc.createElement('style');
        style.textContent = FRAME_CSS.base + FRAME_CSS[view];
        doc.head.append(style);
        autoCloseSearch(node);
        fitCards(node);
      } catch { /* cross-origin hosting: the page still works, just without the fit tweaks */ }
      fit();
    });
    node.src = new URL(VIEW_PAGES[view], import.meta.url).href;
    frames.append(node);
    frameFor.set(view, node);
    return node;
  };

  /* ----- brain mascot ----- */
  let brainIndex = -1;
  let brainTimer = 0;
  const brainStop = () => clearTimeout(brainTimer);
  const brainNext = (manual) => {
    brainStop();
    if (!page.isConnected || getCognitiveView() !== 'games') return;
    let next;
    if (manual) { do next = Math.floor(Math.random() * brainQuotes.length); while (next === brainIndex); }
    else next = (brainIndex + 1) % brainQuotes.length;
    brainIndex = next;
    setBrainQuote(brainSvg, brainWrap, bubble, brainQuotes[next], reduce);
    if (!document.hidden) brainTimer = setTimeout(() => brainNext(false), reduce ? 6000 : 4300);
  };
  setBrainQuote(brainSvg, brainWrap, null, brainQuotes[0], reduce);
  brainButton.addEventListener('click', () => { sfx('coin'); brainNext(true); });
  const nextTitle = () => { sfx('tap'); setTitle(nextTitleDesign()); };
  title.addEventListener('click', nextTitle);
  title.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); nextTitle(); } });

  /* ----- views ----- */
  const showView = (view, animate) => {
    document.body.classList.remove('cgfs');
    const shell = page.closest('.app-shell--student');
    if (view === 'games') {
      page.classList.remove('vw');
      shell?.classList.remove('app-shell--cognitive-view');
      later(() => brainNext(false), animate ? 0 : 500);
    } else {
      brainStop();
      setSearch(false);
      page.classList.add('vw');
      shell?.classList.add('app-shell--cognitive-view');
      const node = frame(view);
      frames.querySelectorAll('.cg-fr').forEach((item) => item.classList.toggle('on', item === node));
      globalThis.scrollTo({ top: 0 });
    }
    fit();
    later(fit, 350);
  };

  /* ----- sound mini player ----- */
  let player = null;
  const syncPlayer = () => {
    if (!player) return;
    const names = playingSounds().map((id) => calmSounds.find((sound) => sound.id === id)?.name).filter(Boolean);
    player.player.classList.toggle('on', names.length > 0 && page.isConnected && !gardenOpen);
    player.label.textContent = names.length > 2 ? `${names.slice(0, 2).join(' + ')} +${names.length - 2}` : names.join(' + ');
  };
  soundsChip.addEventListener('click', () => { sfx('tap'); openGarden(); });

  /* ----- lifecycle: mount once attached, clean up when the route changes ----- */
  const cleanups = [];
  const mount = () => {
    if (!page.isConnected) return;
    player = miniPlayer(openGarden);
    cleanups.push(onSoundChange(syncPlayer));
    cleanups.push(onCognitiveViewChange((view) => { sfx('tap'); showView(view, true); }));
    globalThis.cgFs = (on) => { document.body.classList.toggle('cgfs', Boolean(on)); fit(); };
    const onResize = () => fit();
    globalThis.addEventListener('resize', onResize);
    cleanups.push(() => globalThis.removeEventListener('resize', onResize));
    const onVisibility = () => (document.hidden ? brainStop() : brainNext(false));
    document.addEventListener('visibilitychange', onVisibility);
    cleanups.push(() => document.removeEventListener('visibilitychange', onVisibility));

    if ('IntersectionObserver' in globalThis && !reduce) {
      const observer = new IntersectionObserver((entries) => entries.forEach((entry) => {
        if (entry.isIntersecting) { entry.target.classList.add('in'); observer.unobserve(entry.target); }
      }), { threshold: 0.12 });
      sections.forEach(({ section }) => observer.observe(section));
      cleanups.push(() => observer.disconnect());
    } else sections.forEach(({ section }) => section.classList.add('in'));
    sections.forEach(({ syncProgress }) => syncProgress());

    showView(getCognitiveView(), false);
    const onRoute = () => {
      if (page.isConnected) return;
      globalThis.removeEventListener('hashchange', onRoute);
      brainStop();
      clearInterval(placeholderTimer);
      timers.forEach(clearTimeout);
      cleanups.forEach((cleanup) => cleanup());
      stopAllSounds();
      player?.player.remove();
      document.body.classList.remove('cgfs');
      if (globalThis.cgFs) delete globalThis.cgFs;
    };
    globalThis.addEventListener('hashchange', onRoute);
  };
  requestAnimationFrame(mount);

  return page;
}
