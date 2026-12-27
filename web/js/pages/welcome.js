import { $, api, el, onSubmit, run, say } from '../core.js';
import { start } from '../member.js';
import { drawFields, saveFields } from '../profile-form.js';

// The order matters: the API scores answers by position.
const QUESTIONS = [
  ['What matters most to you in a partner?', ['Shared faith and values', 'Ambition and goals', 'Kindness and patience', 'Humour and fun']],
  ['Where do you want to be in five years?', ['Raising a family', 'Growing my career', 'Running my own business', 'Still exploring']],
  ['How do you like to spend a free weekend?', ['Quietly at home', 'Out with friends', 'Somewhere new', 'Working on a project']],
  ['When you disagree, what do you do?', ['Talk it out at once', 'Take time, then talk', 'Look for a compromise', 'Let small things go']],
  ['When are you at your best?', ['Early morning', 'Daytime', 'Evening', 'Late night']],
  ['How active are you?', ['Very active', 'Fairly active', 'Now and then', 'I prefer to relax']],
  ['How often do you like to hear from someone close?', ['Through the day', 'Once a day', 'A few times a week', 'It depends']],
  ['How do you prefer to talk?', ['Text', 'Voice calls', 'Video calls', 'In person']],
];
const answers = [];
let current = 0;

function ask() {
  const [question, options] = QUESTIONS[current];
  say();
  $('count').textContent = `Step 2 of 2 · Question ${current + 1} of ${QUESTIONS.length}`;
  $('bar').value = current + 1;
  $('q').textContent = question;
  $('back').hidden = current === 0;
  $('next').textContent = current === QUESTIONS.length - 1 ? 'Finish' : 'Next';
  $('opts').replaceChildren(...options.map((text, i) => {
    const b = el('button', text, 'opt');
    b.type = 'button';
    b.setAttribute('aria-pressed', String(answers[current] === i));
    b.addEventListener('click', () => {
      answers[current] = i;
      [...$('opts').children].forEach((c) => c.setAttribute('aria-pressed', String(c === b)));
    });
    return b;
  }));
}
function openQuestions() {
  $('basics').hidden = true;
  $('dna').hidden = false;
  ask();
  scrollTo(0, 0);
}

$('back').addEventListener('click', () => { current -= 1; ask(); $('q').focus(); });
onSubmit('dna', async () => {
  if (answers[current] === undefined) return 'Choose an answer.';
  if (current < QUESTIONS.length - 1) { current += 1; ask(); $('q').focus(); return ''; }
  await api('/profile/dna', 'PUT', { answers });
  location.replace('/home/');
  return '';
});

run($('next'), async () => {
  const { profile, ready } = await start();
  const again = new URLSearchParams(location.search).has('dna');
  if (ready && !again) return location.replace('/home/');
  if (profile?.hasPhoto && profile.gender) return openQuestions();
  drawFields(profile);
  $('basics').hidden = false;
  onSubmit('basics', async () => {
    const saved = await saveFields(profile?.hasPhoto);
    if (saved.hasDna) location.replace('/home/');
    else openQuestions();
  });
  return '';
});
