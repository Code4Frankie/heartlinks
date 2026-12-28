// The video call itself: one direct browser-to-browser connection (WebRTC). The API only introduces the two browsers.
import { API, api, session as signIn } from './core.js';

const FAST = 1000; // while connecting
const SLOW = 4000; // once connected, only to notice a block or the end of the date
const GIVE_UP = 25_000; // then try again from the start
const FULL_RATE = 700_000;
const LITE_RATE = 150_000; // bits a second

const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });

// `on` is told about: state (waiting, connecting, connected, reconnecting), stream, partner ({ camera, mic }), message, time (ms left), end (reason).
export async function joinCall(dateId, media, on) {
  const path = `/calls/${encodeURIComponent(dateId)}`;
  const { session, iceServers, relayOnly, starts, left } = await api(`${path}/join`, 'POST');
  let pc = null;
  let channel = null;
  let offer = null; // { id, for }: the attempt this browser started
  let answered = ''; // the attempt it last replied to
  let signal = null; // still to be sent
  let since = 0; // when the current attempt began
  let lost = 0; // when the connection dropped
  let everConnected = false;
  let partnerLite = false;
  let ended = false;
  let wake = () => {};

  const mine = () => ({ camera: Boolean(media.video), mic: media.micOn, lite: media.lite });
  const tell = (data) => { if (channel?.readyState === 'open') channel.send(JSON.stringify(data)); };

  // Either person can ask for less data, and then both send less.
  async function tune() {
    const lite = media.lite || partnerLite;
    for (const sender of pc?.getSenders() ?? []) {
      if (sender.track?.kind !== 'video') continue;
      const settings = sender.getParameters();
      if (!settings.encodings?.length) continue;
      Object.assign(settings.encodings[0], { maxBitrate: lite ? LITE_RATE : FULL_RATE, maxFramerate: lite ? 15 : 24, scaleResolutionDownBy: lite ? 2 : 1 });
      await sender.setParameters(settings).catch(() => {});
    }
  }

  function drop() {
    if (!pc) return;
    pc.onconnectionstatechange = null;
    pc.ontrack = null;
    if (channel) channel.onmessage = null;
    pc.close();
    pc = null;
    channel = null;
    lost = 0;
    partnerLite = false;
  }

  function create() {
    drop();
    since = Date.now();
    signal = null;
    const peer = new RTCPeerConnection({ iceServers, iceTransportPolicy: relayOnly ? 'relay' : 'all' });
    pc = peer;
    const stream = new MediaStream();
    peer.ontrack = ({ track }) => { stream.addTrack(track); on.stream(stream); };
    peer.onconnectionstatechange = () => {
      const now = peer.connectionState;
      if (now === 'connected') {
        lost = 0;
        everConnected = true;
        on.state('connected');
        tune();
      } else if (now === 'disconnected' || now === 'failed') {
        lost ||= now === 'failed' ? 1 : Date.now();
        on.state('reconnecting');
        wake();
      }
    };
    channel = peer.createDataChannel('call', { negotiated: true, id: 0 });
    channel.onopen = () => tell({ is: mine() });
    channel.onmessage = ({ data }) => {
      let note;
      try { note = JSON.parse(data); } catch { return; }
      if (note?.is) {
        partnerLite = note.is.lite === true;
        tune();
        on.partner({ camera: note.is.camera === true, mic: note.is.mic === true });
      }
      if (note?.chat) on.message();
      if (note?.bye) { drop(); on.state('left'); }
    };
    on.state(everConnected ? 'reconnecting' : 'connecting');
    return peer;
  }

  // Sent as one complete note, so there is nothing to trickle through the server.
  async function describe(peer, description) {
    await peer.setLocalDescription(description);
    for (let waited = 0; waited < 10_000 && peer.iceGatheringState !== 'complete'; waited += 100) {
      if (waited >= 2500 && /a=candidate/.test(peer.localDescription.sdp)) break;
      await pause(100);
    }
    return peer.localDescription;
  }

  async function makeOffer(to) {
    const peer = create();
    offer = { id: crypto.randomUUID(), for: to };
    peer.addTransceiver(media.audio ?? 'audio', { direction: 'sendrecv' });
    const video = peer.addTransceiver('video', { direction: 'sendrecv' });
    await video.sender.replaceTrack(media.video);
    const { type, sdp } = await describe(peer, await peer.createOffer());
    if (peer === pc) signal = { ...offer, type, sdp };
  }

  async function makeAnswer(theirs) {
    answered = theirs.id;
    const peer = create();
    await peer.setRemoteDescription({ type: 'offer', sdp: theirs.sdp });
    for (const part of peer.getTransceivers()) {
      part.direction = 'sendrecv';
      await part.sender.replaceTrack(part.receiver.track.kind === 'video' ? media.video : media.audio);
    }
    const { type, sdp } = await describe(peer, await peer.createAnswer());
    if (peer === pc) signal = { id: theirs.id, for: theirs.id, type, sdp };
  }

  async function follow(partner) {
    const connected = pc?.connectionState === 'connected';
    if (connected) return;
    if (!partner) {
      drop();
      offer = null;
      on.state('waiting');
      return;
    }
    const theirs = partner.signal;
    if (!starts) {
      if (theirs?.type === 'offer' && theirs.for === session && theirs.id !== answered) await makeAnswer(theirs);
      return;
    }
    const stuck = pc && (Date.now() - since > GIVE_UP || (lost && Date.now() - lost > 6000));
    if (offer?.for !== partner.session || stuck) return makeOffer(partner.session);
    if (theirs?.type === 'answer' && theirs.for === offer.id && pc?.signalingState === 'have-local-offer') {
      await pc.setRemoteDescription({ type: 'answer', sdp: theirs.sdp });
    }
  }

  function finish(reason) {
    if (ended) return;
    ended = true;
    tell({ bye: true });
    // Sent on its own so that it still goes out while the page is closing.
    fetch(`${API}${path}/leave`, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${signIn.token}` }, body: JSON.stringify({ session }) }).catch(() => {});
    const old = pc;
    pc = null;
    if (old) {
      old.onconnectionstatechange = null;
      setTimeout(() => old.close(), 200); // time for the goodbye to go
    }
    wake();
    on.end(reason);
  }

  const REASONS = { NOT_FOUND: 'gone', CALL_OVER: 'over', CALL_MOVED: 'moved' };
  async function loop() {
    while (!ended) {
      const sending = signal;
      let reached = true;
      try {
        const news = await api(`${path}/sync`, 'POST', { session, ...(sending && { signal: sending }) });
        if (ended) return;
        if (sending === signal) signal = null;
        on.time(news.left);
        await follow(news.partner);
      } catch (err) {
        if (ended) return;
        if (REASONS[err.code]) return finish(REASONS[err.code]);
        reached = false;
        console.warn('Call:', err.message); // no connection for a moment: the next turn tries again
      }
      if (signal && reached) continue;
      await Promise.race([pause(pc?.connectionState === 'connected' ? SLOW : FAST), new Promise((done) => { wake = done; })]);
    }
  }
  on.time(left);
  on.state('waiting');
  loop();

  return {
    // Call after a change to `media`: the camera, the microphone or the amount of data.
    async refresh() {
      for (const part of pc?.getTransceivers() ?? []) {
        if (part.receiver.track.kind === 'video') await part.sender.replaceTrack(media.video);
      }
      await tune();
      tell({ is: mine() });
    },
    chatted: () => tell({ chat: true }),
    end: finish,
    get peer() { return pc; },
  };
}
