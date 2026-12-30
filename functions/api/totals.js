// Cloudflare Pages Function that adds what a report found to the totals of everyone at that level. It keeps nothing about the visitor.
const CAUSE = '(hung|mate|tactic|missed|opening|endgame|other)', PHASE = '(opening|middlegame|endgame)';
const ID = new RegExp(`^(people|games|won|drew|lost|flagged|(me|them):${CAUSE}|(phase|mine|theirs):${PHASE}|(calm|low):(moves|slips)|(played|points):[wb]:[\\p{L}\\d][\\p{L}\\d .,'’()&/+-]{1,49})$`, 'u');
const SITES = ['chesscom', 'lichess'];
const MOST = 5000;      // of one thing in one report of at most 10 games
const MOST_IDS = 20000; // so nobody can fill the table with made-up openings
const answer = status => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });

/** {site, level, v, add: {id: n}}. `v` is the version of the counting: a report that judges moves differently starts its own totals, kept as "chesscom/4". */
export async function onRequestPost({ request, env }) {
  if (request.headers.get('Origin') !== new URL(request.url).origin) return answer(403);
  if (!(Number(request.headers.get('Content-Length')) <= 3000)) return answer(413);
  let m;
  try { m = await request.json(); } catch { return answer(400); }
  const adds = Object.entries(m?.add ?? {});
  if (m?.v !== undefined && !(Number.isInteger(m.v) && m.v > 0 && m.v < 100)) return answer(400);
  if (!SITES.includes(m?.site) || !Number.isInteger(m.level) || m.level < 0 || m.level > 3000 || m.level % 200) return answer(400);
  if (!adds.length || adds.length > 60 || !(m.add.games >= 1 && m.add.games <= 10)) return answer(400);
  if (!adds.every(([id, n]) => ID.test(id) && Number.isInteger(n) && n > 0 && n <= MOST)) return answer(400);
  const { results: [{ ids }] } = await env.DB.prepare('SELECT COUNT(*) AS ids FROM totals').all();
  if (ids >= MOST_IDS) return answer(429);
  await env.DB.prepare(`INSERT INTO totals (site, level, id, n) SELECT ?, ?, key, value FROM json_each(?) WHERE true
    ON CONFLICT (site, level, id) DO UPDATE SET n = n + excluded.n`).bind(m.v ? `${m.site}/${m.v}` : m.site, m.level, JSON.stringify(m.add)).run();
  return answer(204);
}

/** The totals, only for whoever has the key. */
export async function onRequestGet({ request, env }) {
  if (!env.STATS_KEY || request.headers.get('Authorization') !== `Bearer ${env.STATS_KEY}`) return answer(401);
  const { results } = await env.DB.prepare('SELECT site, level, id, n FROM totals').all();
  return Response.json(results, { headers: { 'Cache-Control': 'no-store' } });
}
