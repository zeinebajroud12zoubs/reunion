/* Conversion MP3 en arrière-plan (hors de l'écran principal, pour ne pas le bloquer). */
importScripts('lame.min.js');
self.onmessage = e => {
  const {pcm, rate, from, kbps} = e.data; // pcm : Float32Array (mono) ; from : position de reprise
  const mk = () => new lamejs.Mp3Encoder(1, rate, kbps || (rate <= 16000 ? 32 : 48));
  let enc = mk();
  const step = 1152, len = pcm.length, buf = new Int16Array(step);
  const every = Math.max(step, Math.floor(len / 40 / step) * step); // ~40 envois de progression
  let out = [], last = from;
  for (let i = from; i < len; i += step){
    const n = Math.min(step, len - i), part = n === step ? buf : new Int16Array(n);
    for (let j = 0; j < n; j++){ const v = pcm[i+j]; part[j] = v <= -1 ? -32768 : v >= 1 ? 32767 : v * 32767; }
    const d = enc.encodeBuffer(part); if (d.length) out.push(new Uint8Array(d));
    if (i + step - last >= every && i + step < len){
      const f = enc.flush(); if (f.length) out.push(new Uint8Array(f)); // morceau autonome, reprise possible ici
      self.postMessage({type:'part', pos: i + step, len, data: new Blob(out, {type:'audio/mpeg'})});
      out = []; last = i + step; enc = mk();
    }
  }
  const f = enc.flush(); if (f.length) out.push(new Uint8Array(f));
  self.postMessage({type:'part', pos: len, len, data: new Blob(out, {type:'audio/mpeg'}), done: true});
};
