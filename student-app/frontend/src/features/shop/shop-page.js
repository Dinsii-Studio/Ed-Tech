import {
  DEAL_DISCOUNT,
  DEAL_ID,
  FREE_DELIVERY_FROM,
  cartTotals,
  priceOf,
  shopCategories,
  shopProducts,
} from './shop-data.js';
import {
  bindToNode,
  getState,
  placeOrder,
  setCartQuantity,
  spendDiamonds,
} from '../../shared/state/student-store.js';
import { button, confetti, el, openSheet, progressBar, sfx, toast } from '../../shared/components/ui.js';

const view = { tab: 'shop', category: 'all', query: '', method: 'diamonds', approved: false };

function art(product, size = '') {
  const node = el('span', `shop-art ${size}`.trim(), product.icon);
  node.style.setProperty('--accent', product.color);
  node.setAttribute('aria-hidden', 'true');
  return node;
}

function stepper(value, onChange, label) {
  const wrap = el('div', 'shop-stepper');
  const minus = button('−', '', () => onChange(value - 1));
  minus.setAttribute('aria-label', `Fewer ${label}`);
  const plus = button('+', '', () => onChange(value + 1));
  plus.setAttribute('aria-label', `More ${label}`);
  wrap.append(minus, el('b', '', String(value)), plus);
  return wrap;
}

function openProduct(product) {
  let quantity = 1;
  const price = priceOf(product);
  openSheet({
    title: product.name,
    render(body, close) {
      const qtyRow = el('div', 'shop-qty');
      const drawQty = () => {
        qtyRow.replaceChildren(el('span', '', 'Quantity'), stepper(quantity, (next) => {
          quantity = Math.max(1, Math.min(20, next));
          sfx('tap');
          drawQty();
        }, product.name));
      };
      drawQty();
      const prices = el('p', 'shop-price shop-price--big');
      prices.append(el('b', '', `💎 ${price.diamonds}`), el('span', '', ` or ₹${price.rupees}`));
      if (price.was) prices.append(el('s', '', ` ₹${price.was}`), el('em', 'ds-tag ds-tag--pink', `-${DEAL_DISCOUNT * 100}%`));
      const add = button('🛒 ADD TO CART', 'ds-btn ds-btn--gold', () => {
        setCartQuantity(product.id, (getState().cart[product.id] ?? 0) + quantity);
        sfx('coin');
        toast(`Added ${quantity} × ${product.name} 🛒`);
        close();
      });
      add.setAttribute('autofocus', '');
      body.append(art(product, 'shop-art--big'), el('p', 'ds-muted', product.description), prices, el('p', 'ds-note', '✅ Genuine product · ↩️ 7-day returns · 🚚 3–5 days (demo)'), qtyRow, add);
    },
  });
}

function openCart() {
  openSheet({
    title: '🛒 Your cart',
    render(body, close) {
      const name = el('input', 'ds-input');
      name.placeholder = 'Student name';
      name.value = getState().name;
      name.setAttribute('aria-label', 'Student name');
      const address = el('textarea', 'ds-input');
      address.rows = 2;
      address.placeholder = 'House no., street, city, PIN code';
      address.setAttribute('aria-label', 'Delivery address');

      const draw = () => {
        const state = getState();
        const totals = cartTotals(state.cart, view.method);
        const keep = [name, address];
        body.replaceChildren();
        if (!totals.items) {
          body.append(el('p', 'ds-empty', '🛒 Your cart is empty. Add pencils, books or a cool school bag!'), button('Browse the shop', 'ds-btn', close));
          return;
        }
        const lines = el('ul', 'shop-lines');
        for (const line of totals.lines) {
          const item = el('li', 'shop-line');
          const text = el('div');
          text.append(el('b', '', line.product.name), el('small', '', view.method === 'diamonds' ? `💎 ${line.price.diamonds} each` : `₹${line.price.rupees} each`));
          item.append(art(line.product, 'shop-art--small'), text, stepper(line.quantity, (next) => {
            setCartQuantity(line.product.id, next);
            sfx('tap');
            draw();
          }, line.product.name));
          lines.append(item);
        }
        const methods = el('div', 'ds-tabs');
        methods.setAttribute('role', 'group');
        methods.setAttribute('aria-label', 'Pay with');
        for (const [id, label] of [['diamonds', '💎 Diamonds'], ['rupees', '💳 Real money']]) {
          const option = button(label, '', () => { view.method = id; sfx('tap'); draw(); });
          option.setAttribute('aria-pressed', String(view.method === id));
          methods.append(option);
        }
        const notes = el('div', 'shop-notes');
        if (view.method === 'diamonds') {
          const need = totals.diamonds - state.diamonds;
          notes.append(el('p', need > 0 ? 'ds-note is-warn' : 'ds-note', need > 0
            ? `You need ${need} more 💎. Finish missions and open chests to earn them, or pay with real money.`
            : `Balance 💎 ${state.diamonds}. After this order: 💎 ${state.diamonds - totals.diamonds}. Free delivery on diamond orders.`));
        } else {
          if (totals.rupees < FREE_DELIVERY_FROM) {
            notes.append(progressBar(totals.rupees / FREE_DELIVERY_FROM * 100, 'Free delivery progress', 'ds-bar--gold'), el('p', 'ds-note', `Add ₹${FREE_DELIVERY_FROM - totals.rupees} more for FREE delivery 🚚`));
          } else notes.append(el('p', 'ds-note', '🚚 Free delivery unlocked!'));
          const approve = button('', `shop-approve${view.approved ? ' is-on' : ''}`, () => { view.approved = !view.approved; sfx('tap'); draw(); });
          approve.setAttribute('role', 'checkbox');
          approve.setAttribute('aria-checked', String(view.approved));
          approve.append(el('i', '', view.approved ? '✓' : ''), el('span', '', 'A parent or guardian has approved this purchase.'));
          notes.append(approve, el('p', 'ds-note', 'Demo checkout: no real payment is taken.'));
        }
        const summary = el('dl', 'shop-total');
        const row = (label, value, className = '') => {
          const wrap = el('div', className);
          wrap.append(el('dt', '', label), el('dd', '', value));
          summary.append(wrap);
        };
        row('Items', view.method === 'diamonds' ? `💎 ${totals.diamonds}` : `₹${totals.rupees}`);
        row('Delivery', totals.delivery ? `₹${totals.delivery}` : 'FREE');
        row('Total', view.method === 'diamonds' ? `💎 ${totals.diamonds}` : `₹${totals.payRupees}`, 'is-total');

        const blocked = view.method === 'diamonds' ? totals.diamonds > state.diamonds : !view.approved;
        const pay = button(view.method === 'diamonds' ? `PAY 💎 ${totals.diamonds}` : `PLACE ORDER · ₹${totals.payRupees}`, 'ds-btn ds-btn--gold', () => {
          if (name.value.trim().length < 2) { toast('Please enter the student name'); name.focus(); return; }
          if (address.value.trim().length < 8) { toast('Please enter a full delivery address'); address.focus(); return; }
          if (view.method === 'diamonds' && !spendDiamonds(totals.diamonds)) { sfx('lock'); toast('Not enough 💎 yet'); return; }
          const order = {
            id: `DS${Math.floor(10000 + Math.random() * 89999)}`,
            placedAt: Date.now(),
            items: totals.lines.map((line) => ({ id: line.product.id, icon: line.product.icon, quantity: line.quantity })),
            count: totals.items,
            method: view.method,
            paid: view.method === 'diamonds' ? `💎 ${totals.diamonds}` : `₹${totals.payRupees}`,
          };
          placeOrder(order);
          view.approved = false;
          sfx('level');
          confetti(innerWidth / 2, innerHeight * 0.35, 90);
          body.replaceChildren(
            el('span', 'shop-done__icon', '📦'),
            el('h3', '', 'Order placed! 🎉'),
            el('p', 'ds-tag', `#${order.id}`),
            el('p', 'ds-muted', `${order.count} item${order.count === 1 ? '' : 's'} · ${order.paid}. Arriving in 3–5 days (simulated).`),
            button('📦 Track my order', 'ds-btn ds-btn--gold', () => { view.tab = 'orders'; close(); window.dispatchEvent(new Event('dinsii:shop-refresh')); }),
            button('Keep shopping', 'ds-btn ds-btn--ghost', close),
          );
        });
        pay.disabled = blocked;
        body.append(lines, el('h3', 'ds-label', 'Pay with'), methods, notes, el('h3', 'ds-label', 'Deliver to'), ...keep, summary, pay);
      };
      draw();
    },
  });
}

function productCard(product, index) {
  const price = priceOf(product);
  const card = el('article', 'shop-card');
  card.style.setProperty('--accent', product.color);
  card.style.setProperty('--i', String(index));
  const open = button('', 'shop-card__open', () => { sfx('tap'); openProduct(product); });
  open.setAttribute('aria-label', `${product.name}, 💎 ${price.diamonds} or ₹${price.rupees}`);
  open.append(art(product), el('h3', '', product.name));
  const prices = el('p', 'shop-price');
  prices.append(el('b', '', `💎 ${price.diamonds}`), el('span', '', ` or ₹${price.rupees}`));
  if (price.was) prices.append(el('s', '', ` ₹${price.was}`));
  open.append(prices);
  if (product.tag || price.was) card.append(el('span', 'shop-card__tag', price.was ? `-${DEAL_DISCOUNT * 100}%` : product.tag));
  const inCart = getState().cart[product.id] ?? 0;
  const add = button(inCart ? `✓ In cart · ${inCart}` : '+ Add to cart', 'shop-card__add', () => {
    setCartQuantity(product.id, (getState().cart[product.id] ?? 0) + 1);
    sfx('coin');
    toast(`Added ${product.name} 🛒`);
  });
  card.append(open, add);
  return card;
}

export function renderShopPage() {
  const page = el('section', 'shop-page ds-page');
  page.setAttribute('aria-labelledby', 'shop-title');

  const draw = () => {
    const state = getState();
    const count = Object.values(state.cart).reduce((sum, value) => sum + value, 0);
    const hero = el('div', 'ds-hero shop-hero');
    const top = el('div', 'shop-hero__top');
    const title = el('h1', '', 'Stationery Shop');
    title.id = 'shop-title';
    const text = el('div');
    text.append(el('small', 'ds-eyebrow', 'STUDENT STORE'), title, el('p', '', 'Pencils, books and more. Pay with 💎 or ₹.'));
    const cart = button('🛒', 'shop-cart', openCart);
    cart.setAttribute('aria-label', `Open cart, ${count} item${count === 1 ? '' : 's'}`);
    if (count) cart.append(el('i', '', String(count)));
    top.append(text, el('span', 'shop-balance', `💎 ${state.diamonds.toLocaleString('en-IN')}`), cart);
    hero.append(top);

    const tabs = el('div', 'ds-tabs');
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', 'Shop sections');
    for (const [id, label] of [['shop', '🛍️ Shop'], ['orders', `📦 My orders${state.orders.length ? ` (${state.orders.length})` : ''}`]]) {
      const tab = button(label, '', () => { view.tab = id; sfx('tap'); draw(); });
      tab.setAttribute('aria-pressed', String(view.tab === id));
      tabs.append(tab);
    }
    const nodes = [hero, tabs];

    if (view.tab === 'orders') {
      if (!state.orders.length) nodes.push(el('p', 'ds-empty', '📦 No orders yet. Your orders will show up here.'));
      for (const order of state.orders) {
        const card = el('div', 'ds-card shop-order');
        const minutes = (Date.now() - order.placedAt) / 60000;
        const stage = minutes < 1 ? 0 : minutes < 2 ? 1 : minutes < 4 ? 2 : 3;
        const steps = ['Placed', 'Packed', 'Shipped', 'Out for delivery'];
        const track = el('div', 'shop-track');
        steps.forEach((_, index) => track.append(el('i', index <= stage ? 'is-on' : '')));
        card.append(el('p', 'ds-muted', `#${order.id} · ${new Date(order.placedAt).toLocaleDateString()}`), el('p', 'shop-order__items', order.items.map((item) => item.icon).join(' ')), el('b', '', `${order.count} item${order.count === 1 ? '' : 's'} · ${order.paid}`), track, el('small', 'ds-muted', `${steps[stage]} · tracking is simulated`));
        nodes.push(card);
      }
    } else {
      const deal = shopProducts.find((product) => product.id === DEAL_ID);
      const dealCard = button('', 'shop-deal', () => openProduct(deal));
      dealCard.append(art(deal), el('span', 'shop-deal__text'));
      dealCard.lastChild.append(el('small', '', `🌟 DEAL OF THE DAY · ${DEAL_DISCOUNT * 100}% OFF`), el('b', '', deal.name), el('span', '', `💎 ${priceOf(deal).diamonds} · ₹${priceOf(deal).rupees}`));

      const search = el('input', 'ds-input');
      search.type = 'search';
      search.placeholder = '🔍 Search pencils, books, bags…';
      search.value = view.query;
      search.setAttribute('aria-label', 'Search the shop');
      const chips = el('div', 'ds-chips');
      chips.setAttribute('role', 'group');
      chips.setAttribute('aria-label', 'Categories');
      for (const [id, icon, label] of shopCategories) {
        const chip = button(`${icon} ${label}`, 'ds-chip', () => { view.category = id; sfx('tap'); draw(); });
        chip.setAttribute('aria-pressed', String(view.category === id));
        chips.append(chip);
      }
      const grid = el('div', 'shop-grid');
      const fill = () => {
        const query = view.query.trim().toLowerCase();
        const items = shopProducts.filter((product) => (view.category === 'all' || product.category === view.category)
          && (!query || product.name.toLowerCase().includes(query)));
        grid.replaceChildren(...(items.length ? items.map(productCard) : [el('p', 'ds-empty', '🔍 Nothing found. Try another word or category.')]));
      };
      search.addEventListener('input', () => { view.query = search.value; fill(); });
      fill();
      const perks = el('div', 'shop-perks');
      for (const perk of ['🔥 Streak bonus', '🚚 Free delivery with 💎', '↩️ 7-day returns', '👨‍👩‍👧 Parent-approved checkout']) perks.append(el('span', '', perk));
      nodes.push(perks, dealCard, search, chips, grid);
    }
    nodes.push(el('p', 'ds-note', 'Demo store: products and prices are samples. Diamond purchases use your mock balance; no real payment or delivery happens.'));
    page.replaceChildren(...nodes);
  };
  draw();
  bindToNode(page, (state, change) => {
    if (['cart', 'order', 'spend', 'rewards'].includes(change.type)) {
      const input = page.querySelector('input[type="search"]');
      const focused = document.activeElement === input;
      draw();
      if (focused) page.querySelector('input[type="search"]')?.focus();
    }
  });
  const refresh = () => { if (page.isConnected) draw(); else window.removeEventListener('dinsii:shop-refresh', refresh); };
  window.addEventListener('dinsii:shop-refresh', refresh);
  return page;
}
