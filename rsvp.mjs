const lifetime = 15 * 60;
const cookie = '__Host-wedding-rsvp';
const maxBytes = 32768;
const unavailable = 'Não foi possível encontrar o convite. Verifique o nome e tente novamente.';
const expired = 'Volte a procurar o seu convite para responder.';
const invalid = 'Verifique os dados e tente novamente.';

function reply(status, body, extra = {}) {
  return Response.json(typeof body === 'string' ? { message: body } : body, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Content-Type-Options': 'nosniff',
      ...extra,
    },
  });
}

function sessionCookie(value, seconds) {
  return { 'Set-Cookie': `${cookie}=${value}; Path=/; Max-Age=${seconds}; Secure; HttpOnly; SameSite=Strict` };
}

const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
const digest = async token => hex(new Uint8Array(
  await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
));

export function normalizeName(value) {
  if (typeof value !== 'string') return '';
  const name = value.normalize('NFD').toLowerCase().replace(/\p{M}/gu, '')
    .replaceAll('’', "'").trim().replace(/\s+/gu, ' ');
  const parts = name.split(' ');
  if (name.length > 100 || parts.length < 2 || /[^\p{L} '-]/u.test(name)) return '';
  return [parts[0], parts.at(-1)].every(p => p.replace(/['-]/g, '').length >= 2) ? name : '';
}

async function readJson(request) {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const bytes = new Uint8Array(maxBytes);
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.length > maxBytes) {
      await reader.cancel();
      return null;
    }
    bytes.set(value, length);
    length += value.length;
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)));
  } catch {
    return null;
  }
}

const only = (obj, keys) => obj && typeof obj === 'object' && !Array.isArray(obj)
  && Object.keys(obj).every(k => keys.includes(k));

function throttle() {
  return reply(429, 'Aguarde um minuto antes de voltar a tentar.', { 'Retry-After': '60' });
}

async function challenge(env, token, hostname) {
  if (!env.TURNSTILE_SECRET) return throttle();
  if (typeof token === 'string' && token.length && token.length <= 2048) {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token }),
      signal: AbortSignal.timeout(5000),
    });
    if (response.ok) {
      const result = await response.json();
      if (result.success === true && result.hostname === hostname && result.action === 'rsvp_lookup') return null;
    }
  }
  return reply(403, { challenge: true, message: 'Conclua a verificação para continuar.' });
}

async function lookup(env, body, ip, hostname) {
  if (!only(body, ['name', 'turnstileToken'])) return reply(400, invalid);
  if (!(await env.RSVP_CHALLENGE.limit({ key: ip })).success) {
    const blocked = await challenge(env, body.turnstileToken, hostname);
    if (blocked) return blocked;
  }
  const name = normalizeName(body.name);
  const miss = () => reply(404, unavailable, sessionCookie('', 0));
  if (!name) return miss();
  // normalized_name is unique. Never search by prefix or return a candidate list.
  const { results } = await env.DB.prepare(`
    SELECT g.invitation_id, g.guest_id, g.display_name
    FROM lookup_names l JOIN invitations i USING(invitation_id) JOIN guests g USING(invitation_id)
    WHERE i.enabled = 1 AND l.normalized_name = ? ORDER BY g.guest_id
  `).bind(name).all();
  if (!results.length || results.some(r => r.invitation_id !== results[0].invitation_id)) return miss();

  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const members = results.map(row => ({ ref: crypto.randomUUID(), id: row.guest_id }));
  await env.DB.batch([
    env.DB.prepare('DELETE FROM rsvp_sessions WHERE expires <= unixepoch()'),
    env.DB.prepare(`INSERT INTO rsvp_sessions(token_hash, invitation_id, members, expires)
      VALUES (?, ?, ?, unixepoch() + ?)`).bind(
      await digest(token), results[0].invitation_id, JSON.stringify(members), lifetime),
  ]);
  return reply(200, {
    members: members.map(({ ref }, i) => ({ ref, name: results[i].display_name.trim().split(/\s+/)[0] })),
  }, sessionCookie(token, lifetime));
}

function validate(answers) {
  if (!Array.isArray(answers) || !answers.length || answers.length > 32) return null;
  const seen = new Set();
  const clean = [];
  for (const answer of answers) {
    if (!only(answer, ['ref', 'attendance', 'dietaryNotes'])) return null;
    const { ref, attendance, dietaryNotes = '' } = answer;
    if (typeof ref !== 'string' || ref.length !== 36 || seen.has(ref)
        || !['yes', 'no'].includes(attendance) || typeof dietaryNotes !== 'string'
        || dietaryNotes.length > 500 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(dietaryNotes)) return null;
    const notes = dietaryNotes.trim().replace(/\r\n?/g, '\n').normalize('NFC');
    if (attendance === 'no' && notes) return null;
    seen.add(ref);
    clean.push({ ref, attendance, notes });
  }
  return JSON.stringify(clean);
}

// Each submitted reference must still belong to this enabled household.
// Claim, inserts and consumption run together in a single D1 batch.
const matchMembers = `
  FROM rsvp_sessions s
  JOIN invitations i ON i.invitation_id=s.invitation_id AND i.enabled=1
  JOIN json_each(s.members) m
  JOIN guests g ON g.guest_id=json_extract(m.value,'$.id') AND g.invitation_id=s.invitation_id
  JOIN json_each(?1) a ON json_extract(a.value,'$.ref')=json_extract(m.value,'$.ref')
`;
const proposed = `SELECT g.guest_id, json_extract(a.value,'$.attendance'), json_extract(a.value,'$.notes')
  ${matchMembers} WHERE s.token_hash=?2 AND s.claim=?3`;

async function submit(request, env, body) {
  const token = request.headers.get('Cookie')?.match(/(?:^|;\s*)__Host-wedding-rsvp=([a-f0-9]{64})(?:;|$)/)?.[1];
  if (!token) return reply(401, expired);
  const answers = only(body, ['answers']) && validate(body.answers);
  if (!answers) return reply(400, invalid);

  const hash = await digest(token);
  const claim = crypto.randomUUID();
  const stmt = sql => env.DB.prepare(sql).bind(answers, hash, claim);
  const [claimed] = await env.DB.batch([
    stmt(`UPDATE rsvp_sessions SET claim=?3
          WHERE token_hash=?2 AND expires>unixepoch() AND claim IS NULL
          AND (SELECT count(*) ${matchMembers} WHERE s.token_hash=?2)=json_array_length(?1)
          RETURNING 1 AS accepted`),
    stmt(`INSERT INTO responses(guest_id, attendance, dietary_notes)
          ${proposed} ON CONFLICT(guest_id) DO NOTHING`),
    stmt(`WITH incoming(id,answer,notes) AS (${proposed})
          INSERT INTO response_conflicts(guest_id,proposed_attendance,proposed_notes)
          SELECT id,answer,notes FROM incoming JOIN responses r ON r.guest_id=id
          WHERE r.attendance<>answer OR r.dietary_notes<>notes
          ON CONFLICT DO NOTHING`),
    env.DB.prepare('DELETE FROM rsvp_sessions WHERE token_hash=? AND claim=?').bind(hash, claim),
  ]);
  if (!claimed.results.length) return reply(401, expired);
  return reply(200, 'Recebemos a sua resposta. Muito obrigado!', sessionCookie('', 0));
}

export async function handleRsvp(request, env, path) {
  const url = new URL(request.url);
  const isLookup = path === '/api/rsvp/lookup';
  if (!isLookup && path !== '/api/rsvp/submit') return reply(404, invalid);
  if (request.method !== 'POST') return reply(405, invalid, { Allow: 'POST' });
  if (request.headers.get('Origin') !== url.origin || url.search ||
      (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname))) return reply(403, invalid);
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return reply(415, invalid);
  }
  try {
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const key = (isLookup ? 'lookup:' : 'submit:') + ip;
    if (!(await env.RSVP_LIMIT.limit({ key })).success) return throttle();
    const body = await readJson(request);
    if (!body) return reply(400, invalid);
    return await (isLookup ? lookup(env, body, ip, url.hostname) : submit(request, env, body));
  } catch {
    // Never log guest names, sessions, dietary notes or SQL errors containing values.
    return reply(503, 'Serviço temporariamente indisponível. Tente novamente mais tarde.');
  }
}
