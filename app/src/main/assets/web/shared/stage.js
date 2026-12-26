// "Palco" de reprodução reutilizável: aplica os mesmos comandos no Display e na
// preview do Controle, garantindo que mostrem a mesma coisa (wallpaper / imagem
// / vídeo + view + mudo + volume + play/seek).
//
// Uso: const stage = createStage({ wallpaper, img, video, camadaImg, forceMuted, onEnded, onTime, onBlocked });
// e depois stage.handle(cmd) para cada comando.
// Suporta blobs locais, OPFS (opfsPath), URL direta (blob=null, url=string) e
// itens youtube (kind='youtube').
//
// MODELO DE CAMADAS: o wallpaper é uma cortina POR CIMA de toda mídia (z-index)
// — img/video tocam e trocam de conteúdo livremente por baixo, sem saber se
// estão visíveis; o wallpaper só liga/desliga a cortina, com fade quando
// configurado. Isso evita a classe de bug em que uma mídia carregada com o
// wallpaper ligado nunca aprendia a se revelar depois: revelar é sempre
// "esconder a cortina", nunca depende do estado em que a mídia foi carregada.

(function (global) {
  'use strict';

  // Rampa curta ao mutar/desmutar (evita corte abrupto de áudio). INTERNA.
  const MUTE_RAMP_TIME = 0.25;
  // Transições são INERENTES ao sistema: sempre ligadas, duração fixa, sem UI
  // nem state. Fonte ÚNICA (via createStage.FADE) — antes o mesmo objeto estava
  // escrito à mão nos dois apps e podia divergir sem ninguém notar.
  const FADE = { in: true, out: true, time: 0.6 };

  // O PÔSTER VAZIO — 1×1 transparente, e é ele que mata o "retângulo cinza com
  // um play preto gigante".
  //
  // Contrato do WebView (`WebChromeClient.getDefaultVideoPoster`): sem o
  // atributo `poster`, um pôster PADRÃO é usado — o retângulo com o play, que o
  // app não estiliza, só deixa de pedir.
  //
  // O `stage` esconde o `<video>` sem `src` (ver `load()`), e o pôster cobre a
  // outra metade: a janela entre a fonte atribuída e o primeiro quadro.
  //
  // Transparente e não preto: as camadas já pintam `--stage-bg` por baixo, então
  // aparece o preto do palco — sem uma segunda definição de "qual preto".
  const POSTER_VAZIO = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  // Duração dos fades de CAMADA (letra, texto, YouTube): entrar/sair de uma
  // camada paralela, em ms. Também compartilhada pelos dois apps.
  const LAYER_FADE_MS = 320;

  // ---- fades de camada paralela (letra/texto) ----
  // Estas três são idênticas nos dois apps (o Display as usa em #lyrics/#text,
  // o Controle em #pvLyrics/#pvText) e não têm nenhuma calibração própria —
  // por isso vivem aqui, e não duplicadas. As camadas COM calibração própria
  // (tamanhos em cq*) continuam separadas, no CSS de cada app.

  // Fade curto de conteúdo dentro de uma camada já visível (troca de texto).
  function fadeContentIn(el) {
    if (!el || !el.animate || !FADE.in) return;
    try { el.getAnimations().forEach((a) => a.cancel()); } catch (_) {}
    el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease' });
  }

  // A TROCA DE VERSÍCULO É UM CRUZAMENTO, e não um corte (v1.13.11). Pedido do
  // operador: *"a alteração entre slides dos textos bíblicos está muito
  // instantânea… mais suave… ligeiramente mais devagar"*. O `fadeContentIn`
  // escrevia o texto novo no ato e o fazia surgir em 260 ms — o antigo SUMIA
  // num quadro. Aqui o antigo esmaece (`TROCA_SAI_MS`), o novo é escrito com o
  // texto invisível e entra devagar (`TROCA_ENTRA_MS`). `aplicar` escreve o
  // conteúdo; só a ÚLTIMA troca de uma rajada o escreve — a seguinte CANCELA a
  // saída em curso, e uma animação cancelada rejeita o `finished` —, e a que é
  // interrompida sai do ponto em que estava, sem salto. Sem fade configurado,
  // ou com `prefers-reduced-motion`, escreve na hora.
  const TROCA_SAI_MS = 240;
  const TROCA_ENTRA_MS = 520;
  function trocarTextoSuave(els, aplicar) {
    els = els.filter(Boolean);
    const el0 = els[0];
    if (!el0 || !el0.animate || !FADE.in || reduzMovimento()) {
      pararTrocaSuave(els); aplicar(); return;
    }
    const op = els.map((e) => { const o = parseFloat(getComputedStyle(e).opacity); return isFinite(o) ? o : 1; });
    pararTrocaSuave(els);
    const saidas = els.map((e, i) => e.animate([{ opacity: op[i] }, { opacity: 0 }],
      { duration: Math.max(1, TROCA_SAI_MS * op[i]), easing: 'ease-in', fill: 'forwards' }));
    saidas[0].finished.then(() => {
      aplicar();
      els.forEach((e) => {
        try { e.getAnimations().forEach((a) => a.cancel()); } catch (_) {}
        e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: TROCA_ENTRA_MS, easing: 'ease-out' });
      });
    }, () => {});
  }
  // Desarma uma troca em curso: quem escreve o conteúdo por outro caminho
  // (outro modo, a camada saindo) não pode ver o `aplicar` atrasado por cima, nem
  // ficar com a opacidade presa no zero do `fill: 'forwards'`.
  function pararTrocaSuave(els) {
    els.filter(Boolean).forEach((e) => {
      try { e.getAnimations().forEach((a) => a.cancel()); } catch (_) {}
    });
  }

  // Revela a camada inteira.
  function fadeLayerIn(el) {
    if (!el) return;
    const wasHidden = el.hidden;
    el.hidden = false;
    el.style.opacity = '';
    if (!el.animate) return;
    // Cancela SEMPRE, mesmo que a camada já estivesse visível: pode haver um
    // fadeLayerOut em curso (ela estava saindo e voltou), e deixá-lo correr
    // esconderia no `onfinish` justamente o que acabou de entrar.
    let hadAnim = false;
    try { el.getAnimations().forEach((a) => { hadAnim = true; a.cancel(); }); } catch (_) {}
    if (!FADE.in) return;
    if (!wasHidden && !hadAnim) return; // já em cena e estável: não repete o fade
    el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: LAYER_FADE_MS, easing: 'ease' });
  }

  // Esconde a camada inteira.
  function fadeLayerOut(el) {
    if (!el || el.hidden) return;
    if (!el.animate || !FADE.out) { el.hidden = true; return; }
    try { el.getAnimations().forEach((a) => a.cancel()); } catch (_) {}
    const anim = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: LAYER_FADE_MS, easing: 'ease' });
    // Só o término natural esconde: se um fadeLayerIn cancelar esta animação no
    // meio (a camada voltou), esconder aqui apagaria o que acabou de entrar.
    anim.onfinish = () => { el.hidden = true; el.style.opacity = ''; };
  }

  // Índice do slide de letra vigente num instante (último com time <= t).
  function findSlideIndex(lyrics, time) {
    let idx = -1;
    for (let i = 0; i < lyrics.length; i++) {
      if (lyrics[i].time <= time) idx = i; else break;
    }
    return idx < 0 ? 0 : idx;
  }
  // Passo-a-passo genérico de volume: from→to (0..1) ao longo de `dur` s,
  // chamando apply(v) a cada passo (v já clampado em 0..1). Retorna o id do
  // interval — o chamador guarda para poder cancelar.
  function rampSteps(from, to, dur, apply) {
    const steps = Math.max(2, Math.round(dur * 20));
    let i = 0, id;
    id = setInterval(() => {
      i++;
      apply(Math.min(1, Math.max(0, from + (to - from) * (i / steps))));
      if (i >= steps) clearInterval(id);
    }, (dur * 1000) / steps);
    return id;
  }

  // O VOLUME LÓGICO (0..1, o 0–100 da tela, o comando e o estado salvo) → o ganho
  // do <video>. De 10 para cima, linear; abaixo, 4 dB por passo (na escala linear
  // o 1 soava a −40 dB, alto demais), e de 1 para baixo reta até o mudo. Contínua
  // em 10. Aplica-se SÓ ao escrever o elemento a partir do volume lógico: quem lê
  // `video.volume` já lê ganho (as rampas que partem dele não convertem).
  const VOL_JOELHO = 10, VOL_DB_POR_PASSO = 4;
  function ganhoDoVolume(v) {
    const p = Math.min(100, Math.max(0, v * 100));
    if (p >= VOL_JOELHO) return p / 100;
    const db = 20 * Math.log10(VOL_JOELHO / 100) - VOL_DB_POR_PASSO * (VOL_JOELHO - Math.max(1, p));
    return Math.min(1, p) * Math.pow(10, db / 20);
  }

  function createStage(opts) {
    const wallpaper = opts.wallpaper;
    const img = opts.img;
    const video = opts.video;
    // ===== A MÍDIA TEM DOIS ELEMENTOS, E O ENQUADRAMENTO VALE PARA OS DOIS =====
    //
    // A MESMA foto e a MESMA página de apresentação chegam ao telão por dois
    // caminhos: como CENA (o `img` acima) e como CAMADA por cima de um louvor
    // de fundo (v5.312 para a imagem, v1.4.28 para a apresentação) — e a camada
    // é desenhada pelo DONO do palco, num `<img>` dele (`#textImg` no telão,
    // `#pvTextImg` na preview).
    //
    // MEDIDO na v1.4.41, com o operador tendo escolhido "Preencher" e 90°: o
    // `img` respondia aos dois e a camada ficava presa no `contain` do CSS, sem
    // giro nenhum. É o pior formato de defeito que este painel pode ter — o
    // mesmo controle, o mesmo conteúdo, e funciona ou não conforme haja uma
    // música tocando por baixo, que é a última coisa que alguém relacionaria
    // com o preenchimento.
    //
    // Ele entra AQUI, e não no dono do palco, porque "como a mídia ocupa o
    // telão" é uma decisão só: dois lugares aplicando a mesma regra divergem no
    // primeiro ajuste, e este arquivo já é o dono dela.
    //
    // FICA DE FORA o fundo da estrofe (`#lyricsImg`): ele não é a mídia, é o
    // FUNDO atrás da letra — `cover` sempre, porque uma letra sobre barras
    // pretas não é uma escolha de enquadramento, é um defeito. E fica de fora
    // o wallpaper, pela mesma razão.
    const camadaImg = opts.camadaImg || null;
    // Não é const, e os DOIS papéis que o alternam em tempo real são: o
    // Controle, quando não há tela nenhuma conectada e a preview passa a tocar
    // o som do próprio aparelho (`acertarSaidaDeAudio`), e a tela da rede, que
    // nasce muda e solta o som no gesto do visitante (`__telaSom`). Ver
    // setForceMuted().
    let forceMuted = !!opts.forceMuted;
    /**
     * ===== A SUSPENSÃO: TUDO DECIDE, NADA DECODIFICA (v1.9.9) =====
     *
     * Só a PREVIEW liga isto, e é o motor da "Imagem da prévia" de
     * Configurações — a economia de processamento de um celular fraco. O telão e
     * as telas da rede nunca chamam `setSuspenso`, e não poderiam: ali o
     * `<video>` é a projeção.
     *
     * **ELA MORA AQUI, e não no `controle.js`, porque o que a desfaz é o próprio
     * `play()`.** Um comando `play` do barramento chega ao `stage` por caminhos
     * que o Controle não enumera (o `load` com autoplay, a retomada de foco do
     * `onBlocked`, o realinhamento), e uma guarda escrita em cada um deles seria
     * a mesma pergunta em quatro lugares — com o quinto nascendo sem ela. É o
     * mesmo argumento do `forceMuted`, que é reasserido por este arquivo em
     * `applyMedia`, `play`, `rampVolume` e no `load`, e pelo mesmo motivo.
     *
     * **O QUE ELA NÃO TOCA É O ESTADO, e o ponto de corte é ESCOLHIDO.** A guarda
     * é a ÚLTIMA linha do `play()`, depois do `ended = false`, do volume, do
     * `applyMedia()` e do `instantCover()`: tudo o que ele decidia continua
     * decidido, e só a chamada de `video.play()` não acontece.
     *
     * **A POSIÇÃO FOI MEDIDA E É INDISTINGUÍVEL, e isso fica dito.** Mover esta
     * guarda para a ENTRADA do `play()` não reprova uma asserção sequer, e nenhuma
     * célula construível os separa. Ela fica no fim por consistência do estado, e
     * a não-medição está escrita para quem vier "otimizar" não concluir nem que a
     * escolha era load-bearing nem que era arbitrária.
     *
     * O que a economia de fato não pode quebrar é OUTRA coisa, e ela não mora
     * aqui: o Controle continua lendo `getCurrent()` e `getDuration()` para
     * desenhar a barra, e quem os preenche é o `load` — pular a entrega do `load`
     * à prévia é o jeito errado de implementar isto (ver o bloco D6 do
     * `saida-de-audio-e-economia.test.mjs`).
     */
    let suspenso = false;

    let current = null;
    let view = 'visual';
    // A CAMADA POR CIMA DO PALCO, e o stage precisava saber dela.
    //
    // null | 'visual' | 'wallpaper'. Quem a escreve é o Display (`showText` /
    // `hideText` / o ramo de `view` com texto em cena): o cartão de texto vive
    // ACIMA da mídia e ABAIXO do wallpaper, então enquanto ele está no ar quem
    // decide a cortina é ELE.
    //
    // Sem isto o stage reavaliava a cortina em três pontos que não sabiam do
    // cartão — o fim natural da mídia, o `play()` e o fim do `loadInner` — e o
    // wallpaper ENGOLIA o versículo (ou o cronômetro) sem nada mudar do lado do
    // Controle: `textActive` seguia true, o `display-status` seguia dizendo
    // `view: 'visual'`, e a lista seguia desenhando "● No ar". O remendo que
    // existia era pontual (um `instantCover(false)` depois do `view`).
    let overlay = null;
    let muted = false;
    let volume = 1;
    let fit = 'contain'; // object-fit: 'contain' (ajustar) | 'cover' (preencher) | 'fill' (esticar)
    let url = null;
    let isBlobUrl = false;
    let deckIdx = 0;      // página em cena da apresentação (kind 'deck')
    let ended = false;
    let loadSeq = 0;
    // Quantos load() estão EM VOO agora. Existe para o handler de `ended`: o
    // fim natural do vídeo não é uma ação do operador e não pode cancelar um
    // load que ele pediu (ver o comentário do próprio handler, lá embaixo).
    // Contador, e não booleano, porque um load pode começar enquanto outro
    // ainda espera o fade/getMedia — o segundo bump do loadSeq descarta o
    // primeiro, mas a promise dele só se resolve depois.
    let loadsEmVoo = 0;
    let viewSeq = 0; // troca de view (cortina) — independente do loadSeq
    // Transições de entrada/saída (config FIXA: `createStage.FADE`, aplicada por quem monta o
    // palco com `setFade` — não há comando de barramento para ela).
    // `fadeIn`/`fadeOut` são os EFETIVOS da mídia em cena: a configuração do
    // operador (`fadeInCfg`/`fadeOutCfg`) OU a marca do item editado
    // (`edicao.fadeEntrada`/`fadeSaida`). A DURAÇÃO é a `fadeTime` da tela, e a
    // marca a DOBRA na ponta que ela nomeia (v1.12.25) — ver `fadeDaMarca`.
    let fadeIn = false;
    let fadeOut = false;
    let fadeInCfg = false;
    let fadeOutCfg = false;
    let fadeTime = 1; // segundos
    // O ITEM EDITADO (virtual, ver db.js `resolverEdicao`): `edicao` do registro
    // em cena, ou null. Ler SEMPRE daqui — ele acompanha `current` sozinho.
    const edAtual = () => (current && current.edicao) || null;
    let corteTimer = null;   // o encerramento preciso no `fim` do recorte
    let saidaTimer = null;   // o começo preciso da rampa de saída (`fim − fadeDaMarca`)
    let saidaItem = false;   // a rampa de saída do item já começou
    // O FIM ESTÁ EM CURSO: `marcarFimNatural` esperando o fade de saída, antes de `ended`. Sem ela,
    // no corte de um item editado o `<video>` segue tocando durante o fade, cada `timeupdate` acha
    // `resta < 0` e despacha outro `ended` sintético — que rebumpa o `loadSeq`, reinicia o fade e
    // avisa o `onEnded` de novo: MEDIDO, ~17 avisos até o fim do arquivo (v1.12.22). Ela nasce no
    // INÍCIO do fim (antes do `await`) e morre onde uma reprodução recomeça (`ended = false`, `seek`).
    let fimEmCurso = false;
    let rampTimer = null;
    let muteApplyTimer = null;

    // Cortina do wallpaper: única fonte de verdade sobre se ela está cobrindo
    // a mídia agora. Começa cobrindo (nada carregado ainda).
    let coveredNow = true;
    let coverSeq = 0; // descarta fades de cortina obsoletos (interrompidos por outro)


    function setFade(cfg) {
      if (typeof cfg.fadeIn === 'boolean') fadeInCfg = cfg.fadeIn;
      if (typeof cfg.fadeOut === 'boolean') fadeOutCfg = cfg.fadeOut;
      if (typeof cfg.time === 'number' && cfg.time > 0) fadeTime = cfg.time;
      recalcFades();
    }
    // Chamada em TODO ponto onde `current` muda. No `load` ela roda DEPOIS do
    // fade de saída do item anterior (que usou as marcas dele) e ANTES da
    // entrada do novo.
    function recalcFades() {
      const e = edAtual();
      fadeIn = fadeInCfg || !!(e && e.fadeEntrada);
      fadeOut = fadeOutCfg || !!(e && e.fadeSaida);
      saidaItem = false;
      clearTimeout(corteTimer); corteTimer = null;
      clearTimeout(saidaTimer); saidaTimer = null;
    }

    // A MARCA DO ITEM EDITADO DOBRA O FADE (v1.12.25). Pedido do operador: *"o
    // fade de entrada quanto o de saída do editor, serem o dobro do tempo do
    // fade comum"*. O `FADE` da tela já liga entrada e saída em todo item, então
    // a marca não LIGA nada — ela ALONGA a ponta que nomeia para 2 × `fadeTime`
    // (lido do `setFade`, nunca um número próprio).
    //
    // TRECHO CURTO: cada ponta marcada fica limitada à METADE do trecho, para a
    // entrada e a saída não se encavalarem — e nunca abaixo do fade comum (a
    // marca só alonga). Duração desconhecida: o dobro, sem limite.
    function duracaoDoTrecho() {
      const e = edAtual();
      if (!e) return null;
      if (e.fim != null) return e.fim - e.inicio;
      if (isFinite(video.duration) && video.duration > 0) return video.duration - e.inicio;
      return current && current.seconds > 0 ? current.seconds : null;
    }
    function fadeDaMarca() {
      const d = duracaoDoTrecho();
      const dobro = 2 * fadeTime;
      return d != null && d > 0 ? Math.min(dobro, Math.max(fadeTime, d / 2)) : dobro;
    }

    // Cortina (wallpaper) — instantânea ou com fade. Não mexe em current/
    // ended/view: quem decide QUANDO cobrir/revelar é o chamador (stage ou,
    // no Display, o código do YouTube, que só reaproveita esta cortina
    // compartilhada). rampAudio de coverIn() só se aplica ao <video> do
    // próprio stage — o YouTube nunca deve passar rampAudio=true aqui (sua
    // própria rampa de áudio é feita externamente, no player do YouTube).
    function instantCover(show) {
      coverSeq++;
      coveredNow = show;
      wallpaper.style.transition = '';
      wallpaper.style.opacity = '';
      wallpaper.style.display = show ? 'flex' : 'none';
    }

    // A RAMPA DE SAÍDA DO SOM, num lugar só. Ela vivia DENTRO da animação da
    // cortina, e por isso não acontecia justamente onde ela é a única coisa que
    // o operador percebe: no ÁUDIO SEM LETRA a cortina já está fechada durante
    // toda a reprodução (`semVisual`), então `coverIn` devolvia na hora e o
    // `clear()` cortava o som no talo. Ver `clearFaded`.
    function rampAudioParaZero() {
      if (forceMuted || !current || video.muted) return;
      if (current.kind !== 'video' && current.kind !== 'audio') return;
      rampVolume(video.volume, 0, fadeTime);
    }

    function coverIn(rampAudio) {
      if (coveredNow) return Promise.resolve();
      const seq = ++coverSeq;
      return new Promise((resolve) => {
        if (!fadeOut) { instantCover(true); resolve(); return; }
        wallpaper.style.transition = 'none';
        wallpaper.style.display = 'flex';
        wallpaper.style.opacity = '0';
        void wallpaper.offsetWidth; // força reflow para a transição valer
        wallpaper.style.transition = 'opacity ' + fadeTime + 's ease';
        wallpaper.style.opacity = '1';
        if (rampAudio) rampAudioParaZero();
        setTimeout(() => {
          if (seq !== coverSeq) { resolve(); return; }
          coveredNow = true;
          wallpaper.style.transition = '';
          wallpaper.style.opacity = '';
          resolve();
        }, fadeTime * 1000);
      });
    }

    // `dur`: só o `load` a passa (a entrada do item editado, `fadeDaMarca`); o
    // resto — a view do operador, o cartão de texto — usa o fade comum.
    function coverOut(dur) {
      if (!coveredNow) return Promise.resolve();
      const seq = ++coverSeq;
      const t = dur > 0 ? dur : fadeTime;
      return new Promise((resolve) => {
        if (!fadeIn) { instantCover(false); resolve(); return; }
        wallpaper.style.transition = 'opacity ' + t + 's ease';
        wallpaper.style.opacity = '0';
        setTimeout(() => {
          if (seq !== coverSeq) { resolve(); return; }
          coveredNow = false;
          wallpaper.style.transition = '';
          wallpaper.style.opacity = '';
          wallpaper.style.display = 'none';
          resolve();
        }, t * 1000);
      });
    }

    /**
     * ÁUDIO PURO NÃO TEM O QUE MOSTRAR (v5.112).
     *
     * Um áudio sem letra sincronizada não põe nada no `<img>` nem no `<video>`
     * (ver `applyMedia`). Sem esta pergunta a cortina ABRIA para ele: o telão
     * saía do wallpaper e ficava no PRETO do palco com o louvor tocando por trás
     * de um retângulo vazio — no meio de um culto isso se lê como projetor
     * apagado.
     *
     * A letra é a exceção que confirma: com letra, a cortina precisa sair da
     * frente, porque a `.lyrics-layer` fica por baixo dela (o wallpaper tem
     * z-index maior — ver display/index.html). Por isso a pergunta é feita ao
     * REGISTRO, que carrega a letra, e não à camada, que o stage não conhece.
     *
     * A Camada de Texto (mensagem/versículo sobre áudio de fundo) não passa por
     * aqui: quem abre a cortina para ela é o `showText` do Display.
     */
    function semVisual() {
      return !!current && current.kind === 'audio'
        && !(Array.isArray(current.lyrics) && current.lyrics.length);
    }

    // A cortina deve cobrir sempre que não há mídia, ela "terminou" (ended:
    // aguardando replay), o operador pediu view='wallpaper' — ou o que entrou
    // não tem imagem nenhuma para mostrar.
    function computeCover() {
      // O OVERLAY TEM PRECEDÊNCIA: com um cartão de texto em cena, a cortina
      // responde à view DELE — nada do que a mídia faça por baixo pode
      // descobrir ou cobrir o palco por conta própria.
      if (overlay) return overlay === 'wallpaper';
      return !current || ended || view === 'wallpaper' || semVisual();
    }

    // Declarado pelo Display quando o cartão de texto entra e sai de cena.
    function setOverlay(v) { overlay = (v === 'visual' || v === 'wallpaper') ? v : null; }

    // A VIEW DO CARTÃO É A VIEW DO STAGE — declarada, não deduzida (v1.8.83).
    //
    // O `showText` do Display move a cortina por conta própria (o fade de
    // entrada do cartão é dele, e o `overlay` acima já lhe dá a precedência em
    // `computeCover`), mas a VIEW continua sendo estado DAQUI. Deixá-la
    // congelada fazia o `view` SEGUINTE cair no `v === view` do `setViewFaded`
    // e voltar mudo: com o telão coberto ANTES do versículo, "cobrir" não
    // cobria mais nada — o cartão ficava preso na frente da congregação (e a
    // PREVIEW obedecia, porque ela move a cortina por fora, então as duas
    // metades discordavam). MEDIDO: a cortina em `display: none` depois do
    // segundo `view: 'wallpaper'`. É o mesmo defeito que o ramo de `view` do
    // `onCommand` já corrigia por delegação, uma porta ao lado.
    //
    // Ela NÃO toca na cortina de propósito: quem chama acabou de decidi-la, e
    // um `instantCover` aqui cortaria o fade dela pela metade.
    function declararView(v) { if (v === 'visual' || v === 'wallpaper') view = v; }

    // Elemento de mídia atualmente visível (alvo do fade de CONTEÚDO, ao
    // trocar de item) — só existe quando a cortina não está cobrindo; se
    // estiver cobrindo, ninguém vê nada, então não há o que esmaecer.
    // O mapeamento kind→elemento é o de `elDe` (fonte única, mais abaixo):
    // duplicá-lo aqui, como era, divergiria no primeiro kind novo.
    function visibleEl() {
      return coveredNow ? null : elDe(current);
    }

    function clearFadeStyle(el) {
      el.style.transition = '';
      el.style.opacity = '';
    }

    // Rampa de volume (fade sonoro) do <video> do próprio stage — usada tanto
    // no fade de CONTEÚDO (troca de item) quanto por coverIn() (parar/limpar).
    function rampVolume(from, to, dur) {
      clearInterval(rampTimer);
      if (forceMuted) return;
      video.volume = Math.min(1, Math.max(0, from));
      rampTimer = rampSteps(from, to, dur, (v) => { video.volume = v; });
    }

    // Esmaece a mídia de CONTEÚDO visível até o preto (troca de item, nada a
    // ver com a cortina do wallpaper); resolve imediatamente se fade-out
    // desligado ou nada visível agora.
    function runFadeOut(rampAudio) {
      return new Promise((resolve) => {
        const el = fadeOut ? visibleEl() : null;
        if (!el) { resolve(); return; }
        el.style.transition = 'opacity ' + fadeTime + 's ease';
        el.style.opacity = '0';
        if (rampAudio !== false && el === video && !video.muted) rampVolume(video.volume, 0, fadeTime);
        setTimeout(resolve, fadeTime * 1000);
      });
    }

    // A ENTRADA do conteúdo, espelhando [runFadeOut] — e ela não existia.
    //
    // A troca de item tinha metade da transição: a mídia velha esmaecia até o
    // preto e a nova ENTRAVA NO TALO, em opacidade cheia.
    //
    // Quem chama espera o [mediaReady] ANTES: sem isso o fade correria sobre a
    // camada ainda vazia e o conteúdo pipocaria no meio dela — o mesmo motivo
    // pelo qual a cortina já esperava.
    function runFadeIn(el, dur) {
      const t = dur > 0 ? dur : fadeTime;
      return new Promise((resolve) => {
        if (!fadeIn || !el) { resolve(); return; }
        // O 0 já está escrito desde antes de o elemento ser revelado (ver o
        // `applyMedia` lá embaixo): escrevê-lo só agora daria um quadro em
        // opacidade cheia antes da transição começar, que é exatamente o
        // estouro que se quer evitar.
        // O REFLOW registra esse 0 como o estilo de PARTIDA. O elemento acabou de
        // sair do `hidden` (display: none), e sem um cálculo de estilo entre o
        // revelar e o 1 não há "antes" para a transição: MEDIDO, a mídia entrava
        // no talo quando o `loadeddata` chegava antes do quadro seguinte (v1.12.25).
        void el.offsetWidth;
        el.style.transition = 'opacity ' + t + 's ease';
        el.style.opacity = '1';
        setTimeout(() => { clearFadeStyle(el); resolve(); }, t * 1000);
      });
    }

    // O elemento que ESTE registro ocupa em cena. Um só lugar decidindo isso:
    // `visibleEl`, o caminho da cortina e a entrada do conteúdo perguntam
    // todos aqui (a cópia à mão que `visibleEl` carregava já foi absorvida).
    function elDe(rec) {
      if (!rec) return null;
      if (rec.kind === 'image' || rec.kind === 'deck') return img;
      if (rec.kind === 'video' || rec.kind === 'audio') return video;
      return null;
    }

    // Resolve quando o elemento tem conteúdo pronto para pintar (imagem
    // decodificada / primeiro frame do vídeo). Sem isso o fade-in corre sobre
    // a camada preta e o conteúdo "pipoca" no meio da transição. Timeout de
    // segurança para mídia que demora/falha em carregar.
    //
    // Resolve SEM valor: quem chama espera pela janela, não por um veredito —
    // uma imagem quebrada tem de destravar a transição, não contá-la.
    function mediaReady(el) {
      return new Promise((resolve) => {
        let done = false;
        let t = null;
        const finish = () => { if (!done) { done = true; clearTimeout(t); resolve(); } };
        // Um arquivo local vira quadro em milissegundos: o prazo é um socorro
        // para a transição não pendurar, não o tempo esperado.
        t = setTimeout(finish, 2500);
        if (el === img) {
          if (img.complete && img.naturalWidth) finish();
          // `img.decode()` REJEITA numa imagem quebrada, e as DUAS pontas
          // destravam: sem a de erro, a transição esperaria o prazo inteiro por
          // uma imagem que não existe.
          else if (img.decode) img.decode().then(finish, finish);
          else img.addEventListener('load', finish, { once: true });
        } else if (video.readyState >= 2) {
          finish();
        } else {
          video.addEventListener('loadeddata', finish, { once: true });
        }
      });
    }

    // Qual elemento de mídia está ativo (independe da cortina — a mídia toca
    // por baixo normalmente; quem esconde é só o wallpaper por cima). Vídeo
    // também fica oculto quando `ended`: sem isso, o `currentTime=0` do fim
    // natural (preparando o replay) mostraria um salto pro primeiro frame
    // antes da cortina (se for o caso) cobrir — preto é sempre mais correto
    // que esse salto.
    //
    // ÁUDIO NÃO MOSTRA O <video>: ele é só o "sink" de som, não há um único
    // pixel a exibir. Mantê-lo visível fazia o navegador desenhar o
    // placeholder de mídia (retângulo claro com botão de play) por cima do
    // preto — invisível durante o hino, porque a camada de letra o cobria, e
    // aparecendo justamente no FIM, quando a letra esmaece e o descobre. É o
    // mesmo placeholder que já perseguimos na troca de mídia; aqui a fonte era
    // o próprio elemento estar em cena sem nada para mostrar.
    function applyMedia() {
      const kind = current ? current.kind : null;
      // A APRESENTAÇÃO usa o mesmo `<img>`: cada página é uma imagem, e tudo o
      // que vale para imagem (fade, cortina, `object-fit`) vale para ela.
      img.hidden = !(kind === 'image' || kind === 'deck');
      video.hidden = kind !== 'video' || ended;
      video.muted = forceMuted ? true : muted;
      if (!forceMuted) video.volume = ganhoDoVolume(volume);
      // O GIRO É REPOSTO AQUI, e não só em `setRotate`: um elemento `hidden` não
      // tem caixa medível (`clientWidth` 0), e `aplicarGiro` desiste quando não
      // consegue medir o palco. Esta é a linha em que ele deixa de estar
      // escondido — é aqui que a medida passa a existir. Sem isto, girar com o
      // telão no wallpaper e só então projetar entregava a mídia sem giro.
      if (rot) aplicarGiroTudo();
    }

    function play() {
      if (!current || (current.kind !== 'video' && current.kind !== 'audio')) return;
      if (ended) saidaItem = false;
      ended = false;
      fimEmCurso = false;
      clearInterval(rampTimer);
      clearTimeout(muteApplyTimer);
      if (!forceMuted) video.volume = ganhoDoVolume(volume); // restaura pós fade-out
      applyMedia();
      instantCover(computeCover());
      // ECONOMIA: o `pause()` é EXPLÍCITO e não um `return` seco. O `<video>`
      // pode estar tocando quando a suspensão entra (ela é ligada com o louvor
      // no ar), e um `play()` que só desiste de chamar `play()` deixaria o
      // decodificador rodando para sempre — o recurso não faria nada.
      if (suspenso) { video.pause(); return; }
      const p = video.play();
      // Usa `muted` (intenção interna) e não video.muted: o browser pode forçar
      // video.muted=true antes de rejeitar, ocultando o motivo real do bloqueio.
      // Só é bloqueio de autoplay de fato quando o erro é NotAllowedError — um
      // play() interrompido por um pause()/load() seguinte (AbortError, comum
      // em toda troca normal de mídia) não é bloqueio e não deve disparar a
      // recuperação de áudio (isso travava a fluidez, mutando/tentando religar
      // o som a cada troca de mídia sem motivo real).
      if (p && p.catch) p.catch((err) => {
        if (opts.onBlocked && !muted && err && err.name === 'NotAllowedError') opts.onBlocked();
      });
    }
    function pause() { video.pause(); }
    function seek(t) {
      if (!isFinite(t)) return;
      const e = edAtual();
      if (e) {
        // Voltar para antes da rampa de saída desfaz a rampa.
        if (saidaItem) {
          saidaItem = false;
          clearInterval(rampTimer);
          clearFadeStyle(video);
          if (!forceMuted) video.volume = ganhoDoVolume(volume);
        }
        clearTimeout(corteTimer); corteTimer = null;
        clearTimeout(saidaTimer); saidaTimer = null;
      }
      fimEmCurso = false;
      const alvoT = t + (e ? e.inicio : 0);
      if (precisaRecarregar(alvoT)) { recarregarNoPonto(alvoT); return; }
      video.currentTime = alvoT;
    }
    // A FONTE DE REDE QUE NÃO SE DEIXA BUSCAR (v1.13.11). Numa tela da rede a
    // mídia vem de `/m/<token>`, e enquanto o empurrão do Controle anda o
    // servidor a entrega em chunked, SEM faixa: o Chromium marca a fonte como
    // não buscável (`seekable` vazio) e guarda isso pela vida da URL — MEDIDO,
    // o seek é ignorado mesmo depois de o item ficar completo e o servidor
    // passar a responder 206. Era o *"o vídeo apenas reinicia"* do operador.
    // A saída é pedir a MESMA mídia por uma URL nova (a query é ignorada pelo
    // servidor e muda a chave do Chromium) e entrar no ponto pela regra do
    // `load()`: a posição só gruda no `loadedmetadata`. Blob e OPFS sempre são
    // buscáveis, e por isso ficam de fora.
    let recargaSeq = 0;
    function precisaRecarregar(alvoT) {
      if (isBlobUrl || !url || !video.src || video.readyState < 1) return false;
      const s = video.seekable;
      for (let i = 0; i < s.length; i++) if (alvoT >= s.start(i) && alvoT <= s.end(i)) return false;
      return true;
    }
    function recarregarNoPonto(alvoT) {
      const seq = loadSeq;
      const tocando = !video.paused;
      video.src = url + (url.includes('?') ? '&' : '?') + 'r=' + (++recargaSeq);
      video.addEventListener('loadedmetadata', () => {
        if (seq !== loadSeq) return;
        try { video.currentTime = alvoT; } catch (_) { /* fonte sem seek */ }
      }, { once: true });
      if (tocando) play();
    }
    function setView(v) { view = v; instantCover(computeCover()); applyMedia(); }
    // Troca de view com transição: visual→wallpaper cobre, wallpaper→visual
    // revela. Só a CORTINA transiciona — o áudio (que segue tocando com o
    // visual desligado) fica intocado, sem rampa que terminaria num salto.
    // A cortina é ORTOGONAL ao conteúdo, daí o contador PRÓPRIO (viewSeq):
    // usar o loadSeq fazia um toque em "visual on/off" durante o load() (0,7 s
    // a 3 s: fade-out + OPFS + mediaReady) descartar o carregamento — a mídia
    // anterior já estava em opacity 0 e volume 0, o src novo nunca era
    // aplicado, e o telão ficava preto e mudo. Só ações exclusivas (load/clear)
    // cancelam um load; trocar a view, não.
    //
    // `cmd.overlay` = quem chamou tem uma camada PRÓPRIA por cima do stage (o
    // cartão de texto do Display), então descobrir revela algo mesmo sem mídia.
    // Sem o aviso o stage só enxerga o que ele mesmo desenha.
    async function setViewFaded(v, overlay) {
      if (v === view) return;
      const seq = ++viewSeq;
      const lseq = loadSeq;
      const antes = computeCover();
      view = v;
      // NADA EM CENA: a cortina cobre nos DOIS valores de view (computeCover
      // devolve true por `!current`/`ended`, independentemente dela), então não
      // há transição a fazer. Fazer uma era o defeito: `coverOut` esmaecia o
      // wallpaper sobre o VAZIO — que é preto — e o `instantCover` do fim o
      // recolocava. Do lado de quem opera, descobrir o telão sem mídia nenhuma
      // "piscava preto e voltava", uma reação forte para um botão que ali não
      // muda nada do que está projetado.
      if (computeCover() === antes && !overlay) return;
      if (v === 'wallpaper') {
        await coverIn(false);
      } else {
        await coverOut();
      }
      // Um setViewFaded mais novo, ou um load/clear que assumiu a cena no meio
      // do fade, mandam mais que este: nos dois casos quem chegou depois já
      // decidiu o estado final da cortina.
      if (seq !== viewSeq || lseq !== loadSeq) return;
      instantCover(computeCover());
    }
    function isPlayingNow() {
      return !!current && (current.kind === 'video' || current.kind === 'audio') && !video.paused;
    }
    // Mutar/desmutar faz uma rampa curta de volume (MUTE_RAMP_TIME) em vez de
    // cortar o áudio na hora — evita o "pop" de um corte abrupto. Ao mutar,
    // a rampa desce até 0 e só então a mídia é de fato marcada como muda
    // (video.muted=true); ao desmutar, desmuta já (senão volume=0 não seria
    // ouvido) e a rampa sobe até o volume alvo. Usa o mesmo rampTimer
    // compartilhado das outras rampas (fade de conteúdo/cortina) — mutuamente
    // exclusivas no tempo, a mais recente sempre cancela a anterior.
    function setMute(m) {
      muted = m;
      if (forceMuted) { video.muted = true; return; } // preview: sempre muda, sem rampa
      clearTimeout(muteApplyTimer);
      const playingNow = !!current && (current.kind === 'video' || current.kind === 'audio') && !video.paused;
      if (!playingNow) { clearInterval(rampTimer); video.muted = muted; return; }
      if (muted) {
        rampVolume(video.muted ? 0 : video.volume, 0, MUTE_RAMP_TIME);
        // Confere `muted` de novo ao aplicar: um load()/setMute() mais recente
        // pode ter mudado a intenção enquanto a rampa corria.
        muteApplyTimer = setTimeout(() => { if (muted) video.muted = true; }, MUTE_RAMP_TIME * 1000);
      } else {
        // A RAMPA PARTE DE ONDE O VOLUME ESTÁ, e não do silêncio (v1.4.17).
        //
        // Ela partia de ZERO sempre — certo saindo do mudo, onde não há o que
        // preservar, e ERRADO em todo o resto, porque escrever zero num
        // elemento que está tocando é o degrau que esta rampa existe para
        // evitar. É o espelho do que o ramo de cima já fazia
        // (`video.muted ? 0 : video.volume`).
        //
        // O caso comum é a REAFIRMAÇÃO: esta é uma função de DECLARAR estado, e
        // quem a chama no Controle é o `load()`, que reaplica a cena inteira a
        // cada troca de aba, a cada redesenho da lista, a cada importação. Com
        // o som já ligado, o que saía no elemento era, MEDIDO no arnês a cada
        // navegação entre o Cronograma e a Bíblia:
        //
        //     volume 1 → 0
        //     volume 0 → 1     (o `setVolume` da linha seguinte cancela a rampa)
        //
        // Em JS o par é atômico e nada se ouve. No aparelho não é: cada escrita
        // atravessa o renderer até o `AudioRendererImpl`, e o retorno de chamada
        // do áudio roda a cada ~10 ms. Caindo entre as duas, ele rende UM buffer
        // em silêncio — o ESTALO que o operador ouviu ao navegar entre as abas
        // com um louvor no ar. A janela se abre justamente na troca de aba, que
        // é quando a thread principal está mais ocupada (a lista nova, o
        // fantasma e as duas animações do carrossel).
        //
        // O outro caso é o TOQUE DUPLO no botão de mudo: desmutar no meio da
        // rampa de mutar, com o volume a meio caminho. É o mesmo degrau por
        // outra porta, e é o que se faz quando se muta por engano.
        //
        // A pergunta é feita ao ELEMENTO, nunca à variável do módulo: `muted`
        // pode estar certa com o `<video>` errado (um elemento recém-montado
        // pelo `resetMediaDom`, uma rampa interrompida), e aí a rampa é
        // legítima e tem de correr.
        const de = video.muted ? 0 : video.volume;
        video.muted = false;
        rampVolume(de, ganhoDoVolume(volume), MUTE_RAMP_TIME);
      }
    }
    function setVolume(vol) {
      volume = vol;
      clearInterval(rampTimer); // operador manda: cancela rampa de fade em curso
      clearTimeout(muteApplyTimer); // evita mutar sozinho depois, com o volume já ajustado
      // O CANCELAMENTO NÃO PODE PERDER O MUDO QUE A RAMPA IA APLICAR: com
      // `forceMuted` ligado, o timer é o único que mutaria, e sem esta linha o
      // som ficava no volume em que a rampa parou (a preview soando com a TV
      // no ar). Ver setForceMuted.
      if (!forceMuted) video.volume = ganhoDoVolume(vol);
      else video.muted = true;
    }
    // Preenchimento da mídia: 'contain' (ajustar, mostra tudo, pode ter barras)
    // ou 'cover' (preenche o quadro, corta o excesso). Aplicado direto via style
    // (sobrepõe o object-fit do CSS) — mesmo valor pros dois elementos, já que
    // só um está visível por vez.
    //
    // O 'fill' (esticar) SAIU da UI na v5.142 — distorcer a proporção é o
    // defeito que as outras duas existem para evitar. Ele continua sendo aceito
    // aqui de propósito: o valor está PERSISTIDO no banco de quem já o escolheu
    // (`state.fit`), e recusá-lo faria a mídia trocar de preenchimento sozinha
    // na primeira abertura depois da atualização. O Controle migra o estado uma
    // vez (ver `applyFit`); o motor não precisa ter opinião sobre isso.
    function setFit(v) {
      fit = (v === 'cover' || v === 'fill') ? v : 'contain';
      img.style.objectFit = fit;
      video.style.objectFit = fit;
      // A CAMADA NÃO PRECISA DE REPOSIÇÃO como o giro: `object-fit` é estilo
      // simples e gruda no elemento esteja ele visível ou não. Quem escreve
      // aqui vence o `contain` da folha, que passa a ser só o valor de partida.
      if (camadaImg) camadaImg.style.objectFit = fit;
    }

    // ===== GIRAR A MÍDIA (v5.142) =====
    //
    // Vídeo gravado de lado chega DEITADO no telão: a mídia é do operador, não
    // há reencode possível no meio de um culto.
    //
    // A caixa TROCA DE EIXO antes de girar, e é isso que separa este código de
    // um `transform: rotate()` solto. Um `<video>` ocupa o palco inteiro (W×H) e
    // o `object-fit` encaixa a mídia NESSE retângulo; girar só o transform
    // deixaria o encaixe calculado para o retângulo errado — um vídeo retrato
    // girado apareceria minúsculo, com o dobro de barras. Trocando
    // `width`/`height` primeiro, a conta é feita no retângulo em que a mídia vai
    // de fato aparecer, e a rotação só o põe de pé.
    //
    // Por isso depende do TAMANHO do palco, que muda (rotação do aparelho,
    // resolução da TV, a preview trocando de casa) — daí o `ResizeObserver`.
    // Sem ele o giro ficaria certo até a primeira mudança de tamanho.
    let rot = 0;
    function aplicarGiro(el) {
      if (!el) return true;
      if (!rot) {
        el.style.inset = '';
        el.style.width = ''; el.style.height = '';
        el.style.left = ''; el.style.top = '';
        el.style.transform = '';
        return true;
      }
      if (rot === 180) {
        el.style.inset = ''; el.style.width = ''; el.style.height = '';
        el.style.left = ''; el.style.top = '';
        el.style.transform = 'rotate(180deg)';
        return true;
      }
      const caixa = el.parentElement || el.offsetParent;
      const w = caixa ? caixa.clientWidth : 0;
      const h = caixa ? caixa.clientHeight : 0;
      // SEM MEDIDA NÃO HÁ GIRO POSSÍVEL — e quem tenta de novo é o
      // [aplicarGiroTudo], no quadro seguinte. Ver o comentário de lá.
      if (!w || !h) return false;
      el.style.inset = 'auto';
      el.style.width = h + 'px';
      el.style.height = w + 'px';
      el.style.left = '50%';
      el.style.top = '50%';
      el.style.transform = 'translate(-50%, -50%) rotate(' + rot + 'deg)';
      return true;
    }
    // QUEM NÃO PÔDE SER MEDIDO É TENTADO DE NOVO NO QUADRO SEGUINTE (v1.8.36).
    //
    // `aplicarGiro` desiste quando o pai mede 0, e o comentário dele prometia
    // que "o observer abaixo repõe assim que houver". A promessa era FALSA para
    // a CAMADA: o `camadaImg` não mora na caixa do palco, mora dentro da camada
    // de texto (`#pvText` na preview), que é `hidden` — `display:none`, logo
    // `clientWidth` ZERO — até ser revelada. Quem revela chama `reporGiro()` no
    // mesmo passo, e nesse instante o ANCESTRAL ainda pode estar escondido: a
    // medida dá 0, a função volta sem girar, e nada repõe.
    //
    // O OBSERVADOR NÃO RESOLVE, e isto foi MEDIDO em vez de suposto: um
    // `ResizeObserver` sobre `#pvText` dispara UMA vez ao registrar (0x0) e
    // **não dispara** nem ao esconder nem ao revelar. Vigiar mais caixas seria
    // código morto com um comentário afirmando o contrário.
    //
    // O desfecho do defeito é PERMANENTE e não erra alto: a foto entra
    // sobreposta ao louvor, com o preenchimento certo e SEM O GIRO que o
    // operador escolheu — e sem TV a preview É a projeção. Foi assim que o
    // `enquadramento-da-camada` reprovou no runner passando doze vezes aqui: a
    // ordem entre revelar a camada e repor o giro depende da máquina.
    //
    // O TETO existe para uma camada que fique escondida não deixar um
    // `requestAnimationFrame` girando para sempre. Ele não custa nada a quem
    // revela depois: `reporGiro` e `setRotate` zeram a contagem, então cada
    // revelação ganha uma janela nova.
    const GIRO_TENTATIVAS = 60;   // ~1 s a 60 Hz
    let giroTentativa = 0;
    let giroAgendado = false;
    function aplicarGiroTudo() {
      const faltou = [aplicarGiro(img), aplicarGiro(video), aplicarGiro(camadaImg)]
        .indexOf(false) !== -1;
      if (!rot || !faltou) { giroTentativa = 0; return; }
      if (giroAgendado || giroTentativa >= GIRO_TENTATIVAS) return;
      if (!global.requestAnimationFrame) return;
      giroAgendado = true;
      global.requestAnimationFrame(() => {
        giroAgendado = false;
        giroTentativa++;
        aplicarGiroTudo();
      });
    }
    function setRotate(v) {
      const n = ((v | 0) % 360 + 360) % 360;
      rot = (n === 90 || n === 180 || n === 270) ? n : 0;
      giroTentativa = 0;
      aplicarGiroTudo();
    }
    if (global.ResizeObserver) {
      const caixa = (video && video.parentElement) || null;
      if (caixa) {
        try { new ResizeObserver(() => { if (rot) aplicarGiroTudo(); }).observe(caixa); }
        catch (_) { /* sem observer o giro só não reage a redimensionamento */ }
      }
    }
    // Alterna se este stage é forçado a ficar sempre mudo (a preview do
    // Controle espelhando o Display em silêncio, a tela da rede antes do gesto
    // do visitante) ou se passa a tocar áudio de verdade pelo próprio
    // aparelho. A troca não corta o áudio na hora — faz a mesma
    // rampa curta do setMute (MUTE_RAMP_TIME): ao ATIVAR, respeita o mudo do
    // operador e sobe o volume de 0 até o alvo; ao DESATIVAR, desce até 0 e só
    // então muta. Sem mídia tocando, aplica na hora (sem rampa, nada a
    // esmaecer).
    //
    // NA DESATIVAÇÃO, `forceMuted` LIGA JÁ e só o `video.muted` espera a rampa.
    // A intenção não pode viver apenas no `muteApplyTimer`: `play`, `setMute`,
    // `setVolume` e `resetMediaDom` o cancelam, e o pedido sumia — a preview do
    // Controle seguia com som pelo resto da sessão, com a TV no ar. A ORDEM é o
    // que mantém a rampa de pé: `rampVolume` ignora pedido com `forceMuted`
    // ligado, então ele vem DEPOIS dela (o `rampSteps` já em curso não
    // reconsulta a bandeira).
    function setForceMuted(v) {
      const target = !!v;
      clearInterval(rampTimer);
      clearTimeout(muteApplyTimer);
      const playingNow = !!current && (current.kind === 'video' || current.kind === 'audio') && !video.paused;
      if (!playingNow) {
        forceMuted = target;
        applyMedia();
        if (!forceMuted) video.volume = ganhoDoVolume(volume);
        return;
      }
      if (target) {
        // EMUDECER: rampa até 0, depois muta (só o `video.muted` espera).
        if (video.muted) { forceMuted = true; return; }
        rampVolume(video.volume, 0, MUTE_RAMP_TIME);
        forceMuted = true;
        muteApplyTimer = setTimeout(() => {
          video.muted = true; video.volume = ganhoDoVolume(volume);
        }, MUTE_RAMP_TIME * 1000);
      } else {
        // DAR SOM: som já liberado; respeita o mudo do operador.
        forceMuted = false;
        video.muted = muted;
        if (muted) video.volume = ganhoDoVolume(volume);
        else rampVolume(0, ganhoDoVolume(volume), MUTE_RAMP_TIME);
      }
    }

    function _revokeUrl() {
      if (url && isBlobUrl) { URL.revokeObjectURL(url); }
      url = null;
      isBlobUrl = false;
    }

    // Reset comum de DOM (sem mexer em current/ended/cortina) — usado por
    // clear() e fadeOutToBlack().
    function resetMediaDom() {
      clearInterval(rampTimer);
      clearTimeout(muteApplyTimer);
      img.hidden = true; img.removeAttribute('src');
      // Idem: esconder o <video> faz parte de limpar a fonte, não é detalhe
      // do applyMedia() que vem depois. Entre esta linha e ele há repaint
      // suficiente para o placeholder (retângulo claro + play) aparecer ao
      // parar ou limpar a mídia.
      video.hidden = true;
      clearFadeStyle(video); clearFadeStyle(img);
      video.pause(); video.removeAttribute('src'); video.load(); video.poster = POSTER_VAZIO;
      _revokeUrl();
    }

    // `startAt`/`autoplay` existem para a RECONEXÃO do telão: até a v5.47 o
    // reenvio de cena mandava só o `load`, então um hino aos 3:20 voltava do
    // zero na frente da congregação e um louvor PAUSADO para a oração voltava
    // tocando.
    // Vêm no PRÓPRIO comando de load, e não como `seek`/`pause` logo depois,
    // porque `onCommand` no Display não serializa: o load é assíncrono
    // (getMedia → opfsGetFile → mediaReady) e um comando seguinte agiria sobre
    // o <video> ANTERIOR, antes de a fonte nova entrar.
    // `page` só existe para a APRESENTAÇÃO (kind 'deck'): a página em que ela
    // entra em cena, no mesmo comando pelo mesmo motivo.
    // O invólucro conta os loads EM VOO. O contador desce em TODAS as saídas
    // (try/finally, cobrindo returns antecipados e getMedia que rejeite): um
    // load esquecido no contador silenciaria o fim natural — e com ele o avanço
    // de playlist — até a página recarregar.
    async function load(id, v, m, vol, startAt, autoplay, page) {
      loadsEmVoo++;
      try {
        return await loadInner(id, v, m, vol, startAt, autoplay, page);
      } finally {
        loadsEmVoo--;
      }
    }

    async function loadInner(id, v, m, vol, startAt, autoplay, page) {
      if (v !== undefined) view = v;
      if (m !== undefined) muted = m;
      if (typeof vol === 'number') volume = vol;

      // Guarda sequencial: se outra chamada load() começar antes desta terminar
      // o fade/getMedia(), descartamos esta para evitar race de URL/current.
      const seq = ++loadSeq;
      // Troca de CONTEÚDO (item já visível dando lugar a outro): esmaece o
      // atual até o preto: sem relação com a cortina do wallpaper, que já
      // está fora de cena nesse caso (visibleEl() só retorna algo se não
      // estiver coberto).
      const willFade = fadeOut && !!visibleEl();
      await runFadeOut(true);
      if (seq !== loadSeq) return;
      ended = false;
      fimEmCurso = false;
      if (willFade) {
        // Esconde as camadas ainda esmaecidas ANTES de restaurar a opacidade
        // (evita a mídia antiga reaparecer durante o getMedia).
        img.hidden = true; img.removeAttribute('src');
        // O <video> tem que ser escondido JUNTO com a remoção da fonte: um
        // elemento de vídeo visível e sem `src` é pintado pelo navegador como
        // um retângulo claro com botão de play. Como o `getMedia`/`opfsGetFile`
        // logo abaixo são assíncronos, essa janela dura o suficiente para o
        // placeholder piscar na tela a cada troca de mídia.
        video.hidden = true;
        // A URL DA CENA QUE SAI MORRE ANTES DA FONTE. O `_revokeUrl` de baixo
        // só roda DEPOIS do `getMedia`, e nesse vão o Blob da mídia anterior
        // continuaria vivo sobre um `<video>` que este `load()` acabou de
        // esvaziar.
        _revokeUrl();
        video.pause(); video.removeAttribute('src'); video.load(); video.poster = POSTER_VAZIO;
        clearFadeStyle(video); clearFadeStyle(img);
      }
      const rec = await AVDB.getMedia(id);
      if (seq !== loadSeq) return;
      if (!rec) { clear(); return; }
      current = rec;
      recalcFades();
      // A ENTRADA DO ITEM: dobrada pela marca, e SÓ quando ele entra do começo do
      // trecho. Retomado no meio (`startAt`, a reconexão do telão), a entrada é o
      // fade comum, como a de qualquer mídia retomada — dobrá-la ali seria uma
      // subida lenta no meio de um louvor que já estava no ar.
      const tEntrada = (rec.edicao && rec.edicao.fadeEntrada && !(startAt > 0)) ? fadeDaMarca() : fadeTime;

      _revokeUrl();

      img.hidden = true; img.removeAttribute('src');
      // Escondido junto com a fonte (mesmo motivo de cima): sem `src` o
      // <video> visível vira um placeholder claro com botão de play.
      // applyMedia(), no fim deste load, revela conforme o kind que entrar.
      video.hidden = true;
      video.pause(); video.removeAttribute('src'); video.load(); video.poster = POSTER_VAZIO;
      // Nenhum estilo de fade anterior pode sobrar na mídia que vai entrar
      // (ex: opacity 0 de um fade-in descartado com a config já alterada).
      clearFadeStyle(video); clearFadeStyle(img);

      if (rec.kind === 'youtube') {
        // YouTube is handled externally; stage shows thumbnail in img if available
        if (rec.thumb) {
          img.src = rec.thumb;
          img.hidden = false;
        }
        return;
      }

      if (rec.blob) {
        url = URL.createObjectURL(rec.blob);
        isBlobUrl = true;
      } else if (rec.kind === 'deck' && Array.isArray(rec.pages) && rec.pages.length) {
        deckIdx = Math.min(Math.max(page | 0, 0), rec.pages.length - 1);
        const pg = urlDaPagina(rec.pages[deckIdx]);
        url = pg.url;
        isBlobUrl = pg.blob;
      } else if (rec.opfsPath) {
        // Arquivo sincronizado no OPFS: resolve o File direto do origin,
        // sem permissão e sem cópia para o IDB.
        let file = null;
        try { file = await AVDB.opfsGetFile(rec.opfsPath); } catch (_) {}
        if (seq !== loadSeq) return;
        if (!file) { clear(); return; }
        url = URL.createObjectURL(file);
        isBlobUrl = true;
      } else if (rec.url) {
        url = rec.url;
        isBlobUrl = false;
      } else {
        clear(); return;
      }

      if (rec.kind === 'image' || rec.kind === 'deck') {
        img.src = url;
      } else {
        video.src = url;
        video.muted = forceMuted ? true : muted;
        if (!forceMuted) video.volume = ganhoDoVolume(volume);
        // A posição só "gruda" depois que a duração é conhecida — escrever
        // currentTime junto com o src é perdido em silêncio. `once` porque
        // isto vale para ESTA fonte; a próxima traz o seu próprio pedido.
        //
        // A CENA RESTAURADA PAUSADA SEMPRE FAZ SEEK, mesmo para o segundo zero
        // (v5.142). Não é sobre a posição: é o seek que desliga o **show poster
        // flag** do HTML e faz o elemento pintar o QUADRO em vez do pôster (ver
        // o comentário do `POSTER_VAZIO` mais abaixo). Sem ele, um vídeo que
        // volta pausado no início ficava no pôster — e, sem atributo de pôster,
        // no retângulo cinza com o play do WebView. Um vídeo que vai TOCAR não
        // precisa disto: o `play()` desliga a bandeira sozinho.
        // O ITEM EDITADO ENTRA NO `inicio` DELE: `startAt` é sempre tempo do
        // TRECHO (o que o status reporta), e o arquivo começa `inicio` antes.
        const baseEd = edAtual() ? edAtual().inicio : 0;
        const precisaSeek = (typeof startAt === 'number' && startAt > 0) || autoplay === false || baseEd > 0;
        if (precisaSeek) {
          video.addEventListener('loadedmetadata', () => {
            if (seq !== loadSeq) return;   // outro load assumiu durante a espera
            const alvoT = baseEd + ((typeof startAt === 'number' && isFinite(startAt) && startAt > 0) ? startAt : 0);
            try { video.currentTime = alvoT; } catch (_) { /* fonte sem seek */ }
          }, { once: true });
        }
        // `autoplay === false` é a cena que voltou PAUSADA. `undefined` mantém
        // o comportamento de sempre (todo load normal toca), então nenhum outro
        // chamador precisou mudar. Sem `play()` aqui, quem revela a mídia é o
        // `applyMedia()` + a cortina no fim deste mesmo load.
        if (autoplay !== false) play();
      }
      // ENTRADA COM RAMPA, espelhando a saída: sem ela a mídia entrava no talo
      // enquanto o visual ainda esmaecia. `play()` restaura o volume alvo (e
      // limpa o rampTimer), e o `applyMedia()` logo abaixo TAMBÉM o escreve — por
      // isso a rampa vem DEPOIS dos dois. Antes dele, o primeiro passo dela era
      // atropelado: MEDIDO, o volume ficava em 1 por ~50 ms no início de cada
      // entrada (v1.12.25). Ela mesma escreve o 0 inicial.
      const rampaEntrada = (rec.kind === 'video' || rec.kind === 'audio')
        && fadeIn && !forceMuted && !video.muted && volume > 0;
      // A OPACIDADE ZERO É ESCRITA ANTES DE REVELAR. `applyMedia()` tira o
      // `hidden`, e um elemento revelado em opacidade cheia pinta um quadro
      // antes de qualquer transição começar — o estouro que o fade existe para
      // evitar. Só no caminho SEM cortina: quando ela está cobrindo, quem faz a
      // transição é o `coverOut()` e um segundo fade por baixo dela seria uma
      // transição dentro da outra.
      const alvo = elDe(rec);
      const entrada = fadeIn && !coveredNow && !!alvo && !semVisual() && view === 'visual';
      if (entrada) {
        alvo.style.transition = '';
        alvo.style.opacity = '0';
      }
      applyMedia();
      if (rampaEntrada) rampVolume(0, ganhoDoVolume(volume), tEntrada);
      // Revela (esconde a cortina) se a view pedir e ainda estiver coberto —
      // primeiro conteúdo depois do wallpaper, ou depois de ended/stop/clear.
      // Se nada estava cobrindo (já em cena, só trocando de item), coverOut()
      // não faz nada — quem cuidou da troca visual foi o fade de CONTEÚDO
      // acima.
      // `!semVisual()`: um áudio sem letra mantém o wallpaper — abrir a cortina
      // para ele mostraria o preto do palco. Ver `computeCover`.
      if (view === 'visual' && coveredNow && !semVisual()) {
        if (fadeIn && alvo) {
          // ESTE RAMO NÃO É O DO "Tocar agora". Num load com autoplay o
          // `play()` acima já chamou `instantCover(computeCover())` e zerou o
          // `coveredNow`, então quem transiciona ali é o fade de CONTEÚDO. Aqui
          // se chega com `autoplay === false` (cena restaurada PAUSADA) ou com
          // imagem — casos em que a cortina de fato ainda está no ar.
          //
          // A espera pelo primeiro quadro vem ANTES de abrir a cortina: abri-la
          // sobre um elemento ainda vazio revelaria o preto do palco.
          await mediaReady(alvo);
          if (seq !== loadSeq) return;
        }
        await coverOut(tEntrada);
        if (seq !== loadSeq) return;
      } else if (entrada) {
        // A ENTRADA DO CONTEÚDO, quando não há cortina para abrir. Espera o
        // primeiro quadro e só então esmaece de volta ao normal — imagem e som
        // entram juntos (ver `runFadeIn`).
        await mediaReady(alvo);
        if (seq !== loadSeq) return;
        await runFadeIn(alvo, tEntrada);
        if (seq !== loadSeq) return;
      }
      // E o caminho inverso: uma IMAGEM em cena, seguida de um áudio sem letra.
      // Ali a cortina estava aberta (havia o que ver), então ninguém a fecharia
      // — e o telão ficaria no preto do palco em vez de voltar ao wallpaper.
      // `computeCover()` E NÃO `semVisual()`: é a mesma pergunta, com o overlay
      // dentro. Trocar o áudio de fundo com um versículo no ar caía aqui e
      // fechava a cortina sobre ele.
      if (computeCover() && !coveredNow) {
        await coverIn(false);
        if (seq !== loadSeq) return;
      }
    }

    // UMA PÁGINA DA APRESENTAÇÃO, resolvida em URL.
    //
    // As páginas são Blobs no aparelho (`AVDB.addDeck` as guarda assim) e
    // STRINGS numa tela da rede, que recebe o registro saneado com uma `/m/`
    // por página — a mesma distinção que o `rec.blob` × `rec.url` já faz para a
    // mídia principal, aplicada ao único kind cujo conteúdo é uma LISTA. Quem
    // devolve também diz se cabe revogar depois: `URL.createObjectURL` exige
    // `revokeObjectURL`, uma `/m/` não.
    function urlDaPagina(pg) {
      if (typeof pg === 'string') return { url: pg, blob: false };
      return { url: URL.createObjectURL(pg), blob: true };
    }

    // TROCA DE PÁGINA da apresentação em cena. Um `load` novo faria o ciclo
    // inteiro — fade de saída, leitura do IndexedDB, fade de entrada — para
    // trocar uma imagem que já está na mão: passar slide ficaria lento e
    // piscaria o preto entre um e outro. Aqui só a fonte do `<img>` muda.
    function page(n) {
      if (!current || current.kind !== 'deck') return;
      const pages = Array.isArray(current.pages) ? current.pages : [];
      if (!pages.length) return;
      const alvo = Math.min(Math.max(n | 0, 0), pages.length - 1);
      if (alvo === deckIdx) return;
      deckIdx = alvo;
      _revokeUrl();
      const r = urlDaPagina(pages[alvo]);
      url = r.url;
      isBlobUrl = r.blob;
      img.src = url;
    }

    function clear() {
      current = null;
      recalcFades();
      deckIdx = 0;
      ended = false;
      fimEmCurso = false;
      resetMediaDom();
      instantCover(true); // current=null: cobre sempre, independente da view
      applyMedia();
    }

    // clear com fade-out (cobre com a cortina); descartado se um load mais
    // novo chegar durante o fade. Usado pelo comando 'clear' do operador —
    // aqui o wallpaper É o destino certo (ponto final explícito).
    async function clearFaded() {
      const seq = ++loadSeq;
      // COM A CORTINA JÁ FECHADA o `coverIn` devolve na hora — e é esse o caso
      // do áudio sem letra, o louvor de fundo: a cortina está fechada o tempo
      // todo, a rampa que mora lá dentro nunca rodava, e o `clear()` logo
      // abaixo cortava o som no meio. Aqui a rampa acontece à parte e o
      // `clear()` espera por ela, que é o mesmo tempo (e o mesmo desfecho) de
      // qualquer outra mídia saindo de cena.
      if (coveredNow && fadeOut) {
        rampAudioParaZero();
        await new Promise((r) => setTimeout(r, fadeTime * 1000));
        if (seq !== loadSeq) return;
      }
      await coverIn(true);
      if (seq !== loadSeq) return;
      clear();
    }

    // Esmaece o conteúdo até o PRETO e reseta o stage (current=null), sem
    // tocar na cortina do wallpaper — usado só na troca de TIPO de conteúdo
    // (mídia local ↔ YouTube, que vive fora do stage), nunca pelo comando
    // 'stop'/'clear' do operador (que quer mesmo o wallpaper, ver
    // clearFaded() acima). Se o conteúdo já esmaeceu sozinho (fim natural,
    // `ended`), pula o fade redundante.
    async function fadeOutToBlack() {
      const seq = ++loadSeq;
      if (!ended) {
        await runFadeOut(true);
        if (seq !== loadSeq) return;
      }
      current = null;
      recalcFades();
      ended = false;
      fimEmCurso = false;
      resetMediaDom();
      applyMedia();
    }

    // Retorna a promise das sub-chamadas assíncronas — a maioria dos
    // chamadores dispara e esquece, mas display.js precisa aguardar o clear()
    // (YouTube) antes de decidir o que mostrar enquanto o vídeo carrega.
    function handle(cmd) {
      switch (cmd.type) {
        case 'load': return load(cmd.mediaId, cmd.view, cmd.muted, cmd.volume, cmd.time, cmd.playing, cmd.page);
        case 'page': page(cmd.page); break;
        case 'view': return setViewFaded(cmd.view, cmd.overlay);
        case 'mute': setMute(cmd.muted); break;
        case 'volume': if (typeof cmd.volume === 'number') setVolume(cmd.volume); break;
        case 'play': play(); break;
        case 'pause': pause(); break;
        case 'seek': seek(cmd.time); break;
        case 'clear': return clearFaded();
        // PARAR SÓ A MÍDIA, sem tocar na cortina (v5.178). É o `fadeOutToBlack`
        // exposto ao Display: com a Camada de Texto em cena, o `clear` acima
        // fecharia o wallpaper POR CIMA do versículo (ou do cronômetro) que
        // continua no ar — o cartão de texto vive por BAIXO da cortina do
        // stage, que é a mesma razão do `instantCover(false)` do ramo de `view`
        // em `display.js`. Quem escolhe entre os dois é o Display, que é quem
        // sabe se há texto ativo.
        case 'clear-media': return fadeOutToBlack();
        case 'fit': setFit(cmd.fit); break;
        case 'rotate': setRotate(cmd.rotate); break;
      }
    }

    // Fim natural → esmaece até o PRETO (nunca a cortina do wallpaper aqui:
    // ainda não se sabe se um próximo item está a caminho). Só cobre com o
    // wallpaper de fato depois de confirmar que ninguém assumiu a cena num
    // instante — evita a marca aparecer brevemente durante o avanço
    // automático de playlist. O 'load' do avanço automático (disparado por
    // onEnded, logo abaixo) chega quase junto e assume via loadSeq antes
    // desse prazo — a cortina não pisca entre os itens da playlist.
    //
    // ELE É CHAMÁVEL DE FORA (`marcarFim`), e essa é a metade que faltava
    // (v1.7.7). Relato do operador: *"ao encerrar o tempo de uma música, a
    // imagem no telão se encerra normalmente, e volta para o wallpaper, mas na
    // preview, ele está parando em uma tela preta e não volta para o
    // wallpaper"* — COM espelhamento para a TV.
    //
    // A PREVIEW NUNCA CHEGAVA A OUVIR O PRÓPRIO `ended`. Com telão no ar ela é
    // ILUSTRAÇÃO e segue o `display-status`: o telão termina, dispara `pause`
    // ANTES de `ended` (é a ordem do HTML), e o status que sai daí faz o
    // `resyncPreviewToDisplay` do Controle chamar `preview.pause()` — no
    // instante em que o `<video>` da preview estava a milissegundos do fim dele.
    // Pausado, ele não emite `ended`; sem `ended`, `computeCover()` responde
    // `false` e a cortina nunca fecha. O que fica na tela é o quadro parado em
    // `currentTime === duration`, isto é, PRETO — não há quadro decodificável
    // ali. Sem TV o caso não existe: a preview É a projeção, ninguém a pausa, e
    // o `ended` dela chega sozinho.
    //
    // UMA IMPLEMENTAÇÃO, DOIS CHAMADORES — o evento do próprio `<video>` e o
    // dono do palco, que sabe pelo barramento que a PROJEÇÃO acabou. Duas
    // escritas da mesma sequência (fade, `ended`, `applyMedia`, cortina)
    // divergiriam no primeiro ajuste, e a metade que divergisse seria
    // justamente a que ninguém vê acontecer.
    async function marcarFimNatural() {
      // JÁ MARCADO: o evento do `<video>` e o aviso de fora podem chegar os
      // dois (a preview termina sozinha logo depois de o telão avisar). O
      // segundo não pode bumpar o `loadSeq` de novo — isso cancelaria a
      // cortina que o primeiro agendou, e o desfecho seria o defeito de volta
      // por um caminho novo. `load` zera esta bandeira, então uma faixa
      // recarregada volta a poder terminar.
      if (ended) return;
      // UM LOAD EM VOO GANHA DO FIM NATURAL. O `++loadSeq` abaixo é uma AÇÃO
      // EXCLUSIVA, e o contrato do loadSeq (ver setViewFaded) é que só ações do
      // OPERADOR (load/clear) cancelam um load em curso. O `ended` não é uma:
      // é o vídeo velho acabando sozinho, e ele vencia o caso real — o operador
      // toca o próximo hino nos últimos ~600 ms, o vídeo termina durante o fade
      // de saída, o bump descartava o load novo em silêncio e, sem repeat, o
      // item pedido nunca entrava. Retornar cedo deixa o load em voo fazer a
      // transição: ele já troca a fonte, reseta `ended` e decide a cortina.
      //
      // O avanço automático de playlist NÃO passa por aqui: no `ended` dele não
      // há load em voo (`loadsEmVoo == 0`) — o load do avanço nasce DEPOIS,
      // quando o `media-ended` chega ao Controle.
      if (loadsEmVoo > 0) return;
      // UM FIM SÓ: o `ended` repetido enquanto este espera o fade não recomeça nada (ver `fimEmCurso`).
      if (fimEmCurso) return;
      fimEmCurso = true;
      const seq = ++loadSeq;
      // O item editado com rampa de saída já esmaeceu antes do corte (ver
      // `vigiarCorte`); os outros esmaecem aqui, e o editado leva o som junto
      // porque o `<video>` ainda está tocando no `fim` do recorte.
      if (!saidaItem) await runFadeOut(!!edAtual());
      if (seq !== loadSeq) { fimEmCurso = false; return; }
      ended = true;
      fimEmCurso = false;
      // PAUSA EXPLÍCITA, e ela só importa para o chamador DE FORA (v1.7.7): no
      // caminho do evento o `<video>` já parou sozinho — `ended` implica
      // `paused` —, mas quem avisa que a PROJEÇÃO acabou pega este elemento
      // ainda TOCANDO, a milissegundos do fim dele. Sem ela o `currentTime = 0`
      // logo abaixo não encerra nada: rebobina, e a faixa recomeça do zero por
      // baixo de uma cortina que está descendo. MEDIDO: `currentTime` em 0,18 s
      // e subindo, com `ended` já verdadeiro.
      try { video.pause(); } catch (_) {}
      video.currentTime = edAtual() ? edAtual().inicio : 0;
      clearFadeStyle(video);
      applyMedia();
      setTimeout(() => {
        // `computeCover()` E NÃO `true`: sem mídia a cortina de fato cobre, mas
        // com um cartão de texto em cena (um cronômetro projetado sobre um
        // louvor de fundo — o caso que a independência áudio × texto existe
        // para permitir) o fim natural da música fechava a cortina POR CIMA do
        // cartão, e nada a devolvia.
        if (seq === loadSeq && ended) instantCover(computeCover());
      }, 400);
    }
    video.addEventListener('ended', marcarFimNatural);

    // O CORTE DO ITEM EDITADO (fim do recorte e rampa de saída). O `<video>`
    // não sabe do `fim`: ele só emite `ended` no fim do ARQUIVO. Aqui, quando o
    // recorte acaba antes, o `ended` é SINTÉTICO — dispara os mesmos ouvintes do
    // real (o fim natural do stage e o `onEnded` que avança a fila), pela mesma
    // sequência. `timeupdate` chega a ~4 Hz; nos últimos 0,5 s um temporizador
    // fecha a conta no ponto certo, e ele se confere ao disparar (um seek para
    // trás entre o armar e o disparar só rearma).
    function vigiarCorte() {
      const e = edAtual();
      if (!e || ended || fimEmCurso || loadsEmVoo > 0 || video.paused) return;
      const fimArq = isFinite(video.duration) ? video.duration : null;
      const fim = e.fim != null ? e.fim : fimArq;
      if (fim == null) return;
      const resta = fim - video.currentTime;
      // A SAÍDA MARCADA dura `fadeDaMarca()` e TERMINA no `fim`: começa em
      // `fim − tSaida`. O `timeupdate` (~4 Hz) chegaria até 0,25 s atrasado, e
      // por isso um temporizador marca o começo; a rampa usa o `resta` real, então
      // um atraso (ou uma retomada já dentro da janela) a ENCURTA, nunca a empurra
      // para depois do corte.
      const tSaida = e.fadeSaida ? fadeDaMarca() : 0;
      if (e.fadeSaida && !saidaItem && resta > tSaida && resta <= tSaida + 0.5 && !saidaTimer) {
        saidaTimer = setTimeout(() => { saidaTimer = null; vigiarCorte(); },
          Math.max(0, (resta - tSaida) * 1000));
      }
      if (e.fadeSaida && !saidaItem && resta > 0 && resta <= tSaida + 0.03) {
        saidaItem = true;
        clearTimeout(saidaTimer); saidaTimer = null;
        if (!forceMuted && !video.muted) rampVolume(video.volume, 0, resta);
        if (visibleEl() === video) {
          video.style.transition = 'opacity ' + resta + 's ease';
          video.style.opacity = '0';
        }
      }
      if (e.fim == null) return;   // o fim é o do arquivo: o `ended` é o real
      if (resta <= 0.05) { encerrarNoCorte(); return; }
      if (resta <= 0.5 && !corteTimer) {
        corteTimer = setTimeout(() => {
          corteTimer = null;
          const ed2 = edAtual();
          if (!ed2 || ed2.fim == null || video.paused) return;
          if (video.currentTime >= ed2.fim - 0.05) encerrarNoCorte(); else vigiarCorte();
        }, Math.max(0, resta * 1000 - 20));
      }
    }
    function encerrarNoCorte() {
      clearTimeout(corteTimer); corteTimer = null;
      if (ended || fimEmCurso) return;
      video.dispatchEvent(new Event('ended'));
    }
    video.addEventListener('timeupdate', vigiarCorte);

    // O PÔSTER VAZIO FICA. PARA SEMPRE. (v5.142)
    //
    // Ele saía no `loadeddata` ("há quadro, então mantê-lo esconderia o quadro
    // congelado da cena restaurada pausada"). A premissa está errada, e era ela
    // que produzia o retângulo cinza com o play.
    //
    // Quem decide o que um `<video>` pinta não é o `poster`, é o SHOW POSTER
    // FLAG: ligado, o elemento mostra o pôster, e ele só desliga quando a
    // reprodução COMEÇA ou quando há um SEEK. Num vídeo restaurado PAUSADO
    // nenhuma das duas acontecia — a bandeira ficava ligada, o atributo tinha
    // sido removido, e sem atributo o WebView desenha o `getDefaultVideoPoster`.
    // Tirar o pôster revelava o placeholder, não o quadro.
    //
    // Com a bandeira desligada o `poster` é IGNORADO por contrato: mantê-lo não
    // custa nada e cobre a janela em que importa. Para o quadro congelado
    // aparecer, falta o seek — que a cena pausada faz no `loadInner`, sempre. (Cada
    // `load` repõe o atributo antes de a fonte nova entrar.)

    // A MESMA guarda do handler interno (acima): com um load em voo, o fim
    // natural é do item que está SAINDO — anunciá-lo (`media-ended`) faria o
    // avanço automático do Controle disparar por cima do load que o operador
    // acabou de pedir, o mesmo defeito visto do outro lado do barramento. No
    // avanço normal `loadsEmVoo == 0` e o aviso sai como sempre.
    if (opts.onEnded) video.addEventListener('ended', (e) => {
      if (loadsEmVoo > 0) return;
      opts.onEnded(e);
    });
    if (opts.onTime) {
      ['timeupdate', 'loadedmetadata', 'play', 'pause', 'ended', 'volumechange'].forEach((ev) =>
        video.addEventListener(ev, opts.onTime));
    }
    if (opts.onError) video.addEventListener('error', opts.onError);

    setFit(fit); // aplica o valor inicial (default 'contain') via style, já na criação

    return {
      handle, load, clear, play, pause, seek, page, setView, setMute, setVolume, setFade, setFit,
      setRotate, getRotate: () => rot,
      // REPOR O GIRO NA CAMADA, e quem chama é o dono do palco no instante em
      // que ele REVELA o `camadaImg`.
      //
      // Não é cerimônia: `aplicarGiro` desiste quando não consegue medir a
      // caixa (`clientWidth` 0), e um elemento escondido não tem caixa — é a
      // mesma razão pela qual `applyMedia` repõe o giro ao tirar o `hidden` do
      // `img`/`video`. A camada não passa por `applyMedia` (quem a mostra é o
      // `showText`/`pintarPvTextImg`), então a reposição dela é PEDIDA.
      //
      // Sem observer na camada (quem tenta de novo é o `aplicarGiroTudo`, por
      // quadro): um `ResizeObserver` nela resolveria sozinho, e foi descartado
      // porque `aplicarGiro` MEXE na caixa
      // que ele observaria — um laço que converge, mas cujo aviso do Chromium
      // ("ResizeObserver loop") o `smoke.mjs` lê como erro de console.
      reporGiro: () => { if (rot) { giroTentativa = 0; aplicarGiroTudo(); } },
      setForceMuted,
      /**
       * Liga e desliga a SUSPENSÃO (ver a variável). Ligando, o `<video>` para
       * no ato; desligando, quem o recoloca no lugar é o chamador — no Controle
       * é o `ressincronizarPreview`, que já existe para a retomada do segundo
       * plano e é exatamente a mesma situação: a prévia ficou parada enquanto a
       * projeção andou.
       */
      setSuspenso: (v) => {
        const alvo = !!v;
        if (alvo === suspenso) return;
        suspenso = alvo;
        if (suspenso) video.pause();
      },
      coverIn, coverOut, instantCover, fadeOutToBlack, setOverlay, declararView,
      // O FIM DA PROJEÇÃO É UM FIM, E NÃO UMA PAUSA (v1.7.7). Quem sabe que a
      // mídia acabou nem sempre é este `<video>`: com telão no ar a preview é
      // ilustração e é PAUSADA pelo `resyncPreviewToDisplay` antes de chegar ao
      // fim dela, e um `<video>` pausado nunca emite `ended`. Ver
      // `marcarFimNatural` — é a MESMA sequência do evento, não uma segunda.
      marcarFim: marcarFimNatural,
      getCurrent: () => current,
      getView: () => view,
      isPlaying: isPlayingNow,
      // Chegou ao fim natural e está aguardando replay. As camadas paralelas
      // (letra, texto) precisam disso: no fim o stage zera o currentTime para
      // preparar o replay, e quem segue o tempo re-renderizaria o slide 0 —
      // fazendo a capa do hino piscar antes do wallpaper cobrir.
      hasEnded: () => ended,
      // "A cortina deveria estar cobrindo agora?" — a MESMA regra que o stage
      // usa internamente, exposta porque o Display também decide sobre a
      // cortina (ao tirar a Camada de Texto de cena, por exemplo) e não pode
      // reabri-la sobre um áudio que não tem o que mostrar. Duas cópias da
      // regra divergiriam no primeiro caso novo. Ver `computeCover`.
      shouldCover: computeCover,
      isTimed: () => !!current && (current.kind === 'video' || current.kind === 'audio'),
      // TEMPO DO TRECHO, não do arquivo: o item editado começa em `inicio` e
      // acaba em `fim`. Tudo que consome o tempo (status, barra, letra
      // deslocada, notificação) enxerga o item como se ele fosse o arquivo.
      getTime: () => {
        const e = edAtual();
        return e ? Math.max(0, video.currentTime - e.inicio) : video.currentTime;
      },
      getDuration: () => {
        const e = edAtual();
        const d = video.duration;
        if (!e || !isFinite(d)) return d;
        const f = (e.fim != null && e.fim < d) ? e.fim : d;
        return Math.max(0, f - e.inicio);
      },
      getMuted: () => (forceMuted ? muted : video.muted),
      getVolume: () => volume,
      // `getPage`/`getFit`/`isForceMuted` saíram da superfície: nunca tiveram
      // chamador fora daqui (grep na base inteira + tools/), e superfície
      // pública sem uso é contrato que envelhece sem ninguém vigiar.
    };
  }

  global.createStage = createStage;
  // Transições: config fixa do sistema + os fades de camada paralela, idênticos
  // nos dois apps (ver bloco no topo).
  createStage.FADE = FADE;
  createStage.ganhoDoVolume = ganhoDoVolume;
  createStage.LAYER_FADE_MS = LAYER_FADE_MS;
  /**
   * A ASSINATURA DO QUE O CARTÃO MOSTRA (v1.9.5) — o que muda quando o CONTEÚDO
   * muda, e NADA mais.
   *
   * Um comando `text` é reenviado por vários motivos que não trocam uma palavra
   * do que está na tela: mudar o ESTILO de uma mensagem, iniciar ou pausar a
   * contagem, cobrir e descobrir o telão. O cartão já em cena responde a todos
   * eles com o fade de entrada, e o que se vê é o MESMO texto piscando — na
   * preview, no telão e nas telas da rede, na frente da congregação.
   *
   * Ela mora AQUI porque os dois lados a leem: a preview existe para ESPELHAR o
   * telão, e uma régua escrita duas vezes daria um cartão que pisca de um lado
   * e não do outro. Cada modo declara o que o identifica:
   *
   *  - `message`/`verse`: o TEXTO (`main` + `sub`) — o estilo fica de fora de
   *    propósito, e é ele que este lote conserta;
   *  - `chrono`: o MODO (cronômetro × timer × relógio). Iniciar, pausar e zerar
   *    não trocam o cartão, trocam o número que ele já mostra sozinho;
   *  - `draw`: o VALOR sorteado — um sorteio novo é cartão novo;
   *  - `image`: nada, porque ali `textMain` está VAZIO e o fade dele não pinta
   *    pixel nenhum (quem troca é a imagem, por outro caminho).
   */
  function assinaturaDoCartao(cmd, modo) {
    const c = cmd || {};
    return [modo, c.main || '', c.sub || '',
      modo === 'chrono' ? ((c.chrono && c.chrono.mode) || '') : '',
      modo === 'draw' ? ((c.draw && c.draw.value) || '') : '',
    ].join('\u0000');
  }

  createStage.assinaturaDoCartao = assinaturaDoCartao;
  createStage.fadeContentIn = fadeContentIn;
  createStage.trocarTextoSuave = trocarTextoSuave;
  createStage.pararTrocaSuave = pararTrocaSuave;
  createStage.fadeLayerIn = fadeLayerIn;
  createStage.fadeLayerOut = fadeLayerOut;
  createStage.findSlideIndex = findSlideIndex;

  // ===== Cronômetro / Relógio / Timer (aba Ferramentas) =====
  // O descritor é um OBJETO PEQUENO E ESTÁVEL, não um fluxo de ticks: quem
  // conta é cada lado, localmente, a partir de uma ORIGEM comum (`startAt`, em
  // epoch ms). Texto pronto a cada segundo seriam ~3.600 comandos/hora no
  // barramento para mexer dois dígitos, e o telão pararia se um se perdesse.
  //
  // Consequência: na RECONEXÃO, `resendSceneToDisplay` reenviando o mesmo
  // objeto devolve o cronômetro no segundo certo, sem estado a ressincronizar.
  // Mesmo princípio do `load` + posição.
  //
  // Os dois WebViews são o MESMO processo no MESMO aparelho, então `Date.now()`
  // é a mesma base dos dois lados (no navegador, duas abas da máquina).
  //
  // Descritor:
  //   { mode:'clock'|'stopwatch'|'timer',
  //     running:bool, startAt:<epoch ms>, baseMs:<acumulado nas pausas>,
  //     durationMs:<alvo do timer>, secs:bool, h12:bool }
  const CHRONO_TICK_MS = 200;   // 5 Hz: o segundo vira sem atraso perceptível

  function pad2(n) { return String(n).padStart(2, '0'); }

  // Duração em ms → texto. Acima de 1 h entra o campo de horas; abaixo fica em
  // MM:SS, que é o formato que o operador lê de relance.
  function formatSpan(ms) {
    const total = Math.floor(Math.max(0, ms) / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return h > 0 ? h + ':' + pad2(m) + ':' + pad2(s) : pad2(m) + ':' + pad2(s);
  }

  // Tempo decorrido do cronômetro/timer. Pausado, o valor é só o acumulado —
  // por isso `baseMs` existe: sem ele, pausar e retomar perderia o trecho
  // anterior (ou exigiria reescrever `startAt`, que é justamente a âncora que
  // torna a reconexão trivial).
  function chronoElapsed(c, now) {
    const base = c.baseMs || 0;
    return c.running ? base + Math.max(0, now - (c.startAt || now)) : base;
  }

  // Leitura pronta para a tela. `over` marca o timer que passou do alvo: ele
  // NÃO congela em zero — continua contando, com sinal negativo. Num culto,
  // "estourou por 4 minutos" é a informação que se precisa; um 00:00 parado
  // não distingue "acabou agora" de "acabou há muito".
  function chronoReading(c, now) {
    if (!c) return { text: '', over: false };
    const t = new Date(now == null ? Date.now() : now);
    if (c.mode === 'clock') {
      let h = t.getHours();
      let suffix = '';
      if (c.h12) {
        suffix = h >= 12 ? ' PM' : ' AM';
        h = h % 12 || 12;
      }
      const hh = c.h12 ? String(h) : pad2(h);
      return { text: hh + ':' + pad2(t.getMinutes())
        + (c.secs === false ? '' : ':' + pad2(t.getSeconds())) + suffix, over: false };
    }
    const elapsed = chronoElapsed(c, now == null ? Date.now() : now);
    if (c.mode === 'timer') {
      const rem = (c.durationMs || 0) - elapsed;
      return { text: (rem < 0 ? '−' : '') + formatSpan(Math.abs(rem)), over: rem < 0 };
    }
    return { text: formatSpan(elapsed), over: false };
  }

  // ===== Sorteio (aba Ferramentas) =====
  // Mesmo desenho do cronômetro: o Controle SORTEIA e manda um descritor; os
  // dois lados apenas derivam o que mostrar. Quem sorteia tem que ser um só —
  // se cada tela rodasse o próprio `Math.random`, o telão e a preview
  // anunciariam ganhadores diferentes, que é o pior defeito possível aqui.
  //
  // O rolar dos números até assentar é local: `rollUntil` (epoch ms) diz até
  // quando rolar, e o quadro exibido é função do tempo restante. Duas
  // consequências: nenhum comando trafega durante a animação, e o telão que
  // reconectar no meio do rolo entra no MESMO quadro em que os outros estão.
  //
  // Descritor:
  //   { kind:'number'|'text', value, seed, rollUntil, min, max, pool:[...] }
  const DRAW_FRAME_MS = 70;    // ~14 quadros/s: rápido o bastante para borrar

  // PRNG determinístico (mulberry32). O ruído do rolo precisa ser IGUAL nos dois
  // lados — a preview existe para mostrar o que o telão está mostrando, e dois
  // ruídos diferentes a tornariam uma tela paralela em vez de um espelho.
  function rnd32(seed) {
    let t = (seed + 0x6D2B79F5) | 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function drawReading(d, now) {
    if (!d || d.value == null || d.value === '') return { text: '—', rolling: false };
    const t = now == null ? Date.now() : now;
    if (!d.rollUntil || t >= d.rollUntil) return { text: String(d.value), rolling: false };
    // O quadro sai do tempo QUE FALTA, não do decorrido: assim ele é uma função
    // pura de (descritor, relógio) e qualquer tela que entre agora — inclusive
    // um telão que acabou de reconectar — cai no mesmo quadro das demais.
    const frame = Math.floor((d.rollUntil - t) / DRAW_FRAME_MS);
    const r = rnd32((d.seed || 0) + frame * 7919);
    if (d.kind === 'text') {
      const pool = Array.isArray(d.pool) && d.pool.length ? d.pool : [String(d.value)];
      return { text: String(pool[Math.floor(r * pool.length)]), rolling: true };
    }
    const min = typeof d.min === 'number' ? d.min : 0;
    const max = typeof d.max === 'number' ? d.max : 99;
    return { text: String(min + Math.floor(r * (max - min + 1))), rolling: true };
  }

  // ===== Itinerário (aba Ferramentas → Tempo, v1.13.0) =====
  // A programação do evento — horário + título —, com o item de AGORA em
  // destaque e os seguintes abaixo. Mesmo desenho do relógio: o Controle manda
  // a LISTA e o AJUSTE, e cada tela deriva sozinha qual item está no ar a partir
  // do próprio relógio. Nenhum comando trafega quando o relógio cruza um
  // horário — e a reconexão volta no item certo pelo mesmo descritor.
  //
  // Descritor:
  //   { itens:[{k, min, titulo}], desloc:<min, + = atrasa>, horas:bool,
  //     fuso:<getTimezoneOffset() de quem mandou> }
  //
  // `min` é o minuto do dia (0..1439) PREVISTO; o efetivo é `min + desloc`, e é
  // ele que se compara e se mostra. O `fuso` é o do CELULAR: a hora do dia sai
  // do fuso de quem montou a programação, e não do da tela que a desenha (uma
  // Smart TV com o fuso errado mostraria o item errado). A VIRADA DA MEIA-NOITE
  // fica fora: a programação é de UM dia, e um item deslocado para antes de
  // 00:00 ou depois de 23:59 é mostrado com a hora dada a volta, mas comparado
  // como se fosse do mesmo dia.
  const ITIN_TICK_MS = 1000;   // o minuto vira sem atraso perceptível
  const ITIN_JANELA = 4;       // linhas à vista no telão (pedido de 20/11: eram 6)
  const ITIN_ANIM_MS = 700;
  const ITIN_CURVA = 'cubic-bezier(.2, .7, .2, 1)';
  const DIA_MS = 86400000;

  function itinHora(min) {
    const m = ((Math.round(min) % 1440) + 1440) % 1440;
    return pad2(Math.floor(m / 60)) + ':' + pad2(m % 60);
  }

  // A LEITURA PURA: (descritor, relógio) → a lista ordenada pelo horário
  // efetivo e o índice do item no ar. `ativo` é -1 ANTES do primeiro horário
  // (nada no ar ainda); DEPOIS do último ele fica no último — o encerramento é
  // um momento como os outros, e não tem hora de acabar.
  function itinerarioLeitura(d, agora) {
    const o = (d && typeof d === 'object') ? d : {};
    const desloc = Number.isFinite(o.desloc) ? Math.round(o.desloc) : 0;
    const itens = [];
    (Array.isArray(o.itens) ? o.itens : []).forEach((x, i) => {
      if (!x || !Number.isFinite(x.min)) return;
      const min = Math.round(x.min);
      if (min < 0 || min >= 1440) return;
      itens.push({
        k: x.k != null ? String(x.k) : 'i' + i, min, ef: min + desloc,
        hora: itinHora(min + desloc), titulo: String(x.titulo || ''), o: i,
      });
    });
    // FORA DE ORDEM SE ORDENA PELO HORÁRIO; empate fica na ordem de chegada.
    itens.sort((a, b) => a.ef - b.ef || a.o - b.o);
    const t = agora == null ? Date.now() : agora;
    const fuso = Number.isFinite(o.fuso) ? o.fuso : new Date(t).getTimezoneOffset();
    const msDia = (((t - fuso * 60000) % DIA_MS) + DIA_MS) % DIA_MS;
    let ativo = -1;
    for (let i = 0; i < itens.length; i++) if (itens[i].ef * 60000 <= msDia) ativo = i;
    return { itens, ativo, horas: o.horas !== false, desloc, msDia };
  }

  // A TELA DE ESPERA (Pacote 5.1): com `espera` no descritor, ANTES do horário
  // EFETIVO do primeiro momento (o `ef` da leitura: desloc e fuso entram, o ±5
  // move a contagem) a tela conta até ele; no horário e depois, `fim` — nada se
  // desenha, nunca contagem negativa. Decide o relógio DESTA tela, sem comando.
  // O aviso roda pelo relógio (`ESPERA_AVISO_MS` cada): todas as telas em fase.
  // Sem `espera`: null, e o desenho é a lista de sempre.
  const ESPERA_AVISO_MS = 10000;
  // O FUNDO (pedido de 20/11): `espera.fundos` (caminhos OPFS das ilustrações das
  // músicas; `fundosUrl`, a /m/ paralela, só para a tela da rede) troca a cada
  // ESPERA_FUNDO_MS pelo relógio — todas as telas em fase, como o aviso.
  const ESPERA_FUNDO_MS = 20000;
  function itinerarioEspera(d, agora) {
    const o = (d && typeof d === 'object') ? d : {};
    if (!o.espera || typeof o.espera !== 'object') return null;
    const t = agora == null ? Date.now() : agora;
    const l = itinerarioLeitura(o, t);
    const pri = l.itens[0];
    const resta = pri ? pri.ef * 60000 - l.msDia : 0;
    if (!(resta > 0)) return { fim: true };
    const seg = Math.ceil(resta / 1000), h = Math.floor(seg / 3600), m = Math.floor((seg % 3600) / 60);
    const avisos = (Array.isArray(o.espera.avisos) ? o.espera.avisos : [])
      .map((x) => (x == null ? '' : String(x)).trim()).filter(Boolean);
    const fundos = Array.isArray(o.espera.fundos) ? o.espera.fundos : [];
    const urls = Array.isArray(o.espera.fundosUrl) ? o.espera.fundosUrl : [];
    const nf = fundos.length, fi = nf ? Math.floor(t / ESPERA_FUNDO_MS) % nf : -1;
    const fx = (i) => (nf ? [String(fundos[i] || ''), String(urls[i] || '')] : ['', '']);
    const [fundo, fundoUrl] = fx(fi), [proximo, proximoUrl] = nf > 1 ? fx((fi + 1) % nf) : ['', ''];
    return {
      fundo, fundoUrl, proximo, proximoUrl,
      fim: false, restaMs: resta, alvo: pri.hora,
      conta: (h > 0 ? h + ':' + pad2(m) : String(m)) + ':' + pad2(seg % 60),
      aviso: avisos.length ? avisos[Math.floor(t / ESPERA_AVISO_MS) % avisos.length] : '',
    };
  }

  // O cartão da espera é IRMÃO da `<ol>` (criado na 1ª vez, os dois documentos
  // sem HTML novo); a `<ol>` sai com `.em-espera`. A assinatura é a mesma
  // `__itinAssin` (prefixo `E|`), então `limparItin` zera as duas.
  function esperaEl(ol) {
    if (ol.__espera && ol.__espera.isConnected) return ol.__espera;
    const el = document.createElement('div');
    el.className = 'itin-espera';
    ['itin-espera-rotulo', 'itin-espera-conta', 'itin-espera-alvo', 'itin-espera-aviso'].forEach((c) => {
      const s = document.createElement('div'); s.className = c; el.appendChild(s);
    });
    el.firstChild.textContent = 'O culto começa em';
    ol.after(el);
    ol.__espera = el;
    return el;
  }

  // Troca SUAVE do aviso: o velho esmaece, o novo entra; seca sem movimento ou fora da tela.
  function trocarAviso(el, txt, animar) {
    if (el.__aviso === txt) return;
    el.__aviso = txt;
    if (el.__troca) { el.__troca.cancel(); el.__troca = null; }
    const suave = animar && txt && el.textContent && !reduzMovimento()
      && typeof el.animate === 'function' && el.getClientRects().length > 0;
    if (!suave) { el.textContent = txt; return; }
    const a = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease-in', fill: 'forwards' });
    el.__troca = a;
    a.onfinish = () => {
      el.__troca = null; el.textContent = txt; a.cancel();
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, easing: 'ease-out' });
    };
  }

  function desenharEspera(ol, esp, animar) {
    const assin = esp.fim ? 'E|fim' : ['E', esp.conta, esp.alvo, esp.aviso].join('|');
    if (ol.__itinAssin === assin) return false;
    ol.__itinAssin = assin;
    if (ol.firstChild) ol.textContent = '';
    ol.classList.add('em-espera');
    const el = esperaEl(ol);
    el.hidden = !!esp.fim;
    if (esp.fim) return true;
    const [, conta, alvo, aviso] = el.children;
    conta.textContent = esp.conta;
    alvo.textContent = 'às ' + esp.alvo;
    aviso.hidden = !esp.aviso;
    trocarAviso(aviso, esp.aviso, animar);
    return true;
  }

  // O FUNDO DA ESPERA cobre a CAMADA do cartão (irmão anterior da `.text-content`,
  // criado na 1ª vez): por cima do wallpaper copiado, atrás do bloco escuro. Duas
  // `<img>` em crossfade (`.on`; `.seco` sem movimento); a imagem só entra já
  // decodificada, e a PRÓXIMA é pré-carregada. Sem fundo, no horário ou com
  // falha, as duas apagam e o wallpaper volta. Caminho → URL: o OPFS (telão,
  // preview); a tela da rede liga `createStage.itinFundoPorUrl` e usa a /m/
  // (retenta até 45 s: os bytes chegam depois do comando). Blob URL é revogada
  // quando sai do trio atual/próxima/saindo.
  function fundoCarregar(url, prazoMs) {
    const fim = Date.now() + prazoMs;
    return new Promise((ok, falha) => {
      let espera = 400;
      const tentar = () => {
        const im = new Image();
        im.onload = () => ok();
        im.onerror = () => {
          if (Date.now() >= fim) { falha(new Error('fundo')); return; }
          setTimeout(tentar, espera); espera = Math.min(espera * 2, 2500);
        };
        im.src = url;
      };
      tentar();
    });
  }
  function fundoResolver(f, caminho, url) {
    if (f.__cache.has(caminho)) return f.__cache.get(caminho);
    let p;
    if (createStage.itinFundoPorUrl) {
      p = url ? fundoCarregar(url, 45000).then(() => ({ url, blob: false })) : Promise.reject(new Error('sem url'));
    } else {
      p = (typeof AVDB !== 'undefined' && AVDB.opfsGetFile ? AVDB.opfsGetFile(caminho) : Promise.reject(new Error('sem opfs')))
        .then((arq) => {
          const u = URL.createObjectURL(arq);
          return fundoCarregar(u, 0).then(() => ({ url: u, blob: true }), (e) => { URL.revokeObjectURL(u); throw e; });
        });
    }
    p.catch(() => { if (f.__cache.get(caminho) === p) f.__cache.delete(caminho); });
    f.__cache.set(caminho, p);
    return p;
  }
  function fundoPodar(f, manter) {
    for (const [k, p] of f.__cache) {
      if (manter.includes(k)) continue;
      f.__cache.delete(k);
      p.then((r) => { if (r.blob) URL.revokeObjectURL(r.url); }, () => {});
    }
  }
  function fundoEl(ol, criar) {
    const cont = ol.closest('.text-content, .pv-text-content');
    const camada = cont && cont.parentElement;
    if (!camada) return null;
    if (camada.__itinFundo && camada.__itinFundo.isConnected) return camada.__itinFundo;
    if (!criar) return null;
    const f = document.createElement('div');
    f.className = 'itin-fundo';
    f.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 2; i++) {
      const im = document.createElement('img'); im.className = 'itin-fundo-img'; im.alt = ''; f.appendChild(im);
    }
    camada.insertBefore(f, cont);
    f.__cache = new Map(); f.__seq = 0; f.__key = '';
    camada.__itinFundo = f;
    return f;
  }
  function trocarFundo(ol, esp, animar) {
    const key = esp && !esp.fim && esp.fundo ? esp.fundo : '';
    const f = fundoEl(ol, !!key);
    if (!f || f.__key === key) return;
    f.__key = key;
    const seq = ++f.__seq;
    f.classList.toggle('seco', !animar || reduzMovimento());
    const apagar = () => {
      [...f.children].forEach((im) => im.classList.remove('on'));
      setTimeout(() => { if (seq === f.__seq) fundoPodar(f, []); }, 1500);
    };
    if (!key) { apagar(); return; }
    fundoResolver(f, key, esp.fundoUrl).then((r) => {
      if (seq !== f.__seq) return;
      const [a, b] = f.children;
      const vem = a.classList.contains('on') ? b : a, vai = vem === a ? b : a;
      vem.src = r.url; vem.dataset.caminho = key;
      vem.classList.add('on'); vai.classList.remove('on');
      fundoPodar(f, [key, esp.proximo, vai.dataset.caminho || '']);
    }, () => { if (seq === f.__seq) apagar(); });
    if (esp.proximo && esp.proximo !== key) fundoResolver(f, esp.proximo, esp.proximoUrl);
  }

  // O QUE A TELA MOSTRA: a LISTA INTEIRA quando ela cabe na janela (até ITIN_JANELA
  // linhas) — o cronograma à vista, com o momento de agora em destaque. Só uma lista
  // MAIOR que a janela rola a partir do item de agora, para o que vem a seguir não sair
  // da tela. Antes do primeiro horário ela começa nele, marcado "A seguir".
  //
  // A LISTA CURTA ERA O DEFEITO (pedido de 15/11: *"no itinerário em exibição, aparece
  // apenas o último item do itinerário e não a lista"*): com a janela ancorada no item
  // de agora, depois do último horário sobrava UMA linha — e o encerramento é um
  // momento como os outros, então o telão passava o resto do culto mostrando só ele.
  function itinerarioJanela(l) {
    // Perto do fim a janela PARA de rolar e fica cheia: ancorada só no de agora, o
    // último momento ficaria sozinho na tela (o mesmo defeito, numa lista longa).
    const ini = Math.max(0, Math.min(Math.max(l.ativo, 0), l.itens.length - ITIN_JANELA));
    return l.itens.slice(ini, ini + ITIN_JANELA).map((x, j) => Object.assign({}, x, {
      estado: ini + j === l.ativo ? 'agora' : (l.ativo < 0 && j === 0 ? 'seguir' : ''),
    }));
  }

  // ===== A TROCA DA IMAGEM DA CORTINA, COM TRANSIÇÃO =====
  // Uma só para o telão, a preview e as telas da rede. A imagem NOVA já é o
  // `background-image` do elemento (quem o copia lê o valor certo na hora) e a
  // antiga esmaece por cima, numa camada filha: pixels iguais nas duas (o logo, o
  // nome da igreja) ficam parados. Uma troca no meio de outra põe a camada dela
  // POR BAIXO das que ainda saem — nada salta. `seco`, com o elemento fora da
  // tela ou com `prefers-reduced-motion`, troca na hora.
  // Quem chama já pré-carregou `css` (`fundoCarregar`) e solta a URL antiga por
  // `soltarFundoDaCortina`, depois do esmaecer.
  const CORTINA_TROCA_MS = 1200;
  function trocarFundoDaCortina(el, css, seco) {
    const saindo = () => el.querySelectorAll(':scope > .cortina-saindo').forEach((n) => n.remove());
    if (seco) { saindo(); el.style.backgroundImage = css; return; }
    if (el.style.backgroundImage === css) return;
    if (reduzMovimento() || typeof el.animate !== 'function' || !el.getClientRects().length) {
      saindo(); el.style.backgroundImage = css; return;
    }
    const cs = getComputedStyle(el);
    const c = document.createElement('div');
    c.className = 'cortina-saindo';
    c.setAttribute('aria-hidden', 'true');
    c.style.cssText = 'position:absolute;inset:0;pointer-events:none;background-size:cover;background-position:center';
    c.style.backgroundColor = cs.backgroundColor;
    c.style.backgroundImage = cs.backgroundImage;   // computado: o desenho padrão vem da folha
    el.insertBefore(c, el.firstChild);
    el.style.backgroundImage = css;
    c.animate([{ opacity: 1 }, { opacity: 0 }], { duration: CORTINA_TROCA_MS, easing: 'ease', fill: 'forwards' });
    setTimeout(() => c.remove(), CORTINA_TROCA_MS + 50);
  }
  function soltarFundoDaCortina(url) {
    if (url) setTimeout(() => URL.revokeObjectURL(url), CORTINA_TROCA_MS + 300);
  }

  function reduzMovimento() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
    catch (_) { return false; }
  }

  /**
   * DESENHA o itinerário numa `<ol class="itin">` — o MESMO código no telão,
   * nas telas da rede e na preview, porque a preview existe para espelhar o
   * telão e duas escritas da mesma lista divergiriam no primeiro ajuste.
   *
   * As linhas são REAPROVEITADAS pela chave do item (`data-k`), e é isso que
   * permite ANIMAR a troca: quando o relógio cruza um horário, a linha que sai
   * esmaece subindo, as que ficam deslizam para o lugar novo (FLIP: mede antes,
   * muda o DOM, mede depois, anima a diferença) e a que entra embaixo aparece.
   * O destaque do item de agora troca por `transition` no CSS. Nada se move com
   * `prefers-reduced-motion`.
   *
   * Devolve `false` quando nada mudou (a assinatura da janela é a mesma) — o
   * tique de um segundo passa por aqui e não pode tocar no DOM à toa.
   */
  function desenharItinerario(ol, d, agora, animar) {
    if (!ol) return false;
    const esp = itinerarioEspera(d, agora);
    trocarFundo(ol, esp, animar);
    if (esp) return desenharEspera(ol, esp, animar);
    if (ol.__espera) ol.__espera.hidden = true;
    ol.classList.remove('em-espera');
    const l = itinerarioLeitura(d, agora);
    const jan = itinerarioJanela(l);
    const assin = (l.horas ? 'h' : 't') + '|' + l.itens.length + '|' + jan.map((x) =>
      [x.k, x.hora, x.titulo, x.estado].join('\u0001')).join('\u0002');
    if (ol.__itinAssin === assin) return false;
    ol.__itinAssin = assin;
    ol.classList.toggle('sem-horas', !l.horas);
    // A ALTURA É A DA LISTA CHEIA, e não a da janela de agora: perto do fim as
    // linhas de baixo vagam, e sem a reserva o bloco se recentraria a cada
    // item que acaba — o de agora andaria na tela.
    ol.style.setProperty('--itin-linhas', String(Math.max(1, Math.min(l.itens.length, ITIN_JANELA))));
    const mover = !!animar && !reduzMovimento() && typeof ol.animate === 'function'
      && ol.getClientRects().length > 0;
    const vivas = [...ol.children].filter((li) => !li.classList.contains('itin-saindo'));
    const antes = new Map();
    if (mover) vivas.forEach((li) => antes.set(li.dataset.k, li.getBoundingClientRect().top));
    const ficam = new Set(jan.map((x) => x.k));
    const saindo = [];
    vivas.forEach((li) => {
      if (ficam.has(li.dataset.k)) return;
      if (mover && antes.has(li.dataset.k)) { li.classList.add('itin-saindo'); saindo.push(li); }
      else li.remove();
    });
    const porChave = new Map(vivas.map((li) => [li.dataset.k, li]));
    const novas = new Set();
    // SÓ MOVE A LINHA FORA DO LUGAR (20/11): reinserir um nó que já está no documento
    // descarta o estilo computado dele e CANCELA as transições — a hora que some
    // (`.sem-horas`) e o destaque do "Agora" trocavam secos. As que saem são puladas.
    const proxViva = (n) => { while (n && n.classList.contains('itin-saindo')) n = n.nextElementSibling; return n; };
    let prev = null;
    jan.forEach((x) => {
      let li = ficam.has(x.k) ? porChave.get(x.k) : null;
      if (!li) {
        li = document.createElement('li');
        li.className = 'itin-linha';
        li.dataset.k = x.k;
        // A MARCA VEM PRIMEIRO (v1.13.1, pedido do operador): "Agora" e "A
        // seguir" ficam à ESQUERDA do texto, colados nele, numa coluna que toda
        // linha reserva — é ela que mantém os horários alinhados entre a linha
        // marcada e as outras.
        ['itin-tag', 'itin-hora', 'itin-titulo'].forEach((c) => {
          const s = document.createElement('span'); s.className = c; li.appendChild(s);
        });
        novas.add(li);
      }
      const [tag, hora, titulo] = li.children;
      hora.textContent = x.hora;
      titulo.textContent = x.titulo;
      tag.textContent = x.estado === 'agora' ? 'Agora' : x.estado === 'seguir' ? 'A seguir' : '';
      li.classList.toggle('agora', x.estado === 'agora');
      li.classList.toggle('seguir', x.estado === 'seguir');
      const alvo = proxViva(prev ? prev.nextElementSibling : ol.firstElementChild);
      if (li !== alvo) ol.insertBefore(li, alvo);
      prev = li;
    });
    if (!mover) return true;
    const caixa = ol.getBoundingClientRect();
    const base = caixa.top;
    // A PREVIEW DESENHA ESCALADA (v1.13.11, ver `.pv-text-content.mode-itinerario`):
    // o retângulo vem na escala da TELA e o `top`/`translateY` são escritos na
    // escala do LAYOUT. `esc` converte; no telão ele é 1.
    const esc = (ol.offsetHeight && caixa.height / ol.offsetHeight) || 1;
    const opts = { duration: ITIN_ANIM_MS, easing: ITIN_CURVA };
    // A QUE SAI fica no lugar em que estava (fora do fluxo) e esmaece subindo.
    saindo.forEach((li) => {
      li.style.top = (antes.get(li.dataset.k) - base) / esc + 'px';
      const a = li.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-60%)' }],
        Object.assign({ fill: 'forwards' }, opts));
      a.onfinish = () => li.remove();
      a.oncancel = () => li.remove();
    });
    [...ol.children].forEach((li) => {
      if (li.classList.contains('itin-saindo')) return;
      if (novas.has(li)) {
        li.animate([{ opacity: 0, transform: 'translateY(40%)' }, { opacity: 1, transform: 'none' }], opts);
        return;
      }
      const dy = (antes.get(li.dataset.k) - li.getBoundingClientRect().top) / esc;
      if (Math.abs(dy) > 0.5) li.animate([{ transform: 'translateY(' + dy + 'px)' }, { transform: 'none' }], opts);
    });
    return true;
  }

  // ===== O ESTILO DE UM CARTÃO DE MENSAGEM (v1.9.1) =====
  // Três escolhas por mensagem — tamanho, fonte e alinhamento —, e a REGRA que
  // as traduz mora AQUI porque os DOIS lados do cartão a aplicam: o telão
  // (`display.js`) e a preview do Controle. Escrita duas vezes ela divergiria no
  // primeiro ajuste, e a preview existe justamente para ESPELHAR o telão. A
  // FOLHA de opções do Controle também lê esta tabela, então o rótulo que o
  // operador toca e o valor que o telão aplica são a mesma linha.
  //
  // **A ESCALA GOVERNA O RECORTE**, e é o que esta função tem de próprio: a
  // caixa do cartão NÃO cresce com a fonte. Com o clamp parado em sete, uma
  // mensagem em "Enorme" é cortada no MEIO da linha — quem corta é o
  // `overflow: hidden` da caixa, não o clamp, e meia linha de altura na frente
  // da congregação é pior que uma palavra a menos.
  //
  // **As fontes são as do APARELHO.** O bundle só embarca o subset de símbolos
  // (31 codepoints); qualquer família baixada seria peso no OTA e um telão sem
  // rede caindo no genérico sem avisar.
  const CARTAO_LINHAS = 7;
  const CARTAO_ESTILO = {
    tamanho: [
      { id: 'pequeno', nome: 'Pequeno', v: 0.75 },
      { id: 'medio', nome: 'Médio', v: 1 },
      { id: 'grande', nome: 'Grande', v: 1.3 },
      { id: 'enorme', nome: 'Enorme', v: 1.6 },
    ],
    fonte: [
      { id: 'sistema', nome: 'Padrão', v: 'system-ui, sans-serif' },
      { id: 'serifa', nome: 'Serifa', v: 'Georgia, "Times New Roman", serif' },
      { id: 'maquina', nome: 'Máquina', v: 'ui-monospace, "Courier New", monospace' },
    ],
    alinha: [
      { id: 'esquerda', nome: 'Esquerda', v: 'left' },
      { id: 'centro', nome: 'Centro', v: 'center' },
      { id: 'direita', nome: 'Direita', v: 'right' },
    ],
  };

  // O PADRÃO É A PRIMEIRA LINHA DE CADA EIXO? NÃO — é o valor NOMEADO abaixo, e
  // a diferença importa: uma mensagem gravada antes deste recurso não tem
  // `estilo` nenhum, e o que ela tem de continuar mostrando é EXATAMENTE o
  // cartão de sempre (médio, padrão, centro).
  const CARTAO_PADRAO = { tamanho: 'medio', fonte: 'sistema', alinha: 'centro' };

  function acharEstilo(eixo, id) {
    const lista = CARTAO_ESTILO[eixo];
    return lista.find((x) => x.id === id) || lista.find((x) => x.id === CARTAO_PADRAO[eixo]);
  }

  function estiloDoCartao(e) {
    const o = (e && typeof e === 'object') ? e : {};
    const escala = acharEstilo('tamanho', o.tamanho).v;
    return {
      escala,
      fonte: acharEstilo('fonte', o.fonte).v,
      alinha: acharEstilo('alinha', o.alinha).v,
      linhas: Math.max(2, Math.round(CARTAO_LINHAS / escala)),
    };
  }

  createStage.CARTAO_ESTILO = CARTAO_ESTILO;
  createStage.CARTAO_PADRAO = CARTAO_PADRAO;
  createStage.estiloDoCartao = estiloDoCartao;

  createStage.CHRONO_TICK_MS = CHRONO_TICK_MS;
  createStage.chronoElapsed = chronoElapsed;
  createStage.chronoReading = chronoReading;
  // `formatSpan` deixou de ser exposto: todo uso é interno (chronoReading) —
  // grep na base inteira e em tools/. `chronoElapsed` fica: o Controle o chama
  // ao pausar o cronômetro (acumular o baseMs).
  createStage.DRAW_FRAME_MS = DRAW_FRAME_MS;
  createStage.drawReading = drawReading;
  createStage.ITIN_TICK_MS = ITIN_TICK_MS;
  createStage.fundoCarregar = fundoCarregar;
  createStage.trocarFundoDaCortina = trocarFundoDaCortina;
  createStage.soltarFundoDaCortina = soltarFundoDaCortina;
  createStage.itinHora = itinHora;
  createStage.itinerarioLeitura = itinerarioLeitura;
  createStage.desenharItinerario = desenharItinerario;
  createStage.itinerarioEspera = itinerarioEspera;
})(this);
