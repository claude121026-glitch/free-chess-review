// Cloudflare Pages Function for the use counter. It keeps one number per day and part of the site, and nothing about the visitor.
const IDS = ['new', 'active', 'connect', 'review', 'report', 'puzzle', 'solver', 'line', 'share', 'alert'];
const answer = status => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
/** The day in India, where the site is run from. */
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

export async function onRequestPost({ request, env }) {
  if (request.headers.get('Origin') !== new URL(request.url).origin) return answer(403);
  if (!(Number(request.headers.get('Content-Length')) <= 60)) return answer(413);
  const ids = [...new Set((await request.text()).split(' '))];
  if (!ids.every(id => IDS.includes(id))) return answer(400);
  const add = env.DB.prepare('INSERT INTO uses (day, id, n) VALUES (?, ?, 1) ON CONFLICT (day, id) DO UPDATE SET n = n + 1');
  await env.DB.batch(ids.map(id => add.bind(today(), id)));
  return answer(204);
}

/** The totals, only for whoever has the key. */
export async function onRequestGet({ request, env }) {
  if (!env.STATS_KEY || request.headers.get('Authorization') !== `Bearer ${env.STATS_KEY}`) return answer(401);
  const { results } = await env.DB.prepare('SELECT day, id, n FROM uses ORDER BY day DESC').all();
  return Response.json({ today: today(), uses: results }, { headers: { 'Cache-Control': 'no-store' } });
}
