/**
 * Which Cognitive view is showing: the games catalogue, Neurobic or Habits.
 * The header's view selectors and the Cognitive page both use this store,
 * so a tap in the header switches the page without a route change.
 * In-memory only, like the rest of the demo student state.
 */
export const COGNITIVE_VIEWS = Object.freeze({
  games: Object.freeze({ id: 'games', icon: '🎮', label: 'Cognitive' }),
  neuro: Object.freeze({ id: 'neuro', icon: '🧠', label: 'Neurobic' }),
  habit: Object.freeze({ id: 'habit', icon: '🌱', label: 'Habits' }),
});

/**
 * The two header selectors for each view (prototype CGO). On the games view
 * they are Neurobic + Habits; inside a view, one slot leads back to the games.
 */
const SLOTS = Object.freeze({
  games: Object.freeze(['neuro', 'habit']),
  neuro: Object.freeze(['games', 'habit']),
  habit: Object.freeze(['neuro', 'games']),
});

let current = 'games';
const listeners = new Set();

export const getCognitiveView = () => current;
export const headerViewSlots = (view = current) => SLOTS[view] ?? SLOTS.games;

export function setCognitiveView(view) {
  if (!COGNITIVE_VIEWS[view]) throw new RangeError(`Unknown cognitive view: ${view}`);
  if (view === current) return false;
  const previous = current;
  current = view;
  for (const listener of [...listeners]) listener(view, previous);
  return true;
}

/** Subscribes to view changes. Returns an unsubscribe function. */
export function onCognitiveViewChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Test helper. */
export function resetCognitiveView() {
  current = 'games';
  listeners.clear();
}
