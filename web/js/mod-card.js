import { el, photo } from './core.js';

// A person in the moderators' lists.
export function card(id, name, ...content) {
  const box = el('article', '', 'card');
  const body = el('div', '', 'body');
  body.append(...content);
  box.append(photo(id, name), body);
  return box;
}
