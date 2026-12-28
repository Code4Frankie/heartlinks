import { closeness } from './cities.js';

// PRD section 3 weights. DNA answer order: values, goals, 2 personality, 2 lifestyle, 2 communication.
const WEIGHTS = { intention: 25, values: 20, personality: 15, lifestyle: 15, interests: 10, communication: 10, location: 5 };
const overlap = (a = [], b = []) => {
  const all = new Set([...a, ...b]).size;
  return all ? Math.round((a.filter((x) => b.includes(x)).length / all) * 100) : 0;
};
const same = (a, b, from) => [from, from + 1].filter((i) => a.dnaAnswers[i] === b.dnaAnswers[i]).length * 50;
const wants = (a, b) => a.meet === 'Everyone' || a.meet === (b.gender === 'Woman' ? 'Women' : 'Men');
export const compatible = (a, b) => wants(a, b) && wants(b, a);

// A hidden city must not be guessable from the score.
const near = (a, b) => (a.hideCity || b.hideCity ? 0 : closeness(a.city, b.city));

export function score(a, b) {
  const parts = {
    intention: overlap(a.intentions, b.intentions), values: same(a, b, 0), personality: same(a, b, 2),
    lifestyle: same(a, b, 4), interests: overlap(a.interests, b.interests), communication: same(a, b, 6),
    location: near(a, b),
  };
  const total = Math.round(Object.entries(WEIGHTS).reduce((sum, [k, w]) => sum + parts[k] * w, 0) / 100);
  return { total, parts };
}
