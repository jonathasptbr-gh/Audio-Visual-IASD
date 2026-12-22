#!/usr/bin/env node
// ============================================================================
// AS CAPTURAS DO GUIA — as telas do app que o site mostra, tiradas do app
//
// O site mostra o app em `site/telas/` (800×1632, a página de entrada) e em
// `site/telas/320/` (320×652, o guia). Até a v1.16.2 elas eram fotos do aparelho
// do operador: cada lote que mexia numa tela deixava a foto para trás, e refazer
// dependia de alguém com o celular na mão. Aqui a MESMA base web do APK é aberta
// no Chromium, com um acervo de exemplo e a ponte de mentira, e fotografada.
//
//   node tools/capturas-do-guia.mjs                  refaz todas
//   node tools/capturas-do-guia.mjs conectar biblia  refaz só essas
//   node tools/capturas-do-guia.mjs --para ~/tmp     grava noutro lugar
//
// O QUE ELE NÃO É: oráculo. Não reprova desenho nenhum — a foto se OLHA antes de
// commitar. O que ele recusa é gravar foto errada calado: cena que não abriu,
// erro de página ou máquina sem a Roboto (a fonte do Android; sem ela a letra sai
// com outra largura) param o script.
//
// AS MARCAÇÕES NUMERADAS do guia (os círculos sobre a captura) moram no SVG de
// `site/sonoplastia/index.html`, em coordenadas da imagem. Quem as escreve é este
// script, medindo cada peça na tela fotografada (`FIGURAS`): peça que mudou de
// lugar leva o número junto, e peça que SUMIU reprova a cena — é a legenda que
// passou a citar o que não existe. O texto das legendas é escrito à mão, lá.
// ============================================================================
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { semRedeExterna } from './sem-rede.mjs';
import { servirEstatico, abrirNavegador, esperarCortina, comTema, comModoAvancado, RAIZ_WEB, RAIZ_SITE } from './arnes.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const FOTOS = path.join(AQUI, 'fixtures', 'guia');
// 400×816 a 2× são exatamente os 800×1632 do site.
const LARGURA = 400, ALTURA = 816;

const args = process.argv.slice(2);
const iPara = args.indexOf('--para');
const DESTINO = iPara >= 0 ? path.resolve(args.splice(iPara, 2)[1]) : path.join(RAIZ_SITE, 'telas');
const GUIA = iPara >= 0 ? null : path.join(RAIZ_SITE, 'sonoplastia', 'index.html');

const foto = (n) => 'data:image/jpeg;base64,' + fs.readFileSync(path.join(FOTOS, n + '.jpg')).toString('base64');

// A PONTE DE MENTIRA: o app se acha no aparelho (a Liturgia, o YouTube, a cifra e
// as conexões só existem com ela), e todo método não escrito aqui responde `null`.
const PONTE = (yt) => {
  let semente = 7;   // o mesmo sorteio a cada rodada
  Math.random = () => (semente = (semente * 16807) % 2147483647) / 2147483647;
  const resolver = (id, v) => setTimeout(() => window.__avResolve(id, v), 0);
  const B = {
    shellVersion: () => 92, role: () => 'controle', appVersion: () => '1.16.3',
    takeShare: (id) => resolver(id, ''), busPost() {}, otaConfirm() {},
    displays: (id) => resolver(id, []), listFolder: (id) => resolver(id, []),
    castTarget: (id) => resolver(id, { label: '' }),
    ytSearch: (id) => resolver(id, yt),
    espelhoEstado: (id) => resolver(id, { ligado: false, telas: [] }),
    espelhoRedes: (id) => resolver(id, [{ via: 'wifi', ip: '192.168.0.12' }]),
    letrasEstado: (id) => resolver(id, window.__letras),
    letrasLigar: (id) => { window.__letras = { ativo: true, url: 'http://192.168.0.12:8788/letras/', via: 'wifi', leitores: 12, vias: window.__letras.vias }; resolver(id, window.__letras); },
    letrasPublicar: (id) => resolver(id, true),
    cifraHtml: (id) => resolver(id, { status: 200, html: window.__cifra }),
  };
  window.__letras = { ativo: false, url: '', via: '', leitores: 0, vias: [{ via: 'wifi', ip: '192.168.0.12' }] };
  window.__cifra = '<div>Tom: D</div><pre>'
    + ['[Intro] <b>Bm</b>  <b>D7M/A</b>  <b>G7M</b>  <b>B7(4)</b>  <b>B7</b>', '        <b>Em7</b>  <b>A7</b>  <b>D4</b>  <b>D</b>', '',
      ' <b>D</b>     <b>Bm7</b>    <b>A/C#</b>  <b>D</b>   <b>G</b>', 'Santo, santo, san--to! Deus', '',
      ' <b>Em6</b> <b>F#m7</b> <b>Bm7</b>', 'onipoten--te!', '',
      '<b>A/C#</b>  <b>D</b>  <b>A/C#</b>   <b>Bm</b>  <b>A/C#</b>  <b>D</b>  <b>E7(4)</b>', 'Cedo de   ma---nhã, can--ta---remos', '',
      ' <b>E7</b>    <b>A4</b>  <b>A7</b>', 'Teu louvor', '',
      ' <b>D</b>     <b>Bm7</b>     <b>A7</b>  <b>D7</b>   <b>G</b>', 'Santo, santo, san--to! Deus', '',
      ' <b>Em6</b> <b>F#m7</b> <b>Bm7</b>', 'Jeová triú---no!', ''].join('\n') + '</pre>';
  window.__AVBridge = new Proxy(B, { get(t, n) {
    if (n in t) return t[n];
    return (id) => { if (typeof id === 'string') resolver(id, null); };
  } });
};

// O ACERVO DE EXEMPLO, comum a todas as cenas: os nomes que o guia cita.
const ACERVO = async (fotos) => {
  const H22 = 'Hinário Adventista 2022', H96 = 'Hinário Adventista 1996';
  const blob = async (u) => (await fetch(u)).blob();
  const thumbs = {};
  for (const [k, u] of Object.entries(fotos)) thumbs[k] = await blob(u);
  window.__thumbs = thumbs;
  const nomes22 = { 1: 'Santo, Santo, Santo!', 2: 'Ó Adorai o Senhor', 3: 'O Deus Eterno Reina', 4: 'Louvor ao Trino Deus',
    5: 'Jubilosos Te Adoramos', 6: 'Nós Te Adoramos', 7: 'Sejas Louvado', 16: 'Sublime Amor', 160: 'Crescendo em Graça',
    186: 'Ó Mestre, o Mar se Revolta', 216: 'Pode Cair o Mundo', 219: 'Da Igreja o Fundamento', 424: 'Canção Para Meu Bebê',
    427: 'Venham, Crianças', 442: 'Jesus Voltará', 457: 'Jesus Vem Logo', 533: 'Louvai-O', 572: 'Ofertório', 600: 'Em Paz eu Vou' };
  const nomes96 = { 229: 'Teu Coração em Paz', 382: 'Não Ando Só', 419: 'Bendita Hora de Oração', 476: 'Eu Achei' };
  const faixas = (n, nomes, pre) => Array.from({ length: n }, (_, i) => ({
    id_music: pre + (i + 1), track: i + 1, name: nomes[i + 1] || 'Hino ' + (i + 1), duration: '3:20',
    has_instrumental_music: true, fileIdFull: pre + 'f' + (i + 1), fileIdPlayback: pre + 'p' + (i + 1) }));
  const agora = Date.now();
  collState['hymnal-2022'] = { indexSyncedAt: agora, isHymnal: true, songs: faixas(600, nomes22, 'n') };
  collState['hymnal-1996'] = { indexSyncedAt: agora, isHymnal: true, songs: faixas(613, nomes96, 'v') };
  const cat = (name, order, albs) => ({ id_category: order, name, order, albums: albs.map(([id, n]) => ({ id_album: id, name: n })) });
  const cats = [cat('CDs Oficiais/Ano', 1, [[101, 'Sou de Jesus'], [102, 'Momentos de Louvor 2007'], [103, 'Momentos de Louvor 2006'], [104, 'A Grande Esperança']]),
    cat('Diversas', 2, [[201, 'Celebra São Paulo 3'], [202, 'Músicas Diversas'], [203, 'Vencedor Cada Dia'], [204, 'Geração Esperança']])];
  albumCatalog = { categories: cats, albums: cats.flatMap((c) => c.albums) };
  const album = (id, nomes) => { collState['album-' + id] = { indexSyncedAt: agora, songs: nomes.map((n, i) => ({
    id_music: 'a' + id + i, track: i + 1, name: n, duration: '3:20', has_instrumental_music: false, fileIdFull: 'af' + id + i, fileIdPlayback: null })) }; };
  album(101, ['Falar com Deus']); album(102, ['Pode Cair o Mundo, Estou em Paz']); album(103, ['Crescendo em Graça']);
  album(104, ['Somos Teus']); album(201, ['Salmo 34']); album(202, ['Agnus Dei']);
  album(203, ['Pode Cair o Mundo, Estou em Paz']); album(204, ['Em Paz eu Vou']);
  // AS SÉRIES: os episódios do ano até o sábado corrente, pela régua do próprio app.
  const sab = AVSerie.sabadoDaSemana();
  const plantar = (marca, n) => {
    const coll = allCollections().find((c) => c.serie && c.name.startsWith(marca));
    const dia = (i) => { const d = new Date(coll.serie.ano, sab.mes - 1, sab.dia - 7 * i); return { mes: d.getMonth() + 1, dia: d.getDate() }; };
    collState[coll.id] = { indexSyncedAt: agora, serieDiarioEm: agora, songs: Array.from({ length: n }, (_, i) => ({
      id_music: marca + i, name: marca + ' — ' + AVSerie.rotuloData(dia(i)), ytUrl: 'https://youtu.be/' + i, seconds: 300, canal: marca, serieData: dia(i) })) };
  };
  plantar('Informativo', 51); plantar('Provai', 51);
  const peso = { 'hymnal-2022': 3.2e9, 'hymnal-1996': 5.7e9, 'album-101': 5e8, 'album-102': 7e8, 'album-103': 7e8, 'album-104': 5e8,
    'album-201': 9e8, 'album-202': 11e8, 'album-203': 6e8, 'album-204': 8e8 };
  for (const [id, b] of Object.entries(peso)) { ui(id).bytes = b * 1.0486; pesoConferido.add(id); }
  // A LETRA para a busca por trecho (um verso por hino, o que a busca do guia cita).
  const verso = { n16: 'no lar dos Céus Em paz e glória eterna! Pra sempre ali', n160: 'Eu entrego a Jesus Meus caprichos pessoais As vontades em paz',
    n186: 'para vos salvar Sim, sossegai! Mestre, chegou a bonança, em paz', n216: 'tristeza e sem rancor A glória Desta terra é passageira, em paz',
    n219: 'em santa união em paz' };
  lyricStore['hymnal-2022'] = {};
  const comLetra = Object.entries(verso);
  for (const [k, v] of comLetra) await AVDB.fileAdd({ id: k.replace('n', 'nf'), folder: 'hymnal-2022', name: k, srcName: k, type: 'audio/mpeg', kind: 'audio', size: 8, lyrics: [{ time: 1, text: v }], blob: null });
  window.__letraSanto = [
    { cover: true, time: 0, text: 'Santo, Santo, Santo!', auxText: '1' },
    { time: 9, text: 'Santo, santo, santo!\nDeus onipotente!' }, { time: 18, text: 'Cedo de manhã\ncantaremos Teu louvor' },
    { time: 27, text: 'Santo, santo, santo!\nDeus Jeová triúno!' }, { time: 40, text: 'És Deus excelso\nnosso Criador' },
    { time: 52, text: 'Santo, santo, santo!\nNós, os pecadores' }, { time: 62, text: 'Não podemos ver\nTua glória sem tremor' },
    { time: 72, text: 'Tu somente és santo,\nnão há nenhum outro' }, { time: 82, text: 'Puro e perfeito,\nexcelso Benfeitor' }];
  const wav = (seg) => {
    const sr = 8000, n = sr * seg, buf = new ArrayBuffer(44 + n), dv = new DataView(buf);
    const wr = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
    wr(0, 'RIFF'); dv.setUint32(4, 36 + n, true); wr(8, 'WAVEfmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true);
    dv.setUint16(22, 1, true); dv.setUint32(24, sr, true); dv.setUint32(28, sr, true); dv.setUint16(32, 1, true); dv.setUint16(34, 8, true);
    wr(36, 'data'); dv.setUint32(40, n, true); new Uint8Array(buf, 44).fill(128);
    return new Blob([buf], { type: 'audio/wav' });
  };
  for (const [k, b] of Object.entries(thumbs)) await AVDB.opfsWriteFile('guia/' + k + '.jpg', b);
  window.__ids = {};
  window.__por = async (chave, nome, album, num, extra) => {
    const rec = await AVDB.addMedia(wav((extra && extra.seg) || 237), { name: nome, type: 'audio/wav', kind: 'audio', list: 'avulsos', thumb: thumbs[chave] });
    const limpo = nome.replace(/^\d+\. | \(Cantado\)$/g, '');
    const fundo = 'guia/' + chave + '.jpg';
    const letra = ((extra && extra.letra) || [{ cover: true, time: 0, text: null }, { time: 200, text: ' ' }]).map((l) => Object.assign({ cover: false, imageOpfsPath: fundo }, l));
    const campos = { hymnAlbum: album, hymnName: limpo, hymnTrack: num || null, lyrics: letra };
    await new Promise((ok, nao) => {
      const q = indexedDB.open('av-iasd');
      q.onerror = () => nao(q.error);
      q.onsuccess = () => {
        const db = q.result, tx = db.transaction('media', 'readwrite'), st = tx.objectStore('media'), g = st.get(rec.id);
        g.onsuccess = () => st.put(Object.assign(g.result, campos));
        tx.oncomplete = () => { db.close(); ok(); }; tx.onerror = () => nao(tx.error);
      };
    });
    window.__ids[chave] = rec.id;
    return rec.id;
  };
  await __por('nao-ando-so', '382. Não Ando Só (Cantado)', H96, 382);
  await __por('falar-com-deus', 'Falar com Deus (Cantado)', 'Sou de Jesus');
  await __por('crescendo-em-graca', 'Crescendo em Graça (Cantado)', 'Momentos de Louvor 2006');
  await __por('cancao-para-meu-bebe', '424. Canção Para Meu Bebê (Cantado)', H22, 424);
  await __por('bendita-hora', '419. Bendita Hora de Oração (Cantado)', H96, 419);
  await __por('santo', '001. Santo, Santo, Santo! (Cantado)', H22, 1, { seg: 137, letra: __letraSanto });
  await load(); renderLibrary();
};

// O Cronograma do sábado: dois momentos, com as mídias debaixo deles.
const CRONOGRAMA = async () => {
  setAppMode('full');
  const quem = ['nao-ando-so', 'falar-com-deus', 'crescendo-em-graca', 'cancao-para-meu-bebe', 'bendita-hora'].map((k) => __ids[k]);
  for (const id of quem) await AVDB.listAdd('imports', id);
  await load();
  await itinAdicionar(540, 'Louvor');
  await itinAdicionar(630, 'Mensagem musical');
  const mom = (await AVDB.listItems('imports')).filter((r) => r.cue === 'momento');
  const m = (n) => mom.find((r) => r.name === n).id;
  await AVDB.listSet('imports', () => [m('Louvor'), quem[0], quem[1], quem[4], m('Mensagem musical'), quem[2], quem[3]]);
  await load(); renderLibrary();
};
// PÕE NO AR neste celular (sem TV, a prévia é quem toca) e para no segundo pedido.
const NO_AR = async ([chave, seg]) => {
  await modoLocal();
  await send(__ids[chave]);
  const v = await new Promise((ok, nao) => {
    const fim = Date.now() + 8000;
    const olhar = () => {
      const m = [...document.querySelectorAll('video,audio')].find((x) => x.duration > 60 && !x.paused);
      if (m) ok(m); else if (Date.now() > fim) nao(new Error('a música não começou')); else setTimeout(olhar, 60);
    };
    olhar();
  });
  v.currentTime = seg;
  await new Promise((r) => setTimeout(r, 900));
};
const BIBLIA = async () => {
  const vs = ['No começo Deus criou os céus e a terra.',
    'A terra era um vazio, sem nenhum ser vivente, e estava coberta por um mar profundo. A escuridão cobria o mar, e o Espírito de Deus se movia por cima da água.',
    'Então Deus disse: - Que haja luz! E a luz começou a existir.', 'Deus viu que a luz era boa e a separou da escuridão.'].map((text, i) => ({ n: i + 1, text }));
  bibleVersions = [{ id: 'ntlh', name: 'Nova Tradução na Linguagem de Hoje (NTLH)' }]; bibleVersionId = 'ntlh';
  await AVDB.setState('bible:ntlh_' + bibleBookId(0) + '_1', { verses: vs, syncedAt: Date.now() });
  abrirBiblia();
  bibleSel = { bookIdx: 0, chapter: 1 }; bibleChapterData = { verses: vs };
  startBibleReading(0);
  projectBibleVerse(0);
};
const HISTORICO = async () => {
  const H22 = 'Áudio · Hinário Adventista 2022', H96 = 'Áudio · Hinário Adventista 1996';
  const dia = (n, h, m) => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(h, m, 0, 0); return d.getTime(); };
  const it = (n, h, m, nome, sub, repor = true) => ({ id: nome + n, nome, sub, hora: dia(n, h, m), vezes: 1, rec: repor ? { t: 'acervo', f: 'x', s: nome } : null });
  const sab = (new Date().getDay() + 1) % 7 || 7, qua = (new Date().getDay() + 4) % 7 || 7;
  const ses = [[sab, 9, [it(sab, 11, 58, '572. Ofertório (Cantado)', H22), it(sab, 10, 31, '382. Não Ando Só (Cantado)', H96),
    it(sab, 9, 40, 'Provai e Vede', 'Vídeo · 720p · 5:21', false), it(sab, 9, 2, '001. Santo, Santo, Santo! (Cantado)', H22)]],
  [qua, 19, [it(qua, 20, 12, '419. Bendita Hora de Oração (Cantado)', H96), it(qua, 19, 31, '442. Jesus Voltará (Cantado)', H22)]],
  [sab + 7, 9, [it(sab + 7, 10, 40, '427. Venham, Crianças (Cantado)', H22), it(sab + 7, 9, 50, 'Informativo Mundial das Missões', 'Vídeo · 720p · 2:54', false),
    it(sab + 7, 9, 5, '476. Eu Achei (Cantado)', H96)]]].sort((a, b) => a[0] - b[0]);
  historico = ses.map(([n, h, itens]) => ({ inicio: dia(n, h, 0), itens }));
  openFadePopup(); trocarSecao('hist', { animar: false });
};
const CIFRA_OU_LETRA = async (fonte) => {
  openHymnSearch(false);
  const rec = await AVDB.getMedia(__ids.santo);
  lvSource = fonte; openLyricsPopup(rec);
  if (lvActiveSource() !== fonte) { lvSource = fonte; renderLyricsView(); }
};
const digitar = async (q) => {
  openHymnSearch(false);
  hymnSearchInputEl.value = q; hymnSearchInputEl.dispatchEvent(new Event('input', { bubbles: true }));
  await ensureLyricIndex();
  await new Promise((r) => setTimeout(r, 600));
};

// `site`: também vai grande para a página de entrada. `antes`: [função, argumento].
const CENAS = {
  conectar: { site: true, facil: true, alvo: '#castConn' },
  liturgia: { site: true, facil: true, abrir: () => modoLocal(), alvo: '.semana-raiz' },
  'modo-facil': { site: true, facil: true, antes: [[NO_AR, ['santo', 44]]], alvo: '#simpleLyrics' },
  biblioteca: { site: true, abrir: () => openHymnSearch(false), alvo: '#hymnSearchPopup' },
  busca: { site: true, guia: false, antes: [[digitar, 'Arautos do rei']], abrir: async () => {
    await buscarNoYoutube('Arautos do rei', true);
    await new Promise((r) => setTimeout(r, 500));
    hymnResultsEl.scrollTop = 1e6;
    document.querySelectorAll('#hymnSearchPopup *').forEach((n) => { if (n.scrollHeight > n.clientHeight + 40) n.scrollTop = 1e6; });
  }, alvo: '#hymnResults' },
  'busca-letra': { antes: [[digitar, 'Em paz']], alvo: '#hymnResults .hymn-result' },
  destinos: { site: true, antes: [[CRONOGRAMA]], abrir: () => { openYtMenu({ id: 'exemplo0001', url: 'https://youtu.be/exemplo0001', name: 'ARAUTOS DO REI - MEDLEY 3 (DVD ARAUTOS 50 ANOS)' }); songMenuPopupEl.classList.add('open'); }, alvo: '#songMenuPopup.open' },
  'hinario-temas': { site: true, abrir: async () => {
    openHymnSearch(false);
    const card = [...document.querySelectorAll('#hymnResults .hymnal-card')].find((el) => el.textContent.includes('2022'));
    card.querySelector('.coll-bar').click();
    await new Promise((r) => setTimeout(r, 500));
    document.querySelector('#hymnResults .hymnal-card .coll-songs .hymn-result .row').click();
    await new Promise((r) => setTimeout(r, 500));
    document.querySelector('#hymnResults .hymnal-card .coll-bar').scrollIntoView({ block: 'start' });
  }, alvo: '#hymnResults .hymn-gaveta' },
  cronograma: { site: true, antes: [[CRONOGRAMA], [NO_AR, ['nao-ando-so', 3]]], alvo: '#library .momento' },
  cronogramas: { antes: [[CRONOGRAMA]], abrir: async () => {
    await AVDB.cronoCriar({ nome: 'Domingo à noite', momentos: [] }); const c = await AVDB.cronoLer(); await AVDB.cronoTrocar(c.itens[0].id); await load(); renderLibrary();
    await abrirCronoGaveta();
  }, alvo: '#cronoGaveta.aberta' },
  letra: { site: true, antes: [[CIFRA_OU_LETRA, 'letra']], alvo: '#lyricsPopup.open' },
  cifra: { site: true, antes: [[CIFRA_OU_LETRA, 'cifra']], alvo: '.lv-cifra-acordes' },
  playlist: { site: true, abrir: async () => {
    // Só os hinos com nome: a lista sorteada não pode mostrar "Hino 302".
    for (const c of Object.values(collState)) if (c.songs) c.songs = c.songs.filter((m) => !/^Hino \d+$/.test(m.name));
    await AVDB.setState('sorteioPrefs', { variante: 'cantada', quantos: 10 }); await abrirSorteio(); }, espera: 2500, alvo: '#sorteioPopup.open' },
  biblia: { site: true, antes: [[BIBLIA]], alvo: '.bible-vsec.cur' },
  ferramentas: { site: true, antes: [[CRONOGRAMA]], abrir: () => abrirFerramentas(), alvo: '#ferrTile_edicao' },
  'editar-midia': { antes: [[CRONOGRAMA]], abrir: async () => {
    document.getElementById('pvRecolherBtn').click();   // a prévia recolhida dá altura ao formulário
    abrirFerramentas(); document.getElementById('ferrTile_edicao').click();
    await new Promise((r) => setTimeout(r, 500));
    await edicaoEscolherItem({ id: __ids['falar-com-deus'] });
  }, alvo: '#edicaoLista .edicao-card' },
  conexoes: { site: true, abrir: async () => {
    abrirCast(); await new Promise((r) => setTimeout(r, 400)); document.getElementById('letrasBtn').click();
  }, alvo: '#letrasLive.aberto' },
  transferir: { abrir: async () => { openFadePopup(); trocarSecao('pacote', { animar: false }); }, alvo: '#pacoteLista .pacote-linha' },
  historico: { site: true, antes: [[HISTORICO]], alvo: '#histList .row-item' },
};

// AS FIGURAS DO GUIA: o `clipPath` da imagem → a cena e a peça de cada número, na
// ordem da legenda: [seletor, fração da largura, fração da altura].
const LISTA = '#library .lib-item:not(.momento)';
const FIGURAS = {
  d12c1: ['modo-facil', [['#simpleCastBtn', 1.5, 0.5], ['#simpleSettingsBtn', -0.4, 0.5], ['#hymnSearchInput', 0.82, 0.5], ['#simpleLyrics', 0.08, 0.4], ['#simpleNpName', 0.03, 0.5], ['#simplePlay', 0.8, 0.3]]],
  d12c2: ['conectar', [['#castMirrorBtn', 0.9, 0.5], ['#castNetBtn', 0.9, 0.5], ['#castLocalBtn', 0.9, 0.5], ['#letrasBtn', 0.9, 0.5]]],
  d12c3: ['liturgia', [['.semana-raiz-cab', 0.55, 0.5], ['.hymnal-card', 0.85, 0.5], ['#hymnSearchInput', 0.92, 0.5]]],
  i23a1: ['cronograma', [['#itinBarBtn', 1.4, 0.5], ['#cronoTitulo', 1.08, 0.5], ['#settingsBtn', -0.35, 0.5], ['.momento .row-name', 0.4, 0.5], [LISTA + ' .row-sub', 0.92, 0], ['.row-mais', 0.2, 1.2], ['#bibleBtn', 1.02, 0.5]]],
  i23a2: ['cronograma', [['#hymnSearchInput', 0.88, 0.5], ['#durTime', 0.2, -0.1], ['#preview', 0.75, 0.78], ['#repeat', 1.05, 0], ['#lyricsViewBtn', -0.05, 0]]],
  i23a3: ['conectar', [['#castMirrorBtn', 0.9, 0.5], ['#castNetBtn', 0.9, 0.5], ['#castLocalBtn', 0.9, 0.5], ['#letrasBtn', 0.9, 0.5]]],
  i23a11: ['conexoes', [['#letrasBtn', 0.9, 0.5], ['#letrasLive canvas, #letrasLive svg', 0, 0.5], ['#letrasCopiar', 0.5, -0.35], ['#letrasLive', 0.9, 0.95]]],
  i23a4: ['cronograma', [[LISTA + ' .row-sub', 0.92, 0], ['.row-stop', 0.05, 0.9], [LISTA + ' >> nth=1 >> .row-name', 0.92, 0.5], ['.row-mais >> nth=1', 0.2, 1.2], [LISTA + ' >> nth=2 >> .row-sub', 0.85, 1.1], [LISTA + ' >> nth=3 >> .row-name', 0.92, 0.5]]],
  i23a5: ['destinos', [['#songMenuPopup .song-menu-seg-row', 0.5, 0.4], ['#songMenuPopup .song-menu-seg-row >> nth=1', 0.5, 0.5], ['#songMenuPopup .song-menu-sel', 0.75, 0.5], ['#songMenuPopup .song-menu-sel >> nth=1', 0.75, 0.5], ['#songMenuPopup .song-menu-sel >> nth=2 >> .song-menu-check', 0.5, 0.5], ['#songMenuPopup .song-menu-go', 0.88, 0.5]]],
  i23a6: ['cronogramas', [['#cronoTitulo', 1.08, 0.5], ['.crono-item.ativo .crono-trocar', 0.5, 0.4], ['.crono-item .crono-enviar', -0.4, 0.5], ['.crono-item .row-mais >> nth=1', -0.35, 0.5], ['#cronoNovo', 0.15, 0.5], ['#cronoModelo', 0.15, 0.5]]],
  i23a7: ['biblioteca', [['#hymnSearchInput', 0.88, 0.5], ['.coll-group--fav .coll-group-name', 0.85, 0.5], ['.hymnal-card', 0.9, 0.5], ['.hymnal-card >> nth=2', 0.8, 0.5], ['.coll-group:not(.coll-group--fav)', 0.6, 0.5], ['.coll-group:not(.coll-group--fav) >> nth=1', 0.6, 0.5], ['.lib-importar-btn', 0.15, 0.5]]],
  i23a8: ['hinario-temas', [['.coll-bar-rm', -0.6, 0.5], ['.hino-indice-bar', 0.55, 0.5], ['.hino-secao-nome', 0.5, 0.5], ['.hymn-result.expanded .fit-opt >> nth=1', 0.95, 0.1], ['.dest-botoes .dest-btn >> nth=3', 1.05, 0.1], ['.dest-largo', 0.92, 0.5]]],
  i23a9: ['busca-letra', [['#hymnSearchInput', 0.6, 0.5], ['.hymn-result .row-name', 0.85, 0.5], ['.hymn-result .hymn-sub >> nth=2', 0.75, 0.2], ['.hymn-lyric-hit >> nth=1', 0.9, -0.3]]],
  i23a10: ['playlist', [['#sorteioList .lib-search', 0.9, 0.5], ['#sorteioList .song-menu-seg-row', 0.5, 0.35], ['#sorteioList .misc-chip >> nth=2', 0.95, 0.1], ['.sorteio-res-btn >> nth=1', 0.75, 0.5], ['.sorteio-linha--quantas', 0.94, 0.4], ['#sorteioPopup .sorteio-sortear', 0.5, 1.1], ['#sorteioPopup .song-menu-go', 0.12, 0.5], ['#sorteioPopup .sorteio-dest >> nth=1', 0.5, 0.95]]],
  i23b1: ['biblia', [['.bible-vsec.adj >> nth=1', 0.94, 0.15], ['.bible-vsec.cur', 0.9, 0.7], ['.bible-ref-part--cap', 0.5, -0.2], ['.cue-save-btn', 1.05, -0.1], ['#preview', 0.75, 0.25], ['#pvCamadaBtn', -0.5, 0.6]]],
  i23b2: ['ferramentas', [['#ferrTile_clock', 0.88, 0.5], ['#ferrTile_stopwatch', 0.04, 0.12], ['#ferrTile_timer', 0.88, 0.5], ['#ferrTile_msg', 0.04, 0.12], ['#ferrTile_draw', 0.88, 0.5], ['#ferrTile_edicao', 0.04, 0.12], ['#toolsFechar', 0.8, 0.5]]],
  i23b3: ['editar-midia', [['.edicao-card', 0.72, 0.5], ['.edicao-faixa', 0.5, 0.5], ['.edicao-passo', 0, 0.2], ['#edicaoLista .pacote-linha:has-text("Fade de entrada")', 0.8, 0.35], ['#edicaoLista .pacote-linha:has-text("Fade de saída")', 0.8, 0.35], ['#edicaoLista .pacote-linha:has-text("Só o áudio")', 0.8, 0.2], ['#edicaoLista .edicao-nome .lib-search', 0.94, 0.5], ['#edicaoConfirmar', 0.88, 0.5]]],
  i23b4: ['letra', [['#lyricsPopup .fit-opt[data-lvsrc="cifra"]', 0.1, 0.3], ['.lv-fonte-menos', -0.6, 0.5], ['#lyricsViewBody', 0.94, 0.4]]],
  i23b5: ['cifra', [['#cifraCheiaBtn', 1.5, 0.5], ['#lyricsViewBody', 0.35, 0.13], ['#lyricsViewBody', 0.85, 0.46]]],
  i23b6: ['cronograma', [['#viewToggle', 1.2, 0.8], ['#pvRecolherBtn', 1.2, 0.5], ['#pvCastBtn', -0.1, 0.8], ['#muteToggle', 1.4, 0.4], ['#pvFullBtn', -0.2, 0.4]]],
  i23b7: ['transferir', [['#pacoteLista .song-menu-check >> nth=1', -0.6, 0.5], ['#pacoteLista .song-menu-sub >> nth=4', 1.4, 0.3], ['#pacoteExportarTile', 0.15, 0.3], ['#pacoteImportarTile', 0.15, 0.3]]],
  i23b8: ['historico', [['.hist-sessao-tit', 0.55, 0.9], ['#histList .row-item .row-btn >> nth=1', 0, 0.1], ['.hist-sessao .row-btn', -0.4, 0.5], ['.hist-arquivada', 0.88, 0.6], ['#histClear', 0.85, 0.5]]],
};

// Escreve no guia os centros medidos, em unidades do SVG: a imagem mede 150×306.
function marcarNoGuia(id, centros) {
  const linhas = fs.readFileSync(GUIA, 'utf8').split('\n');
  const i = linhas.findIndex((l) => l.includes('url(#' + id + ')"/>'));
  if (i < 0) throw new Error('figura ' + id + ' não está no guia');
  const m = linhas[i].match(new RegExp('<image [^>]*x="(\\d+)" y="(\\d+)"[^>]*url\\(#' + id + '\\)'));
  const x0 = +m[1], y0 = +m[2];
  let n = 0;
  linhas[i] = linhas[i].replace(/<circle cx="([\d.]+)" cy="([\d.]+)"( r="9"[^>]*>)<text x="[\d.]+" y="[\d.]+"/g, (tudo, cx, cy, resto) => {
    if (+cx < x0 || +cx > x0 + 150 || +cy < y0 || +cy > y0 + 306) return tudo;   // o número da legenda
    const c = centros[n++];
    if (!c) return tudo;
    const x = (x0 + c[0] * 150 / LARGURA).toFixed(1), y = y0 + c[1] * 306 / ALTURA;
    return '<circle cx="' + x + '" cy="' + y.toFixed(1) + '"' + resto + '<text x="' + x + '" y="' + (y + 4).toFixed(1) + '"';
  });
  if (n !== centros.length) throw new Error('figura ' + id + ': ' + n + ' números na captura e ' + centros.length + ' peças medidas');
  fs.writeFileSync(GUIA, linhas.join('\n'));
}

// ----------------------------------------------------------------------------
if (!/roboto/i.test(execFileSync('fc-match', ['Roboto']).toString())) {
  console.error('sem a fonte Roboto nesta máquina (apt install fonts-roboto): a letra sairia com outra largura.');
  process.exit(2);
}
const pedidas = args.length ? args : Object.keys(CENAS);
for (const n of pedidas) if (!CENAS[n]) { console.error('cena desconhecida: ' + n + ' (há: ' + Object.keys(CENAS).join(', ') + ')'); process.exit(2); }

const servidor = servirEstatico(RAIZ_WEB);
await new Promise((r) => servidor.listen(0, r));
const base = 'http://localhost:' + servidor.address().port;
const navegador = await abrirNavegador({ args: ['--autoplay-policy=no-user-gesture-required'] });
const FOTOS_DO_ACERVO = Object.fromEntries(['nao-ando-so', 'falar-com-deus', 'crescendo-em-graca', 'cancao-para-meu-bebe', 'bendita-hora'].map((n) => [n, foto(n)]));
const YT = [
  { id: 'exemplo0001', url: 'https://youtu.be/exemplo0001', name: 'ARAUTOS DO REI - MEDLEY 3 (DVD ARAUTOS 50 ANOS)', author: 'GravadoraNT', seconds: 480, thumb: foto('youtube-1') },
  { id: 'exemplo0002', url: 'https://youtu.be/exemplo0002', name: 'Arautos do Rei - Começando Aqui', author: 'Rede Novo Tempo de Comunicação', seconds: 270, thumb: foto('youtube-2') },
];

let falhou = 0;
async function fotografar(nome) {
  const cena = CENAS[nome];
  const ctx = await navegador.newContext({ viewport: { width: LARGURA, height: ALTURA }, deviceScaleFactor: 2, hasTouch: true, reducedMotion: 'reduce' });
  const erros = [];
  try {
    await semRedeExterna(ctx);
    await comTema(ctx, 'escuro');
    if (!cena.facil) await comModoAvancado(ctx);
    const pg = await ctx.newPage();
    pg.on('pageerror', (e) => erros.push(e.message));
    await pg.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = ':root{font-family:Roboto,system-ui,sans-serif} body,button,input{font-family:Roboto,system-ui,sans-serif}'; document.head.appendChild(s); }); });
    await pg.addInitScript(PONTE, YT);
    await pg.goto(base + '/controle/', { waitUntil: 'domcontentloaded' });
    await esperarCortina(pg);
    await pg.waitForFunction(() => window.__NATIVE__ === true && window.AVDB && typeof window.__avBack === 'function');
    await pg.evaluate(() => { window.modoLocal = async () => { document.getElementById('castLocalBtn').click(); await new Promise((r) => setTimeout(r, 500)); }; });
    await pg.evaluate(ACERVO, FOTOS_DO_ACERVO);
    for (const [f, arg] of cena.antes || []) await pg.evaluate(f, arg);
    if (cena.abrir) await pg.evaluate(cena.abrir);
    await pg.waitForSelector(cena.alvo, { state: 'visible', timeout: 10000 });
    await pg.evaluate(() => document.fonts.ready);
    await pg.waitForTimeout(cena.espera || 1500);
    if (erros.length) throw new Error('erro de página: ' + erros[0]);
    const marcadas = [];
    if (GUIA) for (const [id, [cenaDela, pecas]] of Object.entries(FIGURAS)) {
      if (cenaDela !== nome) continue;
      const centros = [];
      for (const [sel, fx, fy] of pecas) {
        const cx = await pg.locator(sel).locator('visible=true').first().boundingBox({ timeout: 2000 }).catch(() => null);
        if (!cx) throw new Error('figura ' + id + ': sem a peça "' + sel + '"');
        centros.push([cx.x + cx.width * fx, cx.y + cx.height * fy]);
      }
      marcadas.push([id, centros]);
    }
    if (process.env.PECAS) fs.writeFileSync(path.join(process.env.PECAS, nome + '.txt'), await pg.evaluate(() => [...document.querySelectorAll('body *')].map((e) => { const r = e.getBoundingClientRect(); const h = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return (r.width > 8 && r.height > 8 && h && (h === e || e.contains(h) || h.contains(e)) && r.y < 816) ? [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height), e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + '.' + String(e.className && e.className.baseVal === undefined ? e.className : '').replace(/ /g, '.'), (e.childElementCount ? '' : e.textContent.slice(0, 25))].join(' ') : null; }).filter(Boolean).join('\n')));
    const png = await pg.screenshot();
    const webp = (l, a, q) => pg.evaluate(async ([b64, l, a, q]) => {
      const im = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob(), { resizeWidth: l, resizeHeight: a, resizeQuality: 'high' });
      const c = new OffscreenCanvas(l, a); c.getContext('2d').drawImage(im, 0, 0);
      const buf = new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality: q })).arrayBuffer());
      let s = ''; for (const b of buf) s += String.fromCharCode(b); return btoa(s);
    }, [png.toString('base64'), l, a, q]).then((b) => Buffer.from(b, 'base64'));
    fs.mkdirSync(path.join(DESTINO, '320'), { recursive: true });
    if (cena.site) fs.writeFileSync(path.join(DESTINO, nome + '.webp'), await webp(800, 1632, 0.82));
    if (cena.guia !== false) fs.writeFileSync(path.join(DESTINO, '320', nome + '.webp'), await webp(320, 652, 0.82));
    for (const [id, centros] of marcadas) marcarNoGuia(id, centros);
    console.log('foto: ' + nome);
  } catch (e) {
    falhou++;
    console.error('NÃO SAIU: ' + nome + ' — ' + String(e.message).split('\n')[0]);
  } finally { await ctx.close(); }
}
const fila = [...pedidas];
await Promise.all([1, 2, 3].map(async () => { while (fila.length) await fotografar(fila.shift()); }));
await navegador.close(); servidor.close();
process.exit(falhou ? 1 : 0);
