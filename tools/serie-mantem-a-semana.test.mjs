#!/usr/bin/env node
// ============================================================================
// MANTER O EPISÓDIO DA SEMANA BAIXADO (v1.8.87; sem seletor desde a v1.11.10)
//
// Pedido do operador (v1.8.87, a caixa que saiu na v1.11.10): *"faça uma opção de marcar nas coleções de provai e vede e
// do informativo mundial das missões. Essa opção fica no topo e nela diz, manter
// o provai e vede da semana baixado e atualizado na biblioteca… O sistema
// automaticamente verifica se o arquivo já existe e limpa os arquivos de semanas
// passadas e baixa se necessário apenas a mídia da semana."*
//
// ## O que ele trava, e por que cada metade existe
//
//  A. **SEM SELETOR (v1.11.10).** O operador pediu: *"Remova o seletor e faça
//     com que seja o padrão do app sempre baixar os vídeos da semana."* O card
//     não tem mais a linha "Manter o … da semana baixado" (nem classe, nem
//     caixa), e as peças do alternador saíram do código.
//  B. **SEM MARCAR NADA, BAIXA O DA SEMANA E SÓ ELE** — mesmo com a chave
//     antiga `serieAuto` gravada como DESMARCADA num aparelho que a tinha
//     usado: o padrão é ligado, e uma chave velha não pode desligá-lo calada.
//     Na qualidade padrão do operador (`ytAlturaPadrao`), pela lista de
//     retenção (`serie`). A metade "e só ele" é a que separa isto do download
//     em lote que a v1.1.21 recusou: o episódio da semana PASSADA e o da
//     SEGUINTE estão na mesma lista e não podem entrar.
//  D. **A LIMPEZA TIRA AS SEMANAS PASSADAS**, e o blob morre com o último
//     detentor — é o `listSet` do `db.js` fazendo o trabalho, não uma varredura
//     nossa.
//  E. **MAS ELA NÃO APAGA O QUE OUTRA LISTA SEGURA.** Um episódio que o
//     operador mandou ao Cronograma continua inteiro depois da limpeza. Sem
//     esta metade, "limpar as semanas passadas" apagaria o vídeo que ele
//     escolheu para o culto.
//  F. **A ORDEM É BAIXAR E DEPOIS LIMPAR.** Invertida, um download que falha
//     (rede, vídeo ainda não liberado pelo canal) deixaria o operador sem
//     NENHUM dos dois episódios. Medida com o download FALHANDO.
//  G. **SEM WI-FI CONFIRMADO NÃO BAIXA, E A LINHA DIZ ISSO.** A guarda é
//     `redeLiberadaParaBaixar` e não "não é celular" como o `syncLyrics`: aqui
//     são ~300 MB que ninguém pediu agora. O preço é que `connection.type`
//     devolve `'unknown'` em boa parte dos aparelhos e nesses a rotina nunca
//     roda sem os "Dados móveis" ligados — a FRASE é o que impede isso de ser um no-op
//     silencioso. **E "DADOS MÓVEIS" LIGADO NAS CONFIGURAÇÕES LIBERA** (v1.11.0,
//     bloco G2) — pedido do operador, perguntado se o interruptor novo
//     deveria alcançar este automático: *"Sim, incluir os dois"*.
//  H. **DESMARCAR SOLTA O ARQUIVO**, pela mesma rotina (o `listSet` recalcula a
//     lista a partir de quem está marcado) e não por um caminho próprio.
//  I. **A FOLHA DE UM EPISÓDIO JÁ BAIXADO OMITE A QUALIDADE** — *"não precisa
//     mais dessa ação"* —, e a de um episódio AUSENTE continua com ela. As duas
//     metades, porque uma sozinha aprova o seletor sumindo de todo vídeo.
//  K. **ABRIR A SÉRIE VERIFICA A SEMANA, E O BOTÃO SAIU (v1.12.53).** *"Remover o
//     botão de atualizar … deixe essa ação automática quando o usuário abre as
//     respectivas coleções"*. A barra da série não tem botão nenhum, aberta ou
//     fechada; o toque que ABRE o card refaz a lista (`soIndice`) e roda a rotina
//     da semana; reabrir dentro do piso não repete; com mídia no ar ela ESPERA, o
//     subtítulo diz por quê, e o primeiro desenho com a mídia fora a retoma; e o
//     subtítulo diz o que está acontecendo enquanto ela corre e quando ela falha.
//
//   node tools/serie-mantem-a-semana.test.mjs
// ============================================================================
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { semRedeExterna } from './sem-rede.mjs';
import { servirEstatico, abrirNavegador, esperarCortina, esperar, porque, checar, falhas } from './arnes.mjs';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app', 'src', 'main', 'assets', 'web');

// A PONTE DE MENTIRA, MÍNIMA. Este oráculo não exercita a extração do canal: ele
// PLANTA a lista de episódios, porque o que ele mede são as datas em volta do
// sábado corrente — e uma fixture de canal fixa envelheceria a cada semana. O
// percurso canal → lista tem oráculo próprio (`boot-nativo`), e a regra pura
// tem o `serie.test.mjs`.
//
// `ytFetch` e os outros de download NÃO são stubados aqui: quem é interceptado é
// o `ytArquivo` do app (ver `armarDownload`). A razão é a mesma que faz o
// `transporte-sem-cena` interceptar o `cmd` — o que se afirma é a DECISÃO da
// rotina, e um download de mentira atravessando o `ytBaixarNativo` inteiro
// provaria o arnês.
const PONTE = `(() => {
  const comCallId = new Set(['apkInstalar','espelhoLigar','displays','listFolder','pickDoc','pickFolder','ytSearch','ytFetch',
    'ytFetchAte','ytFetchAudio','ytStream','deckPages','deckExportUrl','castTarget','saidaDeAudioAlvo',
    'espelhoEstado','espelhoDiag','espelhoCertEstado','apkProcurar','otaPending','otaApply',
    'otaCheck','otaDiag','ytDiag','farolEstado','ytCanalPlaylists','ytPlaylist','ytDetalhes',
    'areaTransferencia','pacoteDiag','cifraHtml','espelhoRedes']);
  const vazio = { displays: [], listFolder: [], pickDoc: [], ytSearch: [],
    espelhoEstado: { ligado: false, telas: [] }, espelhoDiag: {},
    espelhoCertEstado: { temCert: false }, castTarget: { label: 'Tela de teste' },
    farolEstado: { conta: true, ultimo: 0, diag: 'de teste' } };
  const B = {
    shellVersion: () => 72,
    role: () => 'controle',
    appVersion: () => '1.98-teste',
    takeShare: (id) => { setTimeout(() => window.__avResolve(id, ''), 0); },
    busPost: () => {},
    otaConfirm: () => {},
  };
  const nomes = Object.keys(vazio).concat([...comCallId], ['apkInstalar','bgProgress',
    'bgConcluido','captureVolumeKeys','deckDiscard','espelhoDesligar','espelhoLigar','keepAlive',
    'nowPlaying','openCast','abrirSaidaDeAudio','openExternal','systemVolume','temaClaro','ytCancel','ytDiscard',
    'projecaoLocal','compartilharTexto','salvarTexto','copiarTexto']);
  for (const n of nomes) {
    if (B[n]) continue;
    B[n] = (...args) => {
      if (!comCallId.has(n)) return undefined;
      const id = args[0];
      if (typeof id === 'string') {
        const v = Object.prototype.hasOwnProperty.call(vazio, n) ? vazio[n] : null;
        setTimeout(() => { try { window.__avResolve(id, v); } catch (_) {} }, 0);
      }
      return undefined;
    };
  }
  window.__AVBridge = B;
})();`;

const servidor = servirEstatico(raiz, null, { agora: '2026-08-12T12:00:00' });
await new Promise((r) => servidor.listen(0, r));
const base = 'http://localhost:' + servidor.address().port;
const navegador = await abrirNavegador();
const ctx = await navegador.newContext({ viewport: { width: 430, height: 900 }, hasTouch: true });
await semRedeExterna(ctx);
const pg = await ctx.newPage();

// A SÉRIE MEDIDA é a primeira do catálogo (o Provai e Vede), e a segunda entra
// no bloco B para provar que a marca é POR COLEÇÃO — marcar uma não liga a
// outra.
const SERIE = 'serie-provai-vede-2026';
const OUTRA = 'serie-informativo-missoes-2026';

// OS TRÊS EPISÓDIOS, DATADOS EM VOLTA DO SÁBADO CORRENTE. As datas saem de
// `AVSerie.sabadoDaSemana()` DENTRO da página — a mesma função que o app usa —,
// e não de um calendário escrito aqui: a semana adventista vai de domingo a
// sábado, e uma conta própria no oráculo divergiria da do app exatamente nos
// três dias em que a v1.2.19 já divergiu.
const plantar = () => pg.evaluate((ids) => {
  // `serieData` é `{ mes, dia }` — o ANO vem do catálogo (`serie.ano`), e é por
  // isso que ele não aparece aqui: escrevê-lo faria o oráculo afirmar um
  // formato que o `serie.js` não usa.
  const coll = allCollections().find((c) => c.id === ids.serie);
  const sab = AVSerie.sabadoDaSemana();
  const desloca = (n) => {
    const d = new Date(coll.serie.ano, sab.mes - 1, sab.dia + n);
    return { mes: d.getMonth() + 1, dia: d.getDate() };
  };
  const faixa = (nome, quando) => ({
    id_music: nome, name: nome, ytUrl: 'y/' + nome, seconds: 300,
    canal: 'Provai e Vede | Oficial', serieData: quando,
  });
  collState[ids.serie] = {
    indexSyncedAt: Date.now(), serieDiarioEm: Date.now(),
    songs: [faixa('passada', desloca(-7)), faixa('semana', desloca(0)),
      faixa('seguinte', desloca(7))],
  };
  collState[ids.outra] = { indexSyncedAt: Date.now(), songs: [] };
  // O VEREDITO DO APP sobre cada uma das três, e não uma conta nossa: é ele que
  // a premissa afirma.
  return {
    sabado: sab,
    daSemana: collState[ids.serie].songs
      .filter((s) => AVSerie.ehDoSabadoAtual(s.serieData, coll.serie))
      .map((s) => s.id_music),
  };
}, { serie: SERIE, outra: OUTRA });

// O DOWNLOAD, INTERCEPTADO. `armarDownload(true)` devolve um registro novo (e o
// grava no banco, na lista que a rotina pediu — é isso que o `ytArquivo` de
// verdade faz); `armarDownload(false)` falha, que é o caso do bloco F.
const armarDownload = (ok) => pg.evaluate((deuCerto) => {
  window.__baixados = [];
  // `addMedia(blob, meta)` — o blob primeiro, e o `id` é DELE, não nosso: é a
  // mesma assinatura que o `ytBaixarNativo` chama, e escrever um id à mão aqui
  // faria a fixture divergir do caminho que ela imita.
  window.__plantarMidia = (yid, nome, lista) => AVDB.addMedia(
    new Blob([new Uint8Array(8)], { type: 'video/mp4' }),
    { name: nome, kind: 'video', type: 'video/mp4', youtubeId: yid, list: lista },
  );
  window.ytArquivo = async (alvo, opts) => {
    window.__baixados.push({ id: alvo && alvo.id, altura: (opts && opts.altura) | 0,
      lista: opts && opts.lista, aviso: opts && opts.aviso });
    if (!deuCerto) return null;
    return await window.__plantarMidia(alvo.id, alvo.name, (opts && opts.lista) || 'imports');
  };
}, ok);

const ler = () => pg.evaluate(async (ids) => {
  const lista = await AVDB.listIds('serie');
  const existe = async (yid) => {
    const r = await AVDB.mediaByYoutube(yid, 'video');
    return !!(r && r.blob);
  };
  return {
    baixados: (window.__baixados || []).slice(),
    retidos: lista.slice(),
    passada: await existe('passada'),
    semana: await existe('semana'),
    seguinte: await existe('seguinte'),
  };
}, { serie: SERIE, outra: OUTRA });

// O CARD ABERTO da série — a linha da opção e o destaque, na ORDEM do DOM.
//
// Ele é construído pela PRÓPRIA `renderCollectionCard`, e não procurado numa
// lista já desenhada: os cards não carregam o id da coleção em atributo nenhum,
// e um `nth-child` amarraria o oráculo à ordem do acervo. É a técnica que o
// `boot-nativo` usa para a LINHA (`hymnResultRow`), um nível acima.
const cartao = () => pg.evaluate((id) => {
  const coll = allCollections().find((c) => c.id === id);
  ui(id).expanded = true; ui(id).shown = 100;
  const li = renderCollectionCard(coll);
  const aberto = li.querySelector('.coll-open');
  if (!aberto) return null;
  const dest = aberto.querySelector('.serie-destaque');
  return {
    // SEM A CAIXA (v1.11.10): nem a classe da linha, nem uma caixa de marcação
    // no topo do card — o seletor saiu a pedido do operador.
    temAuto: !!aberto.querySelector('.serie-auto'),
    temCaixa: !!aberto.querySelector('[role="checkbox"], .song-menu-check'),
    temDestaque: !!dest,
    primeiro: aberto.firstElementChild ? aberto.firstElementChild.className : '',
    // O "vídeo da semana" é uma OPÇÃO da gaveta do episódio deste sábado desde a
    // v1.13.34: sem a linha a mais no topo, o primeiro filho é o destaque.
    segundo: aberto.children[1] ? aberto.children[1].className : '',
  };
}, SERIE);

try {
  await pg.addInitScript(PONTE);
  await pg.goto(base + '/controle/', { waitUntil: 'domcontentloaded' });
  await pg.waitForFunction(
    () => window.__NATIVE__ === true && window.AVDB && window.AVSerie
      && typeof window.__avBack === 'function',
    null, { timeout: 30000 },
  );
  await esperarCortina(pg);
  await pg.evaluate(() => setAppMode('full'));

  // A REDE. `isConfirmedWifi` lê `navigator.connection.type`, e o Chromium não o
  // expõe: sem esta definição a guarda responde `'unknown'` e o bloco C mediria
  // a ausência do recurso em vez do recurso.
  const rede = (tipo) => pg.evaluate((t) => {
    Object.defineProperty(navigator, 'connection', { value: { type: t }, configurable: true });
  }, tipo);
  await rede('wifi');

  const datas = await plantar();
  checar(datas.daSemana.length === 1 && datas.daSemana[0] === 'semana',
    'A PREMISSA: três episódios plantados, e o PRÓPRIO APP diz que só o do meio '
    + 'é o desta semana — as datas saem do `AVSerie.sabadoDaSemana()` e o '
    + 'veredito do `ehDoSabadoAtual`, nunca de um calendário escrito aqui',
    datas);

  // A ROTINA É UMA SÓ POR VEZ (`serieAutoRodando`), e a de ABERTURA do app (fase 5
  // do `autoRefreshCollections`) corre sozinha: numa máquina carregada ela ainda
  // está de pé quando o oráculo chama a dele, e os downloads dos blocos se
  // entrelaçam com os dela (MEDIDO: 1 em 8 com oito processos em paralelo; no CI,
  // uma reprovação). Esperar a de abertura acabar e chamar no MESMO turno do JS
  // (sem `await` entre a pergunta e a chamada) mantém cada bloco medindo o
  // PRÓPRIO download. A chamada em si não se perde mais — ver o bloco L2 (v1.13.51).
  const rodarRotina = () => pg.evaluate(async () => {
    for (let i = 0; i < 400 && serieAutoRodando; i++) await new Promise((r) => setTimeout(r, 50));
    await manterSeriesDaSemana();
  });

  // ── A. SEM SELETOR (v1.11.10) ───────────────────────────────────────────
  // *"Remova o seletor e faça com que seja o padrão do app sempre baixar os
  // vídeos da semana."* A linha de opção que ocupava o topo do card saiu inteira.
  const cx = await cartao();
  checar(cx && cx.temAuto === false && cx.temCaixa === false,
    'A · o card aberto da série NÃO tem mais a linha "Manter o … da semana '
    + 'baixado" — nem a classe dela, nem uma caixa de marcação', cx);
  checar(cx.temDestaque && cx.primeiro === 'serie-destaque',
    'e o topo do card é o destaque do sábado — o "vídeo da semana" mora na gaveta do episódio (v1.13.34)', cx);
  const semFuncoes = await pg.evaluate(() => ({
    linha: typeof serieAutoLinha, alterna: typeof alternarSerieAuto, conjunto: typeof serieAuto,
  }));
  checar(semFuncoes.linha === 'undefined' && semFuncoes.alterna === 'undefined'
      && semFuncoes.conjunto === 'undefined',
    'e as peças da caixa saíram do código (`serieAutoLinha`, `alternarSerieAuto` '
    + 'e o Set `serieAuto`): um alternador que ninguém desenha é código morto que '
    + 'convida o próximo lote a religá-lo', semFuncoes);

  // ── B. SEM MARCAR NADA, BAIXA O DA SEMANA E SÓ ELE ──────────────────────
  // A chave ANTIGA, de um aparelho em que o operador tinha DESMARCADO a opção, é
  // ignorada: o padrão é ligado, e uma chave velha não pode desligá-lo calada.
  await pg.evaluate((id) => AVDB.setState('serieAuto', { [id]: false }), SERIE);
  await armarDownload(true);
  await rodarRotina();
  await esperar(pg, () => !serieAutoRodando && (window.__baixados || []).length > 0, null, 10000);
  const quente = await ler();
  checar(quente.baixados.length === 1 && quente.baixados[0].id === 'semana',
    'B · SEM NENHUMA MARCA — e com a chave antiga `serieAuto` gravada como '
    + 'DESMARCADA — a rotina baixa O EPISÓDIO DESTA SEMANA, um só: a semana '
    + 'PASSADA e a SEGUINTE estão na mesma lista e não entram. É o que separa isto '
    + 'do download em lote que a v1.1.21 recusou', quente.baixados);
  const teto = await pg.evaluate(() => ytAlturaPadrao());
  checar(quente.baixados[0].altura === teto,
    'na QUALIDADE PADRÃO do operador (`ytAlturaPadrao`), e não num teto próprio '
    + 'desta rotina — *"ele baixa na qualidade padrão que o usuário tem em '
    + 'seleção"*', { pediu: quente.baixados[0].altura, padrao: teto });
  checar(quente.baixados[0].lista === 'serie' && quente.baixados[0].aviso === 'nenhum',
    'pela lista de RETENÇÃO (`serie`, do `db.js`) e sem cartão na tela: nenhuma '
    + 'superfície está esperando por este download', quente.baixados[0]);
  checar(quente.retidos.length === 1 && quente.semana === true,
    'e o arquivo fica RETIDO na lista', quente);

  // ===== E A RETENÇÃO É DETENTOR DE VERDADE (o `LISTS` do `db.js`) =====
  //
  // **Escrever na lista não é reter.** Ela é uma chave de `state` como qualquer
  // outra; o que a torna um DETENTOR DE REFERÊNCIA é estar em `LISTS`, que é o
  // que o `lerDetentores` varre. Fora dela, o arquivo é órfão e o `gcOrfaos` da
  // abertura seguinte o apaga — a lista continuaria cheia, apontando para bytes
  // que não existem, e o app rebaixaria os mesmos ~300 MB toda semana.
  //
  // MEDIDO por reversão: sem esta metade, tirar `'serie'` do `LISTS` passa por
  // TODO o resto deste arquivo. É o `gcOrfaos` que separa as duas escritas, e é
  // ele que roda na abertura de verdade.
  const sobreviveu = await pg.evaluate(async () => {
    const apagados = await AVDB.gcOrfaos();
    const r = await AVDB.mediaByYoutube('semana', 'video');
    return { apagados, vivo: !!(r && r.blob), retidos: (await AVDB.listIds('serie')).length };
  });
  checar(sobreviveu.vivo && sobreviveu.retidos === 1,
    'e o `gcOrfaos` NÃO o apaga: a lista `serie` está em `LISTS` (`db.js`), '
    + 'logo ela SEGURA o blob. Escrever na lista sem isso seria um índice '
    + 'apontando para bytes que o coletor da abertura já levou',
    sobreviveu);

  // ── C2. JÁ BAIXADO, NÃO BAIXA DE NOVO ───────────────────────────────────
  // *"o sistema automaticamente verifica se o arquivo já existe"*. Sem esta
  // metade a rotina rebaixaria o mesmo episódio a cada `visibilitychange`.
  await armarDownload(true);
  await rodarRotina();
  const denovo = await ler();
  checar(denovo.baixados.length === 0 && denovo.semana === true,
    'com o arquivo JÁ NO APARELHO a rotina não baixa nada — ela é chamada em '
    + 'todo `visibilitychange`, e sem a verificação seriam 300 MB por volta ao '
    + 'app', denovo);

  // ── D. A LIMPEZA DAS SEMANAS PASSADAS ───────────────────────────────────
  // O cenário é o do sábado seguinte: o episódio da semana PASSADA está no
  // aparelho e retido, como a rotina o deixou sete dias antes.
  await pg.evaluate(() => window.__plantarMidia('passada', 'passada', 'serie'));
  const antesDaLimpeza = await ler();
  checar(antesDaLimpeza.passada === true && antesDaLimpeza.retidos.length === 2,
    'A PREMISSA: os DOIS episódios estão retidos, como no sábado seguinte',
    antesDaLimpeza);
  await armarDownload(true);
  await rodarRotina();
  const limpo = await ler();
  checar(limpo.retidos.length === 1 && limpo.semana === true,
    'a rotina RETÉM só o da semana corrente — *"limpa os arquivos de semanas '
    + 'passadas"*', limpo);
  checar(limpo.passada === false,
    'e o blob da semana passada MORREU com o último detentor: é o `listSet` do '
    + '`db.js` coletando na mesma transação, não uma varredura nossa', limpo);

  // ── E. MAS NÃO O QUE OUTRA LISTA SEGURA ─────────────────────────────────
  const doCronograma = await pg.evaluate(async () => {
    const rec = await window.__plantarMidia('seguinte', 'seguinte', 'serie');
    await AVDB.listAdd('imports', rec.id);
    return rec.id;
  });
  await armarDownload(true);
  await rodarRotina();
  const comDono = await ler();
  checar(comDono.seguinte === true && !comDono.retidos.includes(doCronograma),
    'a limpeza SOLTA o episódio que outra lista segura, e o blob FICA: um vídeo '
    + 'que o operador mandou ao Cronograma não pode ser apagado por uma rotina '
    + 'de manutenção', comDono);

  // ── F. A ORDEM: BAIXAR E DEPOIS LIMPAR ──────────────────────────────────
  // Medida com o download FALHANDO — é o caso que a ordem existe para cobrir (o
  // vídeo ainda não liberado pelo canal, a rede que caiu).
  // O CENÁRIO É LIMPO PELO `listSet`, que é o coletor de verdade: `listSet(…, [])`
  // solta tudo e o que não tiver outro detentor morre na mesma transação. Não há
  // `mediaDelete` no `AVDB` de propósito — quem apaga um blob é sempre o coletor.
  await pg.evaluate(async () => {
    await AVDB.listSet('serie', []);
    await window.__plantarMidia('passada', 'passada', 'serie');
  });
  const antesDaFalha = await ler();
  checar(antesDaFalha.passada === true && antesDaFalha.semana === false,
    'A PREMISSA da ordem: só a semana passada está no aparelho', antesDaFalha);
  await armarDownload(false);
  await rodarRotina();
  const falhou = await ler();
  checar(falhou.baixados.length === 1 && falhou.semana === false,
    'o download foi TENTADO e falhou', falhou);
  checar(falhou.passada === true && falhou.retidos.length === 1,
    'e a semana PASSADA continua RETIDA e no aparelho: a lista só encolhe com o '
    + 'SUBSTITUTO na mão. MEDIDO — a ordem "baixar, depois limpar" não bastava: '
    + 'com o download falhando a lista recalculada saía vazia e o `listSet` '
    + 'matava o episódio da semana passada de qualquer jeito, que é o caso '
    + 'NORMAL de segunda a sexta (o canal ainda não liberou o vídeo)', falhou);

  // ── G. SEM WI-FI CONFIRMADO NÃO BAIXA, E A LINHA DIZ ISSO ───────────────
  await rede('cellular');
  await armarDownload(true);
  await rodarRotina();
  const movel = await ler();
  checar(movel.baixados.length === 0,
    'EM REDE MÓVEL a rotina não baixa: são ~300 MB que ninguém pediu agora, e '
    + 'gastar o plano de dados de quem não olhou a tela é o pior desfecho deste '
    + 'recurso', movel);
  // A FRASE DO WI-FI MUDOU DE CASA (v1.8.88): saiu do subtítulo e virou a linha
  // de STATUS do card, que é onde os outros estados dele já moram. Ela é a
  // única das antigas que sobrevive, e por um motivo que não é decoração —
  // sem ela o recurso é uma marca acesa com nada acontecendo, para sempre.
  const statusMovel = await pg.evaluate(async (id) => {
    // O caminho de verdade: o aviso do card é o que dispara a leitura do disco
    // e, com ela, o impedimento.
    serieAutoAviso(allCollections().find((c) => c.id === id));
    await new Promise((f) => setTimeout(f, 200));
    // `ui(id).status` é onde o `setCollStatus` grava — a MESMA fonte que o card
    // desenha, e não uma segunda leitura da tela.
    return String(ui(id).status || '');
  }, SERIE);
  checar(/Wi-Fi/i.test(statusMovel),
    'e o CARD DIZ ISSO na linha de status — `connection.type` responde '
    + '`unknown` em boa parte dos aparelhos, e sem a frase o download '
    + 'automático seria um recurso que nunca roda, sem nada na tela', statusMovel);

  // ── G2. "DADOS MÓVEIS" LIGADO NAS CONFIGURAÇÕES LIBERA O DOWNLOAD (v1.11.0) ──
  //
  // Pedido do operador, perguntado se o interruptor novo (*"permitir ou não o
  // uso de dados móveis para as funções do app"*) deveria alcançar este
  // automático também: *"Sim, incluir os dois"*. A REDE continua 'cellular' —
  // a premissa do bloco G não muda, e é o que prova que quem libera aqui é a
  // OPÇÃO, não a rede — só `permitirDadosMoveis` liga.
  await pg.evaluate(() => setPermitirDadosMoveis(true));
  await armarDownload(true);
  await rodarRotina();
  await esperar(pg, () => !serieAutoRodando && (window.__baixados || []).length > 0, null, 10000);
  const comDadosMoveis = await ler();
  checar(comDadosMoveis.baixados.length === 1 && comDadosMoveis.semana === true,
    'G2 · com "Dados móveis" ligado, a rotina BAIXA mesmo em rede móvel — a '
    + 'opção nova cobre este automático, por pedido explícito do operador',
    comDadosMoveis);
  await pg.evaluate(() => setPermitirDadosMoveis(false));
  await rede('wifi');

  // ── I. A FOLHA DE UM EPISÓDIO BAIXADO OMITE A QUALIDADE ─────────────────
  // As DUAS metades: sem arquivo a escada continua na folha. Uma sozinha
  // aprovaria o seletor sumindo de todo vídeo do app.
  const folha = () => pg.evaluate(async (id) => {
    const coll = allCollections().find((c) => c.id === id);
    const alvo = document.createElement('div');
    document.body.appendChild(alvo);
    const abrir = async (s) => {
      songMenuFor = null;
      const r = serieComoYoutube(coll, s);
      r.semQualidade = !!(await serieArquivoDoEpisodio(s));
      limparFolha(alvo);
      openYtMenu(r, alvo);
      // Os degraus da escada de qualidade, pelo texto dos chips.
      return [...alvo.querySelectorAll('.misc-chip, .seg-btn, button')]
        .map((b) => (b.textContent || '').trim()).filter((t) => /^\d{3,4}p$/.test(t));
    };
    const semana = collSongs(id).find((s) => s.id_music === 'semana');
    const seguinte = collSongs(id).find((s) => s.id_music === 'seguinte');
    const r = { baixado: await abrir(semana), ausente: await abrir(seguinte) };
    alvo.remove();
    songMenuFor = null;
    return r;
  }, SERIE);
  await pg.evaluate(async (idDoCronograma) => {
    await window.__plantarMidia('semana', 'semana', 'serie');
    // O episódio SEGUINTE tem de sair do aparelho: é ele que mede a metade
    // "ausente" da escada, e o bloco E o deixou no Cronograma.
    await AVDB.listRemove('imports', idDoCronograma);
    await AVDB.listSet('serie', (await AVDB.listIds('serie')).filter((x) => x !== idDoCronograma));
  }, doCronograma);
  const escada = await folha();
  checar(escada.ausente.length > 1,
    'A PREMISSA: num episódio AUSENTE a escada de qualidade está na folha — é '
    + 'ela que decide o download', escada.ausente);
  checar(escada.baixado.length === 0,
    'e num episódio JÁ BAIXADO ela SOME: *"omite a questão da qualidade, pois '
    + 'não precisa mais dessa ação"*. Com bytes no aparelho o `ytArquivo` '
    + 'reaproveita o registro e o teto não é consultado — deixá-la ali '
    + 'prometeria que tocar em "480p" traria o vídeo menor, e o que ela faria '
    + 'de fato é gravar um padrão novo para o PRÓXIMO vídeo, calado',
    escada.baixado);

  // ── J. NO AVANÇADO O CARD TEM O DESTAQUE E A LISTA (v1.11.11 → v1.13.15) ──
  // A metade do Modo Fácil (*"exiba apenas a seção do vídeo da semana"*) saiu daqui: desde a
  // v1.13.15 a série nem é card naquele modo — o vídeo da semana mora num bloco da raiz, e quem
  // o mede é o `semana-item`, bloco I. Fica a metade do avançado: a lista inteira (menos o
  // episódio em destaque, que sai dela) com o destaque em cima.
  const cartaoDoModo = (modo) => pg.evaluate((a) => {
    setAppMode(a.modo);
    const coll = allCollections().find((c) => c.id === a.id);
    ui(a.id).expanded = true; ui(a.id).shown = 100;
    const aberto = renderCollectionCard(coll).querySelector('.coll-open');
    return {
      destaque: !!aberto.querySelector('.serie-destaque'),
      lista: aberto.querySelectorAll(':scope > ul.coll-songs:not(.serie-semana-lista) > li').length,
      semana: aberto.querySelectorAll('.serie-destaque .lib-item, .serie-destaque li').length,
    };
  }, { modo, id: SERIE });
  const noAvancado = await cartaoDoModo('full');
  checar(noAvancado.destaque && noAvancado.semana >= 1 && noAvancado.lista >= 2,
    'J · no AVANÇADO o card tem o destaque E a lista dos outros episódios', noAvancado);

  // ── K. ABRIR A SÉRIE VERIFICA A SEMANA, E O BOTÃO SAIU (v1.12.53) ───────
  //
  // O `syncCollection` e a rotina são ESPIADOS (a extração do canal tem oráculo
  // próprio no `boot-nativo`): o que se afirma é a DECISÃO de quando verificar.
  // A espia segura a resposta (`__soltar`) para o bloco poder ler o subtítulo
  // ENQUANTO a verificação corre — é o estado que o botão de antes mostrava.
  await pg.evaluate(() => {
    window.__verif = [];
    window.__rotina = 0;
    window.__respostaVerif = { ok: true, baixados: 0, falhou: 0 };
    const real = window.syncCollection;
    window.__syncReal = real;
    window.syncCollection = (coll, opts) => {
      window.__verif.push({ id: coll.id, soIndice: !!(opts && opts.soIndice), rotulo: (opts && opts.rotulo) || '' });
      const u = ui(coll.id);
      u.syncBusy = true;
      setCollStatus(coll.id, (opts && opts.rotulo) || 'Atualizando lista…');
      return new Promise((ok) => { window.__soltar = () => {
        u.syncBusy = false; setCollStatus(coll.id, '');
        ok(window.__respostaVerif);
      }; });
    };
    // A rotina de verdade fica guardada: o bloco L a restaura (a espia daqui é
    // só para contar CHAMADAS desta metade).
    window.__manterReal = window.manterSeriesDaSemana;
    window.manterSeriesDaSemana = async () => { window.__rotina++; };
  });

  // A BARRA, e o card ABERTO PELO TOQUE na barra — o caminho do operador
  // (`alternarAcordeao`), nos dois modos.
  const barra = (abrir, modo) => pg.evaluate((a) => {
    setAppMode(a.modo);
    const coll = allCollections().find((c) => c.id === a.id);
    allCollections().forEach((c) => { ui(c.id).expanded = false; });
    const li = renderCollectionCard(coll);
    if (a.abrir) li.querySelector('.coll-bar').click();
    const vista = renderCollectionCard(coll);
    return {
      aberto: ui(a.id).expanded,
      botoes: [...vista.querySelectorAll('.coll-bar button:not(.coll-bar-icon)')].map((b) => b.className),
      resumo: ((vista.querySelector('.coll-bar-sync') || {}).textContent || ''),
      verif: window.__verif.slice(), rotina: window.__rotina,
    };
  }, { id: SERIE, abrir, modo });

  const fechada = await barra(false, 'full');
  checar(fechada.botoes.length === 0 && fechada.verif.length === 0,
    'K1 · FECHADO, o card da série não tem botão nenhum na barra — e desenhá-lo '
    + 'não verifica nada (só ABRIR verifica)', fechada);
  await pg.evaluate((id) => { ui(id).semanaProxima = 0; }, SERIE);
  const abertaFacil = await barra(true, 'full');
  checar(abertaFacil.aberto && abertaFacil.botoes.length === 0,
    'K2 · ABERTO, também nenhum botão: o "Atualizar a lista" saiu', abertaFacil);
  checar(abertaFacil.verif.length === 1 && abertaFacil.verif[0].id === SERIE
    && abertaFacil.verif[0].soIndice === true,
    'K3 · o toque que ABRE o card refaz a lista da série — '
    + 'SÓ o índice, nunca um download de episódio', abertaFacil.verif);
  checar(/Verificando os vídeos da semana/.test(abertaFacil.resumo),
    'K4 · e ENQUANTO corre, o subtítulo da barra diz o que está acontecendo', abertaFacil.resumo);
  await pg.evaluate(() => window.__soltar());
  const rodou = await esperar(pg, () => window.__rotina === 1, null, 5000);
  checar(rodou === true,
    'K5 · e com a lista de pé, a rotina do episódio da semana roda em seguida — '
    + 'é ela que baixa o do sábado (com as regras de rede dela)', porque(rodou));
  const fimOk = await barra(false, 'full');
  checar(/epis[óo]dio/.test(fimOk.resumo),
    'K6 · terminada bem, o subtítulo volta a dizer quantos episódios a lista tem', fimOk.resumo);

  const reaberta = await barra(true, 'full');
  checar(reaberta.verif.length === 1,
    'K7 · reabrir dentro do PISO não verifica de novo — abrir e '
    + 'fechar o card num culto não pode ser uma extração do canal por toque', reaberta.verif);

  // COM MÍDIA NO AR ELA ESPERA, e o subtítulo diz por quê.
  await pg.evaluate((id) => { ui(id).semanaProxima = 0; midiaNoAr = true; }, SERIE);
  const comMidia = await barra(true, 'full');
  checar(comMidia.verif.length === 1 && /adiada/.test(comMidia.resumo),
    'K8 · com MÍDIA NO AR a abertura não verifica (cede a vez, como toda rotina de '
    + 'acervo) e o subtítulo diz que ficou adiada', comMidia);
  const retomou = await pg.evaluate(async (id) => {
    midiaNoAr = false;
    const coll = allCollections().find((c) => c.id === id);
    ui(id).expanded = true;
    renderCollectionCard(coll);
    await new Promise((r) => setTimeout(r, 50));
    return window.__verif.length;
  }, SERIE);
  checar(retomou === 2,
    'K9 · e o primeiro desenho do card aberto com a mídia já fora do ar a RETOMA — '
    + 'sem pedir ao operador que feche e reabra', retomou);
  // A FALHA: o subtítulo diz que não aconteceu.
  await pg.evaluate(() => { window.__respostaVerif = { ok: false, baixados: 0, falhou: 0 }; window.__soltar(); });
  await esperar(pg, (id) => !ui(id).syncBusy, SERIE, 5000);
  const semRede = await barra(false, 'full');
  checar(/Sem conexão/.test(semRede.resumo) && semRede.rotina === 1,
    'K10 · e quando ela FALHA o subtítulo diz que a semana não foi verificada — '
    + 'sem o botão, esta linha é a única que conta — e a rotina não roda', semRede);
  await pg.evaluate(() => {
    window.syncCollection = window.__syncReal;
    window.manterSeriesDaSemana = window.__manterReal;
  });

  // ── L. O EPISÓDIO BAIXADO NÃO PODE FICAR SEM DONO (v1.13.51) ────────────
  //
  // RELATO DO OPERADOR (2026-10-31): *"vi o vídeo sendo baixado e depois… um
  // deles não estava disponível offline"*. O atalho da semana baixa por
  // `ytAcao(…, 'tocar')`, e um download SEM destino de guarda nasce na prateleira
  // `avulsos` — que é RODÍZIO de três, não depósito. Quem o movia para a lista
  // `serie` era a rotina da semana, e ela tinha um furo: pedida durante OUTRA
  // rodada, a chamada era DESCARTADA (`if (serieAutoRodando) return`). O arquivo
  // ficava no rodízio, a quarta cena o despejava e o `listRemove` do `db.js`
  // apagava o blob — sem dono, sem erro, e o operador só descobre no sábado.
  //
  // São DUAS metades, e cada bloco isola uma:
  //  L1: o download do atalho se reivindica SOZINHO (a rotina é espiã e não roda);
  //  L2: a chamada feita durante outra rodada ENFILEIRA uma rodada — a de dentro
  //      termina antes de ver o arquivo, e a de fora o encontra.

  // ── L1. A REIVINDICAÇÃO IMEDIATA, sem depender da rotina ────────────────
  const l1 = await pg.evaluate(async (id) => {
    // Premissa limpa: nada retido e nenhum arquivo desta semana no aparelho.
    await AVDB.listSet('avulsos', []);
    await AVDB.listSet('serie', []);
    const coll = allCollections().find((c) => c.id === id);
    const epi = serieEpisodioDaSemana(coll);
    const antes = await serieArquivoDoEpisodio(epi);
    const realYtAcao = window.ytAcao;
    const realRotina = window.manterSeriesDaSemana;
    let plantado = null;
    let pediu = 0;
    // O DOWNLOAD PELO MESMO SEAM DOS OUTROS BLOCOS: `ytAcao` é interceptado e faz
    // o que o de verdade faz no caminho "só Tocar agora" — a mídia nasce em
    // `avulsos`, que é a lista que o `ytAcaoInterno` escolhe sem destino de guarda.
    window.ytAcao = async (alvo) => {
      plantado = await window.__plantarMidia(alvo.id, 'semana', 'avulsos');
      return true;
    };
    // A ROTINA NÃO RODA: se a retenção só viesse dela, `serie` ficaria vazia.
    window.manterSeriesDaSemana = async () => { pediu++; };
    let ok = false;
    try { ok = await resolverSemana(semanaRegistro(coll.serie), false); }
    finally {
      window.ytAcao = realYtAcao;
      window.manterSeriesDaSemana = realRotina;
    }
    const retidos = await AVDB.listIds('serie');
    const avulsos = await AVDB.listIds('avulsos');
    const salvo = plantado ? await AVDB.getMedia(plantado.id) : null;
    return { antes: !!antes, ok, pediu, id: plantado && plantado.id,
      nasceuAvulso: !!(plantado && avulsos.includes(plantado.id)),
      retidos, vivo: !!(salvo && salvo.blob) };
  }, SERIE);
  checar(l1.antes === false && l1.ok === true && l1.nasceuAvulso,
    'L1 · A PREMISSA: o atalho da semana baixou o episódio e o arquivo NASCEU em '
    + '`avulsos` — é a lista do "só Tocar agora", e ela é rodízio de três', l1);
  checar(l1.retidos.includes(l1.id) && l1.vivo,
    'L1 · e ele entra na RETENÇÃO na hora, sem a rotina: `serieReterBaixado` '
    + 'reivindica o arquivo NO PRÓPRIO caminho do atalho. Depender da rotina era o '
    + 'defeito — o rodízio despeja na quarta cena e o blob morre sem dono', l1);
  checar(l1.pediu === 1,
    'e a rotina continua sendo PEDIDA em seguida — ela é quem normaliza a lista '
    + 'com a semana corrente, e não deixa de ser a dona dela', l1);

  // ── L2. A CHAMADA DURANTE OUTRA RODADA NÃO SE PERDE ─────────────────────
  const l2 = await pg.evaluate(async () => {
    await AVDB.listSet('serie', []);
    await AVDB.listSet('avulsos', []);
    window.__chamadas = [];
    let n = 0;
    const realYtArquivo = window.ytArquivo;
    // A RODADA SEGURA NO PRIMEIRO DOWNLOAD — é a rotina da abertura, que leva
    // minutos. Depois do portão o "download" falha (o caso normal de segunda a
    // sexta: o canal ainda não liberou o vídeo).
    window.ytArquivo = async (alvo) => {
      window.__chamadas.push(alvo && alvo.id);
      n++;
      if (n === 1) {
        window.__alvoDaRodada = alvo && alvo.id;
        await new Promise((ok) => { window.__portao = ok; });
      }
      return null;
    };
    const rodada = manterSeriesDaSemana();
    for (let i = 0; i < 200 && !window.__portao; i++) await new Promise((r) => setTimeout(r, 25));
    const bloqueou = !!window.__portao;
    // O ARQUIVO CHEGA COM A RODADA VIVA — é o que o atalho da semana produz.
    const rec = await window.__plantarMidia(window.__alvoDaRodada, 'semana', 'avulsos');
    // A CHAMADA DE QUEM CHEGOU: era aqui que ela morria calada.
    manterSeriesDaSemana().catch(() => {});
    const enfileirou = serieAutoRefazer === true;
    if (window.__portao) window.__portao();
    await rodada;
    // A rodada de reforço nasce no `finally` da de dentro — espera as duas.
    for (let i = 0; i < 400 && serieAutoRodando; i++) await new Promise((r) => setTimeout(r, 25));
    await new Promise((r) => setTimeout(r, 50));
    const retidos = await AVDB.listIds('serie');
    const salvo = await AVDB.getMedia(rec.id);
    window.ytArquivo = realYtArquivo;
    return { bloqueou, enfileirou, chamadas: window.__chamadas.slice(),
      id: rec.id, retidos, vivo: !!(salvo && salvo.blob) };
  });
  checar(l2.bloqueou && l2.chamadas.length >= 1,
    'L2 · A PREMISSA: uma rodada está VIVA e parada no download da primeira série '
    + '— é a rotina da abertura, que pode levar minutos', l2);
  checar(l2.enfileirou,
    'e a chamada feita nesse meio-tempo ENFILEIRA uma rodada (`serieAutoRefazer`) '
    + 'em vez de sumir: era o `return` calado que apagava o pedido', l2);
  checar(l2.retidos.includes(l2.id) && l2.vivo,
    'L2 · e a rodada de reforço RETÉM o arquivo que chegou quando a de dentro já o '
    + 'tinha lido como ausente — nenhuma rodada pedida se perde', l2);

  // ── N. A SÉRIE QUE CEDEU A VEZ VOLTA QUANDO A PROJEÇÃO SAI (v1.14.14) ────
  //
  // RELATO DO OPERADOR: *"um deles não baixa nesse download automático. No
  // último teste foi o provai e vede … tive que baixar manualmente"*. O lote
  // roda uma série por vez e cede a vez à mídia no ar; a que chegava depois de
  // um download longo (o Informativo leva minutos) pegava o culto no meio e não
  // voltava NUNCA — a rodada só nasce na abertura e no `visibilitychange`, e no
  // culto o app fica aberto. `pararMidia` e `resetAfterEnd` chamam
  // `serieSemanaReavaliar`, e é isso que este bloco mede.
  await plantar();
  await armarDownload(true);
  const n = await pg.evaluate(async () => {
    // AS DUAS LISTAS: o bloco L2 deixou o arquivo da semana em `avulsos`, e um
    // registro com blob faria esta premissa mentir (a rotina o encontraria já baixado).
    await AVDB.listSet('serie', []);
    await AVDB.listSet('avulsos', []);
    await new Promise((r) => setTimeout(r, 50));
    midiaNoAr = true;
    await manterSeriesDaSemana();
    const comMidia = (window.__baixados || []).length;
    const adiado = serieAdiadaPelaMidia;
    // O PARAR DE VERDADE (o mesmo `pararMidia` do operador) — não a bandeira na mão.
    await pararMidia('clear');
    let retidos = [];
    for (let i = 0; i < 400; i++) {
      retidos = await AVDB.listIds('serie');
      if (retidos.length) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    return { comMidia, adiado, midiaNoAr, baixados: (window.__baixados || []).slice(), retidos };
  });
  checar(n.comMidia === 0 && n.adiado === true && n.midiaNoAr === false,
    'N1 · A PREMISSA: com a projeção no ar a rodada NÃO baixa (cede a vez) e marca '
    + 'o adiamento — sem isso a última série do lote fica a semana inteira sem o episódio', n);
  checar(n.baixados.length === 1 && n.retidos.length === 1,
    'N2 · e o PARAR a faz voltar: a mesma rodada roda com a mídia fora do ar e '
    + 'baixa o episódio que tinha ficado para trás', n);

  // ── N3. O AVISO DO CARD ARMA A RODADA (Pacote 28) ────────────────────────
  //
  // O aviso "o episódio desta semana desce quando ela sair" só se cumpria se uma
  // rodada ANTERIOR tivesse adiado (`serieAdiadaPelaMidia`). Quando a rodada da
  // abertura falha (Wi-Fi sem internet) e o app volta do segundo plano já com
  // mídia no ar, o card abre, mostra o aviso — e nada desce ao parar, porque
  // ninguém tinha armado a rodada. Agora o PRÓPRIO AVISO arma: ele é a promessa,
  // então ele é quem a tem de honrar.
  await plantar();
  await armarDownload(true);
  const n3 = await pg.evaluate(async (id) => {
    await AVDB.listSet('serie', []);
    await AVDB.listSet('avulsos', []);
    // O ARQUIVO DO N2 AINDA EXISTE como registro (limpar a lista não apaga o
    // blob): sem o gc, o aviso veria "já baixado" e não diria nada.
    await AVDB.gcOrfaos();
    ui(id).status = '';
    await new Promise((r) => setTimeout(r, 50));
    midiaNoAr = true;
    serieAdiadaPelaMidia = false;       // nenhuma rodada anterior adiou nada
    const coll = allCollections().find((c) => c.id === id);
    serieAutoAviso(coll);               // o card aberto durante a projeção
    let status = '';
    for (let i = 0; i < 200; i++) {
      status = ui(id).status || '';
      if (/desce quando ela sair/.test(status)) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    const armado = serieAdiadaPelaMidia;
    await pararMidia('clear');
    let retidos = [];
    for (let i = 0; i < 400; i++) {
      retidos = await AVDB.listIds('serie');
      if (retidos.length) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    return { status, armado, baixados: (window.__baixados || []).slice(), retidos };
  }, SERIE);
  checar(/desce quando ela sair/.test(n3.status) && n3.armado === true,
    'N3 · O AVISO ARMA A RODADA: com o card aberto e a projeção no ar, o texto diz que o '
    + 'episódio desce quando ela sair E a rodada fica armada — sem isso a promessa do '
    + 'aviso não tinha quem a cumprisse', n3);
  checar(n3.baixados.length === 1 && n3.retidos.length === 1,
    'N3 · e o PARAR cumpre a promessa: a rodada roda com a mídia fora do ar e baixa o episódio', n3);

} finally {
  await navegador.close();
  await new Promise((r) => servidor.close(r));
}

console.log(falhas.length ? '\n' + falhas.length + ' falha(s)' : '\ntudo certo');
process.exit(falhas.length ? 1 : 0);
