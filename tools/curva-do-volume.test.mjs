// A CURVA DO VOLUME (`shared/stage.js`, `createStage.ganhoDoVolume`), num Chromium.
//
//   A. a curva: 0 é mudo, 1 → −56 dB, 4 dB por passo abaixo de 10, contínua em 10,
//      linear dali para cima e monotônica;
//   B. aplicada UMA VEZ no `<video>`, em todo caminho que escreve o volume (load com
//      rampa de entrada, volume ao vivo, mudo/desmudo, mudo forçado, play, parar),
//      e o número LÓGICO (`getVolume`) não muda.
//
// A prévia, o telão e as telas da rede são o mesmo `createStage`.
//
//   node tools/curva-do-volume.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { semRedeExterna } from './sem-rede.mjs';
import { abrirNavegador, checar, falhas, esperar, porque } from './arnes.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.join(AQUI, '..', 'app', 'src', 'main', 'assets', 'web');
const STAGE = fs.readFileSync(path.join(WEB, 'shared', 'stage.js'), 'utf8');

const navegador = await abrirNavegador();
const ctx = await navegador.newContext();
await semRedeExterna(ctx);
const pg = await ctx.newPage();
await pg.setContent(`<!doctype html><meta charset="utf-8">
  <div id="w"></div><img id="i" hidden><video id="v" playsinline hidden></video>
  <script>${STAGE}</script>`);

// ── A · A CURVA ──────────────────────────────────────────────────────────────
const c = await pg.evaluate(() => {
  const g = createStage.ganhoDoVolume;
  const db = (p) => 20 * Math.log10(g(p / 100));
  const todos = [];
  for (let p = 0; p <= 1000; p++) todos.push(g(p / 1000));
  return {
    zero: g(0), dbs: [1, 2, 5, 9, 10].map(db),
    acima: [10, 11, 20, 50, 70, 100].map((p) => Math.abs(g(p / 100) - p / 100)),
    joelho: g(0.1) - g(0.09999),
    monotona: todos.every((x, i) => i === 0 || x > todos[i - 1]),
    teto: [g(1.5), g(-1)],
  };
});
checar(c.zero === 0, 'A · 0 é mudo', c.zero);
checar([-56, -52, -40, -24, -20].every((d, i) => Math.abs(c.dbs[i] - d) < 0.01),
  'A · 1 → −56 dB, 4 dB por passo, 10 → −20 dB', c.dbs);
checar(c.acima.every((d) => d < 1e-9), 'A · de 10 para cima é linear, como sempre', c.acima);
checar(Math.abs(c.joelho) < 0.001, 'A · contínua em 10', c.joelho);
checar(c.monotona, 'A · monotônica de 0 a 100');
checar(c.teto[0] === 1 && c.teto[1] === 0, 'A · fora da faixa, prende em 0 e 1', c.teto);

// ── B · UMA VEZ NO ELEMENTO ──────────────────────────────────────────────────
await pg.evaluate(() => {
  // Um WAV de 30 s de silêncio: o `<video>` precisa TOCAR para as rampas do mudo.
  const n = 8000 * 30, b = new ArrayBuffer(44 + n * 2), d = new DataView(b);
  const s = (o, t) => [...t].forEach((ch, i) => d.setUint8(o + i, ch.charCodeAt(0)));
  s(0, 'RIFF'); d.setUint32(4, 36 + n * 2, true); s(8, 'WAVEfmt '); d.setUint32(16, 16, true);
  d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, 8000, true);
  d.setUint32(28, 16000, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true);
  s(36, 'data'); d.setUint32(40, n * 2, true);
  const blob = new Blob([b], { type: 'audio/wav' });
  window.AVDB = { getMedia: async (id) => ({ id, kind: 'audio', name: id, blob }) };
  window.__v = document.getElementById('v');
  window.__st = createStage({ wallpaper: document.getElementById('w'),
    img: document.getElementById('i'), video: window.__v });
  __st.setFade({ fadeIn: true, fadeOut: true, time: 0.3 });
});
const alvo = (v) => pg.evaluate((x) => createStage.ganhoDoVolume(x), v);
// Espera o elemento ASSENTAR no ganho do volume lógico `v`.
const assenta = async (v, nome) => {
  const g = await alvo(v);
  const r = await esperar(pg, (x) => Math.abs(window.__v.volume - x) < 1e-6, g, 5000);
  await pg.waitForTimeout(350);   // passada a rampa mais longa, ele continua lá
  const m = await pg.evaluate(() => ({ el: window.__v.volume, logico: __st.getVolume() }));
  checar(Math.abs(m.el - g) < 1e-6 && Math.abs(m.logico - v) < 1e-9,
    'B · ' + nome + ': o `<video>` fica no ganho e o número lógico não muda',
    porque(r) || { ...m, esperado: g });
};

await pg.evaluate(() => __st.handle({ type: 'load', mediaId: 'a', view: 'visual', volume: 0.05 }));
await esperar(pg, () => !window.__v.paused, null, 10000);
await assenta(0.05, 'load com a rampa de entrada');
await pg.evaluate(() => __st.handle({ type: 'volume', volume: 0.03 }));
await assenta(0.03, 'volume ao vivo');
await pg.evaluate(() => __st.setMute(true));
await esperar(pg, () => window.__v.muted === true, null, 5000);
await pg.evaluate(() => __st.setMute(false));
await assenta(0.03, 'mudo e desmudo');
await pg.evaluate(() => __st.setForceMuted(true));
await esperar(pg, () => window.__v.muted === true, null, 5000);
await pg.evaluate(() => __st.setForceMuted(false));
await assenta(0.03, 'mudo forçado e de volta');
await pg.evaluate(() => { __st.pause(); __st.play(); });
await assenta(0.03, 'pausa e play');
await pg.evaluate(() => __st.setVolume(0.5));
await assenta(0.5, 'de 10 para cima (50)');

// A RAMPA DE SAÍDA parte do que o elemento tem: nunca sobe antes de descer.
await pg.evaluate(() => __st.setVolume(0.05));
await assenta(0.05, 'volta a 5');
const saida = await pg.evaluate(async () => {
  const v = [];
  const t = setInterval(() => v.push(window.__v.volume), 10);
  __st.handle({ type: 'load', mediaId: 'b', view: 'visual' });
  await new Promise((r) => setTimeout(r, 1500));
  clearInterval(t);
  return { max: Math.max(...v), fim: window.__v.volume };
});
const g5 = await alvo(0.05);
checar(saida.max <= g5 + 1e-6 && Math.abs(saida.fim - g5) < 1e-6,
  'B · na troca de item o `<video>` nunca passa do ganho e assenta nele', { ...saida, g5 });

await navegador.close();
if (falhas.length) { console.log('\n' + falhas.length + ' FALHA(S)'); process.exit(1); }
console.log('\nTodos passaram.');
process.exit(0);
