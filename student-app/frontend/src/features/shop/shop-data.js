/** Mock stationery catalog. Prices are samples; no payment is processed. */
export const shopCategories = [
  ['all', '✨', 'All'],
  ['write', '✏️', 'Writing'],
  ['geo', '📐', 'Geometry'],
  ['book', '📚', 'Books'],
  ['bag', '🎒', 'Bags'],
  ['desk', '🗂️', 'Desk'],
];

const p = (id, name, category, icon, rupees, color, description, tag = '') => ({ id, name, category, icon, rupees, color, description, tag });

export const shopProducts = [
  p('pcl', 'HB Pencils · Pack of 10', 'write', '✏️', 40, '#ffb703', 'Smooth, dark writing that sharpens easily.', 'POPULAR'),
  p('col', 'Colour Pencils · 24 shades', 'write', '🎨', 150, '#ff7a3d', 'Bright, blendable colours for diagrams and maps.'),
  p('gel', 'Gel Pens · 10 colours', 'write', '🖋️', 120, '#5b6cff', 'Gel pens that make notes fun to revise.', 'NEW'),
  p('ers', 'Dust-free Erasers · Pack of 4', 'write', '🧽', 25, '#ffb347', 'Cleans pencil marks without tearing the page.'),
  p('rul', 'Steel Ruler · 30 cm', 'geo', '📏', 35, '#4c8dff', 'Rust-free steel ruler with clear cm marks.'),
  p('gbx', 'Full Geometry Box', 'geo', '🧰', 140, '#ff7a1a', 'Ruler, compass, set squares and protractor in one tin.', 'HOT'),
  p('cal', 'Scientific Calculator', 'geo', '🔢', 650, '#5a5f8a', 'Fractions, powers and roots for senior classes.'),
  p('nbr', 'Ruled Notebook · 200 pages', 'book', '📓', 60, '#4c8dff', 'Strong binding and smooth, bleed-free paper.'),
  p('mth', 'Maths Practice Workbook', 'book', '📘', 199, '#1e88ff', 'Chapter-wise practice with worked examples.'),
  p('stk', 'Sticky Notes · 5 colours', 'book', '🗒️', 55, '#ffb703', 'Mark key formulas and reminders.'),
  p('bgs', 'School Backpack', 'bag', '🎒', 799, '#ff7a3d', 'Padded straps and roomy pockets.', 'HOT'),
  p('bot', 'Water Bottle · 750 ml', 'bag', '🧴', 199, '#1cb0f6', 'BPA-free bottle with a spill-proof cap.'),
  p('lmp', 'Study Desk Lamp', 'desk', '💡', 349, '#ffb703', 'Soft, eye-friendly light for evening study.'),
  p('sts', 'Star Sticker Sheets', 'desk', '⭐', 40, '#ff9a3d', 'Shiny reward stickers for your best work.', 'FUN'),
];

export const DEAL_ID = 'gbx';
export const DEAL_DISCOUNT = 0.2;
export const FREE_DELIVERY_FROM = 299;
export const DELIVERY_FEE = 40;

/** Diamond price is 1.5 × rupees, rounded to 5. */
export function diamondPrice(rupees) {
  return Math.max(5, Math.round(rupees * 1.5 / 5) * 5);
}

export function priceOf(product) {
  const rupees = product.id === DEAL_ID ? Math.round(product.rupees * (1 - DEAL_DISCOUNT)) : product.rupees;
  return { rupees, diamonds: diamondPrice(rupees), was: rupees !== product.rupees ? product.rupees : null };
}

export function cartTotals(cart, method, products = shopProducts) {
  const lines = products
    .filter((product) => cart[product.id] > 0)
    .map((product) => ({ product, quantity: cart[product.id], price: priceOf(product) }));
  const items = lines.reduce((sum, line) => sum + line.quantity, 0);
  const rupees = lines.reduce((sum, line) => sum + line.price.rupees * line.quantity, 0);
  const diamonds = lines.reduce((sum, line) => sum + line.price.diamonds * line.quantity, 0);
  const delivery = method === 'diamonds' || rupees === 0 || rupees >= FREE_DELIVERY_FROM ? 0 : DELIVERY_FEE;
  return { lines, items, rupees, diamonds, delivery, payRupees: rupees + delivery };
}
