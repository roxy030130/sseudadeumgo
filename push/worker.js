// 쓰다듬고 알림 서버 (Cloudflare Worker)
// KV 이름표: STORE.  예약 실행: 매시 정각 (0 * * * *)
// 비밀 값을 따로 넣지 않는다. 알림용 열쇠는 처음 실행될 때 스스로 만들어 KV 에 둔다.
const PROJECT = 'sseudadeumgo';
const APP = 'https://roxy030130.github.io/sseudadeumgo/';
const ORIGINS = ['https://roxy030130.github.io', 'http://localhost:5178'];
const PUSH_HOSTS = /(^|\.)(googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;

const enc = new TextEncoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const join = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

// ---------- 웹 푸시 ----------
async function vapid(env) {
  const saved = await env.STORE.get('vapid', 'json');
  if (saved) return saved;
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  const keys = { pub: b64(await crypto.subtle.exportKey('raw', pair.publicKey)), jwk: await crypto.subtle.exportKey('jwk', pair.privateKey) };
  await env.STORE.put('vapid', JSON.stringify(keys));
  return keys;
}
async function hkdf(salt, secret, info, bytes) {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}
// RFC 8291. 받는 기기만 풀 수 있게 잠근다. fixed 는 시험용.
export async function encrypt(text, sub, fixed) {
  const theirs = unb64(sub.keys.p256dh);
  const pair = fixed?.pair || await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const salt = fixed?.salt || crypto.getRandomValues(new Uint8Array(16));
  const ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const peer = await crypto.subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: peer }, pair.privateKey, 256));
  const ikm = await hkdf(unb64(sub.keys.auth), shared, join(enc.encode('WebPush: info\0'), theirs, ours), 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, join(enc.encode(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, body);
}
async function sendOne(env, sub, message) {
  const keys = await vapid(env);
  const head = b64(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64(enc.encode(JSON.stringify({ aud: new URL(sub.endpoint).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: APP })));
  const key = await crypto.subtle.importKey('jwk', keys.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sign = b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${claims}`)));
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `vapid t=${head}.${claims}.${sign}, k=${keys.pub}`,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: 'high',
    },
    body: await encrypt(JSON.stringify(message), sub),
  });
  return res.status;
}
// 한 사람의 모든 기기로 보낸다. 더 이상 없는 기기는 지운다.
async function sendTo(env, uid, message) {
  const user = await env.STORE.get(`user:${uid}`, 'json');
  if (!user?.subs?.length) return [];
  const result = await Promise.all(user.subs.map((s) => sendOne(env, s, message).catch(() => 0)));
  const alive = user.subs.filter((_, i) => ![404, 410].includes(result[i]));
  if (alive.length < user.subs.length) await env.STORE.put(`user:${uid}`, JSON.stringify({ ...user, subs: alive }));
  return result;
}

// ---------- 누구인지 확인 ----------
const plain = (v) => (v.mapValue ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, plain(x)]))
  : v.integerValue !== undefined ? Number(v.integerValue) : v.stringValue ?? v.doubleValue ?? v.booleanValue ?? null);
// 로그인 증표로 Firestore 를 읽어 본다. 보안 규칙을 통과한 사람만 읽히므로 명단을 따로 두지 않아도 된다.
async function identify(request) {
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
  if (token.split('.').length !== 3) return null;
  const mask = ['names', 'since', 'trip', 'study', 'alarm'].map((f) => `mask.fieldPaths=${f}`).join('&');
  const res = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/meta/us?${mask}`, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status !== 200 && res.status !== 404) return null;
  const claims = JSON.parse(new TextDecoder().decode(unb64(token.split('.')[1])));
  const doc = res.status === 200 ? await res.json() : {};
  return { uid: claims.user_id || claims.sub, us: plain({ mapValue: { fields: doc.fields || {} } }) };
}

// ---------- 앱이 부르는 곳 ----------
const goodSub = (s) => {
  try {
    const u = new URL(s.endpoint);
    return u.protocol === 'https:' && PUSH_HOSTS.test(u.hostname) && unb64(s.keys.p256dh).length === 65 && unb64(s.keys.auth).length === 16;
  } catch { return false; }
};
const putIfChanged = async (env, key, old, value) => {
  const text = JSON.stringify(value);
  if (text !== JSON.stringify(old)) await env.STORE.put(key, text);
};
async function sync(env, { uid, us }, body) {
  const old = await env.STORE.get(`user:${uid}`, 'json');
  const study = us.study?.[uid] || {};
  let subs = old?.subs || [];
  if (body.remove) subs = subs.filter((s) => s.endpoint !== body.remove);
  if (body.sub) {
    if (!goodSub(body.sub)) return 400;
    const { endpoint, keys } = body.sub;
    subs = [...subs.filter((s) => s.endpoint !== endpoint), { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } }].slice(-5);
  }
  let zone = old?.zone || 'Asia/Seoul';
  try { if (body.zone) { new Intl.DateTimeFormat('en', { timeZone: body.zone }); zone = body.zone; } } catch { /* 모르는 시간대는 무시 */ }
  await putIfChanged(env, `user:${uid}`, old, { subs, zone, alarm: us.alarm?.[uid] || {}, study: { date: study.date || '', streak: study.streak || 0 }, sent: old?.sent || {} });
  await putIfChanged(env, 'us', await env.STORE.get('us', 'json'), { since: us.since || '', trip: us.trip || '' });
  return 200;
}
const otherUsers = async (env, uid) => (await env.STORE.list({ prefix: 'user:' })).keys.map((k) => k.name.slice(5)).filter((x) => x !== uid);
async function notify(env, { uid, us }, body) {
  const name = us.names?.[uid] || '상대';
  const id = /^[\w-]{1,64}$/.test(body.id) ? body.id : '';
  const kinds = {
    post: ['posts', `${name}님이 새 기록을 올렸어요`],
    comment: ['reacts', `${name}님이 댓글을 남겼어요`],
    pat: ['reacts', `${name}님이 내 기록을 쓰담했어요`],
  };
  if (!Object.hasOwn(kinds, body.kind)) return 400;
  const [pref, text] = kinds[body.kind];
  for (const to of await otherUsers(env, uid)) {
    if (us.alarm?.[to]?.[pref] === false) continue;
    await sendTo(env, to, { title: '쓰다듬고', body: text, url: `#/post/${id}`, tag: `${body.kind}-${id}` });
  }
  return 200;
}

// ---------- 매시간 확인 ----------
const dayNo = (iso) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 864e5);
function localTime(now, zone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' }).formatToParts(now).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}
export function dueMessages(user, us, now) {
  const { date, hour } = localTime(now, user.zone);
  const t = dayNo(date);
  const out = [];
  const { alarm = {}, study = {}, sent = {} } = user;
  if (alarm.study !== false && hour === (alarm.hour ?? 21) && study.date !== date && sent.study !== date) {
    const alive = study.date && t - dayNo(study.date) === 1 && study.streak > 0;
    out.push({ mark: 'study', date, message: { title: alive ? `${study.streak}일 불꽃을 지켜 주세요` : '오늘의 일본어', body: alive ? '오늘이 지나면 불꽃이 꺼져요. 스테이지 하나면 돼요.' : '스테이지 하나만 해도 프로필에 불이 붙어요.', url: '#/japanese', tag: 'study' } });
  }
  if (alarm.days !== false && hour === 9 && sent.days !== date) {
    const lines = [];
    if (us.since) {
      const n = t - dayNo(us.since) + 1;
      const years = Number(date.slice(0, 4)) - Number(us.since.slice(0, 4));
      if (years > 0 && date.slice(5) === us.since.slice(5)) lines.push(`오늘은 만난 지 ${years}주년이에요`);
      else if (n > 0 && n % 100 === 0) lines.push(`오늘은 함께한 지 ${n}일째예요`);
    }
    if (us.trip) {
      const left = dayNo(us.trip) - t;
      if (left === 0) lines.push('오늘 일본으로 떠나요. 즐거운 여행 되세요');
      else if ([100, 30, 7, 3, 1].includes(left)) lines.push(`일본 여행까지 ${left}일 남았어요`);
    }
    if (lines.length) out.push({ mark: 'days', date, message: { title: '쓰다듬고', body: lines.join('\n'), url: '#/', tag: 'days' } });
  }
  return out;
}
async function hourly(env, now) {
  const us = await env.STORE.get('us', 'json') || {};
  for (const uid of await otherUsers(env, '')) {
    const user = await env.STORE.get(`user:${uid}`, 'json');
    if (!user?.subs?.length) continue;
    const due = dueMessages(user, us, now);
    if (!due.length) continue;
    // 먼저 표시해 두어 같은 알림이 두 번 가지 않게 한다.
    await env.STORE.put(`user:${uid}`, JSON.stringify({ ...user, sent: { ...user.sent, ...Object.fromEntries(due.map((d) => [d.mark, d.date])) } }));
    const gone = new Set();
    for (const d of due) {
      const r = await Promise.all(user.subs.map((s) => sendOne(env, s, d.message).catch(() => 0)));
      r.forEach((code, i) => { if ([404, 410].includes(code)) gone.add(user.subs[i].endpoint); });
    }
    if (gone.size) {
      const fresh = await env.STORE.get(`user:${uid}`, 'json');
      await env.STORE.put(`user:${uid}`, JSON.stringify({ ...fresh, subs: fresh.subs.filter((s) => !gone.has(s.endpoint)) }));
    }
  }
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    const headers = {
      'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0],
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Allow-Methods': 'GET, POST',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };
    const reply = (status, data = {}) => Response.json(data, { status, headers });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    const { pathname } = new URL(request.url);
    try {
      if (request.method === 'GET' && pathname === '/key') return reply(200, { key: (await vapid(env)).pub });
      if (request.method !== 'POST' || !['/sync', '/notify', '/test'].includes(pathname)) return reply(404);
      const who = await identify(request);
      if (!who) return reply(403);
      const body = await request.json().catch(() => ({}));
      if (pathname === '/sync') return reply(await sync(env, who, body));
      if (pathname === '/notify') return reply(await notify(env, who, body));
      const sent = await sendTo(env, who.uid, { title: '쓰다듬고', body: '알림이 잘 도착했어요', url: '#/us', tag: 'test' });
      return reply(200, { sent });
    } catch (e) {
      console.error(e);
      return reply(500);
    }
  },
  async scheduled(event, env) { await hourly(env, new Date(event.scheduledTime)); },
};
