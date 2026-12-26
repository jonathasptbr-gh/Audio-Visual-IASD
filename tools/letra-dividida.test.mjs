#!/usr/bin/env node
// ============================================================================
// A LETRA DA BIBLIOTECA QUEBRA ONDE FOI DEFINIDO (v1.16.5)
//
// Relato do operador: *"em alguns aparelhos, a quebra de linha do auxiliar de
// leitura aberto pela biblioteca não está funcionando corretamente, não quebrando
// a linha onde foi definido"*.
//
// A lista do hinário traz a letra inteira num texto corrido, com as estrofes
// coladas por um ESPAÇO: o fim de uma e o começo da outra saíam na mesma linha.
// Ela era gravada com cara de letra dividida — então ninguém a corrigia, e a cada
// volta ao app sobrescrevia a boa. Só quem tinha o áudio baixado escapava (vale a
// letra do arquivo), daí "em alguns aparelhos".
//
// O que este arquivo trava:
//  1. o texto corrido não vira letra dividida: a música continua na fila;
//  2. e não sobrescreve a letra boa que já está no aparelho;
//  3. a forma errada que JÁ está gravada nos aparelhos também volta à fila;
//  4. abrir a letra pela Biblioteca a conserta na hora, e grava;
//  5. sem rede, abre com o que há, sem esperar;
//  6. música de UMA estrofe só, vinda da fonte certa, não fica na fila para sempre.
//
//   node tools/letra-dividida.test.mjs
// ============================================================================
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { semRedeExterna } from './sem-rede.mjs';
import { servirEstatico, abrirNavegador, esperarCortina, checar, falhas } from './arnes.mjs';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app', 'src', 'main', 'assets', 'web');
const servidor = servirEstatico(RAIZ);
await new Promise((r) => servidor.listen(0, r));
const navegador = await abrirNavegador();
const erros = [];

try {
  const ctx = await navegador.newContext({ viewport: { width: 430, height: 900 } });
  await semRedeExterna(ctx);
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => erros.push('pageerror: ' + e.message));
  await pg.goto(`http://localhost:${servidor.address().port}/controle/`, { waitUntil: 'domcontentloaded' });
  await esperarCortina(pg);

  // A forma dos dados é a MEDIDA na origem (22/12): `\r\n` dentro da estrofe, e um
  // espaço entre estrofes na lista. O texto é de marcador.
  const r = await pg.evaluate(async () => {
    const coll = allCollections().find((c) => c.kind === 'hymnal');
    const meta = { lyric: [
      { order: 1, lyric: 'um a\r\num b' }, { order: 2, lyric: 'dois a' }, { order: 3, lyric: 'dois b\r\ndois c' }] };
    const linha = { id_music: 9001, track: 1, name: 'Marcador', duration: '00:03:00',
      lyric: 'um a\r\num b dois a dois b\r\ndois c' };
    // A `music_9001` só entra no passo 3: o app busca as letras que faltam por conta
    // própria, e com ela servida desde já a boa podia chegar antes da primeira medida.
    const respostas = { [coll.source]: [linha], music_9002: { lyric: [{ order: 1, lyric: 'so uma' }] } };
    const pedidos = [];
    Louvorja.fetchList = async (n) => {
      pedidos.push(n);
      if (!respostas[n]) throw new Error('sem rede');
      return JSON.parse(JSON.stringify(respostas[n]));
    };
    const store = lyricStoreFor(coll.id);
    const naFila = () => songsMissingLyric(coll).some((s) => s.id_music === 9001);
    const folha = async () => {
      const s = collSongs(coll.id).find((x) => x.id_music === 9001);
      openLyricsPopup(await lvItemDaBiblioteca(coll, s));
      const t = [...lyricsViewBodyEl.querySelectorAll('.lv-text')].map((e) => e.innerText);
      closeLyricsPopup();
      return t;
    };
    const s = {};

    await fetchCollectionIndex(coll);
    s.filaDepoisDoIndice = naFila();
    s.buscavel = (lyricFlatLines(store[9001]) || []).join(' ').includes('dois b');

    // 5 · sem rede, antes de haver a boa
    const t0 = performance.now();
    s.semRede = await folha();
    s.semRedeMs = performance.now() - t0;

    // 3 e 4 · a forma errada que a v1.16.4 gravava
    respostas.music_9001 = meta;
    store[9001] = [{ a: null, l: ['um a', 'um b dois a dois b', 'dois c'] }];
    s.filaDoGravadoErrado = naFila();
    s.aberta = await folha();
    s.noBanco = ((await AVDB.getState('lyrics:' + coll.id)) || {})[9001];
    s.filaDepois = naFila();

    // 2 · a volta ao app relê o índice
    await fetchCollectionIndex(coll);
    const daMusica = () => pedidos.filter((n) => n === 'music_9001').length;
    const antes = daMusica();
    s.depoisDoIndice = await folha();
    s.pedidosDaSegunda = daMusica() - antes;

    // 6 · uma estrofe só, de verdade
    store[9001] = lyricStanzasFromMeta(respostas.music_9002);
    s.umaSoNaFila = naFila();
    return s;
  });

  const BOA = JSON.stringify(['um a\num b', 'dois a', 'dois b\ndois c']);
  checar(r.filaDepoisDoIndice && r.buscavel,
    '1 · o texto corrido do índice serve à busca e NÃO tira a música da fila de letras', JSON.stringify(r));
  checar(r.semRede.length === 1 && r.semRedeMs < 1500,
    '5 · sem rede a folha abre com o que há, sem esperar o prazo', JSON.stringify([r.semRede, r.semRedeMs]));
  checar(r.filaDoGravadoErrado === true,
    '3 · a letra que a versão anterior gravou colada também volta à fila');
  checar(JSON.stringify(r.aberta) === BOA,
    '4 · abrir pela Biblioteca mostra cada linha onde ela foi definida', JSON.stringify(r.aberta));
  checar(Array.isArray(r.noBanco) && r.noBanco.length === 3 && !r.filaDepois,
    '4 · e o conserto fica gravado: a música sai da fila', JSON.stringify(r.noBanco));
  checar(JSON.stringify(r.depoisDoIndice) === BOA && r.pedidosDaSegunda === 0,
    '2 · reler o índice não sobrescreve a letra boa, e a segunda abertura não vai à rede',
    JSON.stringify([r.depoisDoIndice, r.pedidosDaSegunda]));
  checar(r.umaSoNaFila === false,
    '6 · uma música de uma estrofe só, vinda da fonte certa, não volta à fila para sempre');
  checar(erros.length === 0, 'nenhum erro de página', erros.join(' | '));
} finally {
  await navegador.close();
  servidor.close();
}

falhas.length ? (console.log('\n' + falhas.length + ' falha(s).'), process.exit(1))
  : console.log('\nTodos passaram.');
