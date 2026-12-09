/* Repérage automatique (sur le téléphone, sans service externe) :
   actions à mener, décisions, points importants, à partir de la transcription. */
(function(){
'use strict';
const JOURS = 'lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche';
const MOIS = 'janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre';
const RE_DEADLINE = new RegExp('((?:d\'ici|avant|pour|dès|jusqu\'à|au plus tard)\\s+(?:le\\s+|la\\s+|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|demain|ce soir|cette semaine|la semaine prochaine|la fin\\s+(?:de la semaine|du mois|de l\'année)|fin\\s+\\w+|\\d{1,2})[^,.;!?]{0,25})|\\b(demain|ce soir|cet après-midi|la semaine prochaine|le mois prochain|en fin de semaine|fin du mois|(?:' + JOURS + ')(?:\\s+prochain)?(?:\\s+\\d{1,2})?|le\\s+\\d{1,2}(?:er)?(?:\\s+(?:' + MOIS + '))?|\\d{1,2}\\s*h(?:\\d{2})?)\\b', 'i');
const RE_ACTION = /\b(il (?:nous )?faut|il faudra(?:it)?|faut que|faudrait|(?:on|nous|je|tu|vous|il|elle) (?:doi[st]|devons|devez|devr(?:a|ais|ait|ons|iez|ez|ai))|je vais|on va|nous allons|tu vas|vous allez|je m'en (?:occupe|charge)|je m'occupe|je me charge|tu te charges|vous vous chargez|tu t'en occupes|vous vous en occupez|qui s'en (?:occupe|charge)|(?:tu|vous) (?:peux|pouvez|pourrais|pourriez)|(?:peux|pouvez|pourrais|pourriez)-(?:tu|vous)|merci de|n'oublie(?:z)? pas|pense(?:z)? à|à faire|prochaine étape|action|je (?:t'|vous |lui |leur )?(?:envoie|enverrai|transmets|transmettrai|prépare|préparerai|rappelle|rappellerai|relance|relancerai|regarde|regarderai|vérifie|vérifierai)|je reviens vers|on se (?:revoit|recale|retrouve|rappelle)|(?:planifier|organiser|programmer|caler|fixer) (?:une|un|la|le)\s+(?:réunion|rendez-vous|point|rdv))\b/i;
const RE_VERBES = /\b(envoy|prépar|relanc|contact|appel|rédig|valid|vérifi|organis|planifi|fini|termin|livr|mettre à jour|mettre en place|transmet|partag|réserv|command|factur|sign|corrig|présent|chiffr|lanc|rappel)/i;
const RE_SUBJ_VERB = /\b(?:je|j'|tu|vous|on|nous)\s+(?:(?:le|la|les|lui|leur|nous|vous|me|te|en|y|t'|m'|l'|ne|n')\s*){0,2}(?:envo|prépar|relanc|contact|appel|rédig|vérifi|organis|planifi|termin|livr|transmet|partag|réserv|command|factur|corrig|présent|chiffr|rappel|fais|ferai|feras|ferez|finis|finiras)/i;
const RE_COMMIT = /^(?:oui|ok|d'accord|ça marche|pas de souci|pas de problème|c'est noté|noté|entendu|bien sûr|sans problème|je m'en (?:occupe|charge)|je m'occupe|je me charge|je (?:le|la|les) fais|c'est possible|je peux)/i;
const RE_DECISION = /\b(on (?:a |avait )?(?:décidé|convenu|tranché|validé|retenu|acté|choisi)|c'est (?:décidé|acté|validé|d'accord|bon pour moi|ok pour moi)|(?:c'est )?acté|on valide|je valide|on part sur|on retient|on garde|on abandonne|on arrête|on reporte|d'accord pour|on est d'accord|on se met d'accord|ça marche pour|validé|adopté|approuvé|décision)\b/i;
const RE_IMPORTANT = /\b(important|essentiel|primordial|crucial|prioritaire|priorité|urgent|urgence|impératif|attention|problème|souci|risque|bloquant|bloque|retard|objectif|enjeu|budget|coût|chiffre d'affaires|client|deadline|échéance|il ne faut pas|surtout|absolument|retenir|le point clé|l'essentiel|en résumé|pour résumer|conclusion)\b/i;
const RE_QUESTION_OPEN = /\b(on verra|à voir|à confirmer|à définir|à préciser|en suspens|pas encore décidé|on n'a pas (?:encore )?tranché|je ne sais pas encore|il reste à)\b/i;
const STOP = new Set(('a à afin ai aie aient aies ait alors as au aucun aura aurai aurais aurait aussi autre aux avais avait avant avec avez avoir avons bah ben bien bon c ça car ce ceci cela celle celles celui cependant ces cet cette ceux chaque chez ci comme comment d dans de des deux dire dit dois doit donc dont du elle elles en encore enfin entre es est et étaient était été être eu eux fait faire fais faut font hein ici il ils j je jusqu l la là le les leur leurs lui m ma mais me même mes moi mon n ne ni non nos notre nous o on ont ou où oui par parce pas peu peut peux plus pour pourquoi qu quand que quel quelle quelque qui quoi s sa sans se ses si sien soit son sont sous suis sur t ta te tes toi ton tous tout toute toutes très tu un une va vais vas voilà vos votre vous vu y euh voila alors donc ok okay merci bonjour truc chose choses faire fait vraiment juste peu beaucoup trop déjà après avant maintenant aujourd hui oui non voilà effectivement exactement bref ouais là ça c est était veux veut voudrais pense crois sais savoir dire dis dit va vont aller allez allons fois cas niveau part côté').split(' '));

function sentences(text){
  return (text.match(/[^.!?…]+[.!?…]*/g) || [text]).map(s => s.trim()).filter(s => s.split(/\s+/).length >= 3);
}
const clean = s => s.replace(/^(?:(?:alors|donc|bon|bah|ben|euh|ok|okay|voilà|et|mais|du coup|en fait|écoute|écoutez|oui|non|d'accord)[,\s]+)+/i, '').replace(/\s+/g, ' ').trim();
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

function owner(sent, speaker, names, nextSpeaker){
  const s = sent.toLowerCase();
  // un prénom connu cité en interpellation (« Paul, tu… ») ou comme sujet (« Paul va… »)
  for (const [code, nm] of Object.entries(names)){
    if (!nm) continue;
    const n = nm.toLowerCase().split(/\s+/)[0];
    if (n.length < 2) continue;
    const re = new RegExp('(^|[\\s,])' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=[\\s,:])', 'i');
    if (re.test(s) && /\b(tu|vous|va|doit|s'en|se charge|s'occupe|peut|pourrait)\b/i.test(s)) return code;
  }
  const voc = sent.match(/^([A-ZÀ-Ý][a-zà-ÿ-]{1,20}),\s*(?:\S+\s+){0,2}?(?:tu|vous|toi)\b/);
  if (voc && !/^(Bon|Alors|Donc|Oui|Non|Ok|Bref|Ensuite|Après|Enfin|Voilà|Écoute|Ecoute|Attends|Par|Merci)$/.test(voc[1])) return '=' + voc[1];
  if (/^(?:moi,?\s*)?(?:je|j')/i.test(s) || (/(?:^|[\s,])(?:je|j')/i.test(s) && !/\b(tu|vous)\b/i.test(s))) return speaker;
  if (/\b(tu|vous)\b/.test(s) && nextSpeaker && nextSpeaker !== speaker) return nextSpeaker;
  if (/\b(on|nous|il faut|faut)\b/.test(s)) return '*';
  return '';
}

function analyze(m){
  const utt = m.utt || [];
  const names = m.speakers || {};
  const items = [];
  utt.forEach((u, i) => {
    const next = (utt[i+1] || {}).s;
    for (const raw of sentences(u.t)){
      items.push({raw, txt: clean(raw), s: u.s, a: u.a, next, words: raw.split(/\s+/).length});
    }
  });
  const actions = [], decisions = [], open = [], seen = new Set();
  for (const it of items){
    const key = it.txt.toLowerCase().slice(0, 60);
    if (seen.has(key)) continue;
    const isQ = /\?\s*$/.test(it.raw);
    // « Oui, je m'en occupe » juste après une demande : on attribue la demande précédente à cette personne
    const prev = actions[actions.length - 1];
    if (prev && prev.s !== it.s && RE_COMMIT.test(it.txt) && it.a - prev.a < 120000 && !prev.confirmed){
      prev.who = it.s; prev.confirmed = true;
      const dl = (it.txt.match(RE_DEADLINE) || [])[0]; if (dl && !prev.when) prev.when = dl.trim();
      seen.add(key);
      if (it.words < 7) continue;
      if (dl) { prev.when = dl.trim(); continue; }
    }
    // précision de la même personne juste après (« Je vous envoie ça jeudi »)
    if (prev && prev.confirmed && prev.who === it.s && /^(?:je|j')/i.test(it.txt) && RE_DEADLINE.test(it.txt) && it.a - prev.a < 120000){
      prev.when = (it.txt.match(RE_DEADLINE) || [''])[0].trim(); seen.add(key); continue;
    }
    const req = /(tu|vous) (peux|pouvez|pourrais|pourriez)|(peux|pouvez|pourrais|pourriez)-(tu|vous)|c'est possible|\b(tu|vous)\b/i.test(it.txt);
    const looks = (RE_ACTION.test(it.txt) && (RE_VERBES.test(it.txt) || RE_DEADLINE.test(it.txt) || /\b(à faire|prochaine étape)\b/i.test(it.txt))) || RE_SUBJ_VERB.test(it.txt);
    if (looks && it.words >= 5 && !(isQ && !req)){
      const dl = (it.txt.match(RE_DEADLINE) || [])[0] || '';
      actions.push({...it, who: owner(it.txt, it.s, names, it.next), when: dl.trim()});
      seen.add(key); continue;
    }
    if (RE_DECISION.test(it.txt) && it.words >= 2 && !isQ){ decisions.push(it); seen.add(key); continue; }
    if (RE_QUESTION_OPEN.test(it.txt)){ open.push(it); seen.add(key); }
  }
  // points importants : phrases riches en mots-clés de la réunion + marqueurs d'importance
  const freq = new Map();
  for (const it of items) for (const w of words(it.txt)) freq.set(w, (freq.get(w) || 0) + 1);
  const scored = items.filter(it => it.words >= 7 && it.words <= 45 && !seen.has(it.txt.toLowerCase().slice(0,60)) && !/\?\s*$/.test(it.raw)).map(it => {
    const ws = words(it.txt); let sc = 0;
    for (const w of new Set(ws)) { const f = freq.get(w) || 0; if (f > 1) sc += Math.log(1 + f); }
    sc = sc / Math.sqrt(ws.length + 1);
    if (RE_IMPORTANT.test(it.txt)) sc += 2.5;
    if (/\d/.test(it.txt)) sc += 0.8;
    return {...it, sc};
  });
  const n = Math.max(3, Math.min(8, Math.round(items.length / 12)));
  const top = scored.sort((a,b) => b.sc - a.sc).slice(0, n).sort((a,b) => a.a - b.a);
  const kw = [...freq.entries()].filter(([w,f]) => f >= 2 && w.length > 3).sort((a,b) => b[1]-a[1]).slice(0, 8).map(([w]) => w);
  return {actions, decisions, important: top, open, keywords: kw};
}
function words(t){
  return t.toLowerCase().normalize('NFC').replace(/[’']/g, ' ').split(/[^a-zà-ÿœæç0-9-]+/i).filter(w => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w));
}

window.ReuInsights = {analyze, render, text, claudePrompt};

function whoLabel(code, m, nameFn){ return code && code[0] === '=' ? code.slice(1) : code === '*' ? 'L\'équipe' : code ? nameFn(m, code) : 'À préciser'; }

function render(m, box, h){ // h = {fmt, name, save, copy, openTranscriptAt}
  box.textContent = '';
  const r = analyze(m);
  const el = (tag, txt, cls) => { const e = document.createElement(tag); if (txt != null) e.textContent = txt; if (cls) e.className = cls; return e; };
  const intro = el('p', 'Repéré automatiquement dans ce qui a été dit. Vérifiez et cochez au fur et à mesure.', 'hint'); intro.style.marginTop = '0';
  box.append(intro);
  m.done = m.done || {};
  // Actions
  box.append(el('h3', 'Plan d\'action (' + r.actions.length + ')'));
  if (!r.actions.length) box.append(el('p', 'Aucune action claire repérée. Astuce : pendant la réunion, dites par exemple « Paul, tu envoies le devis avant vendredi ».', 'hint'));
  for (const a of r.actions){
    const k = a.a + ':' + a.txt.slice(0, 20);
    const row = el('label', null, 'act'); row.style.cssText = 'display:grid;grid-template-columns:28px minmax(0,1fr);gap:8px;font-weight:400;margin:0 0 12px;align-items:start';
    const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!m.done[k]; cb.style.cssText = 'width:22px;height:22px;margin-top:2px';
    cb.onchange = () => { m.done[k] = cb.checked; h.save(m); t.style.textDecoration = cb.checked ? 'line-through' : ''; };
    const right = el('div');
    const t = el('div', cap(a.txt)); if (cb.checked) t.style.textDecoration = 'line-through';
    const meta = el('div', null, 'hint'); meta.style.marginTop = '2px';
    meta.textContent = 'Qui : ' + whoLabel(a.who, m, h.name) + (a.when ? ' · Quand : ' + a.when : '') + ' · dit par ' + h.name(m, a.s) + ' à ' + h.fmt(a.a);
    right.append(t, meta); row.append(cb, right); box.append(row);
  }
  const sec = (title, list, empty) => {
    box.append(el('h3', title + ' (' + list.length + ')'));
    if (!list.length) { box.append(el('p', empty, 'hint')); return; }
    const ul = el('ul'); ul.style.paddingLeft = '20px';
    for (const it of list){ const li = el('li', cap(it.txt)); li.style.marginBottom = '8px'; const s = el('span', ' — ' + h.name(m, it.s) + ', ' + h.fmt(it.a), 'hint'); s.style.display = 'inline'; li.append(s); ul.append(li); }
    box.append(ul);
  };
  sec('Décisions', r.decisions, 'Aucune décision explicite repérée.');
  sec('Points importants', r.important, 'Réunion trop courte pour dégager des points importants.');
  if (r.open.length) sec('À confirmer', r.open, '');
  if (r.keywords.length){ box.append(el('h3', 'Sujets les plus cités')); box.append(el('p', r.keywords.join(' · '), 'hint')); }
  const p = el('p'); p.style.marginTop = '16px';
  const b1 = el('button', 'Copier le plan d\'action'); b1.onclick = () => h.copy(text(m, h));
  const a2 = el('a', 'Version plus précise avec Claude', 'btn'); a2.href = 'https://claude.ai/new'; a2.target = '_blank'; a2.rel = 'noopener';
  a2.style.cssText = 'display:inline-flex;align-items:center;text-decoration:none;margin:8px 0 0 0';
  a2.onclick = () => { try{ navigator.clipboard.writeText(claudePrompt(m, h)).catch(()=>{}); }catch{} };
  p.append(b1, document.createElement('br'), a2);
  box.append(p, el('p', 'Le bouton Claude copie la réunion : collez-la dans Claude et envoyez.', 'hint'));
}

function text(m, h){
  const r = analyze(m); m.done = m.done || {};
  const L = ['PLAN D\'ACTION'];
  if (!r.actions.length) L.push('- Aucune action repérée');
  for (const a of r.actions){ const k = a.a + ':' + a.txt.slice(0, 20); L.push('- [' + (m.done[k] ? 'x' : ' ') + '] ' + cap(a.txt) + ' (Qui : ' + whoLabel(a.who, m, h.name) + (a.when ? ' · Quand : ' + a.when : '') + ')'); }
  L.push('', 'DÉCISIONS'); r.decisions.length ? r.decisions.forEach(d => L.push('- ' + cap(d.txt))) : L.push('- Aucune');
  L.push('', 'POINTS IMPORTANTS'); r.important.forEach(d => L.push('- ' + cap(d.txt) + ' (' + h.name(m, d.s) + ')'));
  if (r.open.length){ L.push('', 'À CONFIRMER'); r.open.forEach(d => L.push('- ' + cap(d.txt))); }
  return L.join('\n');
}
function claudePrompt(m, h){
  return 'Voici la transcription d\'une réunion (« ' + m.title + ' »), avec les intervenants identifiés par leur voix.\n' +
  'Fais-en, en français et sans rien inventer :\n1. Le plan d\'action : un tableau Action / Responsable / Échéance (écris « À préciser » si non dit).\n' +
  '2. Les décisions prises.\n3. Les 5 points les plus importants à retenir.\n4. Les questions restées ouvertes.\n\nTRANSCRIPTION :\n' +
  (m.utt || []).map(u => '[' + h.fmt(u.a) + '] ' + h.name(m, u.s) + ' : ' + u.t).join('\n');
}
})();
