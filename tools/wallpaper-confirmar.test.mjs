#!/usr/bin/env node
// ============================================================================
// O WALLPAPER SE EXPERIMENTA NA PRÉVIA, SE CONFIRMA NO BOTÃO E TROCA SOZINHO
//
// Pedidos do operador: *"tenha um botão de confirmar para poder ir experimentando
// sem que seja feito isso no telão conectado … (de preferência trocando usando o
// efeito de transição)"* e *"uma opção de trocar automaticamente, que troca a
// imagem de fundo sorteando da biblioteca a cada minuto, com fade suave, troca
// apenas a imagem de fundo e apenas no modo biblioteca"*.
//
// O que ele trava, com o Controle e o telão no MESMO contexto (IDB e canal reais):
//  A. EXPERIMENTAR não grava, não emite e não toca no `.pv-wall` (sem TV ele é a
//     projeção); recolher descarta, e a FOTO anterior continua no banco.
//  B. CONFIRMAR emite UMA vez, telão e preview mudam com a camada que esmaece
//     (medido por pixel com a animação parada), e a URL antiga é revogada DEPOIS.
//     Uma segunda troca no meio não corta a primeira; `prefers-reduced-motion`,
//     o arranque e a cortina escondida trocam na hora.
//  C. O AUTOMÁTICO só existe na Biblioteca, troca no minuto, não repete, mantém a
//     identificação, segura com algo em cena, não mexe num rascunho aberto nem
//     acende o botão, pula a imagem que sumiu e perde para uma confirmação.
//
//   node tools/wallpaper-confirmar.test.mjs
// ============================================================================
import { semRedeExterna } from './sem-rede.mjs';
import { RAIZ_WEB, servirEstatico, abrirNavegador, esperar, esperarDb, esperarCortina, porque, checar, falhas, lerPng, pixel } from './arnes.mjs';

const servidor = servirEstatico(RAIZ_WEB);
const base = await new Promise((r) => servidor.listen(0, '127.0.0.1', () => r('http://127.0.0.1:' + servidor.address().port)));
const navegador = await abrirNavegador();
const erros = [];

const semear = (pg) => pg.evaluate(async () => {
  window.__cor = async (cor) => {
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 36;
    const x = cv.getContext('2d'); x.fillStyle = cor; x.fillRect(0, 0, 64, 36);
    return new Promise((r) => cv.toBlob(r, 'image/png'));
  };
  const cores = ['#f00', '#00f', '#0f0', '#ff0'];
  for (let i = 0; i < cores.length; i++) {
    const p = 'folders/oraculo/est' + i + '.png';
    await AVDB.opfsWriteFile(p, await window.__cor(cores[i]));
    await AVDB.fileAdd({ id: 'oraculo-' + i, folder: 'oraculo', name: 'Hino ' + i, kind: 'audio',
      lyrics: [{ time: 0, cover: true, imageOpfsPath: p }] });
  }
  window.__emitidos = 0;
  const enviar = AVDB.sendCommand;
  AVDB.sendCommand = (c) => { if (c && c.type === 'wallpaper') window.__emitidos++; return enviar(c); };
});
// Conta as camadas que esmaecem e PARA a animação delas quando pedido.
const vigiar = (pg, id) => pg.evaluate((alvo) => {
  const el = document.getElementById(alvo);
  window.__camadas = 0;
  window.__revogadas = [];
  const rev = URL.revokeObjectURL.bind(URL);
  URL.revokeObjectURL = (u) => { window.__revogadas.push([u, performance.now()]); rev(u); };
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => {
    if (!n.classList || !n.classList.contains('cortina-saindo')) return;
    window.__camadas++;
    window.__trocaEm = performance.now();
  }))).observe(el, { childList: true });
}, id);
const novoPar = async (extra) => {
  const ctx = await navegador.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, ...extra });
  await semRedeExterna(ctx);
  const pagina = async (rota) => {
    const p = await ctx.newPage();
    p.on('pageerror', (e) => erros.push(rota + ' ' + e.message));
    await p.goto(base + rota, { waitUntil: 'domcontentloaded' });
    return p;
  };
  const pg = await pagina('/controle/');
  await esperarCortina(pg);
  await semear(pg);
  const tv = await pagina('/display/');
  await esperar(tv, () => typeof applyWallpaper === 'function' && document.readyState === 'complete');
  await tv.waitForTimeout(500);
  await tv.evaluate(() => { document.getElementById('startBtn').hidden = true; });
  await vigiar(tv, 'wallpaper');
  await vigiar(pg, 'pvWall');
  await pg.bringToFront();
  await pg.evaluate(() => { setAppMode('full'); });
  return { ctx, pg, tv, pagina };
};
const abrir = async (pg) => {
  await pg.evaluate(() => { abrirSecao('tela', { animar: false }); abrirSecao('wall', { animar: false }); });
  return esperar(pg, () => !!wallCfg);
};
const fechar = (pg) => pg.evaluate(() => recolherSecao({ animar: false }));
const pronto = (pg) => esperar(pg, () => !!wallPronto && wallPronto.seq === wallSeq);
const estado = (pg) => pg.evaluate(async () => {
  const w = await AVDB.getState('wallpaper');
  const c = await AVDB.getState('wallpaperCfg');
  const f = await AVDB.getState('wallpaperFoto');
  return { emitidos: window.__emitidos, w: w instanceof Blob ? w.size : null, cfg: c ? JSON.stringify(c) : null,
    foto: f instanceof Blob ? f.size : null, pv: document.getElementById('pvWall').style.backgroundImage,
    previa: document.getElementById('wallPrevia').style.backgroundImage,
    usar: !document.getElementById('wallUsar').disabled, rot: document.getElementById('wallUsar').textContent.trim() };
});
const thumb = (i) => `#wallGaleria .wall-thumb[data-caminho$="est${i}.png"]`;

const { ctx, pg, tv, pagina } = await novoPar({});
try {
  // ===== A · EXPERIMENTAR =====
  await abrir(pg);
  const a0 = await estado(pg);
  checar(!a0.usar && a0.rot === 'No telão', 'A · ao abrir, nada a confirmar: o botão está apagado e diz "No telão"', JSON.stringify(a0));
  await pg.click('#wallFonteSeg [data-fonte="biblioteca"]');
  await esperar(pg, () => document.querySelectorAll('#wallGaleria .wall-thumb').length === 4);
  await pg.click(thumb(0));
  await pronto(pg);
  await pg.click('#wallNivelSeg [data-nivel="completa"]');
  await pg.fill('#wallIgrejaNome', 'Igreja Central');
  await pg.click('#wallPosSeg [data-pos="rodape"]');
  await pronto(pg);
  const a1 = await estado(pg);
  checar(a1.emitidos === 0 && a1.w === null && a1.cfg === null && a1.pv === '',
    'A · fundo, identificação, nome e posição NÃO gravam, NÃO emitem e NÃO tocam na preview', JSON.stringify(a1));
  checar(a1.previa.startsWith('url("blob:') && a1.usar && a1.rot === 'Usar no telão',
    'A · e aparecem na prévia da seção, com o botão "Usar no telão" aceso', JSON.stringify(a1));
  await fechar(pg);
  await abrir(pg);
  const a2 = await estado(pg);
  checar(a2.emitidos === 0 && a2.cfg === null && !a2.usar && a2.previa === '',
    'A · recolher sem confirmar DESCARTA: reaberta, a seção mostra o que está no telão', JSON.stringify(a2));

  // A FOTO: confirma uma, experimenta outra e desiste.
  const png = async (cor) => Buffer.from(await pg.evaluate(async (c) => [...new Uint8Array(await (await window.__cor(c)).arrayBuffer())], cor));
  await pg.setInputFiles('#wallFile', { name: 'a.png', mimeType: 'image/png', buffer: await png('#f0f') });
  await pronto(pg);
  await pg.evaluate(() => wallConfirmar());
  const a3 = await estado(pg);
  checar(a3.emitidos === 1 && a3.foto > 0 && JSON.parse(a3.cfg).fonte === 'foto' && !a3.usar,
    'A · a foto confirmada vai ao telão e ao banco, com UM aviso', JSON.stringify(a3));
  const fotoAntes = await pg.evaluate(async () => [...new Uint8Array(await (await AVDB.getState('wallpaperFoto')).arrayBuffer())].join());
  await pg.setInputFiles('#wallFile', { name: 'b.png', mimeType: 'image/png', buffer: await png('#0ff') });
  await pronto(pg);
  const a4 = await estado(pg);
  await fechar(pg);
  const fotoDepois = await pg.evaluate(async () => [...new Uint8Array(await (await AVDB.getState('wallpaperFoto')).arrayBuffer())].join());
  checar(a4.usar && fotoAntes === fotoDepois && (await estado(pg)).emitidos === 1,
    'A · outra foto experimentada e descartada deixa a ANTERIOR no banco e no telão', JSON.stringify(a4));

  // ===== B · CONFIRMAR, COM TRANSIÇÃO =====
  await esperar(tv, () => document.querySelectorAll('.cortina-saindo').length === 0);
  await abrir(pg);
  await pg.click('#wallFonteSeg [data-fonte="biblioteca"]');
  await pg.click(thumb(0));
  await pg.click('#wallNivelSeg [data-nivel="nenhuma"]').catch(() => {});
  await pronto(pg);
  await pg.evaluate(() => wallConfirmar());                       // vermelho
  await esperar(tv, () => document.querySelectorAll('.cortina-saindo').length === 0 && window.__camadas >= 2);
  await pg.waitForTimeout(1800);
  await pg.click(thumb(1));                                       // azul
  await pronto(pg);
  const antesB = await estado(pg);
  const nTv = await tv.evaluate(() => { window.__revogadas = []; window.__urlAntes = wallpaperUrl; return window.__camadas; });
  const nPv = await pg.evaluate(() => { window.__revogadas = []; window.__urlAntes = pvWallpaperUrl; return window.__camadas; });
  // A animação do telão nasce PARADA, para medir o começo e o meio.
  await tv.evaluate(() => {
    const an = Element.prototype.animate;
    window.__an = an;
    Element.prototype.animate = function (...x) { const a = an.apply(this, x); if (this.classList.contains('cortina-saindo')) { a.pause(); window.__a = a; } return a; };
  });
  await pg.click('#wallUsar');
  const achou = await esperar(tv, () => !!window.__a);
  const cor = async (t) => {
    await tv.evaluate((v) => { window.__a.currentTime = v; }, t);
    return pixel(lerPng(await tv.screenshot()), 200, 400);
  };
  const c0 = await cor(0);
  const c1 = await cor(450);
  await tv.evaluate(() => { Element.prototype.animate = window.__an; });
  const rgb = (c) => (Array.isArray(c) ? c : [c.r, c.g, c.b]);
  checar(achou === true && rgb(c0)[0] > 240 && rgb(c0)[2] < 15,
    'B · no telão a troca COMEÇA na imagem antiga', JSON.stringify([porque(achou), c0]));
  checar(rgb(c1)[0] > 20 && rgb(c1)[2] > 20, 'B · e passa pelas duas ao mesmo tempo (esmaece, não corta)', JSON.stringify(c1));
  await esperar(tv, () => document.querySelectorAll('.cortina-saindo').length === 0);
  const c2 = rgb(pixel(lerPng(await tv.screenshot()), 200, 400));
  checar(c2[2] > 240 && c2[0] < 15, 'B · e termina na nova, sem camada sobrando', JSON.stringify(c2));
  await pg.waitForTimeout(700);
  const lerB = (p, v) => p.evaluate((n) => ({ camadas: window.__camadas - n,
    revogou: window.__revogadas.filter(([u]) => u === window.__urlAntes).map(([, t]) => Math.round(t - window.__trocaEm)) }), v);
  const bTv = await lerB(tv, nTv);
  const bPv = await lerB(pg, nPv);
  const depoisB = await estado(pg);
  checar(depoisB.emitidos === antesB.emitidos + 1 && depoisB.pv !== antesB.pv && !depoisB.usar,
    'B · confirmar emite UMA vez e apaga o botão', JSON.stringify([antesB, depoisB]));
  checar(bTv.camadas === 1 && bPv.camadas === 1, 'B · a preview (que sem TV é a projeção) faz a MESMA transição', JSON.stringify([bTv, bPv]));
  checar(bTv.revogou.length === 1 && bTv.revogou[0] >= 1200 && bPv.revogou.length === 1 && bPv.revogou[0] >= 1200,
    'B · a URL antiga é revogada uma vez, só depois de esmaecer', JSON.stringify([bTv, bPv]));

  // DUAS SEGUIDAS: a segunda entra por baixo da que ainda sai.
  const pilha = await pg.evaluate(async () => {
    const r = [];
    for (const i of [2, 3]) {
      wallCfg = Object.assign({}, wallCfg, { fonte: 'biblioteca', imagem: 'folders/oraculo/est' + i + '.png' });
      await wallConfirmar();
      r.push([...document.querySelectorAll('#pvWall > .cortina-saindo')].map((n) => n.style.backgroundImage));
    }
    return { r, agora: pvWallEl.style.backgroundImage, url: 'url("' + pvWallpaperUrl + '")' };
  });
  checar(pilha.r[1].length === 2 && pilha.r[1][1] === pilha.r[0][0] && pilha.agora === pilha.url,
    'B · confirmar no meio de uma transição não corta a primeira: a nova camada entra POR BAIXO', JSON.stringify(pilha));

  // ESCONDIDA, TROCA NA HORA; E O TELÃO QUE RENASCE PINTA SEM ESMAECER.
  const escondida = await pg.evaluate(async () => {
    preview.coverOut(); pvWallEl.style.display = 'none';
    wallCfg = Object.assign({}, wallCfg, { imagem: 'folders/oraculo/est0.png' });
    await wallConfirmar();
    const n = document.querySelectorAll('#pvWall > .cortina-saindo').length;
    preview.instantCover(true);
    return n;
  });
  checar(escondida === 0, 'B · com a cortina fora da tela a troca é seca', escondida);
  const tv2 = await pagina('/display/');
  const volta = await esperar(tv2, () => !!wallpaperUrl && document.getElementById('wallpaper').style.backgroundImage.includes(wallpaperUrl));
  checar(volta === true && (await tv2.evaluate(() => document.querySelectorAll('.cortina-saindo').length)) === 0,
    'B · o telão recriado relê o wallpaper atual e o pinta sem transição', porque(volta));
  await tv2.close();

  // UMA GRAVAÇÃO QUE FALHA não deixa a escolha pela metade.
  const falhou = await pg.evaluate(async () => {
    const antes = JSON.stringify(await AVDB.getState('wallpaperCfg'));
    const v = AVDB.updateStateLote; AVDB.updateStateLote = async () => { throw new Error('disco cheio'); };
    wallCfg = Object.assign({}, wallCfg, { nivel: 'logo' });
    const n = window.__emitidos;
    await wallConfirmar();
    AVDB.updateStateLote = v;
    return { igual: antes === JSON.stringify(await AVDB.getState('wallpaperCfg')), emitiu: window.__emitidos - n,
      usar: !wallUsarEl.disabled, status: wallStatusEl.textContent };
  });
  checar(falhou.igual && falhou.emitiu === 0 && falhou.usar && /disco cheio/.test(falhou.status),
    'B · se a gravação falha, telão e escolha ficam como estavam e o botão continua aceso', JSON.stringify(falhou));
  await fechar(pg);

  // ===== C · TROCAR AUTOMATICAMENTE =====
  await abrir(pg);
  await esperar(pg, () => document.querySelectorAll('#wallGaleria .wall-thumb').length === 4);
  const c3 = await pg.evaluate(() => ({ vis: wallAutoSegEl.getClientRects().length > 0, auto: wallAutoSegEl.dataset.auto, timer: wallAutoTimer }));
  checar(c3.vis && c3.auto === 'off' && !c3.timer, 'C · com o fundo Biblioteca a opção existe e nasce DESLIGADA', JSON.stringify(c3));
  await pg.click('#wallAutoSeg [data-auto="on"]');
  const c4 = await pg.evaluate(() => ({ timer: wallAutoTimer, mudou: !wallUsarEl.disabled }));
  checar(!c4.timer && c4.mudou, 'C · ligar é rascunho: nada roda antes do "Usar no telão"', JSON.stringify(c4));
  await pg.click('#wallNivelSeg [data-nivel="logo"]');
  await pronto(pg);
  await pg.evaluate(() => wallConfirmar());
  const partida = await pg.evaluate(() => ({ img: wallVigente.imagem, timer: !!wallAutoTimer, em: Date.now() - wallAutoEm, n: window.__emitidos }));
  checar(partida.timer && partida.em < 5000, 'C · confirmado, o minuto começa a contar', JSON.stringify(partida));
  // 57,5 s já corridos: por mais dois segundos nada muda; no minuto, muda.
  await pg.evaluate(() => { wallAutoVistaEm = Date.now() - 9000; wallAutoEm = Date.now() - 57500; });
  await pg.waitForTimeout(1200);
  checar((await pg.evaluate(() => window.__emitidos)) === partida.n, 'C · antes do minuto não troca', 'trocou');
  const trocou = await esperar(pg, (n) => window.__emitidos === n + 1, partida.n, 8000);
  const c5 = await pg.evaluate(async () => { const c = await AVDB.getState('wallpaperCfg');
    return { c, usar: !wallUsarEl.disabled, draft: wallCfg.imagem, check: (document.querySelector('.wall-thumb.escolhida') || {}).dataset,
      igual: wallPreviaEl.style.backgroundImage === pvWallEl.style.backgroundImage, camadas: document.querySelectorAll('#pvWall > .cortina-saindo').length }; });
  checar(trocou === true && c5.c.imagem !== partida.img && c5.c.nivel === 'logo' && c5.c.auto === true && c5.camadas === 1,
    'C · no minuto troca SÓ a imagem (a identificação fica), com a transição', JSON.stringify([porque(trocou), c5]));
  checar(!c5.usar && c5.draft === c5.c.imagem && c5.check.caminho === c5.c.imagem && c5.igual,
    'C · com a seção aberta e nada em experiência, prévia e check seguem o telão e o botão NÃO acende', JSON.stringify(c5));
  // O baralho: a volta inteira sem repetir.
  const agora = () => pg.evaluate(async () => { wallAutoEm = 0; wallAutoVistaEm = 1; await wallAutoTique(); return wallVigente.imagem; });
  const vistas = [partida.img, c5.c.imagem, await agora(), await agora()];
  checar(new Set(vistas).size === 4, 'C · quatro imagens, quatro sorteios, nenhuma repetida', JSON.stringify(vistas));
  const quinta = await agora();
  checar(quinta !== vistas[3], 'C · e a volta seguinte não começa pela que está no telão', JSON.stringify([vistas, quinta]));

  // RASCUNHO ABERTO: o telão troca, o rascunho e a prévia não.
  await pg.click('#wallNivelSeg [data-nivel="iasd"]');
  await pronto(pg);
  const r0 = await pg.evaluate(() => ({ d: JSON.stringify(wallCfg), p: wallPreviaEl.style.backgroundImage }));
  const noAr = await agora();
  const r1 = await pg.evaluate(() => ({ d: JSON.stringify(wallCfg), p: wallPreviaEl.style.backgroundImage, usar: !wallUsarEl.disabled }));
  checar(noAr !== quinta && r0.d === r1.d && r0.p === r1.p && r1.usar && JSON.parse(await pg.evaluate(async () => JSON.stringify(await AVDB.getState('wallpaperCfg')))).nivel === 'logo',
    'C · com um rascunho aberto o sorteio segue no telão e NÃO mexe no rascunho nem na prévia', JSON.stringify([r0, r1, noAr]));
  await pg.click('#wallNivelSeg [data-nivel="logo"]');
  const r2 = await pg.evaluate(() => ({ usar: !wallUsarEl.disabled, img: wallCfg.imagem }));
  checar(!r2.usar && r2.img === noAr, 'C · desfeito o rascunho, a seção volta a seguir o telão', JSON.stringify([r2, noAr]));

  // ALGO EM CENA: um cartão de texto SEM mídia (o `shouldCover` não o vê).
  const segura = await pg.evaluate(async () => {
    const n = window.__emitidos;
    preview.coverOut();
    await new Promise((r) => setTimeout(r, 900));
    wallAutoEm = 0; wallAutoVistaEm = 1;
    await wallAutoTique();
    const com = window.__emitidos - n;
    preview.instantCover(true);
    await wallAutoTique();
    const assentando = window.__emitidos - n;
    wallAutoVistaEm = Date.now() - 4000;
    await wallAutoTique();
    return { com, assentando, depois: window.__emitidos - n };
  });
  checar(segura.com === 0 && segura.assentando === 0 && segura.depois === 1,
    'C · com algo no ar ela SEGURA, espera a cortina assentar e troca UMA vez', JSON.stringify(segura));

  // A CONFIRMAÇÃO VENCE uma troca em curso.
  const corrida = await pg.evaluate(async () => {
    wallCfg = Object.assign({}, wallCfg, { imagem: 'folders/oraculo/est2.png', nivel: 'nenhuma' });
    wallAutoEm = 0; wallAutoVistaEm = 1;
    const t = wallAutoTique();
    await wallConfirmar();
    await t;
    const c = await AVDB.getState('wallpaperCfg');
    const b = await AVDB.getState('wallpaper');
    const f = await AVDB.opfsGetFile('folders/oraculo/est2.png');
    return { img: c.imagem, nivel: c.nivel, mesmo: b.size === f.size, vig: wallVigente.imagem };
  });
  checar(corrida.img.endsWith('est2.png') && corrida.nivel === 'nenhuma' && corrida.mesmo && corrida.vig === corrida.img,
    'C · confirmar durante uma troca automática vence: escolha e telão são os confirmados', JSON.stringify(corrida));

  // A QUE SUMIU é pulada, e nunca vira o padrão.
  const sumida = await pg.evaluate(async () => {
    const real = AVDB.opfsGetFile;
    AVDB.opfsGetFile = (p) => (/est[01]\.png$/.test(p) ? Promise.reject(new Error('sumiu')) : real(p));
    wallAutoFila = ['folders/oraculo/est0.png', 'folders/oraculo/est1.png', 'folders/oraculo/est3.png'];
    wallAutoEm = 0; wallAutoVistaEm = 1;
    await wallAutoTique();
    AVDB.opfsGetFile = real;
    return { img: wallVigente.imagem, blob: (await AVDB.getState('wallpaper')) instanceof Blob };
  });
  checar(sumida.img.endsWith('est3.png') && sumida.blob, 'C · imagem que sumiu do aparelho é pulada', JSON.stringify(sumida));

  // REABERTO, o relógio volta sozinho; fora da Biblioteca, some.
  await pg.reload({ waitUntil: 'domcontentloaded' });
  await esperarCortina(pg);
  const religou = await esperar(pg, () => !!wallAutoTimer && wallVigente.auto);
  checar(religou === true, 'C · reaberto o app, a troca automática continua ligada', porque(religou));
  await pg.evaluate(() => setAppMode('full'));
  await abrir(pg);
  await pg.click('#wallFonteSeg [data-fonte="padrao"]');
  await pronto(pg);
  await pg.evaluate(() => wallConfirmar());
  const fora = await pg.evaluate(async () => ({ timer: wallAutoTimer, auto: (await AVDB.getState('wallpaperCfg')).auto, vis: wallAutoSegEl.getClientRects().length }));
  checar(!fora.timer && fora.auto === false && fora.vis === 0, 'C · com outro fundo a opção some e a troca para', JSON.stringify(fora));
  const chegou = await esperarDb(tv, async () => (await AVDB.getState('wallpaperCfg')).fonte === 'padrao');
  checar(chegou === true, 'C · e o telão lê o mesmo banco', porque(chegou));
  await ctx.close();

  // ===== SEM MOVIMENTO =====
  const q = await novoPar({ reducedMotion: 'reduce' });
  await abrir(q.pg);
  await q.pg.evaluate(async () => { wallCfg = Object.assign({}, wallCfg, { fonte: 'biblioteca', imagem: 'folders/oraculo/est1.png' }); await wallConfirmar(); });
  const qr = await esperar(q.tv, () => document.getElementById('wallpaper').style.backgroundImage.includes('blob:'));
  const n = [await q.tv.evaluate(() => window.__camadas), await q.pg.evaluate(() => window.__camadas)];
  checar(qr === true && n[0] === 0 && n[1] === 0, 'B · com `prefers-reduced-motion` a troca é na hora, no telão e na preview', JSON.stringify([porque(qr), n]));
  await q.ctx.close();
  checar(erros.length === 0, 'nenhum erro de página', erros.join(' | '));
} catch (e) {
  checar(false, 'o oráculo chegou ao fim', e.stack);
} finally {
  await navegador.close();
  servidor.close();
}
falhas.length ? (console.log('\n' + falhas.length + ' falha(s).'), process.exit(1))
  : console.log('\nTodos passaram.');
