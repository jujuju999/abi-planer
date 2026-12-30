// Abi-Planer: Hier liest das Widget auf dem iPhone Titel und Zeiten der nächsten Tage.
// Adresse: …/functions/v1/widget-plan/<geheime Kennung aus public.planner_widget>. Ohne die richtige Kennung gibt es nichts.
// Läuft bei Supabase (Edge Function ohne JWT-Prüfung, die Kennung ist der Schutz) und gehört nicht zu den App-Dateien.

const ID = /^[A-Za-z0-9_-]{43}$/;
const { default: apikey } = JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') ?? '{}');

const answer = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});

/** @returns {Promise<{ saved: number | null, entries: object[] } | null>} null: Die Kennung gibt es nicht. */
async function readPlan(id) {
  const response = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/planner_widget_get`, {
    method: 'POST',
    headers: { apikey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_id: id }),
  });
  if (!response.ok) throw new Error(`Datenbank: ${response.status} ${await response.text()}`);
  return response.json();
}

Deno.serve(async (request) => {
  const id = new URL(request.url).pathname.split('/').at(-1);
  if (request.method !== 'GET' || !ID.test(id)) return answer(404, { error: 'not_found' });
  try {
    const plan = await readPlan(id);
    return plan ? answer(200, plan) : answer(404, { error: 'not_found' });
  } catch (error) {
    console.error(error);
    return answer(503, { error: 'unavailable' });
  }
});
