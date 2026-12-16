{
'use strict';
const $ = s => document.querySelector(s);
const COLORS = ['#1240e0','#e0243a','#11a36b','#ff7a1a','#8a3ffc','#0aa1c2','#b8860b','#d6337f','#4d5b7c','#2f9e44'];
const MODELS = ['claude-sonnet-4-5-20250929','claude-sonnet-5-5','claude-haiku-4-5-20251001','gemini-2.5-flash','qwen3.5-4b-32k-fast'];

/* ---------- réglages ---------- */
const S = {
  get(k, d=''){ try{ return localStorage.getItem('reu.'+k) ?? d }catch{ return d } },
  set(k, v){ try{ localStorage.setItem('reu.'+k, v) }catch{} }
};
const api = () => S.get('region','us') === 'eu' ? 'https://api.eu.assemblyai.com' : 'https://api.assemblyai.com';
const gw  = () => S.get('region','us') === 'eu' ? 'https://llm-gateway.eu.assemblyai.com' : 'https://llm-gateway.assemblyai.com';

/* ---------- IndexedDB ---------- */
let dbp;
function db(){
  return dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('reunion', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('meetings', {keyPath:'id'});
      d.createObjectStore('audio');
      d.createObjectStore('chunks', {autoIncrement:true});
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx(store, mode, fn){
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode), st = t.objectStore(store);
    let out; const r = fn(st);
    if (r) r.onsuccess = () => { out = r.result };
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('Stockage plein ?'));
  });
}
const put = (store, val, key) => tx(store, 'readwrite', st => st.put(val, key));
const get = (store, key) => tx(store, 'readonly', st => st.get(key));
const del = (store, key) => tx(store, 'readwrite', st => st.delete(key));
const all = store => tx(store, 'readonly', st => st.getAll());
const clear = store => tx(store, 'readwrite', st => st.clear());

async function saveMeeting(m){ await put('meetings', m); if (cur && cur.id === m.id) renderDetail(m); }

/* ---------- navigation ---------- */
let cur = null;
function show(v){
  document.querySelectorAll('.view').forEach(e => e.classList.toggle('on', e.id === 'v-'+v));
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.v === v || (v==='detail' && b.dataset.v==='list')));
  if (v === 'list') renderList();
  if (v !== 'detail') cur = null;
  scrollTo(0,0);
}
document.querySelectorAll('nav button').forEach(b => b.onclick = () => show(b.dataset.v));
$('#backBtn').onclick = () => show('list');

const fmt = ms => { const s = Math.floor(ms/1000), h = Math.floor(s/3600), m = Math.floor(s/60)%60, x = s%60;
  return (h ? h+':' : '') + String(m).padStart(2,'0') + ':' + String(x).padStart(2,'0'); };
const dateFr = t => new Date(t).toLocaleString('fr-FR', {weekday:'short', day:'numeric', month:'short', hour:'2-digit', minute:'2-digit'});

/* ---------- enregistrement ---------- */
let rec = null; // {mr, stream, ctx, start, paused, pausedMs, pauseAt, id, mime, raf, lock}
function pickMime(){
  const c = ['audio/mp4;codecs=mp4a.40.2','audio/webm;codecs=opus','audio/mp4','audio/webm','audio/ogg;codecs=opus'];
  for (const m of c) if (window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) return m;
  return '';
}
async function wake(){
  try{ if ('wakeLock' in navigator && rec) rec.lock = await navigator.wakeLock.request('screen'); }catch{}
}
document.addEventListener('visibilitychange', () => {
  if (rec && document.visibilityState === 'visible') wake();
});

$('#recBtn').onclick = async () => {
  if (rec) return stopRec();
  if (!window.MediaRecorder || !navigator.mediaDevices) return alertBox('Ce navigateur ne permet pas d\'enregistrer. Utilisez Safari (iPhone) ou Chrome (Android).');
  let stream;
  try{
    stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true, noiseSuppression:true, autoGainControl:true}});
  }catch(e){
    return alertBox('Le micro est refusé. Autorisez le micro pour cette application dans les réglages du téléphone, puis réessayez.');
  }
  const mime = pickMime();
  const mr = new MediaRecorder(stream, mime ? {mimeType:mime, audioBitsPerSecond:48000} : {});
  const id = 'r' + Date.now();
  rec = {mr, stream, id, mime: mr.mimeType || mime || 'audio/webm', start: Date.now(), pausedMs:0, pauseAt:0};
  S.set('pending', JSON.stringify({id, mime: rec.mime, title: $('#title').value.trim(), start: rec.start}));
  mr.ondataavailable = e => { if (e.data && e.data.size) put('chunks', {id, blob:e.data}).catch(()=>{}); };
  mr.onstop = () => finishRec();
  stream.getAudioTracks()[0].onended = () => { if (rec) { alertBox('Le micro a été coupé par le téléphone. L\'enregistrement est sauvegardé jusqu\'ici.'); stopRec(); } };
  mr.start(5000);
  // niveau sonore
  try{
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const an = ctx.createAnalyser(); an.fftSize = 512;
    ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Uint8Array(an.fftSize);
    rec.ctx = ctx;
    const tick = () => {
      if (!rec) return;
      an.getByteTimeDomainData(buf);
      let p = 0; for (const v of buf) p = Math.max(p, Math.abs(v-128));
      $('#lvl').style.width = Math.min(100, p*2) + '%';
      $('#timer').textContent = fmt(elapsed());
      rec.raf = requestAnimationFrame(tick);
    };
    tick();
  }catch{}
  rec.timerInt = setInterval(() => { if (rec) $('#timer').textContent = fmt(elapsed()); }, 500);
  wake();
  $('#recBtn').textContent = 'Terminer'; $('#recBtn').classList.add('live');
  $('#pauseBtn').hidden = false; $('#cancelBtn').hidden = false; $('#pauseBtn').textContent = 'Pause';
  $('#recover').hidden = true;
};
function elapsed(){ if (!rec) return 0; const now = rec.pauseAt || Date.now(); return now - rec.start - rec.pausedMs; }
$('#pauseBtn').onclick = () => {
  if (!rec) return;
  if (rec.mr.state === 'recording'){ rec.mr.pause(); rec.pauseAt = Date.now(); $('#pauseBtn').textContent = 'Reprendre'; $('#recBtn').classList.remove('live'); }
  else if (rec.mr.state === 'paused'){ rec.mr.resume(); rec.pausedMs += Date.now() - rec.pauseAt; rec.pauseAt = 0; $('#pauseBtn').textContent = 'Pause'; $('#recBtn').classList.add('live'); }
};
let cancelArm = 0;
$('#cancelBtn').onclick = () => {
  if (!rec) return;
  if (Date.now() - cancelArm > 4000){ cancelArm = Date.now(); $('#cancelBtn').textContent = 'Toucher encore pour annuler'; setTimeout(()=>{ $('#cancelBtn').textContent='Annuler' }, 4000); return; }
  rec.cancel = true; stopRec();
};
function stopRec(){
  if (!rec) return;
  rec.duration = elapsed();
  try{ if (rec.mr.state !== 'inactive') rec.mr.stop(); else finishRec(); }catch{ finishRec(); }
}
async function finishRec(){
  const r = rec; if (!r || r.done) return; r.done = true;
  rec = null;
  cancelAnimationFrame(r.raf); clearInterval(r.timerInt);
  r.stream.getTracks().forEach(t => t.stop());
  try{ r.ctx && r.ctx.close() }catch{}
  try{ r.lock && r.lock.release() }catch{}
  $('#recBtn').textContent = 'Démarrer'; $('#recBtn').classList.remove('live');
  $('#pauseBtn').hidden = true; $('#cancelBtn').hidden = true; $('#cancelBtn').textContent = 'Annuler';
  $('#timer').textContent = '00:00'; $('#lvl').style.width = '0';
  await new Promise(s => setTimeout(s, 300)); // laisse le dernier morceau s'écrire
  if (r.cancel){ await clear('chunks'); S.set('pending',''); return; }
  await assemble({id:r.id, mime:r.mime, title:$('#title').value.trim(), start:r.start, duration:r.duration});
  $('#title').value = '';
}
async function assemble(p){
  const chunks = (await all('chunks')).filter(c => c.id === p.id).map(c => c.blob);
  if (!chunks.length){ await clear('chunks'); S.set('pending',''); return alertBox('Aucun son n\'a été enregistré.'); }
  const blob = new Blob(chunks, {type: p.mime.split(';')[0]});
  const m = {id:p.id, title: p.title || 'Réunion du ' + dateFr(p.start), date:p.start, duration:p.duration || 0, mime: blob.type, size: blob.size, stage:'upload', speakers:{}};
  await put('audio', blob, m.id);
  await put('meetings', m);
  await clear('chunks'); S.set('pending','');
  openMeeting(m.id);
  process(m.id);
}

/* reprise après fermeture */
async function checkRecover(){
  const p = S.get('pending'); if (!p) return;
  const chunks = await all('chunks');
  if (!chunks.length){ S.set('pending',''); return; }
  $('#recover').hidden = false;
  $('#recoverBtn').onclick = async () => { $('#recover').hidden = true; const o = JSON.parse(p); await assemble({...o, duration:0}); };
  $('#dropBtn').onclick = async () => { $('#recover').hidden = true; await clear('chunks'); S.set('pending',''); };
}

/* import */
$('#importBtn').onclick = () => $('#file').click();
$('#file').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  const id = 'f' + Date.now();
  const m = {id, title: $('#title').value.trim() || f.name.replace(/\.[^.]+$/, ''), date: f.lastModified || Date.now(), duration:0, mime: f.type, size: f.size, stage:'upload', speakers:{}};
  await put('audio', f, id); await put('meetings', m);
  $('#title').value = ''; e.target.value = '';
  openMeeting(id); process(id);
};

/* ---------- AssemblyAI ---------- */
async function call(url, opts = {}){
  const key = S.get('key');
  if (!key) throw new Error('Clé API manquante : ajoutez-la dans Réglages.');
  let r;
  try{ r = await fetch(url, {...opts, headers:{authorization:key, ...(opts.headers||{})}}); }
  catch(e){ throw new Error('Pas de connexion Internet (ou service injoignable). Réessayez quand le réseau revient.'); }
  let body = null; try{ body = await r.json() }catch{}
  if (!r.ok){
    let msg = body && (body.error && body.error.message || body.error || body.message || body.detail);
    if (!msg) msg = 'Erreur ' + r.status;
    const det = body && ((body.metadata && body.metadata.errors) || (body.error && body.error.metadata && body.error.metadata.errors) || body.errors);
    if (det) msg = (typeof msg === 'object' ? JSON.stringify(msg) : msg) + ' : ' + (typeof det === 'string' ? det : JSON.stringify(det)).slice(0, 300);
    const err = new Error(r.status === 401 ? 'Clé API refusée. Vérifiez-la dans Réglages.' : String(typeof msg === 'object' ? JSON.stringify(msg) : msg));
    err.status = r.status; throw err;
  }
  return body;
}
const running = new Set();
async function process(id){
  if (running.has(id)) return; running.add(id);
  try{
    let m = await get('meetings', id);
    if (!m) return;
    m.error = ''; await saveMeeting(m);
    if (m.stage === 'upload'){
      status(m, 'Envoi de l\'audio…');
      const blob = await get('audio', id);
      const up = await call(api() + '/v2/upload', {method:'POST', body: blob, headers:{'content-type':'application/octet-stream'}});
      m.uploadUrl = up.upload_url; m.stage = 'submit'; await saveMeeting(m);
    }
    if (m.stage === 'submit'){
      status(m, 'Démarrage de la transcription…');
      const lang = S.get('lang','fr'), n = parseInt(S.get('nspk',''), 10);
      const body = {audio_url: m.uploadUrl, speaker_labels: true, punctuate: true, format_text: true};
      if (lang === 'auto') body.language_detection = true; else body.language_code = lang;
      if (n > 1) body.speakers_expected = n;
      let t;
      try{ t = await call(api() + '/v2/transcript', {method:'POST', body: JSON.stringify(body), headers:{'content-type':'application/json'}}); }
      catch(e){
        if (e.status !== 400) throw e;
        delete body.speakers_expected; delete body.language_code; body.language_detection = true;
        t = await call(api() + '/v2/transcript', {method:'POST', body: JSON.stringify(body), headers:{'content-type':'application/json'}});
      }
      m.tid = t.id; m.stage = 'poll'; await saveMeeting(m);
    }
    if (m.stage === 'poll'){
      const t0 = Date.now();
      for (;;){
        const t = await call(api() + '/v2/transcript/' + m.tid);
        if (t.status === 'completed'){
          m.utt = (t.utterances && t.utterances.length ? t.utterances : [{speaker:'A', start:0, end:0, text:t.text || ''}])
            .map(u => ({s:u.speaker, a:u.start, b:u.end, t:u.text}));
          if (!m.duration && t.audio_duration) m.duration = t.audio_duration * 1000;
          for (const u of m.utt) if (!(u.s in m.speakers)) m.speakers[u.s] = '';
          m.stage = 'summary'; await saveMeeting(m); break;
        }
        if (t.status === 'error') throw new Error('Transcription impossible : ' + (t.error || 'erreur inconnue'));
        status(m, 'Transcription en cours… (' + fmt(Date.now() - t0) + ') Vous pouvez quitter cet écran, elle continue.');
        await new Promise(s => setTimeout(s, 5000));
      }
    }
    if (m.stage === 'summary'){
      m.noai = true; m.msg = ''; m.stage = 'done'; // résumé automatique désactivé : bouton Claude dans l'onglet Résumé
      await saveMeeting(m);
    }
  }catch(e){
    const m = await get('meetings', id);
    if (m){ m.error = e.message || String(e); await saveMeeting(m); }
  }finally{ running.delete(id); }
}
function status(m, txt){ m.msg = txt; if (cur && cur.id === m.id) renderDetail(m); }
const name = (m, s) => (m.speakers && m.speakers[s]) || ('Intervenant ' + s);
function transcriptText(m){ return (m.utt||[]).map(u => '[' + fmt(u.a) + '] ' + name(m, u.s) + ' : ' + u.t).join('\n'); }
function prompt(m){
  return 'Tu es un assistant qui rédige des comptes rendus de réunion professionnels, en français.\n' +
  'Voici la transcription d\'une réunion intitulée « ' + m.title + ' » (' + dateFr(m.date) + '). Les intervenants sont identifiés par leur voix ; ' +
  'certains noms peuvent être génériques (« Intervenant A »). Si un intervenant se présente ou est appelé par son prénom, indique-le entre parenthèses.\n\n' +
  'Rédige le compte rendu en texte simple, avec exactement ces rubriques, chacune sur une ligne commençant par « ## » :\n' +
  '## En bref (3 à 5 phrases)\n## Points abordés (liste à puces « - »)\n## Décisions prises\n## Actions à mener (« - Qui : quoi — échéance » si mentionnée)\n## Questions en suspens\n' +
  'N\'invente rien : si une rubrique est vide, écris « Aucune ». Pas de gras, pas de tableau.\n\nTRANSCRIPTION :\n' + transcriptText(m);
}
async function summarize(m){
  let last;
  const tries = [];
  for (const model of MODELS) tries.push({model, max_tokens: 2000}, {model});
  for (const t of tries){
    try{
      const r = await call(gw() + '/v1/chat/completions', {method:'POST', headers:{'content-type':'application/json'},
        body: JSON.stringify({...t, messages:[{role:'user', content: prompt(m)}]})});
      const c = r && r.choices && r.choices[0] && r.choices[0].message && r.choices[0].message.content;
      const txt = Array.isArray(c) ? c.map(x => x.text || '').join('') : c;
      if (txt) return String(txt).trim();
    }catch(e){ last = e; if (e.status === 401 || e.status === 402 || e.status === 403) break; }
  }
  if (last && /access/i.test(last.message)){ const e = new Error('NOAI'); e.noai = true; throw e; }
  throw new Error('Transcription prête, mais le résumé n\'a pas pu être créé (' + (last ? last.message : 'réponse vide') + '). Touchez « Réessayer » ou « Copier pour Claude ».');
}

/* ---------- écrans ---------- */
async function renderList(){
  const ms = (await all('meetings')).sort((a,b) => b.date - a.date);
  const L = $('#list'); L.textContent = '';
  if (!ms.length){ L.innerHTML = '<p class="hint">Aucune réunion pour l\'instant. Lancez un enregistrement depuis l\'onglet « Enregistrer ».</p>'; return; }
  for (const m of ms){
    const b = document.createElement('button'); b.className = 'card';
    const t = document.createElement('div'); t.className = 't'; t.textContent = m.title;
    const s = document.createElement('div'); s.className = 's';
    s.textContent = dateFr(m.date) + (m.duration ? ' · ' + fmt(m.duration) : '') + ' · ' + (m.error ? 'À reprendre' : m.stage === 'done' ? 'Terminé' : 'En cours…');
    b.append(t, s); b.onclick = () => openMeeting(m.id); L.append(b);
  }
}
async function openMeeting(id){
  const m = await get('meetings', id); if (!m) return;
  show('detail'); cur = m; renderDetail(m);
}
let tab = 'act';
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => { tab = b.dataset.tab; cur && renderDetail(cur); });
function btn(label, fn, primary){ const b = document.createElement('button'); b.textContent = label; if (primary) b.className = 'primary'; b.onclick = fn; return b; }
function renderDetail(m){
  cur = m;
  $('#dTitle').textContent = m.title;
  $('#dMeta').textContent = dateFr(m.date) + (m.duration ? ' · durée ' + fmt(m.duration) : '') + (m.utt ? ' · ' + Object.keys(m.speakers).length + ' voix détectée(s)' : '');
  const st = $('#dStatus');
  if (m.error){ st.hidden = false; st.className = 'status err'; st.textContent = m.error; }
  else if (m.stage !== 'done'){ st.hidden = false; st.className = 'status'; st.textContent = m.msg || 'En attente…'; }
  else st.hidden = true;
  const A = $('#dActions'); A.textContent = '';
  if (m.error) A.append(btn('Réessayer', () => process(m.id), true));
  if (m.utt){
    A.append(btn('Envoyer le texte', () => shareFile(new Blob([fullText(m)], {type:'text/plain'}), safe(m.title) + '.txt', 'text/plain'), true));
    A.append(btn('Copier le texte', () => copy(fullText(m))));
  }
  const isM4a = /mp4|m4a|aac/.test(m.mime || '');
  const mp = mp3Ready.get(m.id);
  const audioBox = document.createElement('div'); audioBox.style.cssText = 'flex-basis:100%;display:flex;flex-wrap:wrap;gap:10px';
  if (mp){
    const mb = Math.round(mp.blob.size / 1e6) || 1;
    audioBox.append(btn('Envoyer l\'audio (' + mb + ' Mo)', () => shareFile(mp.blob, safe(m.title) + '.mp3', 'audio/mpeg'), true));
    const parts = splitParts(mp);
    if (parts.length > 1){
      const h = document.createElement('div'); h.className = 'hint'; h.style.flexBasis = '100%';
      h.textContent = 'Trop gros pour un seul mail Gmail (25 Mo max). Pour Gmail, envoyez un mail par partie :';
      audioBox.append(h);
      parts.forEach((pb, i) => audioBox.append(btn('Partie ' + (i+1) + '/' + parts.length + ' (' + (Math.round(pb.size/1e6) || 1) + ' Mo)', () => shareFile(pb, safe(m.title) + ' - partie ' + (i+1) + '.mp3', 'audio/mpeg'))));
    }
  } else {
    const ab = btn(converting.has(m.id) ? 'Préparation…' : 'Préparer l\'audio à envoyer', async () => {
      if (converting.has(m.id)) return;
      converting.add(m.id);
      try{
        const src = await get('audio', m.id);
        if (!src) throw new Error('Audio introuvable sur ce téléphone.');
        const r = await toMp3(m.id, src, (pc, np) => { const b = document.getElementById('mp3btn'); if (b) b.textContent = 'Préparation… ' + pc + ' %' + (np ? ' (' + np + ' morceaux)' : '') + ' — gardez l\'écran ouvert'; }, m.duration);
        mp3Ready.set(m.id, r); converting.delete(m.id);
        alertBox('Audio prêt : touchez « Envoyer l\'audio »', true);
      }catch(e){
        alertBox('Préparation interrompue (' + (e.message || e) + '). Touchez à nouveau : elle reprend où elle s\'était arrêtée.');
      }finally{ converting.delete(m.id); if (cur && cur.id === m.id) renderDetail(cur); }
    }, true);
    ab.id = 'mp3btn';
    audioBox.append(ab);
    const h = document.createElement('div'); h.className = 'hint'; h.style.flexBasis = '100%';
    h.textContent = 'L\'audio est converti en MP3 (lisible partout, WhatsApp et mail), environ 11 Mo par heure. Comptez une à deux minutes par heure de réunion.';
    audioBox.append(h);
  }
  if (!mp && /mp4|m4a|aac/.test(m.mime || '') && (m.size || 0) > 24e6){
    const rp = rawParts.get(m.id);
    if (!rp) audioBox.append(btn('Découper en parties (immédiat, sans conversion)', async () => {
      const src = await get('audio', m.id); if (!src) return;
      const parts = await audioPieces(src, 20e6, true);
      if (parts.length < 2) return alertBox('Découpage impossible pour ce fichier. Utilisez « Préparer l\'audio à envoyer ».');
      rawParts.set(m.id, parts); renderDetail(m); alertBox('Prêt : envoyez chaque partie (un mail par partie).', true);
    }, true));
    else rp.forEach((pb, i) => audioBox.append(btn('Partie ' + (i+1) + '/' + rp.length + ' (' + Math.round(pb.size/1e6) + ' Mo)', () => shareFile(pb, safe(m.title) + ' - partie ' + (i+1) + '.m4a', 'audio/mp4'), true)));
  }
  audioBox.append(btn('Enregistrer l\'audio sur le téléphone', async () => {
    const r = mp3Ready.get(m.id);
    const b = r ? r.blob : await get('audio', m.id); if (!b) return;
    dl(b, safe(m.title) + (r ? '.mp3' : ext(b.type)));
    alertBox('Enregistré dans « Téléchargements ». Dans Gmail : trombone, « Joindre un fichier », puis Téléchargements.', true);
  }));
  A.append(audioBox);
  if (!mp && !converting.has(m.id)) get('audio', m.id + '#mp3b').then(r => { if (r && r.blob){ mp3Ready.set(m.id, r); if (cur && cur.id === m.id) renderDetail(cur); } }).catch(()=>{});
  let armed = 0;
  const d = btn('Supprimer', async () => {
    if (Date.now() - armed > 4000){ armed = Date.now(); d.textContent = 'Confirmer la suppression'; return; }
    await del('meetings', m.id); await del('audio', m.id); for (const k of ['#mp3','#mp3part','#mp3b','#mp3bpart']) await del('audio', m.id + k).catch(()=>{}); show('list');
  }); A.append(d);
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  $('#t-sum').hidden = tab !== 'sum'; $('#t-tr').hidden = tab !== 'tr'; $('#t-spk').hidden = tab !== 'spk';
  $('#t-act').hidden = tab !== 'act';
  const H = {fmt, name, copy, save: x => put('meetings', x).catch(()=>{})};
  if (tab === 'act'){
    const AB = $('#t-act');
    if (!m.utt) AB.textContent = 'Le plan d\'action apparaîtra ici après la transcription.';
    else { try{ window.ReuInsights.render(m, AB, H); }catch(e){ AB.textContent = 'Plan d\'action indisponible pour cette réunion.'; } }
  }
  // résumé
  const S1 = $('#t-sum'); S1.textContent = '';
  if (m.summary){
    for (const line of m.summary.split('\n')){
      const h = line.match(/^#{1,4}\s*(.*)$/);
      const el = document.createElement(h ? 'h3' : 'div');
      el.textContent = h ? h[1].replace(/\*\*/g,'') : line.replace(/\*\*/g,'');
      S1.append(el);
    }
  } else if (m.noai) claudeBox(m, S1);
  else S1.textContent = m.utt ? 'Le résumé n\'est pas encore prêt.' : 'Le résumé apparaîtra ici après la transcription.';
  if (m.summary && m.utt){ const r = document.createElement('p'); const b = btn('Refaire le résumé avec Claude', () => { m.summary = ''; m.noai = true; renderDetail(m); }); r.append(b); S1.append(r); }
  // transcription
  const T = $('#t-tr'); T.textContent = '';
  if (!m.utt) T.textContent = 'La transcription apparaîtra ici.';
  const keys = Object.keys(m.speakers || {});
  for (const u of m.utt || []){
    const p = document.createElement('p'); p.className = 'utt';
    const tm = document.createElement('time'); tm.textContent = fmt(u.a);
    const b = document.createElement('b'); b.textContent = name(m, u.s) + ' :'; b.style.color = COLORS[keys.indexOf(u.s) % COLORS.length];
    p.append(tm, b, document.createTextNode(' ' + u.t)); T.append(p);
  }
  // intervenants
  const K = $('#spkList'); K.textContent = '';
  for (const [i, s] of keys.entries()){
    const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = COLORS[i % COLORS.length];
    const inp = document.createElement('input'); inp.value = m.speakers[s] || ''; inp.placeholder = 'Intervenant ' + s; inp.dataset.s = s;
    const first = (m.utt.find(u => u.s === s) || {}).t || '';
    inp.title = first; inp.setAttribute('aria-label', 'Nom de l\'intervenant ' + s);
    const hint = document.createElement('div'); hint.className = 'hint'; hint.style.gridColumn = '2'; hint.textContent = '« ' + first.slice(0, 90) + (first.length > 90 ? '…' : '') + ' »';
    K.append(dot, inp, document.createElement('span'), hint);
  }
  $('#saveSpk').hidden = !keys.length;
}
$('#saveSpk').onclick = async () => {
  if (!cur) return;
  const m = await get('meetings', cur.id);
  document.querySelectorAll('#spkList input').forEach(i => { m.speakers[i.dataset.s] = i.value.trim(); });
  m.stage = 'summary'; m.summary = ''; await saveMeeting(m); tab = 'sum'; renderDetail(m); process(m.id);
};
function claudeBox(m, box){
  const p1 = document.createElement('p'); p1.style.marginTop = '0';
  p1.textContent = 'Votre compte AssemblyAI gratuit ne fait pas le résumé automatique. Claude peut le faire en deux gestes :';
  const a = document.createElement('a'); a.className = 'btn'; a.href = 'https://claude.ai/new'; a.target = '_blank'; a.rel = 'noopener';
  a.textContent = '1. Copier la réunion et ouvrir Claude';
  a.style.cssText = 'display:inline-flex;align-items:center;background:var(--blue);color:#fff;border-color:var(--blue);text-decoration:none;font-weight:600';
  a.onclick = () => { const t = prompt(m); try{ navigator.clipboard.writeText(t).catch(()=>{}); }catch{} };
  const p2 = document.createElement('p'); p2.className = 'hint'; p2.textContent = 'Dans Claude, appuyez longuement dans la zone de message, choisissez « Coller », puis envoyez. Copiez ensuite la réponse de Claude.';
  const lab = document.createElement('label'); lab.textContent = '2. Collez ici le compte rendu de Claude'; lab.htmlFor = 'pasteSum';
  const ta = document.createElement('textarea'); ta.id = 'pasteSum'; ta.rows = 6; ta.placeholder = 'Appuyez longuement ici puis « Coller »';
  const ok = btn('Enregistrer le compte rendu', async () => {
    const v = ta.value.trim(); if (!v) return alertBox('Collez d\'abord la réponse de Claude.');
    const x = await get('meetings', m.id); x.summary = v; x.noai = false; x.error = ''; x.stage = 'done'; await saveMeeting(x); alertBox('Compte rendu enregistré', true);
  }, true);
  const r = document.createElement('p'); r.append(ok);
  box.append(p1, a, p2, lab, ta, r);
}
function planText(m){ try{ return window.ReuInsights.text(m, {fmt, name}) + '\n\n'; }catch{ return ''; } }
function fullText(m){
  return m.title + '\n' + dateFr(m.date) + (m.duration ? ' · ' + fmt(m.duration) : '') + '\n\n' +
    planText(m) + (m.summary ? 'COMPTE RENDU\n' + m.summary + '\n\n' : '') + 'TRANSCRIPTION\n' + transcriptText(m) + '\n';
}
const safe = s => (s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 _-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'reunion');
const ext = t => /mp4|m4a|aac/.test(t) ? '.m4a' : /ogg/.test(t) ? '.ogg' : /mpeg|mp3/.test(t) ? '.mp3' : /wav/.test(t) ? '.wav' : '.webm';
const mp3Ready = new Map(), converting = new Set(), rawParts = new Map();
async function shareFile(blob, fname, type, title){
  const t0 = (type || blob.type || 'application/octet-stream').split(';')[0];
  const cands = [[fname, t0]];
  if (t0 === 'audio/mp4') cands.unshift([fname, 'audio/x-m4a']), cands.push([fname.replace(/\.\w+$/, '.mp4'), 'video/mp4']);
  if (t0 === 'audio/webm') cands.push([fname.replace(/\.\w+$/, '.weba'), 'audio/webm'], [fname, 'video/webm']);
  let f = new File([blob], fname, {type: t0});
  try{
    if (navigator.canShare) for (const [n, t] of cands){
      const g = new File([blob], n, {type: t});
      if (navigator.canShare({files:[g]})){
        if (blob.size > 24e6) alertBox('Fichier de ' + Math.round(blob.size/1e6) + ' Mo : trop gros pour une pièce jointe Gmail (25 Mo). Préférez WhatsApp ou « Enregistrer sur le téléphone ».');
        await navigator.share({files:[g]}); return; // fichier seul : avec un titre ou un texte, Gmail ignore parfois la pièce jointe
      }
    }
  }catch(e){ if (e && e.name === 'AbortError') return; }
  dl(f, fname); alertBox('Fichier enregistré dans « Téléchargements ». Dans Gmail, touchez le trombone puis « Joindre un fichier ».', true);
}
/* Conversion MP3 : dans un worker, avec reprise si l'application est fermée en cours de route */
/* Découpe le fichier d'origine en morceaux décodables séparément (le navigateur refuse de
   décoder d'un coup une réunion de plusieurs heures). WebM : en-tête + groupes de « clusters ».
   MP4 fragmenté : en-tête (ftyp+moov) + groupes de fragments (moof+mdat). */
/* remet l'horloge de chaque partie à zéro (sinon la partie 2 « commence » à 1 h 35 dans certains lecteurs) */
function rebaseTfdt(b){
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength); let base = null;
  const walk = (off, end) => {
    while (off + 8 <= end){
      const size = dv.getUint32(off), type = String.fromCharCode(b[off+4],b[off+5],b[off+6],b[off+7]);
      if (size < 8 || off + size > end) return;
      if (type === 'moof' || type === 'traf') walk(off + 8, off + size);
      else if (type === 'tfdt'){
        const v = b[off+8], p = off + 12;
        const t = v === 1 ? Number(dv.getBigUint64(p)) : dv.getUint32(p);
        if (base === null) base = t;
        if (v === 1) dv.setBigUint64(p, BigInt(t - base)); else dv.setUint32(p, t - base);
      }
      off += size;
    }
  };
  walk(0, b.length);
  return b;
}
async function audioPieces(blob, target, rebase){
  const u8 = new Uint8Array(await blob.arrayBuffer());
  const n = u8.length, pieces = [];
  const isMp4 = n > 8 && String.fromCharCode(u8[4],u8[5],u8[6],u8[7]) === 'ftyp';
  if (isMp4){
    const dv = new DataView(u8.buffer); let off = 0, initEnd = 0; const frags = [];
    while (off + 8 <= n){
      let size = dv.getUint32(off); const type = String.fromCharCode(u8[off+4],u8[off+5],u8[off+6],u8[off+7]);
      if (size === 1 && off + 16 <= n) size = Number(dv.getBigUint64(off + 8)); else if (size === 0) size = n - off;
      if (size < 8) break;
      if (type === 'moof') frags.push(off); else if (!frags.length) initEnd = off + size;
      off += size;
    }
    if (!frags.length || !initEnd) return [blob];
    const init = blob.slice(0, initEnd); let start = frags[0];
    for (let i = 1; i <= frags.length; i++){
      const end = i < frags.length ? frags[i] : n;
      if (end - start >= target || i === frags.length){ pieces.push(new Blob([init, rebase ? rebaseTfdt(u8.slice(start, end)) : blob.slice(start, end)], {type: blob.type})); start = end; }
    }
    return pieces;
  }
  if (n > 4 && u8[0] === 0x1A && u8[1] === 0x45 && u8[2] === 0xDF && u8[3] === 0xA3){
    const cl = []; // débuts de clusters (ID 1F 43 B6 75, suivi d'une taille puis d'un Timecode E7)
    for (let i = 0; i + 6 < n; i++){
      if (u8[i] === 0x1F && u8[i+1] === 0x43 && u8[i+2] === 0xB6 && u8[i+3] === 0x75){
        const b0 = u8[i+4]; let len = 1; while (len <= 8 && !(b0 & (0x80 >> (len - 1)))) len++;
        if (len <= 8 && u8[i + 4 + len] === 0xE7){ cl.push(i); }
      }
    }
    if (cl.length < 2) return [blob];
    const head = blob.slice(0, cl[0]); let start = cl[0];
    for (let i = 1; i <= cl.length; i++){
      const end = i < cl.length ? cl[i] : n;
      if (end - start >= target || i === cl.length){ pieces.push(new Blob([head, blob.slice(start, end)], {type: blob.type})); start = end; }
    }
    return pieces;
  }
  return [blob];
}
async function toMp3(id, blob, onProg, durMs){
  const done = await get('audio', id + '#mp3b'); if (done && done.blob) return done;
  onProg(0);
  const target = durMs > 0 ? Math.max(1e6, blob.size * 600000 / durMs) : 4e6; // ~10 min par morceau
  const pieces = await audioPieces(blob, target);
  onProg(0, pieces.length);
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx; try{ ctx = new AC({sampleRate:16000}); }catch{ ctx = new AC(); }
  const empty = () => ({piece:0, n:pieces.length, cuts:[], blob:new Blob([], {type:'audio/mpeg'})});
  let prog = (await get('audio', id + '#mp3bpart')) || empty();
  if (prog.n !== pieces.length || !(prog.piece >= 0)) prog = empty();
  let lock; try{ lock = await navigator.wakeLock.request('screen'); }catch{}
  const w = new Worker('mp3-worker.js?v=3');
  try{
    w.postMessage({type:'start', rate: 16000, kbps: 24});
    while (prog.piece < pieces.length){
      let buf;
      try{
        const ab = await pieces[prog.piece].arrayBuffer();
        buf = await new Promise((res, rej) => { const to = setTimeout(() => rej(new Error('trop long')), 120000); const ok = v => { clearTimeout(to); res(v); }, ko = e => { clearTimeout(to); rej(e); }; const pr = ctx.decodeAudioData(ab, ok, ko); if (pr && pr.then) pr.then(ok, ko); });
      }catch(e){ throw new Error('lecture de l\'audio impossible (morceau ' + (prog.piece + 1) + '/' + pieces.length + ', ' + (e && e.message || e) + ')'); }
      const src = buf.getChannelData(0), ratio = buf.sampleRate / 16000;
      let pcm;
      if (ratio === 1) pcm = src.slice();
      else { const k = Math.floor(src.length / ratio); pcm = new Float32Array(k);
        for (let i = 0; i < k; i++){ const a0 = Math.floor(i * ratio), a1 = Math.min(src.length, Math.floor((i + 1) * ratio)); let sum = 0; for (let j = a0; j < a1; j++) sum += src[j]; pcm[i] = a1 > a0 ? sum / (a1 - a0) : 0; } }
      buf = null;
      const part = await new Promise((res, rej) => {
        w.onmessage = e => e.data.type === 'error' ? rej(new Error(e.data.message)) : res(e.data);
        w.onerror = e => rej(new Error(e.message || 'erreur de conversion'));
        w.postMessage({type:'data', pcm, end: 0}, [pcm.buffer]);
      });
      prog = {piece: prog.piece + 1, n: pieces.length, cuts: prog.cuts.concat(prog.blob.size), blob: new Blob([prog.blob, part.data], {type:'audio/mpeg'})};
      onProg(Math.round(prog.piece / pieces.length * 100), pieces.length);
      if (prog.piece < pieces.length) await put('audio', prog, id + '#mp3bpart').catch(()=>{});
    }
    const r = {blob: prog.blob, cuts: prog.cuts};
    await put('audio', r, id + '#mp3b').catch(()=>{});
    await del('audio', id + '#mp3bpart').catch(()=>{});
    return r;
  } finally { w.terminate(); try{ ctx.close(); }catch{} try{ lock && lock.release(); }catch{} }
}
/* découpe en morceaux de moins de 24 Mo, aux frontières des segments MP3 (chacun lisible seul) */
function splitParts(r, max = 24e6){
  if (r.blob.size <= max) return [r.blob];
  const cuts = (r.cuts || []).filter(c => c > 0).concat(r.blob.size);
  const out = []; let start = 0, lastOk = 0;
  for (const c of cuts){
    if (c - start > max && lastOk > start){ out.push(r.blob.slice(start, lastOk, 'audio/mpeg')); start = lastOk; }
    lastOk = c;
  }
  out.push(r.blob.slice(start, r.blob.size, 'audio/mpeg'));
  return out;
}
function dl(blob, fname){ const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fname; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000); }
async function copy(t){
  try{ await navigator.clipboard.writeText(t); alertBox('Copié !', true); }
  catch{ const ta = document.createElement('textarea'); ta.value = t; document.body.append(ta); ta.select(); try{ document.execCommand('copy'); alertBox('Copié !', true); }catch{ alertBox('Copie impossible sur ce téléphone.'); } ta.remove(); }
}
let boxT;
function alertBox(t, ok){
  let b = $('#toast');
  if (!b){ b = document.createElement('div'); b.id = 'toast'; b.setAttribute('role','status');
    b.style.cssText = 'position:fixed;left:16px;right:16px;bottom:calc(84px + env(safe-area-inset-bottom));padding:14px;border-radius:12px;z-index:9;font-weight:600;text-align:center'; document.body.append(b); }
  b.style.background = ok ? '#11a36b' : '#10131c'; b.style.color = '#fff'; b.textContent = t; b.hidden = false;
  clearTimeout(boxT); boxT = setTimeout(() => { b.hidden = true }, ok && t.length < 40 ? 1800 : 7000);
}

/* ---------- réglages UI ---------- */
function loadSet(){
  $('#key').value = S.get('key'); $('#lang').value = S.get('lang','fr'); $('#nspk').value = S.get('nspk',''); $('#region').value = S.get('region','us');
  $('#needKey').hidden = !!S.get('key');
}
$('#saveSet').onclick = () => {
  S.set('key', $('#key').value.trim()); S.set('lang', $('#lang').value); S.set('nspk', $('#nspk').value); S.set('region', $('#region').value);
  loadSet(); alertBox('Réglages enregistrés', true);
};
$('#testKey').onclick = async () => {
  S.set('key', $('#key').value.trim()); S.set('region', $('#region').value); loadSet();
  const st = $('#setStatus'); st.hidden = false; st.className = 'status'; st.textContent = 'Test en cours…';
  try{ await call(api() + '/v2/transcript?limit=1'); st.textContent = 'La clé fonctionne. Vous êtes prêt(e) !'; }
  catch(e){ st.className = 'status err'; st.textContent = e.message; }
};

/* ---------- démarrage ---------- */
loadSet();
checkRecover();
all('meetings').then(async ms => {
  for (const m of ms) if (m.utt && (m.stage === 'summary' || /résumé/.test(m.error || ''))){ m.error = ''; m.stage = 'done'; m.noai = !m.summary; await put('meetings', m); }
  ms.filter(m => m.stage !== 'done' && !m.error && !m.utt).forEach(m => process(m.id));
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', {updateViaCache:'none'}).catch(()=>{});
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(()=>{});
}
