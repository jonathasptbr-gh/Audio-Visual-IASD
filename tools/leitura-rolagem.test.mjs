#!/usr/bin/env node
// ============================================================================
// A LETRA TAMBÉM ROLA SOZINHA (v1.16.5)
//
// Pedido do operador: *"aplicar um sistema de rolamento automático para o
// auxiliar de leitura normal e não apenas para as cifras"*. As escolhas dele:
// na letra aberta pela Biblioteca o ▶ rola por ritmo, com velocidade própria; na
// música no ar o ▶ liga e desliga o SEGUIR A ESTROFE.
//
// O que este arquivo trava, com as reversões:
//  1. Biblioteca: ▶ e velocidade no cabeçalho, a folha ANDA e para no segundo
//     toque (reverter a guarda de fonte do `cifraRolarQuadro` reprova);
//  2. um redesenho no meio (a aba da cifra chegando) não a devolve ao topo
//     (tirar o `cifraAplicarPos` do `lvBuildLetraCtl`, forçando o layout vazio);
//  3. a velocidade da letra é outra, e fica gravada à parte;
//  4. a gaveta não move o A+/A− nem o ✕, e tem largura para o slider;
//  5. no ar: o ▶ segue a estrofe, o dedo desliga E o botão mostra, um toque
//     religa e volta à estrofe — sem botão de velocidade;
//  6. nenhum comando sai para o telão em nada disso;
//  7. letra que cabe inteira: ▶ apagado; Bíblia e fora da letra: fila some.
//
//   node tools/leitura-rolagem.test.mjs
// ============================================================================
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { semRedeExterna } from './sem-rede.mjs';
import {
  servirEstatico, abrirNavegador, esperar, esperarCortina, porque, checar, falhas,
} from './arnes.mjs';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app', 'src', 'main', 'assets', 'web');
const servidor = servirEstatico(RAIZ);
await new Promise((r) => servidor.listen(0, r));
const base = `http://localhost:${servidor.address().port}`;
const navegador = await abrirNavegador();
const erros = [];

try {
  // 360 px é a largura em que o cabeçalho da cifra já foi apertado.
  const ctx = await navegador.newContext({ viewport: { width: 360, height: 760 }, hasTouch: true });
  await semRedeExterna(ctx);
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => erros.push('pageerror: ' + e.message));
  await pg.goto(base + '/controle/', { waitUntil: 'domcontentloaded' });
  await esperarCortina(pg);

  await pg.evaluate(() => {
    const letra = (n, passo) => Array.from({ length: n }, (_, i) => ({
      time: i * passo, text: 'Estrofe ' + (i + 1) + '\ncom duas linhas de texto' }));
    window.__m = {
      longa: { id: 'lib:x:1', name: 'Longa', kind: 'audio', seconds: 200, lyrics: letra(40, 0) },
      curta: { id: 'lib:x:2', name: 'Curta', kind: 'audio', seconds: 200, lyrics: letra(1, 0) },
      cena: { id: 'cena', name: 'Cena', kind: 'audio', lyrics: letra(40, 5) },
    };
    window.__cmds = [];
    const post = BroadcastChannel.prototype.postMessage;
    BroadcastChannel.prototype.postMessage = function (m) { window.__cmds.push(m); return post.call(this, m); };
  });
  const quadros = () => pg.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
  const estado = () => pg.evaluate(() => {
    const x = (s) => { const e = lyricsPopupEl.querySelector(s); return e ? +e.getBoundingClientRect().left.toFixed(1) : null; };
    const r = lyricsPopupEl.querySelector('.lv-cifra-rolar');
    const v = lyricsPopupEl.querySelector('.lv-cifra-vel');
    return {
      top: lyricsViewBodyEl.scrollTop, rolando: cifraRolando, segue: lvFollow,
      rolar: r && { nome: r.title, apagado: r.disabled, w: r.getBoundingClientRect().width },
      vel: v && v.textContent, filaOculta: lyricsCifraCtlEl.hidden,
      gaveta: +((lyricsPopupEl.querySelector('.lv-cifra-vels') || { getBoundingClientRect: () => ({ width: 0 }) })
        .getBoundingClientRect().width.toFixed(1)),
      menosX: x('.lv-fonte-menos'), fecharX: x('#lyricsPopupClose'),
      estoura: lyricsPopupEl.querySelector('.popup-header').scrollWidth - lyricsPopupEl.querySelector('.popup-header').clientWidth,
    };
  });

  // 1 · a letra da Biblioteca
  await pg.evaluate(() => openLyricsPopup(window.__m.longa));
  await quadros();
  // A folha SOBE animada, e um clique no meio dela mira um alvo em movimento.
  await pg.waitForFunction(() => lyricsPopupEl.querySelector('.popup-sheet').getAnimations().length === 0);
  const nasce = await estado();
  checar(nasce.rolar && nasce.rolar.nome === 'Rolar sozinho' && !nasce.rolar.apagado
    && nasce.vel === '1×' && !nasce.rolando && nasce.top === 0 && nasce.estoura <= 0,
    '1 · a letra da Biblioteca abre PARADA, no topo, com ▶ e 1× no cabeçalho, sem estourar a 360px',
    JSON.stringify(nasce));
  await pg.click('.lv-cifra-rolar');
  const andou = await esperar(pg, () => lyricsViewBodyEl.scrollTop > 6, null, 15000);
  const indo = await estado();
  checar(andou === true && indo.rolando && indo.rolar.nome === 'Parar a rolagem',
    '1 · o ▶ faz a folha descer sozinha, e o botão vira o parar', porque(andou) || JSON.stringify(indo));

  // 2 · um redesenho no meio, com o layout do corpo VAZIO forçado
  const redesenho = await pg.evaluate(() => {
    lyricsViewBodyEl.scrollTop = 500; cifraPos = 500; cifraEscrito = 500;
    const orig = lvBuildSong;
    lvBuildSong = (...a) => { void lyricsViewBodyEl.scrollHeight; return orig(...a); };
    renderLyricsView();
    lvBuildSong = orig;
    return lyricsViewBodyEl.scrollTop;
  });
  checar(redesenho > 490, '2 · um redesenho no meio da rolagem não devolve a folha ao topo', redesenho);

  // 3 e 4 · a velocidade, à parte da cifra, e a gaveta
  const antesGaveta = await estado();
  await pg.click('.lv-cifra-vel');
  const abriu = await esperar(pg, () => {
    const g = lyricsPopupEl.querySelector('.lv-cifra-vels');
    return g.getAnimations().length === 0 && g.getBoundingClientRect().width > 100;
  }, null, 5000);
  const comGaveta = await estado();
  checar(abriu === true && comGaveta.menosX === antesGaveta.menosX && comGaveta.fecharX === antesGaveta.fecharX,
    '4 · a gaveta abre com largura para o slider, sem mover o A− nem o ✕',
    (porque(abriu) || '') + JSON.stringify([antesGaveta, comGaveta]));
  const vel = await pg.evaluate(async () => {
    const sl = lyricsPopupEl.querySelector('.lv-cifra-slider');
    const um = leituraPxPorS(5000);
    sl.value = '4'; sl.dispatchEvent(new Event('input'));
    await new Promise((r) => setTimeout(r, 200));
    return { razao: leituraPxPorS(5000) / um, rot: cifraVelRotulo(), leitura: await AVDB.getState('leituraVelocidade'),
      cifra: await AVDB.getState('cifraVelocidade'), idxCifra: CIFRA_VELOCIDADES[cifraVelIdx] };
  });
  checar(vel.rot === '2×' && vel.razao === 2 && vel.leitura === 2 && vel.cifra == null && vel.idxCifra === 'auto',
    '3 · a velocidade da letra é gravada à parte, não mexe na da cifra, e o 2× é o dobro do 1×', JSON.stringify(vel));
  await pg.click('.lv-cifra-vel');
  await pg.click('.lv-cifra-rolar');
  const parou = await pg.evaluate(async () => {
    const a = lyricsViewBodyEl.scrollTop;
    await new Promise((r) => setTimeout(r, 300));
    return { rolando: cifraRolando, d: lyricsViewBodyEl.scrollTop - a };
  });
  checar(!parou.rolando && parou.d === 0, '1 · o segundo toque para a folha onde ela está', JSON.stringify(parou));

  // 7 · a letra que cabe inteira
  await pg.evaluate(() => { closeLyricsPopup(); openLyricsPopup(window.__m.curta); });
  await quadros();
  const curta = await estado();
  checar(curta.rolar && curta.rolar.apagado, '7 · letra que cabe inteira: o ▶ fica apagado', JSON.stringify(curta));

  // 5 · a música no ar
  await pg.evaluate(() => {
    closeLyricsPopup();
    currentItem = window.__m.cena; currentId = 'cena'; midiaNoAr = true;
    window.__t = 100;
    authoritativeTime = () => window.__t;
    openLyricsPopup();
  });
  await quadros();
  const noAr = await estado();
  checar(noAr.rolar && noAr.rolar.nome === 'Parar de seguir a música' && noAr.vel === null && noAr.top > 300,
    '5 · com a música no ar o botão mostra que está SEGUINDO, sem velocidade', JSON.stringify(noAr));
  await pg.evaluate(() => {
    lyricsViewBodyEl.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    lyricsViewBodyEl.scrollTop = 0;
    lyricsViewBodyEl.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    window.__t = 120; refreshLyricsView();
  });
  await quadros();
  const dedo = await estado();
  checar(!dedo.segue && dedo.top === 0 && dedo.rolar.nome === 'Seguir a música',
    '5 · o dedo desliga o seguir, e o botão diz isso', JSON.stringify(dedo));
  await pg.click('.lv-cifra-rolar');
  const voltou = await esperar(pg, () => {
    const l = lyricsViewBodyEl.querySelector('.lv-row.current').getBoundingClientRect();
    const c = lyricsViewBodyEl.getBoundingClientRect();
    return Math.abs((l.top + l.bottom) / 2 - (c.top + c.bottom) / 2) < 12;
  }, null, 5000);
  const seguindo = await estado();
  checar(voltou === true && seguindo.segue && !seguindo.rolando,
    '5 · um toque no ▶ volta à estrofe do ar e a acompanhar', porque(voltou) || JSON.stringify(seguindo));

  // A música acaba com a folha aberta: o botão troca de papel; começar de novo o devolve.
  const papeis = await pg.evaluate(() => {
    const nome = () => lyricsPopupEl.querySelector('.lv-cifra-rolar').title;
    midiaNoAr = false; refreshLyricsView();
    const fora = nome();
    lyricsPopupEl.querySelector('.lv-cifra-rolar').click();
    const rolava = cifraRolando;
    midiaNoAr = true; refreshLyricsView();
    return { fora, rolava, dentro: nome(), rolando: cifraRolando, segue: lvFollow };
  });
  checar(papeis.fora === 'Rolar sozinho' && papeis.rolava && papeis.dentro === 'Parar de seguir a música'
    && !papeis.rolando && papeis.segue,
    '5 · a música acabar ou começar com a folha aberta troca o papel do botão', JSON.stringify(papeis));

  // 6 · nada disso falou com o telão
  // A PREMISSA vem junto: a escuta pega um comando de verdade, senão o zero não diz nada.
  const cmds = await pg.evaluate(() => {
    const antes = window.__cmds.length;
    cmd({ type: 'premissa' });
    return { saiu: window.__cmds.slice(0, antes).map((m) => m && m.type), escuta: window.__cmds.length - antes };
  });
  checar(cmds.escuta === 1 && cmds.saiu.length === 0, '6 · nenhum comando saiu para o telão', JSON.stringify(cmds));

  // 7 · a Bíblia não tem a fila
  const biblia = await pg.evaluate(() => {
    closeLyricsPopup();
    bibleSession = { versionId: 1, bookIdx: 0, bookName: 'Gênesis', chapter: 1, idx: 0, projecting: true,
      verses: [{ n: 1, text: 'texto' }, { n: 2, text: 'texto' }] };
    openLyricsPopup();
    const r = { src: lvActiveSource(), oculta: lyricsCifraCtlEl.hidden,
      titulo: getComputedStyle(document.getElementById('lyricsPopupTitle')).display !== 'none' };
    closeLyricsPopup(); bibleSession = null; midiaNoAr = false;
    return r;
  });
  checar(biblia.src === 'bible' && biblia.oculta && biblia.titulo,
    '7 · na Bíblia a fila some e o título volta', JSON.stringify(biblia));

  checar(erros.length === 0, 'nenhum erro de página', erros.join(' | '));
} finally {
  await navegador.close();
  servidor.close();
}

falhas.length ? (console.log('\n' + falhas.length + ' falha(s).'), process.exit(1))
  : console.log('\nTodos passaram.');
