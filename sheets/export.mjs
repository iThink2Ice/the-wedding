// The regular synchronization key never authorizes a decision.
const headers = { 'Cache-Control':'private, no-store', 'X-Robots-Tag':'noindex' };
const encoder = new TextEncoder();
const json = (body,status=200) => Response.json(body,{status,headers});
const denied = () => new Response(null,{status:404,headers});

function authorized(request, key) {
  const auth = request.headers.get('Authorization') || '';
  return typeof key === 'string' && /^[a-f0-9]{64}$/.test(key) && /^Bearer [a-f0-9]{64}$/.test(auth)
    && crypto.subtle.timingSafeEqual(encoder.encode(auth), encoder.encode('Bearer ' + key));
}

async function snapshot(db) {
  const [replies,reviews,tests,history] = await db.batch([
    db.prepare(`SELECT r.guest_id,r.invitation_id,r.attendance,r.dietary_notes,
      r.updated_at_utc,r.revision,g.display_name FROM sheet_responses r JOIN guests g USING(guest_id)
      WHERE r.invitation_id <> 'TEST-PHONE' ORDER BY r.guest_id`),
    db.prepare(`SELECT p.*,r.revision FROM pending_rsvp_reviews p JOIN responses r USING(guest_id) ORDER BY p.id`),
    db.prepare(`SELECT g.guest_id,g.display_name,r.attendance,r.dietary_notes,r.updated_at_utc
      FROM guests g LEFT JOIN responses r USING(guest_id)
      WHERE g.invitation_id='TEST-PHONE' ORDER BY g.guest_id`),
    db.prepare(`SELECT d.*,g.invitation_id,c.guest_id,g.display_name,c.proposed_attendance,
      c.proposed_notes,c.received_at_utc FROM rsvp_decisions d
      JOIN response_conflicts c ON c.id=d.conflict_id JOIN guests g USING(guest_id)
      ORDER BY d.decided_at_utc DESC,d.conflict_id DESC`)
  ]);
  return json({version:1,replies:replies.results,reviews:reviews.results,tests:tests.results,history:history.results});
}

async function decide(request,db) {
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return denied();
  const data = await request.json().catch(()=>null);
  const {id,guest_id,revision,action} = data || {};
  if (!Number.isSafeInteger(id) || id<1 || !Number.isSafeInteger(revision) || revision<1 ||
      typeof guest_id !== 'string' || !['keep','accept'].includes(action)) return json({ok:false},400);
  // Only D1 supplies the new answer. Never trust editable spreadsheet values.
  const row = await db.prepare(`INSERT INTO rsvp_decisions
      (conflict_id, action, previous_attendance, previous_notes, previous_revision)
    SELECT c.id, ?, r.attendance, r.dietary_notes, r.revision
      FROM response_conflicts c JOIN responses r USING(guest_id)
      WHERE c.id=? AND c.guest_id=? AND r.revision=? AND c.resolved_at_utc IS NULL
    RETURNING conflict_id`).bind(action,id,guest_id,revision).first();
  return row ? json({ok:true,id:row.conflict_id}) : json({ok:false},409);
}

export default {
  async fetch(request,env) {
    const url = new URL(request.url);
    if (url.protocol !== 'https:' || url.search) return denied();
    try {
      if (request.method==='GET' && url.pathname==='/snapshot' && authorized(request,env.SYNC_KEY))
        return await snapshot(env.DB);
      if (request.method==='POST' && env.DECISION_KEY !== env.SYNC_KEY && authorized(request,env.DECISION_KEY)) {
        if (url.pathname==='/verify') return json({ok:true});
        if (url.pathname==='/resolve') return await decide(request,env.DB);
      }
      return denied();
    } catch {
      return new Response(null,{status:503,headers});
    }
  }
};
