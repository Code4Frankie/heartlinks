// Asks Cloudflare for a short-lived pass to its relay (TURN), which carries a call between two members.
// It hides each person's internet address from the other, and works on mobile networks that block direct calls.
export function createRelay(config) {
  return async (seconds) => {
    if (!config.callRelay) return []; // local work: two browsers on one computer connect directly
    const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(config.turnKeyId)}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.turnKeySecret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: Math.max(seconds, 60) }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`Call relay failed with status ${res.status}`);
    const servers = [(await res.json()).iceServers].flat().filter((s) => s?.credential)
      .map(({ urls, username, credential }) => ({ urls: [urls].flat().filter((u) => /^turns?:/.test(u) && !/:53\b/.test(u)), username, credential })); // browsers refuse port 53
    if (!servers.some((s) => s.urls.length)) throw new Error('Call relay sent no servers');
    return servers;
  };
}
