// Web push, with nothing but the browser's own crypto: the message is encrypted for one browser (RFC 8291) and signed with the site's key (RFC 8292).
const text = s => new TextEncoder().encode(s);
export const fromB64 = s => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
export const toB64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const join = (...parts) => {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => (all.set(p, at), at + p.length), 0);
  return all;
};
async function derive(secret, salt, info, bytes) {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}

/** The encrypted body. `pair` and `salt` are new each time; the test passes known ones. */
export async function encrypt(message, { p256dh, auth }, pair, salt = crypto.getRandomValues(new Uint8Array(16))) {
  pair ??= await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const theirs = fromB64(p256dh), ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const theirKey = await crypto.subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: theirKey }, pair.privateKey, 256));
  const secret = await derive(shared, fromB64(auth), join(text('WebPush: info\0'), theirs, ours), 32);
  const key = await crypto.subtle.importKey('raw', await derive(secret, salt, text('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await derive(secret, salt, text('Content-Encoding: nonce\0'), 12);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(text(message), [2])));
  return join(salt, [0, 0, 16, 0], [ours.length], ours, body); // salt, record size 4096, our key, message
}

/** The Authorization header that says who sends it. `jwk` is the site's private key. */
export async function sign(endpoint, jwk, site) {
  const { x, y } = jwk, key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x, y, d: jwk.d }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: site };
  const head = [{ typ: 'JWT', alg: 'ES256' }, claims].map(o => toB64(text(JSON.stringify(o)))).join('.');
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text(head));
  return `vapid t=${head}.${toB64(signature)}, k=${toB64(join([4], fromB64(x), fromB64(y)))}`;
}

/** Sends one alert and gives the status: 201 is sent, 404 and 410 mean the browser no longer wants alerts. */
export async function push(to, message, jwk, site) {
  const res = await fetch(to.endpoint, {
    method: 'POST',
    headers: { Authorization: await sign(to.endpoint, jwk, site), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '14400', Urgency: 'normal' },
    body: await encrypt(JSON.stringify(message), to),
    redirect: 'manual',
  });
  return res.status;
}
