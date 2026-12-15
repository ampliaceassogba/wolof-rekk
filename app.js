{
// ---------- Données ----------
const API = 'https://api.elevenlabs.io/v1';
// Relais : si le lien contient ?acces=CODE, l'appli passe par le serveur relais et n'a besoin d'aucune clé.
const RELAY = 'https://wolof-rekk-relais.ampliaceassogba763.workers.dev';
const DEFAULT_VOICE = { id: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah (voix par défaut)' };
const INTERVALS = [0, 10 * 60e3, 864e5, 3 * 864e5, 7 * 864e5, 16 * 864e5, 35 * 864e5]; // par « boîte »
const LANGS = {
  wo: { code: 'wo', name: 'wolof', Name: 'Wolof', lessons: LESSONS, tts: 'wo', stt: 'wol', persona: 'Awa', place: 'Dakar', locals: 'Sénégalais', top: 'Comme à Dakar', hello: 'Na nga def ?', greet: 'Salaam aleekum', pfx: '' },
  ff: { code: 'ff', name: 'pulaar', Name: 'Pulaar', lessons: typeof LESSONS_FF !== 'undefined' ? LESSONS_FF : [], tts: 'ff', stt: 'ful', persona: 'Kumba', place: 'Dahra Djolof', locals: 'Haalpulaar', top: 'Comme au Djolof', hello: 'No mbaɗ-ɗaa ?', greet: 'Asalaa maalekum', pfx: 'ff-', beta: true }
};
const L = LANGS[(() => { try { return JSON.parse(localStorage.getItem('wr-settings') || '{}').lang; } catch { return null; } })()] || LANGS.wo;
const LESSONS_L = L.lessons;
const LEVELS = ['Débutant', 'Premiers pas', 'Élémentaire', 'Pré-intermédiaire', 'Intermédiaire', 'Avancé', L.top];

const ALL = [];
LESSONS_L.forEach(l => l.phrases.forEach((p, i) => { p.id = l.id + '-' + i; p.lesson = l; ALL.push(p); }));
const byId = Object.fromEntries(ALL.map(p => [p.id, p]));

const store = {
  get(k, d) { try { const v = localStorage.getItem('wr-' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('wr-' + k, JSON.stringify(v)); } catch {} }
};
let settings = store.get('settings', { key: '', slow: false });
{ const c = new URLSearchParams(location.search).get('acces'); if (c) { settings.acces = c; store.set('settings', settings); history.replaceState(null, '', location.pathname + location.hash); } }
if (!settings.device) { settings.device = Math.random().toString(36).slice(2, 12); store.set('settings', settings); }
const relay = () => !!settings.acces && !settings.key; // ses propres clés restent prioritaires
const hasEL = () => !!settings.key || !!settings.acces;
const hasG = () => !!settings.gkey || !!settings.acces;
// Appel ElevenLabs (direct avec la clé, ou via le relais).
function elFetch(path, opt = {}) {
  if (relay()) return fetch(RELAY + '/el/v1' + path, { ...opt, headers: { 'x-wr-code': settings.acces, 'x-wr-device': settings.device, ...(opt.headers || {}) } });
  return fetch(API + path, { ...opt, headers: { 'xi-api-key': settings.key, ...(opt.headers || {}) } });
}
const K = k => L.pfx + k; // chaque langue garde sa propre progression
let prog = store.get(K('prog'), {});        // id -> {box, due, n, last}
let hist = store.get(K('hist'), []);        // derniers scores (0..1)
let days = store.get(K('days'), {});        // 'AAAA-MM-JJ' -> nb d'exercices
// Voix séparée pour chaque langue (clé wr-voice-wo / wr-voice-ff), jamais mélangée dans les réglages communs.
const VKEY = 'voice-' + L.code;
let voice = (v => v && v.id !== DEFAULT_VOICE.id ? v : null)(store.get(VKEY, null)) || (L.code === 'wo' && settings.voiceWo) || (typeof CONFIG !== 'undefined' && CONFIG.voices[L.code]) || { id: DEFAULT_VOICE.id, name: DEFAULT_VOICE.name };
delete settings.voice; delete settings.voiceName; delete settings.voiceWo;
const save = () => { store.set('settings', settings); store.set(K('prog'), prog); store.set(K('hist'), hist); store.set(K('days'), days); };

const $ = s => document.querySelector(s);
const app = $('#app');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 3500); }
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

// ---------- Niveau adaptatif ----------
function mastery() { return ALL.reduce((s, p) => s + Math.min(prog[p.id]?.box || 0, 6), 0) / (ALL.length * 6); }
function level() { const m = mastery(); const i = Math.min(LEVELS.length - 1, Math.floor(m * LEVELS.length)); return { i, name: LEVELS[i], pct: Math.round(m * 100) }; }
function recentAcc() { const h = hist.slice(-20); return h.length ? h.reduce((a, b) => a + b, 0) / h.length : 0.75; }
function streak() { let n = 0; const d = new Date(); for (;;) { const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); if (days[k]) { n++; d.setDate(d.getDate() - 1); } else if (n === 0 && k === today()) { d.setDate(d.getDate() - 1); } else break; } return n; }
function lessonPct(l) { return Math.round(l.phrases.reduce((s, p) => s + Math.min(prog[p.id]?.box || 0, 4), 0) / (l.phrases.length * 4) * 100); }

// Construit une séance : d'abord les révisions dues, puis du nouveau selon la réussite récente.
function buildSession() {
  const now = Date.now(), acc = recentAcc();
  const due = ALL.filter(p => prog[p.id] && prog[p.id].due <= now).sort((a, b) => prog[a.id].due - prog[b.id].due);
  const nNew = acc >= 0.85 ? 5 : acc >= 0.7 ? 3 : acc >= 0.5 ? 2 : 1;
  // Les nouvelles phrases suivent l'ordre des leçons ; une leçon s'ouvre quand la précédente est vue.
  const fresh = ALL.filter(p => !prog[p.id]).slice(0, nNew);
  let list = [...due.slice(0, 12 - fresh.length), ...fresh];
  if (list.length < 6) { // Rien à réviser : on reprend les phrases les plus faibles
    const weak = ALL.filter(p => prog[p.id] && !list.includes(p)).sort((a, b) => prog[a.id].box - prog[b.id].box || prog[a.id].due - prog[b.id].due);
    list = list.concat(weak.slice(0, 8 - list.length));
  }
  return list;
}
function modeFor(p) {
  const b = prog[p.id]?.box || 0;
  if (b <= 1) return { k: 'repeat', label: 'Écoute et répète' };
  if (b <= 3) return { k: 'memory', label: 'Répète de mémoire' };
  return { k: 'translate', label: 'Traduis à voix haute' };
}
function grade(p, score) {
  const r = prog[p.id] || { box: 0, due: 0, n: 0 };
  if (score >= 0.8) r.box = Math.min(r.box + 1, 6);
  else if (score < 0.5) r.box = Math.max(0, r.box - 2);
  r.due = Date.now() + (score >= 0.5 ? INTERVALS[r.box] : 60e3);
  r.n++; r.last = score;
  prog[p.id] = r; hist.push(score); hist = hist.slice(-50);
  days[today()] = (days[today()] || 0) + 1;
  save();
}

// ---------- Audio : IndexedDB + ElevenLabs ----------
let dbp;
function db() { return dbp ||= new Promise((ok, ko) => { const r = indexedDB.open('wolof-rekk', 1); r.onupgradeneeded = () => r.result.createObjectStore('audio'); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); }); }
async function idb(mode, fn) { const d = await db(); return new Promise((ok, ko) => { const t = d.transaction('audio', mode); const r = fn(t.objectStore('audio')); t.oncomplete = () => ok(r.result); t.onerror = () => ko(t.error); }); }
const audioGet = k => idb('readonly', s => s.get(k)).catch(() => null);
const audioPut = (k, v) => idb('readwrite', s => s.put(v, k)).catch(() => null);

function apiErr(r, body) {
  if (r.status === 403 && /accès/.test(body)) return "Code d'accès invalide : redemande le lien à la personne qui te l'a envoyé.";
  const perm = (body.match(/permission (\w+)/) || [])[1];
  if (perm) return `Ta clé ElevenLabs n'a pas l'autorisation « ${perm} ». Sur elevenlabs.io › Developers › API Keys, modifie ta clé et mets « Voices » et « User » sur « Read » (ou « Access »), puis réessaie.`;
  if (r.status === 402) return "Cette voix vient de la bibliothèque ElevenLabs, réservée aux abonnements payants. L'appli reprend la voix par défaut.";
  if (r.status === 401) return 'Clé API refusée. Vérifie-la dans Réglages.';
  if (r.status === 429 || /quota/i.test(body)) return 'Quota gratuit ElevenLabs épuisé pour ce mois. Passe en mode « je compare moi-même ».';
  return 'Erreur ElevenLabs (' + r.status + ') : ' + body.slice(0, 160);
}
async function tts(text, keep = true) {
  const key = voice.id + '|' + text;
  const cached = keep ? await audioGet(key) : null;
  if (cached) return cached;
  if (!hasEL()) throw new Error('Ajoute ta clé ElevenLabs dans Réglages pour entendre la voix ' + L.name + '.');
  if (!navigator.onLine) throw new Error('Pas de connexion : ce son n\'a pas encore été téléchargé.');
  const r = await elFetch(`/text-to-speech/${voice.id}?output_format=mp3_44100_128`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, model_id: 'eleven_v4', language_code: L.tts, voice_settings: { stability: 0.45, similarity_boost: 0.8 } })
  });
  if (r.status === 402) {
    const def = (typeof CONFIG !== 'undefined' && CONFIG.voices[L.code]) || DEFAULT_VOICE;
    if (voice.id !== def.id) { toast(apiErr(r, '')); voice = { id: def.id, name: def.name }; store.set(VKEY, voice); return tts(text, keep); }
  }
  if (!r.ok) throw new Error(apiErr(r, await r.text()));
  const blob = await r.blob();
  if (keep) await audioPut(key, blob);
  return blob;
}
let player = new Audio();
function playBlob(blob, rate = 1) {
  return new Promise(ok => { player.pause(); player = new Audio(URL.createObjectURL(blob)); player.playbackRate = rate; player.onended = ok; player.onerror = ok; player.play().catch(ok); });
}
async function speak(text, btn) {
  if (btn) btn.disabled = true;
  try { await playBlob(await tts(text), settings.slow || recentAcc() < 0.55 ? 0.85 : 1); }
  catch (e) { toast(e.message); }
  finally { if (btn) btn.disabled = false; }
}
// Voix française du téléphone/ordi (gratuite, hors ligne) pour les consignes et traductions.
function sayFr(text) {
  return new Promise(ok => {
    if (!('speechSynthesis' in window)) return ok();
    const u = new SpeechSynthesisUtterance(text); u.lang = 'fr-FR'; u.rate = 1;
    const v = speechSynthesis.getVoices().find(v => v.lang.startsWith('fr')); if (v) u.voice = v;
    const t = setTimeout(ok, 1500 + text.length * 120); u.onend = u.onerror = () => { clearTimeout(t); ok(); };
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  });
}
const wait = ms => new Promise(r => setTimeout(r, ms));
let flowId = 0; // change à chaque écran : arrête les lectures automatiques en cours
const auto = () => settings.auto !== false;
// Mots seuls à prononcer dans la décomposition (on saute les suffixes comme « -y »).
const wordsOf = p => p.mots.map(([w]) => w.replace(/\(.*?\)/g, '').trim()).filter(w => w && !/^-|-$/.test(w)).map(w => w.replace(/-/g, '')).filter(w => norm(w) !== norm(p.wo));

async function stt(blob) {
  const f = new FormData();
  f.append('model_id', 'scribe_v2');
  f.append('language_code', L.stt);
  f.append('tag_audio_events', 'false');
  f.append('file', blob, 'voix.' + (blob.type.includes('mp4') ? 'mp4' : 'webm'));
  const r = await elFetch('/speech-to-text', { method: 'POST', body: f });
  if (!r.ok) throw new Error(apiErr(r, await r.text()));
  return (await r.json()).text || '';
}

// ---------- Enregistrement ----------
let rec = null, chunks = [];
async function startRec() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
  rec = new MediaRecorder(stream, type ? { mimeType: type } : {});
  chunks = []; rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  rec.start();
}
function stopRec() {
  return new Promise(ok => { rec.onstop = () => { rec.stream.getTracks().forEach(t => t.stop()); ok(new Blob(chunks, { type: rec.mimeType || 'audio/webm' })); rec = null; }; rec.stop(); });
}

// ---------- Comparaison du texte ----------
const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
function lev(a, b) { const m = a.length, n = b.length; let prev = Array.from({ length: n + 1 }, (_, j) => j); for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; } return prev[n]; }
const sim = (a, b) => 1 - lev(a, b) / Math.max(a.length, b.length, 1);
function compare(expected, heard) {
  const ew = norm(expected).split(' ').filter(Boolean), hw = norm(heard).split(' ').filter(Boolean);
  // Alignement mot à mot (programmation dynamique sur la similarité).
  const n = ew.length, m = hw.length, D = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0));
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) D[i][j] = Math.max(D[i - 1][j], D[i][j - 1], D[i - 1][j - 1] + sim(ew[i - 1], hw[j - 1]));
  const best = Array(n).fill(0); let i = n, j = m;
  while (i > 0 && j > 0) { const s = sim(ew[i - 1], hw[j - 1]); if (Math.abs(D[i][j] - (D[i - 1][j - 1] + s)) < 1e-9) { best[i - 1] = s; i--; j--; } else if (D[i - 1][j] >= D[i][j - 1]) i--; else j--; }
  const extra = Math.max(0, m - n) * 0.15;
  const score = Math.max(0, best.reduce((a, b) => a + b, 0) / Math.max(n, 1) - extra / Math.max(n, 1));
  // Le découpage en mots varie (nanga / na nga) : on compare aussi les phrases sans espaces.
  const joined = sim(ew.join(''), hw.join(''));
  const final = Math.max(score, joined);
  const words = expected.split(/\s+/);
  // Associe chaque mot affiché à son score (les mots affichés et normalisés ont le même ordre).
  let k = 0; const marked = words.map(w => { if (!norm(w)) return esc(w); const s = Math.max(best[k++] ?? 0, joined >= 0.9 ? 1 : 0); return `<span class="${s >= 0.75 ? 'w-ok' : 'w-bad'}">${esc(w)}</span>`; }).join(' ');
  return { score: Math.min(1, final), marked };
}

// ---------- Vues ----------
function phraseBlock(p, open) {
  return `<div class="mots">${p.mots.map(([w, f]) => `<span><b>${esc(w)}</b>${esc(f)}</span>`).join('')}</div><p class="note">${esc(p.note)}</p>`;
  void open;
}
function viewHome() {
  const lv = level(), s = streak(), dueN = ALL.filter(p => prog[p.id] && prog[p.id].due <= Date.now()).length, seen = Object.keys(prog).length;
  const next = LESSONS_L.find(l => l.phrases.some(p => !prog[p.id])) || LESSONS_L[0];
  app.innerHTML = `
  <section class="hero">
    <div>
      <h1>${esc(L.hello)} Prêt pour ta séance de ${L.name} ?</h1>${L.beta ? '<p class="mute">Version bêta : fais valider les phrases par des locuteurs et corrige-les avec le bouton « Corriger ».</p>' : ''}
      <p class="mute">Écoute, répète à voix haute, l'appli te corrige et adapte la suite à ton niveau.</p>
      <div class="row"><a class="btn primary" href="#seance">▶ Commencer la séance</a><a class="btn" style="background:transparent;color:#fff;border-color:#fff" href="#conversation">💬 Parler avec ${L.persona}</a><a class="btn" style="background:transparent;color:#fff;border-color:#fff" href="#lecon-${next.id}">Voir la leçon « ${esc(next.titre)} »</a></div>
    </div>
    <div class="lvl">
      <span class="mute">Ton niveau</span><b>${esc(lv.name)}</b>
      <div class="bar"><i style="width:${Math.max(2, lv.pct)}%"></i></div>
      <div class="stats"><span>${seen} / ${ALL.length} phrases vues</span><span>${dueN} à réviser</span><span>${s} jour${s > 1 ? 's' : ''} d'affilée</span><span>Réussite récente ${Math.round(recentAcc() * 100)} %</span></div>
    </div>
  </section>
  ${hasEL() ? '' : `<p class="warn">Pour entendre la voix ${L.name} et être corrigé automatiquement, ajoute ta clé gratuite ElevenLabs dans <a href="#reglages">Réglages</a>. Sans clé, tu peux déjà lire les leçons et t'enregistrer.</p>`}
  <h2>Les leçons</h2>
  <div class="grid">${LESSONS_L.map(lessonCard).join('')}</div>`;
}
function lessonCard(l) {
  const pct = lessonPct(l);
  return `<a class="card lesson" href="#lecon-${l.id}"><small>${esc(l.theme)} · ${l.phrases.length} phrases</small><h3>${esc(l.titre)}</h3><div class="bar"><i style="width:${Math.max(2, pct)}%"></i></div><small>${pct} % maîtrisé</small></a>`;
}
function viewLessons() { app.innerHTML = `<h1>Toutes les leçons</h1><p class="mute">Les séances suivent cet ordre, mais tu peux ouvrir n'importe quelle leçon pour écouter et lire les explications.</p><div class="grid">${LESSONS_L.map(lessonCard).join('')}</div>`; }
function viewLesson(id) {
  const l = LESSONS_L.find(x => x.id === id); if (!l) return viewHome();
  app.innerHTML = `<p><a href="#lecons">← Leçons</a></p><h1>${esc(l.titre)}</h1><p>${esc(l.intro)}</p>
  <div class="row"><button class="primary" id="guide">⏸ Pause</button><button id="drill">🎙 Passer à la pratique orale</button></div>
  <div style="display:grid;gap:12px">${l.phrases.map((p, i) => `
    <div class="card" id="ph${i}"><div class="phrase"><button aria-label="Écouter" data-say="${esc(p.id)}">🔊</button><div><div class="wo">${esc(p.wo)}</div><div class="fr">${esc(p.fr)}</div></div></div>
    <details><summary>Comment la phrase est construite</summary>${phraseBlock(p)}</details></div>`).join('')}</div>`;
  const gb = $('#guide'); let pos = 0, running = false;
  const run = async () => {
    const my = ++flowId; running = true; gb.textContent = '⏸ Pause';
    if (pos === 0) { await sayFr('Leçon : ' + l.titre + '. Écoute, puis répète à voix haute.'); }
    for (; pos < l.phrases.length; pos++) {
      const p = l.phrases[pos], card = $('#ph' + pos);
      if (my !== flowId) return;
      app.querySelectorAll('.card.now').forEach(c => c.classList.remove('now'));
      card.classList.add('now'); card.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      try {
        await sayFr(p.fr); if (my !== flowId) return;
        await playBlob(await tts(p.wo)); await wait(500);
        for (const w of wordsOf(p)) { if (my !== flowId) return; await playBlob(await tts(w)); await wait(350); }
        if (my !== flowId) return;
        await playBlob(await tts(p.wo), 0.85);
        card.querySelector('details').open = true;
        await wait(1800 + p.wo.length * 60); // le temps de répéter à voix haute
      } catch (e) { toast(e.message); running = false; gb.textContent = '▶ Reprendre'; return; }
    }
    if (my !== flowId) return;
    running = false; pos = 0;
    await sayFr('Maintenant, à toi de parler.');
    if (my === flowId) startSession(l.phrases.slice());
  };
  gb.onclick = () => { if (running) { flowId++; player.pause(); speechSynthesis?.cancel(); running = false; gb.textContent = '▶ Reprendre'; } else run(); };
  app.querySelectorAll('[data-say]').forEach(b => b.onclick = () => { flowId++; running = false; gb.textContent = '▶ Reprendre'; speak(byId[b.dataset.say].wo, b); });
  $('#drill').onclick = () => { flowId++; startSession(l.phrases.slice()); };
  if (auto()) run(); else gb.textContent = '▶ Écoute guidée';
}

// ---------- Séance ----------
let session = null;
function startSession(list) { session = { list: list || buildSession(), i: 0, scores: [] }; if (location.hash !== '#seance') location.hash = '#seance'; else renderCard(); }
function renderCard() {
  if (!session) return startSession();
  const { list, i } = session;
  if (i >= list.length) return renderEnd();
  const p = list[i], m = modeFor(p);
  const shown = m.k === 'repeat' ? `<div class="big">${esc(p.wo)}</div><p class="fr">${esc(p.fr)}</p>`
    : m.k === 'memory' ? `<div class="big hidden-wo">• • •</div><p class="fr">${esc(p.fr)}</p><p class="mute">Écoute, puis répète sans lire.</p>`
    : `<p class="mute">Comment dit-on en ${L.name} :</p><div class="big">${esc(p.fr)}</div>`;
  app.innerHTML = `<div class="practice">
    <div class="progress"><i style="width:${i / list.length * 100}%"></i></div>
    <span class="mode">${m.label} · ${esc(p.lesson.titre)}</span>
    <div class="card">${shown}
      <div class="row">
        ${m.k === 'translate' ? '' : '<button id="listen">🔊 Écouter</button>'}
        <button class="rec" id="rec">🎙 Parler</button>
        <button id="mine" disabled>▶ Ma voix</button>
      </div>
      <div id="out"></div>
    </div>
    <div class="row"><button id="skip">Passer</button><a class="btn" href="#accueil">Arrêter</a></div>
  </div>`;
  let mine = null; const my = ++flowId; session.tries = 0;
  const listen = $('#listen'); if (listen) listen.onclick = () => speak(p.wo, listen);
  $('#skip').onclick = () => { flowId++; stopAuto(); session.i++; renderCard(); };
  $('#mine').onclick = () => mine && playBlob(mine);
  const rb = $('#rec');
  const done = blob => {
    rb.textContent = '🎙 Recommencer'; rb.classList.remove('live');
    if (!blob) { if (my === flowId) toast('Je ne t\'ai pas entendu. Appuie sur Parler.'); return; }
    mine = blob; $('#mine').disabled = false; evaluate(p, mine, my);
  };
  session.listen = async () => {
    if (my !== flowId || rec) return;
    try { rb.textContent = '⏹ J\'ai fini'; rb.classList.add('live'); await listenAuto(done); }
    catch { rb.textContent = '🎙 Parler'; rb.classList.remove('live'); toast("Impossible d'accéder au micro. Autorise-le dans ton navigateur."); }
  };
  rb.onclick = () => {
    if (vad) { clearInterval(vad); vad = null; stopRec().then(done); return; }
    if (rec) { stopRec().then(done); return; }
    session.listen();
  };
  if (auto()) (async () => {
    try {
      if (m.k === 'translate') await sayFr('Comment dit-on : ' + p.fr);
      else { await playBlob(await tts(p.wo), settings.slow || recentAcc() < 0.55 ? 0.85 : 1); }
    } catch (e) { toast(e.message); }
    if (my === flowId) session.listen();
  })();
  else if (listen) speak(p.wo);
}
async function evaluate(p, blob, my = flowId) {
  const out = $('#out');
  const explain = `<details ${modeFor(p).k !== 'repeat' ? 'open' : ''}><summary>Comment la phrase est construite</summary>${phraseBlock(p)}</details>`;
  const answer = `<p><b>${esc(p.wo)}</b> — ${esc(p.fr)}</p>`;
  if (hasEL() && navigator.onLine) {
    out.innerHTML = '<div class="result">Je t\'écoute…</div>';
    try {
      const heard = await stt(blob);
      const { score, marked } = compare(p.wo, heard);
      const pct = Math.round(score * 100);
      const msg = pct >= 80 ? 'Rafet na ! (C\'est bien !)' : pct >= 50 ? 'Presque ! Réécoute les mots en rouge.' : 'On recommence : écoute bien le modèle.';
      out.innerHTML = `<div class="result"><div class="score">${pct} %</div><p>${msg}</p>
        <p>Attendu : ${marked}</p><p class="mute">J'ai compris : « ${esc(heard || '…')} »</p>
        <div class="row"><button id="model">🔊 Modèle</button><button id="cmp">⇄ Modèle puis ma voix</button><button class="go" id="next">Suivant →</button></div>${explain}</div>`;
      bindResult(p, blob, score);
      if (auto() && my === flowId) {
        session.tries++;
        await playBlob(await tts(p.wo).catch(() => null) || new Blob(), 1); // réécoute du modèle
        if (my !== flowId) return;
        if (score >= 0.8 || session.tries >= 2) { await wait(900); if (my === flowId) $('#next')?.click(); }
        else { await sayFr('Encore une fois.'); if (my === flowId) session.listen(); }
      }
      return;
    } catch (e) { toast(e.message); }
  }
  // Mode sans correction automatique : l'utilisateur se note lui-même.
  out.innerHTML = `<div class="result">${answer}<p>Écoute le modèle puis ta voix, et note-toi honnêtement :</p>
    <div class="row"><button id="model">🔊 Modèle</button><button id="cmp">⇄ Modèle puis ma voix</button></div>
    <div class="self"><button data-s="0.2">Raté</button><button data-s="0.6">Presque</button><button class="go" data-s="1">Bien dit</button></div>${explain}</div>`;
  bindResult(p, blob, null);
}
function bindResult(p, blob, score) {
  $('#model').onclick = e => speak(p.wo, e.currentTarget);
  $('#cmp').onclick = async () => { try { await playBlob(await tts(p.wo)); } catch (e) { toast(e.message); } await playBlob(blob); };
  const next = s => { flowId++; grade(p, s); session.scores.push(s); session.i++; renderCard(); };
  if (score !== null) $('#next').onclick = () => next(score);
  app.querySelectorAll('[data-s]').forEach(b => b.onclick = () => next(+b.dataset.s));
}
function renderEnd() {
  const s = session.scores, avg = s.length ? s.reduce((a, b) => a + b, 0) / s.length : 0, lv = level();
  const tip = avg >= 0.85 ? 'Excellent ! La prochaine séance ajoutera plus de nouvelles phrases.' : avg >= 0.6 ? 'Bon travail. On garde le rythme et on révise ce qui coince.' : 'Pas de souci, ndànk-ndànk (doucement). La prochaine séance ira plus lentement, avec plus de révisions.';
  app.innerHTML = `<div class="practice"><h1>Séance terminée</h1>
    <div class="card"><p class="big">${Math.round(avg * 100)} %</p><p>${tip}</p><p>Niveau : <b>${esc(lv.name)}</b> (${lv.pct} % du parcours)</p>
    <p class="mute">« Ndànk-ndànk mooy jàpp golo ci ñaay » : c'est doucement qu'on attrape le singe dans la forêt.</p>
    <div class="row"><button class="primary" id="again">▶ Encore une séance</button><a class="btn" href="#accueil">Accueil</a></div></div></div>`;
  $('#again').onclick = () => { session = null; startSession(); };
}


// ---------- Conversation libre (Gemini écrit, ElevenLabs écoute et parle) ----------
const SCENES = {
  libre: 'Conversation libre et amicale entre collègues ou voisins.',
  marche: `Tu es une vendeuse au marché de ${L.place}. L'apprenant veut acheter et marchander.`,
  taxi: `Tu es une chauffeuse de taxi à ${L.place}. L'apprenant négocie le prix et donne la direction.`,
  bureau: "Tu es une collègue de bureau sénégalaise. Vous parlez du travail, des réunions, de la journée.",
  famille: "Tu es une voisine sénégalaise accueillante qui prend des nouvelles de l'apprenant et de sa famille."
};
let chat = { scene: 'libre', turns: [] };
let fixes = store.get(K('fixes'), []); // corrections de l'utilisateur : {wrong, right}
const STYLE_WO = `GUIDE DU WOLOF PARLÉ À DAKAR (à respecter) :
- Parle comme une jeune Dakaroise : wolof urbain naturel, qui emprunte librement des mots français courants (réunion, bureau, taxi, téléphone, problème, normal, déjà) intégrés à la grammaire wolof : « Dama am réunion », « Taksi bi dafa seer ».
- Phrases courtes et orales, pas de wolof littéraire ni de traduction mot à mot du français.
- Utilise les tournures vivantes : « Waaw kay », « Déedéet », « Ndax… ? », « nag », « rekk », « kay », « dé », « Yaa ngi ci jamm ? », « Lu bees ? », « Dafa neex », « Amul solo », « Ba beneen yoon », « Inchallah ».
- Conjugaison : accompli (lekk naa), insistance sur le verbe (dama/dafa), mise en relief (laa/la/moo), futur (dinaa), négation (-uma/-ul/duma), présentatif (maa ngi). Articles définis après le nom (kër gi, nit ki, xale bi, ndox mi).
- Orthographe officielle CLAD : à, é, ë, ó, ñ, ŋ, x, voyelles et consonnes doubles (jàmm, dëkk, liggéey).
- Si tu hésites sur une expression, choisis la plus simple et la plus courante plutôt qu'une tournure rare.
EXEMPLE DE DIALOGUE NATUREL :
A: Salaam aleekum ! — B: Maalekum salaam ! Na nga def ? — A: Maa ngi fi rekk. Yaw nag ? — B: Jàmm rekk, alxamdulilaay. Naka liggéey bi ? — A: Dafa metti tuuti, dama am réunion ci ngoon si.`;
const STYLE_FF = `GUIDE DU PULAAR PARLÉ AU SÉNÉGAL (Fuuta Tooro, Djolof) à respecter :
- Parle comme une jeune Haalpulaar de Dahra Djolof : pulaar courant du Sénégal, naturel et oral, avec les emprunts habituels au wolof et au français (garaas, biro, telefon, problème).
- Phrases courtes. Pas de fulfulde du Mali, de Guinée (pular) ou du Nigeria : uniquement le pulaar du Sénégal.
- Grammaire : pronom avant le verbe (mi yahii, a yahay), accompli -ii / -aama / -ake, inaccompli -ay / -oto, négation -aani / -ataa, progressif miɗo + infinitif, mise en relief avec « ko » et mutation de la consonne initiale du verbe avec pronom suffixé (Ko Dakaar njahi-mi, No mbaɗ-ɗaa ?). Article après le nom selon la classe (galle oo, ndiyam ɗam, gorko oo).
- Orthographe officielle sénégalaise : ɓ, ɗ, ŋ, ƴ, ñ, voyelles longues doublées (jooni, haalde), consonnes doubles (ɓiɓɓe).
- Salutations naturelles : « Asalaa maalekum », « No mbaɗ-ɗaa ? », « Jam tan », « A waali e jam ? », « A jaaraama », « Mbaa », « Eey », « Alaa ».
- Si tu hésites, choisis la tournure la plus simple et la plus courante.`;
const STYLE = L.code === 'ff' ? STYLE_FF : STYLE_WO;
// Niveau de conversation (1 à 10), propre à chaque langue, mis à jour à chaque échange et à chaque bilan.
let convo = store.get(K('convo'), null);
if (!convo) convo = { lvl: Math.min(3, 1 + level().i), hist: [] };
const LVL_GUIDE = {
  1: "Débutant complet : phrases de 2 à 5 mots, uniquement salutations, oui/non, chiffres, objets du quotidien. Répète les mots importants. Pose des questions très simples, souvent fermées.",
  2: "Débutant : phrases courtes (4 à 7 mots), une seule idée par phrase. Réutilise beaucoup ce qu'il connaît déjà. S'il bloque, reformule plus simplement.",
  3: "Élémentaire : 1 ou 2 phrases simples au présent, vocabulaire de tous les jours (marché, transport, travail, famille). Questions ouvertes simples.",
  4: "Élémentaire+ : 2 phrases, présent et passé simple, quelques mots nouveaux faciles à deviner par le contexte.",
  5: "Intermédiaire : 2 ou 3 phrases, passé, futur, négation, petites anecdotes. Demande son avis.",
  6: "Intermédiaire+ : conversation naturelle, liaisons entre les idées, expressions courantes, moins de répétitions.",
  7: "Avancé : débit naturel, expressions idiomatiques, humour léger, sujets variés (travail, actualité locale, projets).",
  8: "Avancé+ : comme avec un collègue natif, tournures familières, quelques proverbes simples.",
  9: "Quasi natif : conversation spontanée sans simplification, proverbes et images.",
  10: "Natif : parle exactement comme entre gens du pays, sans aucune adaptation."
};
const saveConvo = () => store.set(K('convo'), convo);
function sysPrompt(extra) {
  const lv = level();
  const known = ALL.filter(p => (prog[p.id]?.box || 0) >= 1).map(p => p.wo).slice(-40).join(' | ');
  return `Tu es ${L.persona}, une jeune femme de ${L.place}, chaleureuse et drôle, qui parle ${L.name}. Tu discutes avec un Béninois francophone vivant et travaillant au Sénégal pour l'aider à pratiquer le ${L.name} à l'oral.
Situation : ${SCENES[chat.scene]}
Niveau de l'apprenant dans les leçons : ${level().name} (${lv.pct} % du parcours). Phrases qu'il connaît déjà : ${known || 'les salutations de base'}.
NIVEAU DE CONVERSATION ACTUEL : ${Math.round(chat.lvl || convo.lvl)}/10. ${LVL_GUIDE[Math.max(1, Math.min(10, Math.round(chat.lvl || convo.lvl)))]}
${convo.hist.length ? 'Points à retravailler, issus des conversations précédentes (fais-les pratiquer naturellement, sans le lui dire) : ' + [...new Set(convo.hist.slice(-3).flatMap(h => h.weak || []))].slice(0, 6).join(' ; ') : ''}
${STYLE}
Phrases de référence validées (réutilise-les, elles sont justes) : ${ALL.map(p => p.wo).join(' | ')}
${fixes.length ? 'CORRECTIONS DONNÉES PAR DES LOCUTEURS NATIFS (priorité absolue, ne refais jamais ces erreurs) :\n' + fixes.map(f => `- Ne dis pas « ${f.wrong} », dis « ${f.right} »${f.note ? ' (' + f.note + ')' : ''}`).join('\n') : ''}
${extra}`;
}
// Essaie plusieurs modèles Gemini gratuits : si l'un est saturé ou trop lent, on passe au suivant.
const FAST = ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.6-flash', 'gemini-flash-latest'];
const SMART = ['gemini-3.6-flash', 'gemini-flash-latest', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest'];
async function gcall(sys, contents, smart = false) {
  const chain = [...new Set([...(settings.gmodel && settings.gmodel !== 'gemini-flash-latest' ? [settings.gmodel] : []), ...(smart ? SMART : FAST)])];
  let last = 'Gemini ne répond pas pour le moment, réessaie dans une minute.';
  for (const m of chain) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), smart ? 30000 : 15000);
    try {
      const r = await fetch(relay() ? `${RELAY}/gem/${m}` : `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
        method: 'POST', signal: c.signal, headers: relay() ? { 'Content-Type': 'application/json', 'x-wr-code': settings.acces, 'x-wr-device': settings.device } : { 'Content-Type': 'application/json', 'x-goog-api-key': settings.gkey },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: sys }] }, contents, generationConfig: { responseMimeType: 'application/json', temperature: 0.8 } })
      });
      const body = await r.text();
      if (r.status === 400 || r.status === 401 || r.status === 403) { if (/API key/i.test(body)) throw Object.assign(new Error('Clé Gemini refusée. Vérifie Réglages.'), { fatal: true }); continue; }
      if (!r.ok) { if (r.status === 429) last = 'Limite gratuite Gemini atteinte pour le moment, réessaie dans une minute.'; continue; }
      const txt = JSON.parse(body).candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '{}';
      return JSON.parse(txt.replace(/^```(json)?|```$/g, ''));
    } catch (e) { if (e.fatal) throw e; } finally { clearTimeout(t); }
  }
  throw new Error(last);
}
// Pendant la conversation : réponse naturelle uniquement, aucune correction.
async function gemini(userText) {
  const sys = sysPrompt(`Règles pendant la conversation :
- C'est une vraie conversation fluide : NE CORRIGE JAMAIS l'apprenant pendant l'échange, ne fais aucune remarque sur son ${L.name}. Réagis seulement au sens, comme une amie.
- Réponds en 1 à 3 phrases courtes, orales, adaptées à son niveau, et relance souvent avec une question.
- Il peut mélanger français et ${L.name} : comprends-le et réponds en ${L.name}. Sa phrase vient d'une transcription automatique qui peut contenir des erreurs : devine le sens.
- ADAPTE-TOI EN CONTINU : à chaque réplique, juge sa dernière phrase. S'il a répondu facilement en ${L.name}, monte un peu le niveau ; s'il a répondu en français, très court, ou semble perdu, simplifie (phrases plus courtes, mots plus connus).
- Réponds UNIQUEMENT en JSON : {"wo": "ta réponse en ${L.name}", "fr": "traduction française", "ajust": -1 si tu dois simplifier, 0 si le niveau est bon, 1 s'il est à l'aise}`);
  const contents = chat.turns.filter(t => t.bot).flatMap(t => [{ role: 'user', parts: [{ text: t.user }] }, { role: 'model', parts: [{ text: JSON.stringify(t.bot) }] }]);
  contents.push({ role: 'user', parts: [{ text: userText }] });
  const j = await gcall(sys, contents);
  const a = Math.max(-1, Math.min(1, Number(j.ajust) || 0));
  chat.lvl = Math.max(1, Math.min(10, (chat.lvl || convo.lvl) + a * 0.3));
  return { wo: j.wo || '', fr: j.fr || '' };
}
// À la fin : bilan avec seulement les corrections importantes.
async function debrief() {
  const transcript = chat.turns.filter(t => t.bot).map(t => `Apprenant : ${t.user}\n${L.persona} : ${t.bot.wo}`).join('\n');
  const sys = sysPrompt(`Tu fais maintenant le BILAN de la conversation, en français, en tant que professeure bienveillante.
- Choisis seulement les 3 à 5 erreurs les PLUS IMPORTANTES de l'apprenant (celles qui gênent la compréhension ou qui reviennent souvent). Ignore les petites fautes, les accents et les erreurs probables de transcription automatique.
- Pour chaque phrase qu'il a dite en français faute de savoir, tu peux donner la version ${L.name} (compte-la dans les 3 à 5).
- Réponds UNIQUEMENT en JSON : {"bravo": "1 ou 2 phrases d'encouragement concrètes", "corrections": [{"dit": "ce qu'il a dit", "correct": "la bonne phrase en ${L.name}", "pourquoi": "explication courte de la construction"}], "a_retenir": "une expression utile de la conversation à retenir, en ${L.name}, avec sa traduction", "niveau": "note de 1 à 10 de son niveau oral réel dans cette conversation (1 = quelques mots, 10 = natif)", "points_faibles": ["2 à 4 points de grammaire ou de vocabulaire à retravailler, très courts"], "points_forts": ["1 à 3 choses qu'il maîtrise"]}`);
  return gcall(sys, [{ role: 'user', parts: [{ text: 'Voici la conversation :\n' + transcript }] }], true);
}

// Écoute mains libres : s'arrête tout seul quand l'apprenant se tait.
let vad = null;
async function listenAuto(onDone) {
  await startRec();
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const an = ctx.createAnalyser(); an.fftSize = 1024;
  ctx.createMediaStreamSource(rec.stream).connect(an);
  const buf = new Float32Array(an.fftSize), t0 = Date.now();
  let spoke = false, lastLoud = Date.now(), floor = 0.01;
  vad = setInterval(async () => {
    an.getFloatTimeDomainData(buf);
    const rms = Math.sqrt(buf.reduce((a, v) => a + v * v, 0) / buf.length);
    if (Date.now() - t0 < 400) { floor = Math.max(floor, rms * 1.5); return; } // bruit ambiant
    if (rms > Math.max(0.02, floor * 2)) { spoke = true; lastLoud = Date.now(); }
    const silence = Date.now() - lastLoud;
    if ((spoke && silence > 1400) || Date.now() - t0 > 25000 || (!spoke && Date.now() - t0 > 12000)) {
      clearInterval(vad); vad = null; ctx.close();
      const blob = await stopRec(); onDone(spoke ? blob : null);
    }
  }, 100);
}
function stopAuto() { if (vad) { clearInterval(vad); vad = null; } if (rec) stopRec(); }

function viewChat() {
  const ready = hasEL() && hasG();
  if (chat.handsfree === undefined) chat.handsfree = true;
  app.innerHTML = `<div class="practice"><h1>Conversation avec ${L.persona}</h1><p><span class="mode">Niveau de conversation : ${Math.round(convo.lvl)}/10 · ${convo.hist.length} conversation${convo.hist.length > 1 ? 's' : ''}</span></p>
  ${ready ? '' : `<p class="warn">Il faut ta clé ElevenLabs et ta clé Gemini gratuite dans <a href="#reglages">Réglages</a>.</p>`}
  <p class="mute">Parle librement, en ${L.name} ou en français quand tu bloques. ${L.persona} ne te corrige pas pendant la discussion : le bilan arrive à la fin.</p>
  <label for="scene">Situation</label><select id="scene">${Object.keys(SCENES).map(k => `<option value="${k}" ${k === chat.scene ? 'selected' : ''}>${{ libre: 'Discussion libre', marche: 'Au marché', taxi: 'En taxi', bureau: 'Au bureau', famille: 'Chez la voisine' }[k]}</option>`).join('')}</select>
  <label><input type="checkbox" id="hf" style="width:auto;min-height:0" ${chat.handsfree ? 'checked' : ''}> Mains libres : l'appli t'écoute dès que ${L.persona} a fini de parler</label>
  <div id="log" style="display:grid;gap:10px;margin:16px 0"></div>
  <div class="card"><p id="state" class="mute" style="margin:0 0 8px"></p>
  <div class="row" style="margin:0"><button class="rec" id="talk" ${ready ? '' : 'disabled'}>🎙 Parler</button><button class="primary" id="end" ${chat.turns.length ? '' : 'disabled'}>Terminer et voir le bilan</button><button id="restart">Recommencer</button></div>
  <details><summary>Écrire au lieu de parler</summary><div class="row" style="flex-wrap:nowrap"><input id="typed" placeholder="Na nga def ?"><button class="go" id="send" ${ready ? '' : 'disabled'}>Envoyer</button></div></details>
  <p class="mute" style="margin-top:8px">Chaque échange utilise environ 100 à 200 crédits ElevenLabs.</p></div>
  <div id="bilan"></div></div>`;
  drawLog();
  const state = m => { const e = $('#state'); if (e) e.textContent = m; };
  $('#scene').onchange = e => { stopAuto(); chat = { scene: e.target.value, turns: [], handsfree: chat.handsfree }; viewChat(); };
  $('#hf').onchange = e => { chat.handsfree = e.target.checked; };
  $('#restart').onclick = () => { stopAuto(); chat = { scene: chat.scene, turns: [], handsfree: chat.handsfree }; viewChat(); };
  $('#send').onclick = () => { const v = $('#typed').value.trim(); if (v) { $('#typed').value = ''; turn(v); } };
  $('#typed').onkeydown = e => { if (e.key === 'Enter') $('#send').click(); };
  $('#end').onclick = showDebrief;
  const tb = $('#talk');
  const handle = async blob => {
    tb.textContent = '🎙 Parler'; tb.classList.remove('live');
    if (!blob) { state('Je ne t\'ai pas entendu. Appuie sur Parler quand tu es prêt.'); return; }
    state(L.persona + ' t\'écoute…'); tb.disabled = true;
    try { const heard = await stt(blob); if (heard.trim()) await turn(heard); else state("Je n'ai rien compris, réessaie."); }
    catch (e) { toast(e.message); state(''); }
    tb.disabled = false;
  };
  chat.listen = async () => {
    if (location.hash !== '#conversation' || rec) return;
    try { tb.textContent = '⏹ J\'ai fini'; tb.classList.add('live'); state('À toi, je t\'écoute…'); await listenAuto(handle); }
    catch { tb.textContent = '🎙 Parler'; tb.classList.remove('live'); toast("Impossible d'accéder au micro."); }
  };
  tb.onclick = () => {
    if (vad) { clearInterval(vad); vad = null; stopRec().then(handle); return; } // fin manuelle
    chat.listen();
  };
  chat.state = state;
}
function drawLog() {
  const log = $('#log'); if (!log) return;
  log.innerHTML = chat.turns.length ? chat.turns.map((t, i) => `
    <div class="card" style="justify-self:end;max-width:90%;background:var(--green2)">${esc(t.user)}</div>
    ${t.bot ? `<div class="card" style="max-width:95%">
      <div class="phrase"><button aria-label="Réécouter" data-replay="${i}">🔊</button><div><div class="wo">${esc(t.bot.wo)}</div>
      <details><summary>Traduction</summary><div class="fr">${esc(t.bot.fr)}</div></details></div></div>
      <details><summary>Corriger ${L.persona}</summary><p class="mute">Un locuteur natif t'a dit que ce n'est pas naturel ? Note la bonne version : ${L.persona} s'en souviendra.</p>
        <label for="fx${i}">Bonne version en ${L.name}</label><input id="fx${i}" value="${esc(t.bot.wo)}">
        <label for="fn${i}">Remarque (facultatif)</label><input id="fn${i}" placeholder="ex. on dit plutôt… au bureau">
        <div class="row"><button class="go" data-fix="${i}">Enregistrer la correction</button></div></details></div>` : `<div class="card mute">${L.persona} réfléchit…</div>`}`).join('')
    : `<p class="mute">Dis bonjour à ${L.persona} pour commencer, par exemple « ${L.greet} ».</p>`;
  log.querySelectorAll('[data-replay]').forEach(b => b.onclick = async () => { const t = chat.turns[b.dataset.replay]; b.disabled = true; try { t.audio ||= await tts(t.bot.wo, false); await playBlob(t.audio); } catch (e) { toast(e.message); } b.disabled = false; });
  log.querySelectorAll('[data-fix]').forEach(b => b.onclick = () => {
    const i = b.dataset.fix, t = chat.turns[i], right = $('#fx' + i).value.trim();
    if (!right || right === t.bot.wo) return toast('Modifie la phrase avant d\'enregistrer.');
    fixes.push({ wrong: t.bot.wo, right, note: $('#fn' + i).value.trim() }); store.set(K('fixes'), fixes);
    t.bot.wo = right; t.audio = null; drawLog(); toast('Merci ! ' + L.persona + ' retiendra cette correction.');
  });
  const end = $('#end'); if (end) end.disabled = !chat.turns.some(t => t.bot);
  if (chat.turns.length) log.lastElementChild?.scrollIntoView?.({ block: 'nearest' });
}
async function turn(text) {
  const t = { user: text, bot: null }; chat.turns.push(t); drawLog();
  try {
    t.bot = await gemini(text); drawLog();
    days[today()] = (days[today()] || 0) + 1; save();
    chat.state?.(L.persona + ' parle…');
    t.audio = await tts(t.bot.wo, false); await playBlob(t.audio, settings.slow || (chat.lvl || convo.lvl) < 3 ? 0.85 : 1);
    chat.state?.('');
    if (chat.handsfree) chat.listen?.();
  } catch (e) { if (!t.bot) chat.turns.pop(); drawLog(); toast(e.message); chat.state?.(''); }
}
async function showDebrief() {
  stopAuto();
  const box = $('#bilan'); box.innerHTML = `<div class="card" style="margin-top:14px">${L.persona} prépare ton bilan…</div>`;
  try {
    const b = await debrief();
    const before = convo.lvl, n = Number(b.niveau);
    if (n >= 1 && n <= 10) {
      // Mise à jour progressive : au plus un niveau de plus ou de moins par conversation.
      const target = 0.6 * before + 0.4 * n + (chat.lvl ? 0.3 * (chat.lvl - before) : 0);
      convo.lvl = Math.max(1, Math.min(10, before + Math.max(-1, Math.min(1, target - before))));
    }
    convo.hist.push({ d: today(), lvl: convo.lvl, eval: n || null, weak: Array.isArray(b.points_faibles) ? b.points_faibles.slice(0, 4) : [], strong: Array.isArray(b.points_forts) ? b.points_forts.slice(0, 3) : [] });
    convo.hist = convo.hist.slice(-12); saveConvo();
    const arrow = Math.round(convo.lvl) > Math.round(before) ? ' ↑ tu montes de niveau !' : Math.round(convo.lvl) < Math.round(before) ? ' ↓ on simplifie un peu la prochaine fois' : '';
    const cs = Array.isArray(b.corrections) ? b.corrections.slice(0, 5) : [];
    box.innerHTML = `<div class="card" style="margin-top:14px"><h2 style="margin-top:0">Ton bilan</h2><p>${esc(b.bravo || '')}</p>
      <p><b>Niveau de conversation : ${Math.round(convo.lvl)}/10</b>${arrow}</p>
      ${convo.hist.at(-1).weak.length ? `<p class="mute">La prochaine conversation te fera travailler : ${esc(convo.hist.at(-1).weak.join(' · '))}</p>` : ''}
      ${cs.length ? '<h3>À corriger en priorité</h3>' + cs.map((c, i) => `<div class="result"><p class="mute">Tu as dit : « ${esc(c.dit || '')} »</p>
        <div class="phrase"><button aria-label="Écouter" data-say-fix="${i}">🔊</button><div class="wo">${esc(c.correct || '')}</div></div><p class="note">${esc(c.pourquoi || '')}</p></div>`).join('') : '<p>Rien d\'important à corriger, bravo !</p>'}
      ${b.a_retenir ? `<p style="margin-top:12px"><b>À retenir :</b> ${esc(b.a_retenir)}</p>` : ''}
      <div class="row"><button class="go" id="again2">Nouvelle conversation</button></div></div>`;
    box.querySelectorAll('[data-say-fix]').forEach(x => x.onclick = () => speak(cs[x.dataset.sayFix].correct, x));
    $('#again2').onclick = () => { chat = { scene: chat.scene, turns: [], handsfree: chat.handsfree }; viewChat(); };
    box.scrollIntoView?.({ block: 'start' });
  } catch (e) { box.innerHTML = `<p class="warn">${esc(e.message)}</p>`; }
}

// ---------- Réglages ----------
function viewSettings() {
  app.innerHTML = `<h1>Réglages</h1>
  <div class="card">
    ${settings.acces ? `<p class="warn">Tu utilises l'accès partagé (aucune clé à saisir). Si tu colles ta propre clé ci-dessous, c'est elle qui sera utilisée.</p>` : ''}
    <h2 style="margin-top:0">1. Ta clé ElevenLabs (gratuite)</h2>
    <p>Elle sert à la voix ${L.name} et à la correction de ta prononciation. Elle reste sur cet appareil.</p>
    <ol><li>Crée un compte gratuit sur <a href="https://elevenlabs.io/app/sign-up" target="_blank" rel="noopener">elevenlabs.io</a>.</li>
    <li>Va dans <a href="https://elevenlabs.io/app/settings/api-keys" target="_blank" rel="noopener">Developers › API Keys</a> et crée une clé avec l'accès « Text to Speech », « Speech to Text » et « Voices ».</li>
    <li>Colle-la ici.</li></ol>
    <label for="key">Clé API</label><input id="key" type="password" autocomplete="off" value="${esc(settings.key)}" placeholder="sk_…">
    <div class="row"><button class="go" id="saveKey">Enregistrer la clé</button></div>
  </div>
  <div class="card" style="margin-top:14px">
    <h2 style="margin-top:0">2. La voix</h2>
    <p>Voix actuelle : <b id="vname">${esc(voice.name)}</b> <small class="mute" id="vidshow">(${esc(voice.id)})</small></p>
    <p class="mute">Cherche une voix féminine jeune qui parle ${L.name}. Écoute l'extrait puis choisis.</p>
    <div class="row"><button id="find">🔎 Voix féminines ${L.name}</button><button id="findAll">Toutes les voix ${L.name}</button><button id="mineV">Mes voix</button></div>
    <div class="voices" id="voices"></div>
    <p class="mute">Tu peux aussi parcourir la <a href="https://elevenlabs.io/app/voice-library?language=${L.tts}&gender=female" target="_blank" rel="noopener">bibliothèque de voix ElevenLabs</a>, ajouter une voix à ton compte, puis copier son identifiant (« Voice ID ») ici.</p>
    <label for="vid">Ou colle l'identifiant d'une voix</label><input id="vid" placeholder="ID de voix ElevenLabs">
    <div class="row"><button id="setV">Utiliser cet identifiant</button><button id="test">🔊 Tester : « ${esc(L.hello)} »</button></div>
  </div>
  <div class="card" style="margin-top:14px">
    <h2 style="margin-top:0">3. Clé Gemini (pour la conversation libre, gratuite)</h2>
    <ol><li>Va sur <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Google AI Studio</a> avec ton compte Google.</li><li>Clique sur « Create API key », puis copie-la ici.</li></ol>
    <label for="gkey">Clé Gemini</label><input id="gkey" type="password" autocomplete="off" value="${esc(settings.gkey || '')}" placeholder="AIza…">
    <label for="gmodel">Modèle préféré (laisser vide = automatique)</label><input id="gmodel" value="${esc(settings.gmodel && settings.gmodel !== 'gemini-flash-latest' ? settings.gmodel : '')}" placeholder="automatique">
    <div class="row"><button class="go" id="saveG">Enregistrer</button></div>
  </div>
  <div class="card" style="margin-top:14px">
    <h2 style="margin-top:0">Corrections apprises par ${L.persona} (${fixes.length})</h2>
    ${fixes.length ? fixes.map((f, i) => `<div class="voice" style="border-top:1px solid var(--line);padding:8px 0"><div><s class="mute">${esc(f.wrong)}</s><br><b>${esc(f.right)}</b>${f.note ? `<br><small class="mute">${esc(f.note)}</small>` : ''}</div><button data-unfix="${i}">Supprimer</button></div>`).join('') : '<p class="mute">Aucune pour l\'instant. Utilise « Corriger ' + L.persona + ' » dans la conversation.</p>'}
  </div>
  <div class="card" style="margin-top:14px">
    <h2 style="margin-top:0">4. Confort</h2>
    <label><input type="checkbox" id="auto" style="width:auto;min-height:0" ${auto() ? 'checked' : ''}> Mode 100 % oral : les leçons se lisent seules et l'appli t'écoute automatiquement</label>
    <label><input type="checkbox" id="slow" style="width:auto;min-height:0" ${settings.slow ? 'checked' : ''}> Toujours parler plus lentement</label>
    <div class="row"><button id="dl">⬇ Télécharger tous les sons pour le hors-ligne</button></div>
    <p class="mute" id="dlinfo">Utilise environ ${[...new Set(ALL.flatMap(p => [p.wo, ...wordsOf(p)]))].join('').length} caractères de ton quota gratuit, une seule fois.</p>
    <div class="row"><button id="reset">Remettre ma progression à zéro</button></div>
  </div>`;
  $('#saveKey').onclick = () => { settings.key = $('#key').value.trim(); save(); toast(settings.key ? 'Clé enregistrée.' : 'Clé effacée.'); if (settings.key) findVoices({ gender: 'female' }); };
  $('#saveG').onclick = () => { settings.gkey = $('#gkey').value.trim(); settings.gmodel = $('#gmodel').value.trim(); save(); toast('Clé Gemini enregistrée.'); };
  $('#find').onclick = () => findVoices({ gender: 'female' });
  $('#findAll').onclick = () => findVoices({});
  $('#mineV').onclick = myVoices;
  $('#setV').onclick = () => { const v = $('#vid').value.trim(); if (v) setVoice(v, 'Voix ' + v.slice(0, 6)); };
  $('#test').onclick = e => speak(L.hello.replace(' ?', '?'), e.currentTarget);
  $('#slow').onchange = e => { settings.slow = e.target.checked; save(); };
  $('#auto').onchange = e => { settings.auto = e.target.checked; save(); };
  $('#dl').onclick = downloadAll;
  app.querySelectorAll('[data-unfix]').forEach(b => b.onclick = () => { fixes.splice(+b.dataset.unfix, 1); store.set(K('fixes'), fixes); viewSettings(); });
  let armed = false;
  $('#reset').onclick = e => { if (!armed) { armed = true; e.target.textContent = 'Confirmer : tout effacer ?'; return; } prog = {}; hist = []; days = {}; save(); toast('Progression remise à zéro.'); viewSettings(); };
}
function setVoice(id, name) { voice = { id, name }; store.set(VKEY, voice); save(); const vs = $('#vidshow'); if (vs) vs.textContent = '(' + id + ')'; $('#vname').textContent = name; toast('Voix choisie : ' + name); }
async function api(path, opt = {}) {
  if (!hasEL()) throw new Error("Enregistre d'abord ta clé API.");
  const r = await elFetch(path, opt);
  if (!r.ok) throw new Error(apiErr(r, await r.text()));
  return r.json();
}
async function findVoices(f) {
  const box = $('#voices'); box.innerHTML = '<p class="mute">Recherche…</p>';
  try {
    const q = new URLSearchParams({ page_size: '30', language: L.tts, ...f });
    let { voices = [] } = await api('/shared-voices?' + q), alt = false;
    if (!voices.length) {
      alt = true;
      // Pas de voix étiquetée wolof/pulaar : on propose des voix ouest-africaines, le modèle v4 les fait parler la langue choisie.
      const q2 = new URLSearchParams({ page_size: '30', search: 'african', ...f }); if (f.gender) q2.set('age', 'young');
      voices = (await api('/shared-voices?' + q2)).voices || [];
    }
    if (!voices.length) { box.innerHTML = '<p class="mute">Aucune voix trouvée avec ces filtres. Essaie « Toutes les voix ' + L.name + ' ».</p>'; return; }
    box.innerHTML = (alt ? '<p class="mute">Aucune voix n\'est encore étiquetée ' + L.name + ' : voici des voix ouest-africaines. Elles parleront ' + L.name + ' grâce au modèle v4. Écoute l\'extrait, puis « Tester la voix » après l\'avoir choisie.</p>' : '') + voices.map((v, i) => `<div class="card voice"><div><b>${esc(v.name)}</b><br><small class="mute">${esc([v.gender, v.age, v.accent, v.descriptive || v.description].filter(Boolean).join(' · ').slice(0, 120))}</small></div>
      <div class="row" style="margin:0">${v.preview_url ? `<button data-prev="${i}">▶ Extrait</button>` : ''}<button class="go" data-pick="${i}">Choisir</button></div></div>`).join('');
    box.querySelectorAll('[data-prev]').forEach(b => b.onclick = () => { player.pause(); player = new Audio(voices[b.dataset.prev].preview_url); player.play().catch(() => toast('Extrait indisponible.')); });
    box.querySelectorAll('[data-pick]').forEach(b => b.onclick = async () => {
      const v = voices[b.dataset.pick];
      try { const r = await api(`/voices/add/${v.public_owner_id}/${v.voice_id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ new_name: v.name }) }); setVoice(r.voice_id || v.voice_id, v.name); }
      catch (e) { setVoice(v.voice_id, v.name); toast(/already|exist/i.test(e.message) ? 'Voix choisie : ' + v.name : e.message); }
    });
  } catch (e) { box.innerHTML = `<p class="warn">${esc(e.message)}</p>`; }
}
async function myVoices() {
  const box = $('#voices'); box.innerHTML = '<p class="mute">Chargement…</p>';
  try {
    const { voices = [] } = await api('/voices');
    box.innerHTML = voices.map((v, i) => `<div class="card voice"><div><b>${esc(v.name)}</b><br><small class="mute">${esc(Object.values(v.labels || {}).join(' · '))}</small></div><button class="go" data-pick="${i}">Choisir</button></div>`).join('');
    box.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => setVoice(voices[b.dataset.pick].voice_id, voices[b.dataset.pick].name));
  } catch (e) { box.innerHTML = `<p class="warn">${esc(e.message)}</p>`; }
}
async function downloadAll() {
  const info = $('#dlinfo'); let n = 0;
  const texts = [...new Set(ALL.flatMap(p => [p.wo, ...wordsOf(p)]))];
  for (const t of texts) {
    try { await tts(t); n++; info.textContent = `Sons prêts : ${n} / ${texts.length}`; }
    catch (e) { info.textContent = e.message; return; }
  }
  info.textContent = `Les ${n} sons sont enregistrés sur cet appareil. Tu peux t'entraîner sans connexion (la correction automatique, elle, a besoin d'Internet).`;
}

// ---------- Navigation ----------
function viewLang() {
  app.innerHTML = `<section class="hero" style="grid-template-columns:minmax(0,1fr)"><div><h1>Quelle langue veux-tu apprendre ?</h1><p class="mute">Tu pourras changer à tout moment avec le bouton de langue en haut. Chaque langue garde sa propre progression.</p></div></section>
  <div class="grid">${Object.values(LANGS).map(x => `<button class="card lesson" data-lang="${x.code}" style="text-align:left;display:block;min-height:120px"><small>${x.code === 'wo' ? 'Langue la plus parlée au Sénégal' : 'Langue des Peuls (Fuuta, Djolof)'}${x.beta ? ' · bêta' : ''}</small><h3 style="font-size:26px">${x.Name}</h3><small>${x.lessons.length} leçons · conversation avec ${x.persona}</small></button>`).join('')}</div>`;
  app.querySelectorAll('[data-lang]').forEach(b => b.onclick = () => { settings.lang = b.dataset.lang; save(); location.hash = '#accueil'; location.reload(); });
}
function route() {
  flowId++; try { player.pause(); speechSynthesis.cancel(); } catch {}
  if (vad) { clearInterval(vad); vad = null; }
  if (rec) { try { stopRec(); } catch {} }
  const h = location.hash.slice(1) || 'accueil';
  const lb = $('#langBtn'); if (lb) lb.textContent = L.Name + ' ⇄';
  if (h === 'langue' || !settings.lang) { if (!settings.lang && h !== 'langue') { location.hash = '#langue'; return; } viewLang(); window.scrollTo(0, 0); return; }
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + h));
  if (h === 'seance') renderCard();
  else if (h === 'lecons') viewLessons();
  else if (h === 'reglages') viewSettings();
  else if (h === 'conversation') viewChat();
  else if (h.startsWith('lecon-')) viewLesson(h.slice(6));
  else { session = null; viewHome(); }
  window.scrollTo(0, 0);
}
addEventListener('hashchange', route);
route();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
