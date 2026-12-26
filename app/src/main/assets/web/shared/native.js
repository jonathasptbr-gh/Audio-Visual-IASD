// Ponte com a casca Android nativa (window.AVNative).
//
// Este arquivo é o ÚNICO ponto do lado web que conhece o shell. É carregado
// antes de qualquer outro script dos dois apps e, no NAVEGADOR, é um no-op
// completo: sem `window.__AVBridge` ele retorna na entrada, não define
// `__NATIVE__` e nada muda. É essa assimetria que permite a mesma base rodar
// nos dois contextos.
//
// REGRA DE ESCRITA (vale para todo o projeto): as guardas no resto do código
// são sempre `if (!window.__NATIVE__) { …comportamento web… }`, nunca o inverso
// como caminho principal — o navegador é o padrão, o nativo é a exceção.
//
// A ponte entrega URLs SERVÍVEIS, nunca bytes: arquivos do aparelho e
// compartilhamentos chegam como `https://appassets.androidplatform.net/saf/…` e
// o lado web usa `fetch()` + `Blob` como já faz com o OPFS. Um vídeo de 2 GB
// nunca passa por base64.

(function (global) {
  'use strict';

  const B = global.__AVBridge;
  if (!B) return; // navegador comum — nada a fazer

  global.__NATIVE__ = true;
  try { global.__SHELL_VERSION__ = B.shellVersion(); } catch (_) { global.__SHELL_VERSION__ = 0; }
  try { global.__AV_ROLE__ = B.role(); } catch (_) { global.__AV_ROLE__ = ''; }
  // versionName do APK — o índice de SHELL exibido ao operador (≠
  // __SHELL_VERSION__, que é o contrato interno da ponte). Vazio se a ponte
  // lançar: a UI então mostra só a versão da base web.
  try { global.__SHELL_NAME__ = B.appVersion() || ''; } catch (_) { global.__SHELL_NAME__ = ''; }

  // ---- confirmação de boot (watchdog do OTA) ----
  // O shell só considera bom um bundle que confirme ter subido INTEIRO. Não
  // confirmar é o caminho seguro: o lançamento seguinte o descarta e volta ao
  // embutido no APK (mais velho, porém funcionando).
  //
  // `window.AVDB` no `load` NÃO basta. A ordem dos scripts do Controle é
  // native.js → db.js → stage.js → louvorja.js → bible.js → serie.js →
  // cifra.js → sorteio.js → progresso.js → hinario.js → coletanea.js →
  // pptxzip.js → deck.js → pacote.js → controle.js, e um erro em qualquer um
  // dos QUATORZE últimos aborta só AQUELE script: o `load` dispara, `AVDB`
  // continua lá, e o bundle quebrado é carimbado como bom PARA SEMPRE.
  //
  // O sinal é "o app está DE PÉ", e cada peça cobre o que a anterior não cobre:
  //
  //   1. papel 'controle' — o Display não carrega controle.js nem louvorja.js, e
  //      é o caso NORMAL de culto: ele confirmaria quase sempre no lugar do
  //      outro, validando um bundle cujo Controle nunca rodou.
  //   2. `AVDB` (db.js) e `createStage` (stage.js) — os dois módulos
  //      compartilhados, cada um publicando seu global no fim do arquivo.
  //   3. os módulos do Controle (`Louvorja`, `Bible`, `AVSerie`,
  //      `AVSorteio`, `AVCifra`, `AVHinario`, `AVColetanea`, `AVPptxZip`,
  //      `AVDeck`, `AVPacote`, `AVCapa`, `AVProgresso`, `AVTour`) — todo uso deles no `controle.js`
  //      está DENTRO de função, então um erro de topo num deles NÃO aborta o
  //      `controle.js`: sem esta condição o app sobe, o watchdog confirma e o
  //      recurso daquele arquivo fica morto (ver docs/shell/OTA.md).
  //   4. `__avBack` (perto do FIM do controle.js) — só existe se o arquivo foi
  //      parseado inteiro. É a mesma função que o `handleBack()` consulta: um
  //      contrato que já existe, não um marcador inventado aqui.
  //   5. `__avSplash.terminou` — o `init()` chegou à ÚLTIMA linha que muda o que
  //      se vê (o `pronto()` da cortina, depois do `applyPvWallpaper`). Prova que
  //      a inicialização terminou, e é o ÚNICO sinal dela que não depende do
  //      CONTEÚDO do aparelho.
  //
  //      **Prova de que o app subiu NUNCA pode ser a presença de um item de lista
  //      ou de registro**: lista vazia é estado normal (com a fila vazia não há
  //      `<li>` em `#playlist`), e um watchdog que a exige nunca confirma — o
  //      bundle é descartado a cada lançamento e o app oferece a mesma
  //      atualização para sempre. Também não serve o `motivo` da cortina: o
  //      primeiro a escrever ganha, e o teto de 12 s o grava como `'prazo'` num
  //      aparelho lento que subiu bem. Daí o campo `terminou`, à parte.
  //
  // POLLING e não checagem única no `load`: o `init()` é assíncrono e termina
  // DEPOIS dele — uma checagem única rejeitaria todo bundle bom.
  //
  // `native.js` viaja DENTRO do bundle que valida, então não há descompasso. E o
  // erro possível é o SEGURO: fechar o app antes da confirmação descarta um
  // bundle bom (custo: baixa de novo); carimbar um quebrado não tem volta sem
  // publicar outra versão.
  const OTA_POLL_MS = 250;
  const OTA_GIVEUP_MS = 30000; // depois disto o bundle é dado como quebrado

  function otaAppIsUp() {
    if (global.__AV_ROLE__ !== 'controle') return false;
    if (!global.AVDB || !global.createStage) return false;
    // OS MÓDULOS DO CONTROLE (item 3 acima). Cada um publica o próprio global na
    // ÚLTIMA linha do arquivo, então exigi-lo é exigir que o arquivo tenha sido
    // parseado inteiro. Todo uso deles no `controle.js` está DENTRO de função:
    // sem esta condição, um erro de topo num deles deixa o app de pé, o bundle é
    // carimbado como bom PARA SEMPRE e o recurso daquele arquivo morre calado
    // (Bíblia, hinário, séries, sorteio, cifra, coletânea, `.pptx`, pacote de
    // transferência, a barra do "Tocar agora").
    // MÓDULO NOVO DO CONTROLE ENTRA AQUI NO MESMO LOTE EM QUE O ARQUIVO NASCE.
    if (!global.Louvorja || !global.Bible || !global.AVSerie || !global.AVSorteio) return false;
    if (!global.AVCifra) return false;
    if (!global.AVHinario) return false;
    if (!global.AVDeck) return false;
    if (!global.AVColetanea) return false;
    if (!global.AVPptxZip) return false;
    if (!global.AVPacote) return false;
    if (!global.AVCapa) return false;
    if (!global.AVProgresso) return false;
    if (!global.AVTour) return false;
    if (!global.AVLetraReader || !global.AVQrLocal) return false;
    if (typeof global.__avBack !== 'function') return false;
    // O `init()` terminou (item 5 acima). `__avSplash` nasce no `<head>` do
    // Controle, antes de qualquer script; ausente aqui é um bundle sem ele.
    return !!global.__avSplash && global.__avSplash.terminou === true;
  }

  global.addEventListener('load', function () {
    // O Display nem entra no laço: ele nunca confirma (ver item 1 acima).
    if (global.__AV_ROLE__ !== 'controle') return;
    const started = Date.now();
    (function poll() {
      if (otaAppIsUp()) {
        try { B.otaConfirm(); } catch (_) { /* ponte indisponível */ }
        return;
      }
      // Desistir em silêncio é o comportamento correto: sem confirmação, o
      // WebUpdater descarta o bundle no lançamento seguinte.
      if (Date.now() - started >= OTA_GIVEUP_MS) return;
      global.setTimeout(poll, OTA_POLL_MS);
    })();
  });

  // ---- chamadas assíncronas (Promise sobre callbacks do Kotlin) ----
  // O Kotlin resolve chamando window.__avResolve(id, valor) — o valor já chega
  // como objeto/array/null JavaScript, não como string para reparsear.
  //
  // O id é ESCOPADO AO CARREGAMENTO da página, não um contador puro. O renderer
  // pode morrer com uma chamada em voo (dois WebViews e um vídeo grande no mesmo
  // processo — é para isso que existe o `onRenderProcessGone`): a página
  // recarrega e o contador volta a zero, mas o `resolve` do Kotlin aponta para o
  // WebView ATUAL. Com ids "1", "2", "3" a resposta atrasada de um `listFolder`
  // da página velha resolvia a promise homônima da NOVA — uma lista de arquivos
  // chegando onde se esperava o retorno de `displays()`. Com época aleatória por
  // carregamento, a resposta velha não acha entrada no mapa e é descartada.
  // `padEnd`: a mantissa de `Math.random()` pode render menos de 6 dígitos em
  // base 36 (0.5 → "i") e o slice devolve o que houver — uma época curta encolhe
  // o espaço de ids e aumenta a chance desse casamento indevido.
  const EPOCH = Math.random().toString(36).slice(2, 8).padEnd(6, '0');
  const pending = new Map();
  let seq = 0;

  // Prazo das chamadas que NÃO dependem de gente. Se o lado nativo nunca
  // responder (resposta perdida, exceção no Kotlin depois de entrar no
  // método), sem isto a promise fica pendente para sempre e o fluxo que a
  // aguardava para no meio — sem erro, sem flash, sem nada no console. É rede
  // de segurança, não deadline de UX: generoso de propósito, porque varrer
  // uma pasta enorme do SAF leva segundos.
  const CALL_TIMEOUT_MS = 60000;
  // O PRAZO DO DOWNLOAD DO APK. Ele é outro por natureza: as chamadas de
  // máquina têm 60 s porque nenhuma delas deveria demorar mais que isso, e um
  // download de dezenas de MB numa rede de igreja pode levar minutos. Um prazo
  // curto aqui resolveria `null` sobre um trabalho que continua — e o
  // instalador abriria sozinho depois de a tela já ter dito que falhou.
  const APK_TIMEOUT_MS = 15 * 60 * 1000;

  global.__avResolve = function (id, value) {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    if (entry.timer) global.clearTimeout(entry.timer);
    entry.resolve(value);
  };

  // Inteiro não-negativo SEM truncar em 32 bits. `x | 0` — o idioma curto que
  // se usa para isso — passa por um Int32 COM SINAL: qualquer número acima de
  // 2.147.483.647 vira negativo, e o `Math.max(0, …)` que costuma vir junto o
  // esconde zerando tudo. Aqui viajam TAMANHOS DE ARQUIVO, e um vídeo de 1080p
  // do YouTube passa dos 2 GB sem esforço.
  function inteiro(v) {
    const n = Math.round(Number(v));
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  // `timeoutMs` é OPCIONAL de propósito: `pickFolder`, `pickDoc` e `pacoteCriar`
  // esperam uma PESSOA (navegar no seletor do SAF, responder ao "Salvar como")
  // e não têm prazo razoável — um timeout ali resolveria null com o operador
  // ainda escolhendo a pasta, e o `resolve` que chegasse depois seria jogado
  // fora. Essas ficam sem prazo, como antes.
  function call(invoke, timeoutMs) {
    return new Promise((resolve) => {
      const id = EPOCH + ':' + (++seq);
      const entry = { resolve, timer: 0 };
      pending.set(id, entry);
      if (timeoutMs) {
        entry.timer = global.setTimeout(function () {
          if (pending.get(id) !== entry) return;
          pending.delete(id);
          resolve(null); // cada chamador já trata null (lista vazia, string vazia, false)
        }, timeoutMs);
      }
      try {
        invoke(id);
      } catch (_) {
        pending.delete(id);
        if (entry.timer) global.clearTimeout(entry.timer);
        resolve(null);
      }
    });
  }

  // ---- progresso das chamadas longas ----
  // Download do YouTube e rasterização da apresentação levam minutos, e o
  // nativo empurra o andamento por `__avYtProgress`/`__avDeckProgress`
  // passando o ID DA CHAMADA. Guardar o callback num MAPA por id — e não numa
  // variável só, como era até aqui — é o que mantém dois trabalhos separados:
  // com uma variável, a segunda chamada sobrescrevia o callback da primeira e
  // as duas passavam a alimentar o MESMO cartão (o do último a começar),
  // enquanto o outro ficava parado no percentual em que estava. O `id` já
  // viajava na ponte desde sempre e era simplesmente ignorado aqui.
  const progresso = new Map();

  function rotaDeProgresso(nome) {
    global[nome] = function (id, a, b) {
      const cb = progresso.get(id);
      if (!cb) return;
      try { cb(Number(a) || 0, Number(b) || 0); } catch (_) { /* callback do chamador */ }
    };
  }
  rotaDeProgresso('__avYtProgress');
  rotaDeProgresso('__avDeckProgress');

  // AS FASES DO DOWNLOAD (shell 81): `__avYtFase(id, nome, info)` — a extração
  // acabou, os bytes acabaram, a junção anda, a junção acabou. Mesmo mapa por
  // id que o andamento, pela mesma razão. `info` chega como objeto.
  const fases = new Map();
  global.__avYtFase = function (id, nome, info) {
    const cb = fases.get(id);
    if (!cb) return;
    try { cb(String(nome || ''), info && typeof info === 'object' ? info : {}); } catch (_) { /* callback do chamador */ }
  };

  // Como o `call`, mas com um callback de andamento amarrado ao id da chamada.
  // A entrada sai do mapa quando a promise resolve — e ela SEMPRE resolve
  // (`call` devolve null em qualquer falha), então não há vazamento possível.
  function callComProgresso(invoke, onProgresso, onFase) {
    let meuId = null;
    return call((id) => {
      meuId = id;
      if (onProgresso) progresso.set(id, onProgresso);
      if (onFase) fases.set(id, onFase);
      invoke(id);
    }).then((r) => {
      if (meuId) { progresso.delete(meuId); fases.delete(meuId); }
      return r;
    });
  }

  // ---- barramento de comandos (relay nativo) ----
  // Roda SEMPRE em paralelo ao BroadcastChannel: cada comando sai pelos dois
  // caminhos e `shared/db.js` descarta a cópia repetida pelo campo `__mid`.
  // Assim o sistema funciona igual com ou sem BroadcastChannel entre os dois
  // WebViews, sem precisar detectar qual dos dois está funcionando.
  const busListeners = [];

  global.__avBusDeliver = function (json) {
    let msg;
    try { msg = JSON.parse(json); } catch (_) { return; }
    for (const fn of busListeners) {
      try { fn(msg); } catch (_) { /* um listener quebrado não derruba os outros */ }
    }
  };

  global.__AVBus = {
    post(msg) {
      try { B.busPost(JSON.stringify(msg)); } catch (_) { /* ponte indisponível */ }
    },
    recv(fn) { busListeners.push(fn); },
  };

  // ---- compartilhamento recebido por intent ----
  let shareCb = null;
  let sharePumping = false;

  // ESVAZIA A FILA, e não pega um só. O lado Kotlin guarda os shares numa
  // fila: o operador que compartilha dois PDFs em sequência tem de receber os
  // DOIS, na ordem. Uma chamada só por gatilho deixava o segundo na fila até
  // um próximo `__avShareArrived` que podia nunca vir — e um slot único no
  // Kotlin (antes disto) fazia pior: o segundo APAGAVA o primeiro.
  //
  // A segunda chamada devolvendo `null` é o que encerra o laço, e é também o
  // que torna este laço compatível com um APK antigo (slot único): lá ele para
  // na primeira iteração, como sempre parou.
  async function pumpShare() {
    if (!shareCb) return;
    if (sharePumping) return;
    sharePumping = true;
    try {
      for (;;) {
        const share = await call((id) => B.takeShare(id), CALL_TIMEOUT_MS);
        if (!share) break;
        shareCb(share);
      }
    } finally {
      sharePumping = false;
    }
  }

  // Chamado pelo Kotlin quando um share chega com o app JÁ aberto.
  global.__avShareArrived = function () { pumpShare(); };

  // ---- telas conectadas ----
  let displaysCb = null;
  global.__avDisplaysChanged = function () {
    if (!displaysCb) return;
    global.AVNative.displays().then((list) => displaysCb(list));
  };

  global.AVNative = {
    // Pastas do dispositivo — substitui showDirectoryPicker(), que NÃO existe
    // no Android. É o que faz a sincronização de pastas funcionar no celular.
    // `pickFolder` fica SEM prazo: quem responde é o operador, no seletor do
    // SAF. `listFolder` é trabalho de máquina, então leva a rede de segurança.
    pickFolder: () => call((id) => B.pickFolder(id)),
    listFolder: (uri) => call((id) => B.listFolder(id, uri), CALL_TIMEOUT_MS).then((r) => r || []),

    // Compartilhamento vindo de outros apps (substitui o share_target do SW).
    onShare(cb) { shareCb = cb; pumpShare(); },

    // O LINK COPIADO, e só quando ele é NOVO: `{ texto, carimbo }` ou null.
    // `desde` é o carimbo do último conteúdo já examinado, e ele viaja como
    // TEXTO — o carimbo é um `long` em milissegundos e a ponte converte número
    // por `double`. Quem compara é o Kotlin, ANTES de ler: do Android 12 em
    // diante ler o conteúdo de outro app mostra um aviso do sistema, e
    // consultar a descrição não mostra nada (ver `BridgeHost.readClipboardUrl`).
    areaTransferencia: (desde) => call(
      (id) => B.areaTransferencia(id, String(desde || 0)), CALL_TIMEOUT_MS,
    ),

    // Telas de apresentação (a TV).
    displays: () => call((id) => B.displays(id), CALL_TIMEOUT_MS).then((r) => r || []),
    onDisplayChange(cb) { displaysCb = cb; },

    // Botão de cast da preview: abre o seletor de ESPELHAMENTO DE TELA do
    // Android (Smart View / Wireless display) — não o Google Cast, que é
    // outra coisa (ver NativeBridge.openCastPicker).
    openCast() { try { B.openCast(); } catch (_) { /* ponte indisponível */ } },

    // Tile "Saída de áudio" de Configurações: abre o seletor de saída do
    // SISTEMA (alto-falante, Bluetooth, fone). É ATALHO, não controle — rotear
    // áudio é privilégio de sistema (ver NativeBridge.openAudioOutputPicker).
    // Síncrono e sem resposta, como o `openCast`.
    abrirSaidaDeAudio() { try { B.abrirSaidaDeAudio(); } catch (_) { /* ponte indisponível */ } },

    // Vídeo do YouTube como ARQUIVO, extraído e baixado pelo PRÓPRIO APARELHO
    // (ver YoutubeGrab.kt). Resolve `{ url, name, size, type }` com uma URL
    // servível — o lado web faz `fetch` + `Blob` como faz com um share — ou
    // null se não deu. SEM PRAZO: é rede de verdade, e um timeout abortaria
    // justamente o download que estava indo bem.
    // `onProgresso(lidos, total)` é opcional; o nativo empurra por
    // `__avYtProgress` a cada megabyte, com o id desta chamada.
    // `somenteAudio` baixa a FAIXA DE ÁUDIO (m4a), e cai num MÉTODO PRÓPRIO da
    // ponte (`ytFetchAudio`) em vez de num parâmetro a mais: a ponte casa o
    // método por NOME E ARIDADE, então cada destino é um método — e é essa
    // regra, não uma escolha de estilo, que mantém os três separados.
    // `altura` é o TETO de resolução — TERCEIRO destino (`ytFetchAte`) pela
    // mesma razão, e só quando o teto é MENOR que o padrão do shell (1080p):
    // pedir 1080p sai pelo `ytFetch`.
    // `onFase(nome, info)` (shell 81) recebe as fases que só o shell vê —
    // `extraiu`, `baixou`, `juntando`, `juntou` — para o percentual do toque à
    // tela (`controle/progresso.js`). Opcional, e o percentual sobrevive sem ele.
    ytFetch(url, onProgresso, somenteAudio, altura, onFase) {
      const teto = altura | 0;
      return callComProgresso(
        (id) => {
          if (somenteAudio) return B.ytFetchAudio(id, String(url));
          if (teto > 0 && teto < 1080) return B.ytFetchAte(id, String(url), teto);
          return B.ytFetch(id, String(url));
        },
        onProgresso,
        onFase,
      );
    },

    // Busca no YouTube DENTRO do app: devolve
    // `[{ id, url, name, author, seconds, thumb }]`. Lista vazia quando o
    // `call` resolve null (prazo vencido) — quem chama não desenha a seção.
    ytSearch: (termo) => call((id) => B.ytSearch(id, String(termo)), CALL_TIMEOUT_MS)
      .then((r) => r || []),

    // ---- SÉRIES — ver `controle/serie.js` ----
    // Os dois são TRANSPORTE: entregam o que o canal publica, verbatim. Quem
    // decide o que é da série, o que é Libras e como o item se chama é o
    // `serie.js`, do lado web (invariante 5).
    //
    // COM prazo, como o `ytSearch`: há rede no meio (segundos),
    // não um download de minutos. Vencido o prazo, a lista vazia faz o card da
    // série não ser desenhado — a degradação certa.

    // As playlists da ABA do canal: `[{ name, url, count }]`.
    ytCanalPlaylists: (canalUrl) => call(
      (id) => B.ytCanalPlaylists(id, String(canalUrl)),
      CALL_TIMEOUT_MS,
    ).then((r) => r || []),

    // Os vídeos de UMA playlist: `{ name, author, items:[…] }` ou null.
    // O `name` de cada item é o título CRU (com "| Provai e Vede 2026 (15/Ago)"
    // inteiro): é dele que o `serie.js` tira data e marca de Libras.
    ytPlaylist: (url) => call((id) => B.ytPlaylist(id, String(url)), CALL_TIMEOUT_MS),

    // OS DADOS DE UM VÍDEO para o card de detalhe (shell 62):
    // `{ titulo, canal, seconds, descricao }` ou `null`.
    //
    // A metade que NÃO cabe no índice da série. Título, canal e duração já
    // chegam pela listagem de playlist e ficam guardados (o card vale offline);
    // a DESCRIÇÃO só existe extraindo o vídeo — uma requisição por vídeo —, e
    // por isso este método é SOB DEMANDA: quem o chama é o toque em "Ver os
    // detalhes", com cache em memória do lado do `controle.js`.
    //
    // `descricao` é SEMPRE TEXTO SIMPLES, e é o Kotlin quem garante isso
    // (`YoutubeGrab.detalhes`). O YouTube entrega HTML quando a descrição tem
    // links, e este lado roda no origin privilegiado — o que injeta
    // `__AVBridge`. O tipo original NÃO viaja de propósito: o único uso dele
    // aqui seria ramificar, e o único ramo que ele habilita é o que a decisão
    // existe para impedir.
    //
    // REMONTADO CAMPO A CAMPO, como o `cifraHtml` e ao contrário do
    // `atualizacaoEstado`: os quatro campos vão direto para a tela, e um
    // `undefined` que escapasse é uma linha escrita "undefined" num card que
    // alguém lê. A coerção acontece aqui, num lugar só, em vez de em cada
    // consumidor.
    //
    // E O `null` SOBREVIVE À REMONTAGEM — ele não é achatado num objeto vazio,
    // que seria o reflexo do `cifraHtml`. Aqui as duas respostas pedem AÇÕES
    // OPOSTAS do chamador, e é a mesma distinção do `status 0` × `404` daquele:
    // `null` é "não houve resposta" (sem rede, prazo vencido, papel `display`)
    // e o chamador NÃO guarda nada — tentar de novo é o certo; um objeto com
    // `descricao: ''` é "respondeu, e este vídeo não tem descrição", e esse ele
    // guarda, senão toda abertura da gaveta gasta uma extração para chegar à
    // mesma resposta.
    //
    // COM prazo, como o `ytPlaylist`: há uma extração de rede no meio
    // (segundos). Vencido, o card fica com o que o índice já guardou — que é a
    // degradação certa, e a mesma de um aparelho sem rede.
    ytDetalhes: (url) => call((id) => B.ytDetalhes(id, String(url)), CALL_TIMEOUT_MS)
      .then((r) => (r ? {
        titulo: String(r.titulo || ''),
        canal: String(r.canal || ''),
        // `Number(...)` e não `| 0`: o `| 0` é Int32 COM SINAL, e é o defeito
        // que este arquivo já pagou duas vezes. Aqui ele não morderia (um vídeo
        // de 68 anos não existe), e é justamente por isso que o padrão importa
        // — quem copiar esta linha para um campo de bytes leva o defeito junto.
        seconds: Math.max(0, Number(r.seconds) || 0),
        // A CAPA (shell 88): o oferecimento do link copiado a mostra antes de
        // o operador escolher o destino. Vazia = "o extrator não trouxe capa",
        // e o `controle.js` desenha a reserva do `i.ytimg.com`.
        thumb: String(r.thumb || ''),
        descricao: String(r.descricao || ''),
      } : null)),

    // O REGISTRO COMPARTILHADO COMO ARQUIVO (shell 82): grava o texto num
    // arquivo do próprio app e abre o seletor de compartilhamento. Resolve
    // `true` quando o seletor abriu — o desfecho de um seletor é uma pessoa
    // escolhendo um app, e não há API que o entregue. Com prazo: aqui não há
    // pessoa a esperar antes de responder. (Arquivo, e não `<a download>`: o
    // WebView do app não tem `DownloadListener`, e ali um `blob:` baixado não
    // faz NADA, sem erro e sem arquivo.)
    compartilharArquivoTexto: (nome, texto) => call((id) => B.compartilharArquivoTexto(id, String(nome), String(texto)), CALL_TIMEOUT_MS)
      .then((r) => r === true),

    // ---- O PACOTE DE TRANSFERÊNCIA (shell 63) ----
    //
    // Três métodos e um canal, e a divisão é a mesma que separa `pickFolder` de
    // `listFolder`: **o que espera uma PESSOA entra pela ponte; os BYTES entram
    // pelo canal de `ArrayBuffer`** (`window.__avPacote`, instalado pelo shell —
    // detectado por PRESENÇA, nunca por versão, como o `__avTelaMidia`).
    //
    // A IMPORTAÇÃO NÃO TEM MÉTODO NENHUM aqui, e isso é o princípio da ponte
    // pagando: `pickDoc` já devolve uma `/saf/<token>` servível, e o lado web a
    // lê por `fetch` + `Blob.slice()` — a mesma técnica do `pptxzip.js`.

    // Abre o "Salvar como" para o pacote e DEIXA O DESTINO ABERTO. Resolve o
    // NOME gravado, ou `''` (desistiu, ou não deu para abrir).
    //
    // SEM PRAZO, como o `pickDoc` e pelo mesmo motivo: quem
    // responde é uma pessoa navegando no seletor do sistema. Um timeout aqui
    // resolveria vazio com o destino ABERTO e ninguém para fechá-lo.
    pacoteCriar: (nome) => call((id) => B.pacoteCriar(id, String(nome)))
      .then((r) => String(r || '')),

    // Fecha o pacote e resolve os BYTES gravados — `-1` = não havia nada aberto,
    // ou o fecho falhou. O número é a única confirmação de que os blocos
    // chegaram ao disco: os acks por bloco já disseram "recebi", e é o
    // `flush`/`close` que descobre o cartão cheio. COM prazo (o fecho é
    // trabalho de máquina), e o `null` do prazo vencido vira `-1`, que é o
    // mesmo desfecho de falha — o chamador trata um caso só.
    pacoteFechar: () => call((id) => B.pacoteFechar(id), CALL_TIMEOUT_MS)
      .then((r) => (typeof r === 'number' ? r : -1)),

    // Desiste do pacote em curso: fecha e APAGA o parcial. Síncrono e sem
    // resposta, como o `ytCancel` — quem chama isto é um cancelamento ou um
    // `finally`, e uma promessa a mais no caminho de saída é uma promessa a
    // mais para ficar pendurada.
    pacoteCancelar() {
      try { B.pacoteCancelar(); } catch (_) { /* ponte indisponível */ }
    },

    // ---- EXPORTAR DIRETO PARA O COMPARTILHAR (shell 67) ----
    //
    // O trio acima continua de pé: ele é o caminho do SAF, e é o certo para um
    // acervo que não caiba no armazenamento próprio do app. Este é o caminho
    // NORMAL — o pacote é escrito no diretório do app e vai direto ao seletor
    // de compartilhamento, que é por onde ele de fato atravessa (Quick Share).

    // Bytes livres no armazenamento PRÓPRIO do app. NÚMERO e não veredito
    // (invariante 5): quanta folga um pacote precisa é regra do `controle.js`,
    // que sabe o tamanho medido e a frase a escrever. `0` = não deu para medir,
    // e zero manda o fluxo para o SAF — falhar para o lado que funciona.
    pacoteEspaco: () => call((id) => B.pacoteEspaco(id), CALL_TIMEOUT_MS)
      .then((r) => (typeof r === 'number' && r > 0 ? r : 0)),

    // Abre o pacote num arquivo do PRÓPRIO app. Resolve o NOME ou `''`, a
    // mesma forma do `pacoteCriar` — mas COM prazo, e essa é a diferença que
    // importa: aqui não há seletor e ninguém está esperando uma pessoa.
    pacoteCriarLocal: (nome) => call((id) => B.pacoteCriarLocal(id, String(nome)), CALL_TIMEOUT_MS)
      .then((r) => String(r || '')),

    // Oferece o pacote JÁ PRONTO pelo seletor. Resolve os BYTES do arquivo, ou
    // `-1` (não há pronto, ele sumiu do disco, ou nada o recebeu).
    //
    // ELE NÃO FECHA NADA (shell 68): quem fecha é o `pacoteFechar`, que promove
    // o arquivo local a pronto. É isso que o torna REPETÍVEL — um aparelho,
    // depois outro, sem refazer um pacote de gigabytes.
    //
    // O NÚMERO VOLTA ANTES DE O SELETOR RESPONDER, de propósito: o desfecho de
    // um seletor de compartilhamento é uma pessoa escolhendo um app, e não há
    // API que o entregue (a mesma razão pela qual `compartilharTexto` é
    // síncrono). O que este método promete é o que ele sabe — o tamanho do
    // arquivo no disco agora.
    pacoteCompartilhar: () => call((id) => B.pacoteCompartilhar(id), CALL_TIMEOUT_MS)
      .then((r) => (typeof r === 'number' ? r : -1)),

    // Joga fora o pacote pronto — o operador quer fazer OUTRO. Síncrono e sem
    // resposta, como o `pacoteCancelar`.
    pacoteDescartarPronto() {
      try { B.pacoteDescartarPronto(); } catch (_) { /* ponte indisponível */ }
    },

    // APAGA o arquivo do pacote que a importação acabou de ler. Devolve `''`
    // (apagou) ou a FRASE do motivo. Quem decide é o `controle.js`, e só depois
    // de uma importação COMPLETA — o shell não sabe se ela terminou.
    pacoteConsumirOrigem: (url) => call(
      (id) => B.pacoteConsumirOrigem(id, String(url || '')), CALL_TIMEOUT_MS,
    ),

    // O PACOTE PRONTO que espera o envio — `{ nome, bytes }` ou `null`.
    //
    // É a SEMENTE que faz o tile sobreviver a uma recarga da página: o pronto
    // vive no SHELL e o `pacotePronto` do `controle.js` é um `let` de página,
    // que um OTA aplicado ou a morte do renderer zeram. Mesmo papel do
    // `lerEspelho()` no `init()`, e pela mesma razão escrita lá.
    //
    // REMONTADO campo a campo. `Number(...)` e
    // não `| 0`: um pacote passa dos 2 GB, e o `| 0` é Int32 COM SINAL — o
    // defeito que este arquivo já pagou duas vezes.
    pacoteProntoEstado: () => call((id) => B.pacoteProntoEstado(id), CALL_TIMEOUT_MS)
      .then((r) => (r ? {
        nome: String(r.nome || ''),
        bytes: Math.max(0, Number(r.bytes) || 0),
      } : null)),

    // → string: o que o SHELL sabe do pacote (há pronto? no disco? o desfecho
    // do último fecho e do último envio, com o nome da exceção quando houve).
    //
    // Ele existe porque o `-1` do `pacoteCompartilhar` colapsa TRÊS causas, e
    // este lado não tem como separá-las. Irmão do `otaDiag` e do `ytDiag`, e
    // com o mesmo consumidor: a pessoa que lê o Registro.
    pacoteDiag: () => call((id) => B.pacoteDiag(id), CALL_TIMEOUT_MS)
      .then((r) => String(r || '')),

    // ---- O PACOTE DE UM CULTO, COM AS CAPAS (shell 90; OPCIONAIS) ----
    // O culto num arquivo PRÓPRIO do shell (não é o pronto do acervo) e o envio com as capas
    // junto (`ACTION_SEND_MULTIPLE`). Num APK sem eles: `pacoteCultoProprio()` é `false` e o
    // `exportarCulto` usa o caminho de um arquivo (`pacoteCriarLocal` + `pacoteCompartilhar`).
    pacoteCultoProprio: () => typeof B.pacoteCriarCulto === 'function'
      && typeof B.pacoteCapa === 'function' && typeof B.pacoteCompartilharCulto === 'function',
    // → o nome gravado, ou `''` (a forma do `pacoteCriarLocal`).
    pacoteCriarCulto: (nome) => (typeof B.pacoteCriarCulto !== 'function' ? Promise.resolve('')
      : call((id) => B.pacoteCriarCulto(id, String(nome)), CALL_TIMEOUT_MS).then((r) => String(r || ''))),
    // → bytes gravados da página `pagina` (1..6), ou `-1`. `base64` é o PNG cru: nada é recomprimido.
    pacoteCapa: (pagina, base64) => (typeof B.pacoteCapa !== 'function' ? Promise.resolve(-1)
      : call((id) => B.pacoteCapa(id, pagina | 0, String(base64 || '')), CALL_TIMEOUT_MS)
        .then((r) => (typeof r === 'number' ? r : -1))),
    // → bytes do `.avpkg` do culto, ou `-1` (não há pronto do culto, ou o seletor recusou).
    pacoteCompartilharCulto: () => (typeof B.pacoteCompartilharCulto !== 'function' ? Promise.resolve(-1)
      : call((id) => B.pacoteCompartilharCulto(id), CALL_TIMEOUT_MS)
        .then((r) => (typeof r === 'number' ? r : -1))),
    // SÓ AS IMAGENS (shell 93; OPCIONAL): as páginas 1..n gravadas pelo `pacoteCapa`, sem
    // `.avpkg`. A sonda é o que decide se o `exportarCulto` pergunta; sem o método ele não oferece.
    pacoteCapasSozinhas: () => typeof B.pacoteCompartilharCapas === 'function'
      && typeof B.pacoteCapa === 'function',
    // → quantas páginas foram ao seletor, ou `-1` (falta uma no disco, ou o seletor recusou).
    pacoteCompartilharCapas: (paginas) => (typeof B.pacoteCompartilharCapas !== 'function' ? Promise.resolve(-1)
      : call((id) => B.pacoteCompartilharCapas(id, paginas | 0), CALL_TIMEOUT_MS)
        .then((r) => (typeof r === 'number' ? r : -1))),

    // ---- CIFRA — ver `controle/cifra.js` ----
    // TRANSPORTE, e só. Devolve `{ status, html }` com o corpo CRU da página:
    // quem sabe ler aquele HTML é o `cifra.js`, do lado web (invariante 5), e
    // a razão é a mesma das séries — a marcação de um site muda sem avisar, e
    // no web o conserto chega por OTA em minutos, enquanto em Kotlin custaria
    // um degrau de `SHELL_VERSION` e uma Release por vírgula.
    //
    // A busca sai do Kotlin porque não há alternativa: o WebView roda em
    // `appassets.androidplatform.net` e um site de terceiro não manda
    // `Access-Control-Allow-Origin` para esse origin — um `fetch()` daqui
    // morre antes de sair, e o `<iframe>` cai no `X-Frame-Options`.
    //
    // OS DOIS CAMPOS RESPONDEM PERGUNTAS DIFERENTES, e é por isso que o
    // retorno não é uma string: `status 0` é "não houve resposta" (sem rede,
    // prazo vencido) e `status 404` é "o site respondeu que não tem". A aba
    // diz coisas opostas nos dois casos.
    //
    // COM prazo, como o `ytSearch`: há rede no meio (segundos). Vencido, o
    // `call` resolve null e a REMONTAGEM abaixo o traduz para o mesmo
    // `{ status: 0, html: '' }` de uma falha de rede — sem isso, cada chamador
    // teria de lembrar de conferir null antes de ler `.status`, e o que falha
    // quando alguém esquecer é a aba inteira, com um TypeError no console.
    cifraHtml: (url) => call((id) => B.cifraHtml(id, String(url)), CALL_TIMEOUT_MS)
      .then((r) => ({ status: (r && r.status) | 0, html: (r && r.html) || '' })),

    // O que a última busca de cifra recebeu — a linha "Cifra:" do Registro.
    // Vazio antes da primeira busca, como o `ytDiag`.
    cifraDiag: () => call((id) => B.cifraDiag(id), CALL_TIMEOUT_MS).then((r) => r || ''),

    // O DESVIO DE CORS das fotos de fundo (v1.11.3) — o shell busca a imagem
    // (sem CORS, por não ser navegador) e devolve uma URL SERVÍVEL do próprio
    // origin, nunca os bytes. A remontagem trata `status 0` (sem resposta) do
    // mesmo jeito que o `cifraHtml`, e `null`/ausente vira `{status:0,url:null}`
    // por queda do `call()`, para o chamador nunca precisar checar `null` antes
    // de ler `.status`.
    r2Imagem: (url) => call((id) => B.r2Imagem(id, String(url)), CALL_TIMEOUT_MS)
      .then((r) => ({ status: (r && r.status) | 0, url: (r && r.url) || null })),

    // Apaga o arquivo intermediário depois que os bytes já foram para a
    // biblioteca — senão o vídeo fica DUAS vezes no aparelho.
    ytDiscard(url) { try { B.ytDiscard(String(url)); } catch (_) { /* ponte indisponível */ } },

    // PARA o download deste link. Não devolve nada e não espera: o
    // desfecho chega pelo caminho de sempre — a promise do `ytFetch` resolve
    // `null`, como em qualquer falha —, e quem sabe que a causa foi um
    // cancelamento é quem o pediu.
    //
    // Síncrono de propósito, sem `call`: do outro lado ele só escreve um campo,
    // e enfileirá-lo na fila de IO o faria rodar DEPOIS do download que se quer
    // parar.
    ytCancel(url) { try { B.ytCancel(String(url)); } catch (_) { /* ponte indisponível */ } },


    // APLICA essa atualização AGORA: as duas páginas recarregam. Devolve a
    // versão aplicada, ou null se não havia o que aplicar.
    //
    // Quem chama some junto — o documento é substituído —, então este `await`
    // normalmente não tem para onde voltar. Ele existe para o caso em que NÃO
    // houve o que aplicar, o único desfecho em que a página continua viva.
    otaApply: () => call((id) => B.otaApply(id), CALL_TIMEOUT_MS),

    // PROCURAR AGORA. Síncrono e sem resposta de propósito: quem entrega o
    // desfecho é o `atualizacaoEstado` seguinte ou o empurrão do shell
    // (`window.__avAtualizacao`) — segurar uma promise pelo tempo de um download de
    // megabytes daria um botão travado.
    otaCheck(forcar) { try { B.otaCheck(!!forcar); } catch (_) { /* ponte indisponível */ } },

    // OS DOIS CANAIS NUMA LEITURA SÓ:
    // `{ web, webAtual, shell, shellBytes, shellAtual, webNotas, diag }`.
    //
    // PASSA-VOO, e não remontagem campo a campo como o `nowPlaying`/`bgProgress`
    // do outro sentido: aqui quem monta o objeto é o Kotlin e quem o consome é o
    // `controle.js`, então um campo novo do shell chega sozinho. É por isso que
    // `webNotas` (shell 47) não aparece em lugar nenhum deste arquivo — e é a
    // razão de a linha acima existir: ela é a única descrição da forma que este
    // lado tem.
    //
    // Ele existe pela COERÊNCIA DE INSTANTE, não por economia de chamadas: as
    // leituras separadas que ele substituiu chegavam em três momentos, e a
    // pergunta na tela mudava de conteúdo depois de desenhada — "há uma base nova" virando "…e um APK junto" meio segundo
    // depois, num diálogo que o operador já estava lendo.
    //
    // Resolve `null` se a ponte não responder no prazo, e aí o chamador não
    // desenha pergunta nenhuma — meia pergunta é pior que nenhuma.
    atualizacaoEstado: () => call((id) => B.atualizacaoEstado(id), CALL_TIMEOUT_MS),


    // BAIXA e abre o instalador do sistema. `''` = deu certo; qualquer outra
    // coisa é a FRASE do erro, pronta para a tela.
    //
    // O prazo é o LONGO, e não o de 60 s das outras: são dezenas de MB numa
    // rede de igreja, e um timeout no meio resolveria `null` sobre um download
    // que continua — o pior desfecho possível, porque a tela diria "falhou"
    // enquanto o instalador abre sozinho minutos depois.
    //
    // O `null` do `call` (prazo vencido, ponte que lançou) vira FRASE: o
    // chamador lê `''` como "o instalador abriu", e um `null` passaria por
    // sucesso — "Confirme a instalação" sem instalador nenhum, e a pergunta do
    // APK calada por `APK_ENTREGUE_MS`.
    apkInstalar: () => call((id) => B.apkInstalar(id), APK_TIMEOUT_MS)
      .then((r) => (typeof r === 'string' ? r : 'o download do app não respondeu')),

    // O PROGRESSO chega por empurrão (`window.__avApk`), não por enquete: o
    // download roda na fila de IO do shell e o lado web não tem o que
    // perguntar.


    // O ESTADO DA PROCURA, em uma linha, para o Registro: quando foi a última,
    // o que ela deu e quantas falhas seguidas.
    otaDiag: () => call((id) => B.otaDiag(id), CALL_TIMEOUT_MS).then((r) => r || ''),

    // O CANAL DE TESTE (shell 91): `{teste}` ou null. A chave mora no shell (quem lê o
    // manifesto é a ronda do Kotlin); num casco < 91 os dois resolvem null na hora e a
    // linha da seção "Inicialização" fica escondida — não há canal a escolher.
    otaCanal: () => (typeof B.otaCanal === 'function'
      ? call((id) => B.otaCanal(id), CALL_TIMEOUT_MS)
        .then((r) => (r && typeof r === 'object' ? r : null))
      : Promise.resolve(null)),
    otaCanalDefinir: (teste) => (typeof B.otaCanalDefinir === 'function'
      ? call((id) => B.otaCanalDefinir(!!teste, id), CALL_TIMEOUT_MS)
        .then((r) => (r && typeof r === 'object' ? r : null))
      : Promise.resolve(null)),

    // O FAROL: uma busca por dia, para o app poder responder "quantos aparelhos
    // usaram isto esta semana?" (shell 58).
    //
    // `{ conta, ultimo, diag }` — REMONTADO campo a campo: um campo que o
    // Kotlin passe a mandar só chega ao `controle.js` se entrar aqui também.
    //
    // `conta` é o VEREDITO, e desde o shell 61 o único motivo dele é o build
    // debuggável — a tela continua sem calcular essa resposta por conta
    // própria, para o dia em que aparecer um segundo motivo.
    // `ultimo` é epoch em ms, com `0` significando "nunca acendeu" — quem
    // escreve a frase é o `controle.js`.
    farolEstado: () => call((id) => B.farolEstado(id), CALL_TIMEOUT_MS)
      .then((r) => (r && typeof r === 'object' ? {
        conta: r.conta !== false,
        ultimo: Number(r.ultimo) || 0,
        diag: r.diag || '',
      } : null)),

    // DIAGNÓSTICO da última extração do YouTube: uma linha dizendo quantas
    // faixas de cada tipo o extrator recebeu e qual venceu. Vazio antes da
    // primeira extração e quando o `call` resolve null.
    ytDiag: () => call((id) => B.ytDiag(id), CALL_TIMEOUT_MS).then((r) => r || ''),

    // A MEDIDA do último download, em JSON (shell 79): extração, faixas,
    // pedaços, junção e sobras no cache. Só a Verificação completa a lê.
    ytMedida: () => call((id) => B.ytMedida(id), CALL_TIMEOUT_MS),

    // O SELETOR DE ARQUIVOS do aparelho: resolve `[{ url, name, type }]`, uma
    // entrada por arquivo escolhido (lista vazia se o operador desistir). É a
    // importação inteira do app no nativo — imagem, vídeo, áudio, PDF e PPTX
    // pela mesma porta —, e não só documentos.
    //
    // O `<input type="file">` continua existindo para o NAVEGADOR. Aqui ele não
    // serve: entrega um `File` (bytes já lidos), e o PDF precisa ser aberto
    // pelo Kotlin, que só sabe abrir um ARQUIVO. Pelo seletor do sistema todo
    // import chega como URL servível — o mesmo formato do compartilhamento.
    //
    // SEM PRAZO, como o `pickFolder`: quem responde é uma PESSOA escolhendo um
    // arquivo, e um timeout resolveria null com o seletor ainda aberto.
    //
    // CADA ITEM É `{ url, name, type, size }`, e ele NÃO remonta campo a campo
    // — a lista vem do Kotlin já na forma final e passa direto. É deliberado: aqui o remonte seria a armadilha em vez da
    // proteção, porque o campo novo de amanhã sumiria em silêncio e o de hoje
    // (`size`) é o que decide se um pacote de gigabytes pode ser lido.
    //
    // `size` é `-1` quando o provedor não informou o tamanho — ver
    // `tamanhoDoDocumento` no Kotlin. **`-1` não é `0`**: um arquivo vazio é
    // uma resposta legítima, e achatar os dois faz um pacote bom ser recusado
    // como vazio.
    pickDoc: (mimes) => call((id) => B.pickDoc(id, String(mimes || ''))).then((r) => r || []),

    // ---- apresentação (PDF / Google Apresentações) ----
    // Rasteriza uma apresentação e resolve `{ name, pages: [url] }`: uma imagem
    // por página, em URLs servíveis — daqui para a frente o caminho é o de
    // qualquer imagem importada. Ver SlideDeck.kt para por que o formato é PDF
    // e por que o desenho é nativo.
    //
    // SEM PRAZO, como o `ytFetch`: rasterizar dezenas de páginas (ou baixar a
    // exportação do Google) leva o tempo que levar, e um timeout abortaria
    // justamente a apresentação grande. `onProgresso(feitas, total)` é
    // opcional; o nativo empurra por `__avDeckProgress` a cada página.
    deckPages(origem, nome, onProgresso) {
      return callComProgresso(
        (id) => B.deckPages(id, String(origem), String(nome || '')),
        onProgresso,
      );
    },
    // A URL de exportação em PDF de um link do Google Apresentações, ou ''. É
    // SÍNCRONO de propósito: quem chama precisa da resposta para decidir o
    // caminho do import, e a pergunta é só um casamento de expressão regular.
    deckExportUrl(link) {
      try { return B.deckExportUrl(String(link)) || ''; } catch (_) { return ''; }
    },
    // Apaga as páginas intermediárias depois da cópia para a biblioteca.
    deckDiscard(url) { try { B.deckDiscard(String(url)); } catch (_) { /* ponte indisponível */ } },

    // Abre uma URL FORA do app (navegador ou o app que a reivindicar). O
    // WebView do Controle recusa navegar para qualquer coisa que não seja o
    // próprio origin — é a invariante que impede conteúdo estranho de entrar
    // num WebView que injeta `__AVBridge` em toda página —, então sem este
    // método um link externo simplesmente não faz nada. Só `https`, e a
    // validação é repetida no Kotlin: aqui ela é conveniência, lá é a guarda.
    // No navegador quem abre um link externo é o `window.open` de sempre (ver
    // appendYoutubeSearch).
    openExternal(url) {
      try {
        const u = String(url || '');
        if (!/^https:\/\//i.test(u)) return;
        B.openExternal(u);
      } catch (_) { /* ponte indisponível */ }
    },

    // O GUIA DE SONOPLASTIA numa tela do próprio app (shell 87): WebView sem ponte,
    // tela cheia, o voltar devolve ao app. Devolve `true` se o shell abriu; `false`
    // (casco antigo, sem o método, ou URL recusada pela cerca do Kotlin) manda quem
    // chama cair no `openExternal`. O `typeof` é a degradação declarada, como no volume.
    abrirGuia(url) {
      try {
        const u = String(url || '');
        if (!/^https:\/\//i.test(u) || typeof B.abrirGuia !== 'function') return false;
        return B.abrirGuia(u) === true;
      } catch (_) { return false; }
    },

    // O SELETOR DE COMPARTILHAMENTO do Android, com um texto (shell 63).
    //
    // Ele NÃO é uma variante do `openExternal`: aquele MANDA este aparelho abrir
    // um endereço, este OFERECE um texto a quem o operador escolher. Um link
    // aberto no navegador do próprio celular não chega a ninguém.
    //
    // E não é `navigator.share`: o WebView do Android não implementa a Web Share
    // API, então aquela chamada não existe aqui — sem erro, sem chooser.
    //
    // Síncrono e sem resposta, como o `openCast`: o desfecho de um chooser é uma
    // pessoa escolhendo (ou não) um app, e não há API que entregue esse
    // veredito nem nada que o lado web faria com ele.
    compartilharTexto(texto) {
      try {
        const t = String(texto || '').trim();
        if (!t) return;
        B.compartilharTexto(t);
      } catch (_) { /* ponte indisponível */ }
    },

    // Para onde o botão vai abrir, em texto — os alvos variam por fabricante
    // e não são API documentada, então o popup de Exibição mostra isso.
    // (o `null` do `call` vira string vazia)
    castTarget: () => call((id) => B.castTarget(id), CALL_TIMEOUT_MS).then((r) => (r && r.label) || ''),

    // Para onde o tile de saída de áudio abre, em texto — só o REGISTRO o
    // mostra, pela mesma razão do `castTarget`.
    // Desde o shell 74 ela devolve TAMBÉM a cadeia inteira (`candidatos`), cada
    // um com a ação, o rótulo, o tipo e o componente — ou `alvo: null` quando o
    // aparelho não tem aquele endereço. O Registro imprime a lista: saber qual
    // pegou não responde quais EXISTEM, e sem isso o ajuste seguinte é palpite.
    saidaDeAudioAlvo: () => call((id) => B.saidaDeAudioAlvo(id), CALL_TIMEOUT_MS)
      .then((r) => ({
        label: (r && r.label) || '',
        candidatos: (r && r.candidatos) || [],
        // O DESFECHO DO ÚLTIMO TOQUE (shell 75) — `nunca`, `aguardando`, `abriu`
        // ou `engolido`. O primeiro candidato é um broadcast, e ele pode ser
        // engolido em silêncio: sem este campo, um aparelho em que o diálogo
        // nunca sobe é indistinguível de um em que ele sobe.
        desfecho: (r && r.desfecho) || 'nunca',
        // POR ONDE A MÍDIA SAI AGORA (shell 83): `[{ tipo, nome }]` com o
        // `AudioDeviceInfo.type` cru, ou `null` abaixo do Android 13.
        saindoPor: (r && Array.isArray(r.saindoPor)) ? r.saindoPor : null,
        // O "NÃO PERTURBE" (shell 83): `ligado` · `desligado` · `desconhecido`.
        naoPerturbe: (r && r.naoPerturbe) || 'desconhecido',
      })),

    // Leitores LAN são só texto; nenhuma chamada passa pelo barramento do telão.
    letrasLigar: (via) => call((id) => B.letrasLigar(id, String(via || '')), CALL_TIMEOUT_MS),
    letrasDesligar: () => call((id) => B.letrasDesligar(id), CALL_TIMEOUT_MS),
    letrasEstado: () => call((id) => B.letrasEstado(id), CALL_TIMEOUT_MS),
    letrasPublicar: (snapshot) => call(
      (id) => B.letrasPublicar(id, JSON.stringify(snapshot)), CALL_TIMEOUT_MS,
    ).then((r) => r === true),

    // ---------- O TELÃO POR COMANDOS ----------
    //
    // O `/web/display/` de verdade rodando em navegadores da rede local, movido
    // pelos comandos do barramento (ver docs/TELAO-POR-COMANDOS.md).
    //
    // ESTES CINCO NÃO REMONTAM CAMPO A CAMPO, e isso é deliberado: eles só
    // repassam o `callId` e devolvem o JSON que o KOTLIN montou. A forma de
    // falhar preferida deste projeto — um campo esquecido na remontagem, lido
    // como `false`/`0` do outro lado (`slideLabel` v5.97→v5.102, `bytes`
    // v5.118→v5.137) — não tem por onde acontecer aqui, porque não há
    // remontagem. O que sobra de cuidado é a coerção dos ARGUMENTOS, abaixo.
    // `ip` VAZIO = "escolha você", e é o caminho de todo aparelho com uma rede
    // só: o shell pega a primeira da lista, que já vem com o ponto de acesso na
    // frente. Com ip, vai pelo `espelhoLigarEm` — método PRÓPRIO e ADITIVO
    // (shell 57), nunca uma assinatura trocada: encolher ou mudar a forma de um
    // método que já existe faz o bundle novo chamar contra um APK que ainda tem
    // a forma velha, e o botão para de funcionar sem nada que o explique.
    espelhoLigar: (ip) => (ip
      ? call((id) => B.espelhoLigarEm(id, String(ip)), CALL_TIMEOUT_MS)
      : call((id) => B.espelhoLigar(id), CALL_TIMEOUT_MS)),
    // Síncrono e SEM `callId`, no molde do `ytCancel`: desligar não pode
    // esperar a fila de nada. Quem responde é o próprio estado, na consulta
    // seguinte.
    espelhoDesligar() { try { B.espelhoDesligar(); } catch (_) { /* ponte indisponível */ } },
    espelhoEstado: () => call((id) => B.espelhoEstado(id), CALL_TIMEOUT_MS),
    espelhoDiag: () => call((id) => B.espelhoDiag(id), CALL_TIMEOUT_MS),
    // DERRUBAR UMA TELA — a única coisa que este método faz.
    //
    // `rotulo` é o da tela ("tela B"), que é o único identificador que a folha
    // do operador tem.
    espelhoDerrubar: (rotulo) => call(
      (id) => B.espelhoDerrubar(id, String(rotulo || '')), CALL_TIMEOUT_MS,
    ).then((r) => r === true),

    // O CERTIFICADO do espelho — o degrau opcional de TLS. Ver
    // `docs/TELAO-POR-COMANDOS.md` §2.4 para por que autoassinado está
    // descartado e por que o caminho é um NOME que o operador controla.
    //
    // `espelhoCertImportar` devolve a FRASE do erro, e `''` quando deu certo —
    // não um booleano: as causas são todas acionáveis e diferentes ("a senha
    // não abriu o arquivo" manda tentar de novo, "já venceu" manda renovar), e
    // um `false` as igualaria.
    espelhoCertImportar: (origem, senha) => call(
      (id) => B.espelhoCertImportar(id, String(origem || ''), String(senha || '')),
      CALL_TIMEOUT_MS,
    ).then((r) => (typeof r === 'string' ? r : 'este aparelho ainda não sabe importar certificados')),
    espelhoCertEstado: () => call((id) => B.espelhoCertEstado(id), CALL_TIMEOUT_MS),
    espelhoCertApagar: () => call((id) => B.espelhoCertApagar(id), CALL_TIMEOUT_MS)
      .then((r) => r === true),

    // Botões físicos de volume: pede que a Activity os intercepte e os entregue
    // em `window.__avVolumeKey(±1)` — sem isso eles mexem na saída do sistema
    // (e, com espelhamento ativo, no volume da TV) em vez do fader do app.
    captureVolumeKeys(on) { try { B.captureVolumeKeys(!!on); } catch (_) { /* ponte indisponível */ } },
    // A TELA INTEIRA sem a API de tela cheia (shell 80): paisagem e barras do sistema escondidas.
    // Não exige toque recente — é por isso que existe (o vídeo do Modo Fácil que baixa antes de tocar).
    telaInteira(on) { try { B.telaInteira(!!on); } catch (_) { /* ponte indisponível */ } },
    // Fader já no limite: devolve o passo ao volume do sistema.
    systemVolume(step) { try { B.systemVolume(step | 0); } catch (_) { /* ponte indisponível */ } },
    // O mesmo passo COM a leitura (shell 78): resolve { antes, depois, max } em degraus do volume
    // de mídia do sistema, ou null. Quem decide o que o fader do app faz com isso é o controle.js.
    systemVolumeStep: (step) => call((id) => B.systemVolumeStep(id, step | 0), CALL_TIMEOUT_MS)
      .then((r) => (r && typeof r === 'object' ? r : null)),
    // A LEITURA do volume de mídia do sistema (shell 86): resolve `{atual, max}` ou null. O
    // `systemVolumeStep` não serve para perguntar — com passo zero ele BAIXA um degrau.
    // O `typeof` é a degradação declarada: num casco antigo o método não existe, e o lado web
    // recebe null em vez de esperar 60 s por um retorno que nunca vem.
    systemVolumeAtual: () => (typeof B.systemVolumeAtual === 'function'
      ? call((id) => B.systemVolumeAtual(id), CALL_TIMEOUT_MS)
        .then((r) => (r && typeof r === 'object' ? r : null))
      : Promise.resolve(null)),
    // O VOLUME DO SISTEMA NA ABERTURA (shell 86), sem painel e sem som de ajuste: a fração que a
    // seção "Inicialização" de Configurações guardou, aplicada uma vez por `aplicarInicializacao`.
    systemVolumeDefinir(fracao) {
      try { if (typeof B.systemVolumeDefinir === 'function') B.systemVolumeDefinir(Number(fracao) || 0); } catch (_) { /* ponte indisponível */ }
    },

    // O NÃO PERTURBE (shell 89). A abertura e a seção "Inicialização" perguntam o estado antes
    // de definir ou de oferecer o caminho do sistema — sem a autorização de "Acesso a Não
    // perturbe" o `setInterruptionFilter` é um no-op SILENCIOSO. O `typeof` é a degradação
    // declarada dos métodos opcionais: num casco 88 tudo resolve `null` na hora, e a chave
    // fica sem o botão do sistema.
    naoPerturbe: () => (typeof B.naoPerturbe === 'function'
      ? call((id) => B.naoPerturbe(id), CALL_TIMEOUT_MS)
        .then((r) => (r && typeof r === 'object' ? r : null))
      : Promise.resolve(null)),
    naoPerturbeDefinir: (on) => (typeof B.naoPerturbeDefinir === 'function'
      ? call((id) => B.naoPerturbeDefinir(!!on, id), CALL_TIMEOUT_MS)
        .then((r) => (r && typeof r === 'object' ? r : null))
      : Promise.resolve(null)),
    // A tela de acesso especial do sistema. Sem ela não há como autorizar; quem a oferece é a
    // seção "Inicialização" (sempre) e a abertura (uma vez, quando a chave está ligada).
    abrirAcessoNaoPerturbe() {
      try { if (typeof B.abrirAcessoNaoPerturbe === 'function') B.abrirAcessoNaoPerturbe(); } catch (_) { /* ponte indisponível */ }
    },

    // A PROJEÇÃO É ESTE APARELHO (shell 56): não há tela conectada e há cena no
    // ar, então quem projeta é o `<video>` da PREVIEW — neste WebView. O
    // Chromium pausa o `<video>` de uma página oculta, e com o app minimizado o
    // louvor calava. O shell responde impedindo a suspensão deste WebView
    // enquanto isto valer (ver `MainActivity.setProjecaoLocal`).
    //
    // SÓ O CONTROLE PERGUNTA ISSO. No papel `display` a resposta é sempre
    // não — o telão já tem a proteção desde que nasce —, e no papel `tela` o
    // shell nem existe.
    projecaoLocal(on) { try { B.projecaoLocal(!!on); } catch (_) { /* ponte indisponível */ } },

    // TEMA (v5.192): o shell precisa saber qual dos dois está no ar, por duas
    // razões que o CSS não alcança.
    //
    // 1. Os ÍCONES das barras de sistema. Com `targetSdk` 35 o Android força
    //    edge-to-edge e ignora as cores de barra do tema — quem pinta o fundo
    //    atrás delas é o body desta base, com `--bg`. Mas relógio, bateria e os
    //    botões de navegação seguem sendo desenhados pelo SISTEMA, e a cor deles
    //    vem de uma bandeira do `WindowInsetsController`. No tema claro, sem
    //    esta chamada, eles ficam brancos sobre fundo quase branco: somem.
    // 2. O `windowBackground`, o que aparece ANTES de o WebView carregar. É
    //    recurso do APK, resolvido antes de existir JavaScript: o shell guarda a
    //    escolha e a aplica no lançamento seguinte. Trocar de tema tem, por
    //    isso, um lançamento de atraso NESSE detalhe — e só nele.

    temaClaro(on) { try { B.temaClaro(!!on); } catch (_) { /* ponte indisponível */ } },

    // Downloads em andamento: sem isto o Android congela o processo quando o
    // app é minimizado e a sincronização para no meio — justamente o que
    // acontece no uso normal, já que ninguém fica olhando a tela enquanto um
    // hinário inteiro baixa.
    keepAlive(on) { try { B.keepAlive(!!on); } catch (_) { /* ignorado */ } },

    // Progresso do download em curso, para a notificação do serviço em
    // primeiro plano — com o app minimizado ela é a única janela para o que
    // está acontecendo. `{ label, done, total, etaMs }`.
    bgProgress(p) {
      try {
        B.bgProgress(JSON.stringify({
          label: String((p && p.label) || ''),
          // `inteiro()` e NÃO `| 0`: o bitwise trunca em Int32 COM SINAL, um
          // vídeo de 1080p passa dos 2 GB e a barra pararia no começo.
          done: inteiro(p && p.done),
          total: inteiro(p && p.total),
          etaMs: inteiro(p && p.etaMs),
          // A UNIDADE. Sem este campo o Kotlin lê `optBoolean` como false e
          // apresenta bytes como se fossem ITENS: "0 de 398458880", que se lê
          // como quase quatrocentos milhões de músicas. É o mesmo modo de
          // falhar do `nowPlaying` (ver `docs/NUCLEO-TECNICO.md#notificação-de-controles-sessão-de-mídia`): esta função remonta o
          // objeto campo a campo, e um campo esquecido some em silêncio.
          // CAMPO NOVO AQUI = CAMPO NOVO NO OBJETO ACIMA, sempre.
          bytes: !!(p && p.bytes),
          // O PERCENTUAL PRONTO (shell 81): o do toque à tela, que inclui fases
          // sem byte nenhum. -1 = o Kotlin deduz de `done`/`total`, como sempre.
          pct: (p && typeof p.pct === 'number' && p.pct >= 0) ? Math.min(100, Math.round(p.pct)) : -1,
          // O item em destaque agora (nome de música/capítulo/arquivo). Vem
          // como LISTA, mas o lado web manda UM de cada vez, consumindo uma
          // FILA (bgItemStart/bgPacerTick em controle.js): cada nome UMA vez,
          // em ordem.
          items: (p && Array.isArray(p.items) ? p.items : []).map(String).slice(0, 6),
          // Há quanto tempo nada acontece: é o que faz a notificação
          // distinguir TRAVADO de lento.
          idleMs: inteiro(p && p.idleMs),
          // QUE DESENHO a barra de notificação mostra: `baixar` (seta para
          // baixo animada), `enviar` (para cima) ou `processar` (o círculo de
          // duas setas). Pedido do operador: exportar é uma seta para cima e
          // importar é uma seta para baixo, em movimento — a seta é DIREÇÃO DE
          // BYTES, não procedência deles. O Kotlin lê ausente ou desconhecido
          // como `baixar`, que é o comportamento de sempre.
          icone: String((p && p.icone) || 'baixar'),
        }));
      } catch (_) { /* ignorado */ }
    },

    // O TRABALHO ACABOU: o cartão de conclusão, com o CHECK, que FICA na barra
    // depois de a notificação de progresso sair. Sem ele o fim de uma
    // exportação e a morte do processo produzem a mesma coisa — o ícone
    // sumindo —, e com o app minimizado não há como distinguir as duas.
    //
    // O `try` engole, como o do `bgProgress`: um aviso que não sobe não pode
    // derrubar o trabalho que ele descreve.
    bgConcluido(c) {
      try {
        B.bgConcluido(JSON.stringify({
          titulo: String((c && c.titulo) || ''),
          texto: String((c && c.texto) || ''),
        }));
      } catch (_) { /* ponte indisponível */ }
    },

    // O que está no ar, para a notificação de controles e a sessão de mídia
    // (SessionService.kt). `active:false` = nada em cena: a notificação some.
    // O `try` engole: uma falha ao publicar o cartão não pode derrubar a cena
    // que ele descreve.
    nowPlaying(s) {
      try {
        B.nowPlaying(JSON.stringify({
          active: !!(s && s.active),
          title: String((s && s.title) || ''),
          subtitle: String((s && s.subtitle) || ''),
          playing: !!(s && s.playing),
          // ⏮/⏭ passam MÍDIA na notificação (v1.14.23, Pacote 31) — o eixo de
          // slide saiu dela; o campo viaja sempre `false` e o casco o lê.
          slideMode: !!(s && s.slideMode),
          // A unidade do rótulo ("estrofe", "página"): idem, sempre vazia —
          // viaja porque o Kotlin remonta este objeto campo a campo.
          slideLabel: String((s && s.slideLabel) || ''),
          wallpaper: !!(s && s.wallpaper),
          // `inteiro()` e NÃO `| 0`, como no bgProgress acima — o defeito
          // irmão: o bitwise trunca em Int32 COM SINAL, e uma duração acima de
          // ~596 h de milissegundos (ou qualquer conta futura em bytes) vira
          // negativa e o clamp a zera. Mesma regra para os dois campos de
          // tempo, para a linha do tempo da sessão nunca andar para trás.
          positionMs: inteiro(s && s.positionMs),
          durationMs: inteiro(s && s.durationMs),
          // OS BOTÕES DESTA CENA, na ordem (ver `acoesDaNotificacao` em
          // controle.js). Lista vazia = o conjunto clássico, que o shell monta
          // sozinho. CAMPO NOVO NO `pushNowPlaying` = CAMPO NOVO AQUI, sempre:
          // esta função remonta tudo campo a campo, e um esquecido some em
          // silêncio.
          actions: (s && Array.isArray(s.actions) ? s.actions : []).map(String).slice(0, 5),
        }));
      } catch (_) { /* ignorado */ }
    },

    // Ação vinda da notificação, da tela de bloqueio ou de um botão de mídia.
    // O callback recebe a string da ação; quem executa é o lado web, com os
    // mesmos handlers dos botões da tela.
    onRemote(cb) {
      global.__avRemote = function (action) {
        try { cb(String(action)); } catch (_) { /* ignorado */ }
      };
    },
  };
})(this);
