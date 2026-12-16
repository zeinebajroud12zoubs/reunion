/* Conversion MP3 hors de l'écran principal. Reçoit l'audio par morceaux (peu de mémoire),
   renvoie un segment MP3 autonome par morceau (reprise possible entre deux morceaux). */
importScripts('lame.min.js');
let rate = 16000, kbps = 24;
self.onmessage = e => {
  const d = e.data;
  if (d.type === 'start'){ rate = d.rate; kbps = d.kbps || 24; return; }
  if (d.type !== 'data') return;
  try{
    const enc = new lamejs.Mp3Encoder(1, rate, kbps);
    const pcm = d.pcm, step = 1152, buf = new Int16Array(step), out = [];
    for (let i = 0; i < pcm.length; i += step){
      const n = Math.min(step, pcm.length - i), part = n === step ? buf : new Int16Array(n);
      for (let j = 0; j < n; j++){ const v = pcm[i+j]; part[j] = v <= -1 ? -32768 : v >= 1 ? 32767 : v * 32767; }
      const r = enc.encodeBuffer(part); if (r.length) out.push(new Uint8Array(r));
    }
    const f = enc.flush(); if (f.length) out.push(new Uint8Array(f));
    self.postMessage({type:'part', pos: d.end, data: new Blob(out, {type:'audio/mpeg'})});
  }catch(err){ self.postMessage({type:'error', message: String(err && err.message || err)}); }
};
