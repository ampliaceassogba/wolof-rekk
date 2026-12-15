// Relais Wolof Rekk (Cloudflare Worker) : garde les clés API secrètes côté serveur.
// Secrets à définir dans Cloudflare : ELEVEN_KEY, GEMINI_KEY, ACCESS_CODE.
// Option : un espace KV nommé LIMITS pour limiter l'usage par appareil et par jour.
const ORIGINS = ['https://ampliaceassogba.github.io'];
const DAILY = { el: 60, gem: 120 }; // requêtes max par appareil et par jour

function cors(req) {
  const o = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ORIGINS.includes(o) ? o : ORIGINS[0],
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, x-wr-code, x-wr-device',
    'Access-Control-Max-Age': '86400', 'Vary': 'Origin'
  };
}
const json = (req, status, obj) => new Response(JSON.stringify(obj), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });

async function overLimit(env, kind, device) {
  if (!env.LIMITS) return false;
  const k = `${kind}:${new Date().toISOString().slice(0, 10)}:${device}`;
  const n = Number(await env.LIMITS.get(k)) || 0;
  if (n >= DAILY[kind]) return true;
  await env.LIMITS.put(k, String(n + 1), { expirationTtl: 172800 });
  return false;
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors(req) });
    const url = new URL(req.url);
    if (url.pathname === '/ping') return json(req, 200, { ok: true });
    if (!env.ACCESS_CODE || req.headers.get('x-wr-code') !== env.ACCESS_CODE) return json(req, 403, { detail: { message: "Code d'accès invalide." } });
    const device = (req.headers.get('x-wr-device') || 'inconnu').slice(0, 40);
    const p = url.pathname;
    // Liste blanche des appels autorisés (rien d'autre ne passe).
    const allowed = /^\/el\/v1\/(text-to-speech\/[\w-]+|speech-to-text|shared-voices|voices|voices\/add\/[\w-]+\/[\w-]+)$/.test(p) || /^\/gem\/[\w.-]+$/.test(p);
    if (!allowed) return json(req, 404, { detail: { message: 'Chemin non autorisé.' } });
    if (p.startsWith('/el/')) {
      if (await overLimit(env, 'el', device)) return json(req, 429, { detail: { message: 'Limite du jour atteinte pour cet appareil (quota partagé).' } });
      const headers = { 'xi-api-key': env.ELEVEN_KEY };
      const ct = req.headers.get('Content-Type'); if (ct) headers['Content-Type'] = ct;
      const r = await fetch('https://api.elevenlabs.io' + p.slice(3) + url.search, { method: req.method, headers, body: req.method === 'GET' ? undefined : req.body });
      return new Response(r.body, { status: r.status, headers: { ...cors(req), 'Content-Type': r.headers.get('Content-Type') || 'application/octet-stream' } });
    }
    if (await overLimit(env, 'gem', device)) return json(req, 429, { error: { message: 'Limite du jour atteinte pour cet appareil.' } });
    const model = p.slice(5);
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_KEY }, body: req.body
    });
    return new Response(r.body, { status: r.status, headers: { ...cors(req), 'Content-Type': 'application/json' } });
  }
};
