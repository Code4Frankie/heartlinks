// Turns a text box into a date that can be typed (day, month, year) or picked from a calendar.
import { el } from './core.js';

const two = (n) => String(n).padStart(2, '0');

// Accepts 05/09/1995, 5-9-1995, 5.9.1995, 05091995 and 1995-09-05. Gives 1995-09-05, or '' if it is not a real date.
export function readDate(text) {
  const t = text.trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  const typed = /^(\d{1,2})[\s/.-]+(\d{1,2})[\s/.-]+(\d{4})$/.exec(t) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(t);
  if (!iso && !typed) return '';
  const [year, month, day] = (iso ? iso.slice(1) : typed.slice(1).reverse()).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 1900 || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return '';
  return `${year}-${two(month)}-${two(day)}`;
}

export function dateField(input) {
  const box = el('div', '', 'date');
  const picker = el('input');
  picker.type = 'date';
  picker.min = '1900-01-01';
  picker.max = `${new Date().getFullYear() - 18}-12-31`; // the calendar opens near a likely year
  picker.tabIndex = -1;
  picker.setAttribute('aria-hidden', 'true');
  const open = el('button');
  open.type = 'button';
  open.setAttribute('aria-label', 'Pick your date of birth from a calendar');
  open.innerHTML = '<svg aria-hidden="true"><use href="/assets/icons.svg#calendar"></use></svg>';
  input.replaceWith(box);
  box.append(input, picker, open);

  input.addEventListener('input', (event) => {
    if (event.inputType?.startsWith('delete')) return;
    input.value = input.value.replace(/([\s/.-])[\s/.-]+/g, '$1').replace(/^(\d{2})$|^(\d{1,2}[\s/.-]\d{2})$/, '$&/');
  });
  open.addEventListener('click', () => {
    picker.value = readDate(input.value);
    try { picker.showPicker(); } catch { picker.focus(); picker.click(); }
  });
  picker.addEventListener('change', () => {
    if (picker.value) input.value = picker.value.split('-').reverse().join('/');
  });
  return { get value() { return readDate(input.value); } };
}
