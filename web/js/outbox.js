// Messages written without a connection wait here, on this device, until they can be sent.
import { api } from './core.js';

const KEY = 'hl-outbox';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? []; } catch { return []; } };
const write = (list) => { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* storage is off */ } };

export const keep = (from, to, text) => write([...read(), { key: crypto.randomUUID(), from, to, text }]);
export const waitingFor = (from, to) => read().filter((m) => m.from === from && m.to === to).map(({ text }) => ({ text, mine: true, waiting: true }));
export const clearOutbox = () => { try { localStorage.removeItem(KEY); } catch { /* storage is off */ } };

let sending = null;
async function sendAll(from) {
  for (const message of read().filter((m) => m.from === from)) {
    try {
      await api(`/messages/${message.to}`, 'POST', { text: message.text });
    } catch (err) {
      if (err.code !== 'NOT_FOUND') throw err; // still offline or too fast: try again later
    }
    write(read().filter((m) => m.key !== message.key));
  }
}
// One run at a time, so nothing is sent twice.
export function sendWaiting(from) {
  sending ??= sendAll(from).finally(() => { sending = null; });
  return sending;
}
