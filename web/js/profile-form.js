import { $, api } from './core.js';

const INTENTIONS = ['Serious relationship', 'Friendship', 'Casual dating', 'Marriage / life partner', 'Companionship'];
const INTERESTS = ['Music', 'Food', 'Films', 'Sport', 'Travel', 'Reading', 'Faith', 'Business', 'Art', 'Tech'];
const chips = (list) => list.map((t) => `<label class="chip"><input type="checkbox" value="${t}"><span>${t}</span></label>`).join('');
const choices = (list) => `<option value="">Choose one</option>${list.map((t) => `<option>${t}</option>`).join('')}`;
const checked = (id) => [...$(id).querySelectorAll('input:checked')].map((i) => i.value);

export function drawFields(profile) {
  $('fields').innerHTML = `
    <fieldset><legend>What are you here for?</legend><div class="row" id="intents">${chips(INTENTIONS)}</div></fieldset>
    <div class="pair"><div><label for="fn">First name</label><input id="fn" maxlength="40" autocomplete="given-name"></div>
    <div><label for="city">City (approximate only)</label><input id="city" maxlength="60" list="cities" autocomplete="off" aria-describedby="city-hint"><datalist id="cities"></datalist>
    <small id="city-hint">Start typing and choose from the list, so we can match you by distance. Not there? Enter the nearest large town.</small></div></div>
    <div class="pair"><div><label for="gender">I am a</label><select id="gender">${choices(['Woman', 'Man'])}</select></div>
    <div><label for="meet">I would like to meet</label><select id="meet">${choices(['Women', 'Men', 'Everyone'])}</select></div></div>
    <fieldset><legend>Interests (up to 5)</legend><div class="row" id="interests">${chips(INTERESTS)}</div></fieldset>
    <label for="bio">Short introduction</label><textarea id="bio" rows="4" maxlength="300" aria-describedby="bio-hint"></textarea>
    <small id="bio-hint">Up to 300 characters. Leave out phone numbers and social media names.</small>
    <label for="ph">${profile?.hasPhoto ? 'Change your photo' : 'Your photo'}</label><input id="ph" type="file" accept="image/jpeg,image/png" aria-describedby="ph-hint">
    <small id="ph-hint">One clear photo of you. JPG or PNG, up to 5 MB.</small>`;
  let typing;
  $('city').addEventListener('input', () => {
    clearTimeout(typing);
    typing = setTimeout(async () => {
      const q = $('city').value.trim();
      const { cities } = q.length > 1 ? await api(`/profile/cities?${new URLSearchParams({ q })}`).catch(() => ({ cities: [] })) : { cities: [] };
      if (q !== $('city').value.trim()) return; // they kept typing
      $('cities').replaceChildren(...cities.map((c) => { const o = document.createElement('option'); o.value = c; return o; }));
    }, 250);
  });
  if (!profile) return;
  for (const [id, key] of [['fn', 'firstName'], ['city', 'city'], ['gender', 'gender'], ['meet', 'meet'], ['bio', 'bio']]) $(id).value = profile[key] ?? '';
  for (const [id, key] of [['intents', 'intentions'], ['interests', 'interests']]) {
    $(id).querySelectorAll('input').forEach((i) => { i.checked = Boolean(profile[key]?.includes(i.value)); });
  }
}

async function shrink(file) {
  const img = await createImageBitmap(file).catch(() => { throw new Error('That photo could not be opened. Try another one.'); });
  const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // JPG has no transparency
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((done) => { canvas.toBlob(done, 'image/jpeg', 0.82); });
}

// Saves the form and returns the profile, or throws with what to correct.
export async function saveFields(hasPhoto) {
  const body = {
    firstName: $('fn').value.trim(), city: $('city').value.trim(), bio: $('bio').value.trim(),
    gender: $('gender').value, meet: $('meet').value, intentions: checked('intents'), interests: checked('interests'),
  };
  const file = $('ph').files[0];
  if (!body.intentions.length) throw new Error('Choose at least one thing you are here for.');
  if (!body.firstName || !body.city || !body.gender || !body.meet || !body.bio) throw new Error('Fill in every field.');
  if (!body.interests.length || body.interests.length > 5) throw new Error('Choose 1 to 5 interests.');
  if (!file && !hasPhoto) throw new Error('Add a photo.');
  if (file && (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 5e6)) throw new Error('Use a JPG or PNG photo under 5 MB.');
  const jpeg = file && (await shrink(file));
  let { profile } = await api('/profile', 'PUT', body);
  if (jpeg) ({ profile } = await api('/profile/photo', 'PUT', jpeg, 'image/jpeg'));
  return profile;
}
