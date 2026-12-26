// Fumaça do Controle: abre a base web num Chromium de verdade, deixa o app
// inicializar, entra em Configurações e usa o botão de copiar o Registro.
//
// ## Por que ele existe
//
// O CI já roda `node --check` em todo o bundle, e isso NÃO É SUFICIENTE: ele
// prova que os arquivos são parseáveis, não que o app funciona. A v5.121 saiu
// com o botão de copiar chamando `copiarTexto`, uma função que uma limpeza
// tinha apagado junto com o bloco em que ela morava — sintaxe perfeita, botão
// morto, e o operador descobriu no aparelho.
//
// Este teste pega exatamente essa classe: referência a coisa que não existe,
// erro na inicialização, handler que estoura ao ser tocado. Ele falha se
// QUALQUER erro de console ou exceção de página aparecer no caminho.
//
// ## O que ele não é
//
// Não é teste de comportamento do culto. Sem `__AVBridge` a base roda em modo
// navegador — sem Presentation, sem ponte, sem YouTube nativo. É de propósito:
// o que se verifica aqui é o que vale nos dois contextos, e é justamente onde
// um erro derruba o app inteiro antes de qualquer recurso nativo entrar.
//
//   node tools/smoke.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { semRedeExterna } from './sem-rede.mjs';
import { servirEstatico, abrirNavegador, esperarCortina, esperar, porque, checar, falhas, lerPng, pixel, comModoAvancado } from './arnes.mjs';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app', 'src', 'main', 'assets', 'web');

const servidor = servirEstatico(RAIZ);

await new Promise((r) => servidor.listen(0, r));
const porta = servidor.address().port;
// `PW_CHROMIUM` aponta o binário quando ele não está onde o Playwright o
// procura (é o caso do ambiente de desenvolvimento deste projeto). Vazio ou
// ausente, vale o download que o próprio Playwright gerencia — que é o caso do
// runner do CI.
const navegador = await abrirNavegador();
// `hasTouch`: sem ele o contexto do Playwright não emula toque, e um
// `Input.dispatchTouchEvent` do CDP é entregue sem disparar
// `touchstart`/`touchmove` — o carrossel de abas (o único gesto de toque que
// este arquivo exercita) não teria como reagir, e o caso "passaria" por não
// medir nada. É o aparelho que este teste imita; o padrão de mesa não é.
// O APARELHO EMULADO É ESCURO, e isto passou a ser obrigatório na v1.8.49.
//
// O tema padrão do app virou AUTOMÁTICO: sem escolha guardada ele segue o
// `prefers-color-scheme` do aparelho. **O Chromium responde CLARO por padrão**,
// então sem esta linha o app abre claro aqui — e todo bloco deste arquivo que
// mede cor renderizada passaria a medir o outro tema, silenciosamente.
//
// Declarar o ponto de partida é o certo por si: um oráculo de COR que não diz
// de que tema partiu está medindo o padrão de um navegador, não uma decisão
// deste app.
const ctx = await navegador.newContext({
  viewport: { width: 430, height: 900 }, hasTouch: true, colorScheme: 'dark',
});
await semRedeExterna(ctx);
// ---------- O TECLADO VIRTUAL, DE MENTIRA ----------
// Não há como abrir um teclado de sistema num Chromium headless, e o que
// interessa medir não é o teclado: é O QUE O NAVEGADOR REPORTA quando ele está
// aberto. São dois mundos, e o app precisa acertar nos dois:
//
//   · o hint `interactive-widget=resizes-content` HONRADO → a viewport de
//     LAYOUT encolhe, `window.innerHeight` diminui, e `visualViewport` a
//     acompanha. É o `setViewportSize` do Playwright, e nada a simular.
//   · o hint IGNORADO → a viewport de layout NÃO muda e só a visual encolhe (e
//     pode ser rolada para revelar o campo em foco). É o caso do WebView em
//     edge-to-edge do Android 15+, onde o `adjustResize` do manifest deixa de
//     valer — isto é, o caso do aparelho do operador. É este que se simula.
//
// A troca é do OBJETO que o navegador expõe, não de um atalho no app: o
// `keyboardShift` do `controle.js` lê `window.visualViewport` como leria no
// aparelho. Sem `__teclado` chamado, o falso espelha a viewport de verdade —
// então ele é inerte para todos os outros casos deste arquivo.
await ctx.addInitScript(() => {
  const alvo = new EventTarget();
  const falso = {
    height: 0, width: 0, offsetTop: 0, offsetLeft: 0, pageTop: 0, pageLeft: 0, scale: 1,
    addEventListener: (...a) => alvo.addEventListener(...a),
    removeEventListener: (...a) => alvo.removeEventListener(...a),
  };
  const espelhar = () => {
    if (window.__kbAberto) return;
    falso.height = window.innerHeight; falso.width = window.innerWidth; falso.offsetTop = 0;
  };
  window.addEventListener('resize', () => { espelhar(); alvo.dispatchEvent(new Event('resize')); });
  Object.defineProperty(window, 'visualViewport', { get: () => { espelhar(); return falso; }, configurable: true });
  window.__teclado = (px, rolagem) => {
    window.__kbAberto = px > 0;
    falso.width = window.innerWidth;
    falso.height = window.innerHeight - px;
    falso.offsetTop = rolagem || 0;
    alvo.dispatchEvent(new Event('resize'));
    alvo.dispatchEvent(new Event('scroll'));
  };
});
// `localhost` já é contexto seguro, então a Clipboard API está disponível — é o
// mesmo caminho que o app usa no aparelho (`https://appassets.…`).
try { await ctx.grantPermissions(['clipboard-read', 'clipboard-write']); } catch (_) {}
const pg = await ctx.newPage();
const base = `http://localhost:${porta}`;

const erros = [];
// SÓ os erros que são NOSSOS. Um runner sem saída para a internet (e este
// ambiente é um) derruba a IFrame API do YouTube e o acervo LouvorJA, e isso
// não diz nada sobre o bundle — o app é feito para funcionar sem rede durante
// o culto. Requisições ao próprio servidor de teste, essas, contam.
const EXTERNO = /ERR_TUNNEL_CONNECTION_FAILED|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_CONNECTION_|ERR_PROXY/;
pg.on('response', (r) => {
  if (r.status() >= 400 && r.url().startsWith(base)) erros.push('HTTP ' + r.status() + ' ' + r.url());
});
pg.on('console', (m) => {
  if (m.type() !== 'error') return;
  const t = m.text();
  if (EXTERNO.test(t)) return;
  // "Failed to load resource" sem URL: só conta se alguma resposta nossa falhou
  // (o `response` acima já a registra com o endereço).
  if (/Failed to load resource/.test(t)) return;
  erros.push(t);
});
pg.on('pageerror', (e) => erros.push('pageerror: ' + e.message));

try {
  await pg.goto(base + '/controle/', { waitUntil: 'domcontentloaded' });
  // A CORTINA cobre a tela por 1,8 s (v1.7.2) e ela é o topo da pilha: sem esta
  // espera, todo hit-test e toda captura deste arquivo medem o `#splash`.
  await esperarCortina(pg);

  // O MESMO MARCADOR que o watchdog do OTA usa para dizer "o app está de pé"
  // (ver `otaAppIsUp` em shared/native.js): um `<li>` dentro de `#playlist` só
  // existe depois que o `init()` assíncrono terminou. Reaproveitá-lo evita
  // inventar um segundo sinal que envelheceria à parte do primeiro.
  //
  // O `<li>` ESTAVA NO COMENTÁRIO E NÃO NA CONDIÇÃO — o texto prometia o
  // marcador e o código esperava só `AVDB && createStage && __avBack`, que
  // prova PARSE e não inicialização. A diferença morde quem planta fixture:
  // o `init()` começa por `loadCollections()`, que faz `collState = {}` e
  // apaga o que o oráculo acabou de plantar. Foi assim que o
  // `acervo.test.mjs` reprovou no runner e passou em toda máquina rápida.
  // ===== O SINAL DE QUE O APP ESTÁ DE PÉ, e por que ele mudou (v1.8.54) =====
  //
  // Era `#playlist li` — a linha da mensagem "Playlist vazia" —, e ela provava
  // INICIALIZAÇÃO e não parse: o `init()` começa por `loadCollections()`, que
  // faz `collState = {}` e apaga o que o oráculo acabou de plantar.
  //
  // O OPERADOR MANDOU REMOVER A MENSAGEM, e com ela sumiu a prova de boot de
  // **31 oráculos** — que reprovaram por prazo em blocos sem relação nenhuma com
  // a playlist (o tema, o arranque da Biblioteca, o acervo). Um nó de INTERFACE
  // não é um bom sinal de boot: ele existe por decisão de desenho, e some com
  // ela.
  //
  // O SINAL NOVO SAI DA MESMA FUNÇÃO e cobre as duas fixtures: quem planta itens
  // antes da carga vê a LINHA; quem carrega com a fila vazia vê o botão que abre
  // a folha APAGADO (v1.8.51) — e o HTML o entrega aceso, então o apagado só
  // pode ter vindo do `renderPlaylist`.
  await pg.waitForFunction(
    () => window.AVDB && window.createStage && typeof window.__avBack === 'function'
      && (!!document.querySelector('#playlist li') || document.getElementById('plBtn').disabled),
    null, { timeout: 30000 },
  );
  checar(true, 'a base web inicializa (AVDB + createStage + __avBack + a playlist renderizada)');

  // `.click()` do DOM, não o do Playwright: o alvo do teste é o Registro, não a
  // geometria do cabeçalho. O handler executado é o mesmo.
  await pg.evaluate(() => document.getElementById('settingsBtn').click());
  await pg.waitForSelector('#fadePopup.open', { timeout: 5000 });
  checar(true, 'Configurações abre');

  // ==========================================================================
  // A GAVETA ENTRA PELA BORDA DO BOTÃO QUE A ABRE (v1.2.3)
  //
  // Pedido do operador: as duas folhas cujo botão está no ALTO — Configurações
  // (a engrenagem foi para o cabeçalho na v1.2.0) e a playlist automática (o
  // dado, na barra de busca da Biblioteca) — passam a descer do teto em vez de
  // subir da base.
  //
  // MEDIDO NO RENDERIZADO, e não pela classe: a mudança são TRÊS declarações
  // que precisam concordar (de onde ela entra, onde ela encosta e de que lado
  // ficam os cantos), e uma classe presente com uma delas faltando dá uma folha
  // colada no teto com o raio embaixo — um cartão fora de lugar, que nenhuma
  // asserção sobre `classList` pegaria.
  //
  // E AS DE BAIXO ENTRAM NA MESMA MEDIÇÃO. Sem elas isto não seria uma regra de
  // ORIGEM, seria "toda folha nasce no teto" — e a metade que prova a regra é
  // justamente a que NÃO mudou.
  // A MEDIDA ESPERA A TRANSIÇÃO TERMINAR, e espera pelo FATO (nenhuma animação
  // correndo), nunca pelo valor que ela vai afirmar — esperar pela posição zero
  // para depois afirmar que ela é zero é escrever uma tautologia. A folha entra
  // deslizando em 0,3 s; medida no meio do caminho ela responde o ponto de
  // partida (MEDIDO: -537px de 900), que é o transform, não o layout.
  const gaveta = async (sel) => {
    await pg.waitForFunction((s2) => {
      const el = document.querySelector(s2 + ' .popup-sheet');
      return !!el && el.getAnimations().every((a) => a.playState !== 'running');
    }, sel, { timeout: 5000 });
    return pg.$eval(sel + ' .popup-sheet', (el) => {
      const r = el.getBoundingClientRect();
      return {
        topo: Math.round(r.top),
        base: Math.round(window.innerHeight - r.bottom),
        raio: getComputedStyle(el).borderRadius,
      };
    });
  };
  const cfg = await gaveta('#fadePopup');
  checar(cfg.topo === 0 && cfg.base > 0,
    'Configurações ENCOSTA NO TETO — o botão dela está no topo da tela', cfg);
  checar(/^0px 0px \S+ \S+$/.test(cfg.raio),
    'e os cantos arredondados são os DE BAIXO: é o raio que diz por onde ela sai',
    cfg.raio);

  // O REGISTRO NÃO TEM MAIS VISOR (v5.207): a caixa `<pre>` gastava 240px de
  // espaço sempre visível em Configurações para exibir, em fonte de 0,68rem, um
  // log cujo consumidor é um humano A DISTÂNCIA — ele é copiado, não lido aqui.
  // Então o que se afirma passou a ser o que de fato importa: **o texto existe
  // e é o que o botão entrega**.
  const temRegistro = await pg.evaluate(() => typeof diagTexto === 'string' && diagTexto.length > 0);
  checar(temRegistro, 'o Registro é montado (o texto que o botão copia existe)');

  checar(await pg.$('#diagBox') === null,
    'e não há mais visor ocupando espaço sempre visível na folha');

  // E A FOLHA CABE NA TELA. Era esta a queixa do operador — as linhas que ele de
  // fato ajusta (tema, preenchimento, wallpaper) ficavam abaixo da dobra por
  // causa da caixa de log. Medir a rolagem é medir a queixa.
  const precisaRolar = await pg.$eval('#fadePopup .popup-sheet',
    (el) => el.scrollHeight > el.clientHeight + 1);
  checar(!precisaRolar, 'Configurações cabe sem rolar');

  // ---- E O CORPO TAMBÉM NÃO ROLA (v1.4.38) ----
  // A asserção acima mede a FOLHA, e a folha nunca rolou: quem tem
  // `overflow-y: auto` é o `.fade-opts`, e é ele que crescia por baixo. Era
  // isso que o operador via — *"uma disposição de grade, para que tenha mais
  // opções e não precise de scroll"* —, e o oráculo antigo aprovava as duas
  // versões. MEDIDO nesta viewport (430×900), com a grade: o corpo cabe.
  //
  // O TILE DA MEDIÇÃO fica de fora desta conta por construção (ele é `hidden`
  // no navegador), e é o único — a folha do aparelho tem uma opção a mais, na
  // mesma fileira que já existe.
  const corpo = await pg.$eval('#fadePopup .fade-opts', (el) => ({
    rola: el.scrollHeight > el.clientHeight + 1,
    alto: Math.round(el.scrollHeight),
    cabe: Math.round(el.clientHeight),
  }));
  checar(!corpo.rola,
    'e o CORPO dela também cabe — quem rola é o `.fade-opts`, não a folha',
    JSON.stringify(corpo));

  // ---- A GRADE É UMA GRADE, e os tiles alternam ----
  // A GEOMETRIA (três colunas — uma grade de uma coluna é a pilha de faixas de
  // volta, com outro nome e o mesmo scroll) e o ESTADO ESCRITO (`data-estado`,
  // que é o que a pintura promete e o que os outros oráculos leem).
  const grade = await pg.evaluate(async () => {
    const g = document.querySelector('.qs-grade');
    const cols = g ? getComputedStyle(g).gridTemplateColumns.trim().split(/\s+/).length : 0;
    const tile = document.getElementById('fitTile');
    const sonda = () => ({
      estado: tile.dataset.estado,
      aceso: tile.classList.contains('qs-on'),
      alt: tile.classList.contains('qs-alt'),
      cor: getComputedStyle(tile).backgroundColor,
    });
    // SEM PRAZO NENHUM, e isso é a regra ("um oráculo não pode medir o runner"):
    // `pintarTile` roda SÍNCRONO dentro do ouvinte, antes do primeiro `await` do
    // `applyFit` — a gravação no banco vem depois e não é o que se mede aqui.
    // Um `setTimeout` no meio disto seria uma aposta na carga da máquina para
    // observar um efeito que já aconteceu.
    const antes = sonda();
    tile.click();
    const depois = sonda();
    tile.click();
    const volta = sonda();
    // E O QUE FICOU GRAVADO. Duas coisas de uma vez, e a segunda é higiene do
    // próprio oráculo: prova que o tile PERSISTE o que mostra (`applyFit`
    // grava, e uma pintura que não gravasse voltaria ao abrir o app), e ASSENTA
    // as duas transações que os cliques deixaram em voo — esta leitura entra na
    // fila depois delas, então nada deste bloco escorre para as medições
    // seguintes. É um sinal do app, não um prazo.
    const guardado = await AVDB.getState('fit');
    return { cols, tiles: document.querySelectorAll('.qs-tile').length, antes, depois, volta, guardado };
  });
  checar(grade.cols === 3,
    'a grade tem TRÊS colunas — uma coluna só é a pilha de faixas de volta',
    'colunas: ' + grade.cols);
  checar(grade.tiles >= 6,
    'e ela hospeda os tiles do painel (o da medição é `hidden` no navegador)',
    'tiles: ' + grade.tiles);
  checar(grade.antes.estado === 'contain' && grade.depois.estado === 'cover'
    && grade.volta.estado === 'contain',
    'o tile ALTERNA e volta — é um interruptor, não um segmento de um par',
    JSON.stringify([grade.antes.estado, grade.depois.estado, grade.volta.estado]));
  checar(grade.guardado === 'contain',
    'e o que ele mostra é o que fica GRAVADO — uma pintura sem gravação voltaria '
    + 'ao padrão na abertura seguinte',
    'state.fit: ' + JSON.stringify(grade.guardado));

  // ---- A GRADE TEM UMA COR SÓ, E O ESTADO MORA NO DESENHO (v1.7.6) ----
  // Pedido do operador: *"todos os botões devem ter o mesmo azul de ativo, não
  // temos mais essa diferença, toda diferença de estado é pelo icone, não pela
  // cor"*. Apagado, no vocabulário deste app, quer dizer INDISPONÍVEL — é a
  // queixa da v1.4.25 (*"foi simplesmente ofuscado o botão inteiro"*).
  //
  // A v1.4.40 acendeu os tiles sem "desligado" e deixou DOIS apagando (o fundo
  // da letra e o giro); este oráculo prendia esse resto, e prendia com o
  // argumento certo para o desenho da época — *"a metade que impede o conserto
  // preguiçoso: acender TUDO, sempre"*. O pedido revoga a política, e o que
  // sobra por prender é o CANAL que ficou sozinho: o DESENHO.
  //
  // ENTÃO A GUARDA MUDOU DE LUGAR, não de força. Ela era "algum tile ainda
  // apaga"; passou a ser "o tile aceso nos dois estados TROCA DE DESENHO, e a
  // troca acontece no RENDERIZADO" — que é a asserção que reprova quem apagar a
  // regra de CSS do par (`.qs-alt .ico-base`/`.ico-alt`) e ficar com a classe
  // certa sobre dois desenhos empilhados. É a mesma técnica do wallpaper no
  // `configuracoes-sem-subtitulo.test.mjs`, e pelo mesmo motivo.
  checar(grade.antes.aceso && grade.depois.aceso && grade.antes.cor === grade.depois.cor,
    'o PREENCHIMENTO fica aceso nos dois estados — a cor não diz estado nenhum',
    JSON.stringify([grade.antes.cor, grade.depois.cor]));
  checar(!grade.antes.alt && grade.depois.alt,
    'e é o DESENHO que troca: `qs-alt` responde "qual desenho?" e `qs-on` '
    + 'responde "está ligado?" — enquanto foram a mesma classe, um tile sempre '
    + 'aceso ficava preso no desenho alternativo',
    JSON.stringify([grade.antes.alt, grade.depois.alt]));
  const liga = await pg.evaluate(() => {
    const t = document.getElementById('lyricsBgTile');
    // O DESENHO NO RENDERIZADO, e não a classe: qual dos dois `<use>` está de
    // fato pintado. Uma classe sem a regra de CSS passa num teste de classe e
    // deixa os dois desenhos empilhados na tela para sempre.
    const desenhado = () => [...t.querySelectorAll('use')]
      .filter((u) => getComputedStyle(u).display !== 'none')
      .map((u) => u.getAttribute('href')).join('+');
    const sonda = () => ({
      estado: t.dataset.estado,
      aceso: t.classList.contains('qs-on'),
      desenho: desenhado(),
      cor: getComputedStyle(t).backgroundColor,
    });
    const antes = sonda();
    t.click();
    const depois = sonda();
    t.click();
    return { antes, depois, volta: sonda() };
  });
  checar(liga.antes.estado === 'image' && liga.depois.estado === 'black',
    'o FUNDO DA LETRA alterna o estado — ele TEM desligado',
    JSON.stringify([liga.antes.estado, liga.depois.estado]));
  checar(liga.antes.aceso && liga.depois.aceso && liga.antes.cor === liga.depois.cor,
    'e mesmo assim NÃO APAGA (v1.7.6): a cor RENDERIZADA é a mesma nos dois '
    + 'estados — era o último tile a gastar a tinta do indisponível para dizer '
    + '"você está no padrão"',
    JSON.stringify([liga.antes.cor, liga.depois.cor]));
  checar(liga.antes.desenho === '#icoImagem' && liga.depois.desenho === '#icoImagemOff',
    'e o canal que sobrou RESPONDE: um desenho por estado, medido no que está '
    + 'PINTADO — com a cor fora, um par que não troca deixa o tile idêntico nos '
    + 'dois estados',
    JSON.stringify([liga.antes.desenho, liga.depois.desenho]));
  checar(liga.volta.estado === 'image' && liga.volta.desenho === '#icoImagem',
    'e ele volta com o segundo toque, sem deixar o acervo com a letra sobre preto');
  // O GIRO É O OUTRO QUE APAGAVA, e ele é o tile que o pedido NOMEIA (*"está
  // apagado no modo sem giro"*). A 0° — o estado em que ele apagava — ele agora
  // acende como todos. Quem prova que o desenho dele responde é o
  // `configuracoes-sem-subtitulo.test.mjs`, que mede a MATRIZ do ícone.
  const giro = await pg.evaluate(() => {
    const t = document.getElementById('rotBtn');
    return { estado: t.dataset.estado, aceso: t.classList.contains('qs-on') };
  });
  checar(giro.estado === '0' && giro.aceso,
    'e o GIRO acende A 0° — o estado em que ele era o único apagado da grade',
    JSON.stringify(giro));

  // ---- E A ORDEM É POR ASSUNTO: o que se ajusta em cima, o app na base ----
  // *"reordene os botões: compartilhar, exportar e importar devem ser os tres
  // itens da base"* (v1.7.6) — hoje Compartilhar e Transferir, porque exportar
  // e importar viraram um tile só (v1.11.7). A asserção é sobre a ORDEM DO
  // DOCUMENTO, que numa grade row-major é a ordem que se lê — e não sobre a
  // posição em pixels, que mediria a largura da tela junto.
  //
  // O que sobra é o ASSUNTO — as preferências de ajuste (o tema, a janela da
  // Tela, o histórico, a saída de áudio, os dados móveis), o DIAGNÓSTICO (a
  // Verificação, v1.10.0) e as duas coisas que se fazem com o APP fora da
  // projeção, numa fileira inteira e sozinha. O que mora DENTRO das janelas da
  // Tela e do Transferir está no `configuracoes-janelas.test.mjs`.
  //
  // Os da base são `hidden` no navegador (a ponte não existe aqui) e por isso
  // continuam na ORDEM DO DOCUMENTO, que é o que esta asserção lê: um `hidden`
  // sai da tela, não da árvore.
  const ordem = await pg.$eval('.qs-grade',
    (g) => [...g.children].map((e) => e.id));
  // A INICIALIZAÇÃO abre a fileira das PREFERÊNCIAS (v1.14.71): ela decide como o
  // app NASCE, e as outras decisões valem depois disso.
  const projecao = ['bootTile', 'temaTile', 'telaTile', 'dadosMoveisTile', 'histOpenRow'];
  // ===== O TERCEIRO GRUPO É DE UM TILE SÓ, E ELE TEM NOME (v1.10.0) =====
  //
  // A VERIFICAÇÃO não é preferência da PROJEÇÃO nem ação sobre o APP: ela é
  // DIAGNÓSTICO — não muda nada, só pergunta. Empurrá-la para um dos dois
  // grupos seria dizer que ela é o que ela não é, e é justamente por esta
  // asserção existir que a pergunta teve de ser respondida em vez de resolvida
  // por acomodação.
  //
  // E o LUGAR dela entre os dois não é gosto, é GEOMETRIA: o que importa não é
  // a conta de fileiras cheias, é que NENHUMA fileira mistura uma preferência
  // com uma ação do aparelho — quem garante é `#shareAppTile` forçando fileira
  // nova por conta própria (`grid-column: 1`), então o aparelho nunca herda a
  // sobra de quem vem antes. Colocar o diagnóstico DEPOIS do aparelho, em vez
  // de antes, seria pior: o grupo do aparelho ganharia um TERCEIRO item, e
  // esse cairia sozinho numa fileira à parte — colado à fileira que a v1.7.6
  // pediu para ficar limpa.
  const diagnostico = ['testeTile'];
  const aparelho = ['shareAppTile', 'pacoteTile'];
  // O TOUR fecha a grade (v1.14.7): ele é preferência, não ação do aparelho nem
  // diagnóstico, e por isso vem DEPOIS do grupo do aparelho em vez de misturar.
  const tour = ['tourBtn'];
  checar(JSON.stringify(ordem) === JSON.stringify(projecao.concat(diagnostico, aparelho, tour)),
    'as ações do APARELHO são as ÚLTIMAS da grade, as PREFERÊNCIAS as primeiras, e o '
    + 'DIAGNÓSTICO entre as duas — ele não muda nada, só pergunta',
    JSON.stringify(ordem));
  // ===== A METADE ARITMÉTICA DESTA ASSERÇÃO SAIU (v1.9.9) =====
  //
  // Ela era `projecao.length % grade.cols === 0`, e valia enquanto a grade fosse
  // 6 + 3 em três colunas: ali "a costura cai numa borda de fileira" e "a metade
  // de cima é múltipla de três" davam a MESMA resposta. Com os dois tiles da
  // v1.9.9 são 8 + 3, e a primeira continua verdadeira enquanto a segunda deixou
  // de ser — quem a sustenta agora é o `grid-column: 1` do `#shareAppTile`, que
  // força a fileira nova e deixa o vão no fim das preferências.
  //
  // A ARITMÉTICA NÃO CONSEGUE EXPRESSAR ISSO, e reescrevê-la aqui seria pior que
  // removê-la: a pergunta é GEOMÉTRICA (nenhuma fileira mistura uma preferência
  // com uma ação do aparelho), e **os do aparelho são `hidden` neste contexto**
  // — sem ponte não há caixa a medir. Ela mora onde eles existem, no
  // `saida-de-audio-e-economia.test.mjs` (blocos A8/A9, pelo TOPO de cada caixa).
  // Fica a de cima, que é a que este arquivo consegue responder.

  // ---- O MODO DO APP É UM INTERRUPTOR QUE DESLIZA (v1.4.43) ----
  //
  // Pedido do operador: *"simplifique o design do agrupamento e botões de fácil
  // e avançado, eles estão com muitas camadas e tons de grupos. faça eles do
  // tipo toggle onde ele desliza de um lado para o outro, assim deixando mais
  // claro que está alternando de um para o outro"*.
  //
  // TRÊS METADES, e nenhuma basta sozinha:
  //
  // 1. O POLEGAR ANDA, medido no RENDERIZADO. É a metade que carrega o pedido —
  //    "desliza de um lado para o outro" — e é a que uma troca de classe passa
  //    sem cumprir: um `.active` novo aprova num teste de classe e continua
  //    imóvel na tela. Quem responde é a `transform` do `::before` do trilho,
  //    porque é ela que o compositor anima; ler a posição do BOTÃO não serviria,
  //    o botão nunca se mexe.
  // 2. OS BOTÕES NÃO TÊM FUNDO PRÓPRIO. Era essa a queixa das "camadas e tons":
  //    quatro tons empilhados (folha, cartão em destaque, superfície do botão,
  //    polegar) para uma escolha de duas posições. Sem esta asserção, acrescentar
  //    o polegar por cima do desenho antigo passaria na primeira e deixaria a
  //    pilha inteira de pé — com uma camada A MAIS.
  // 3. O `data-modo` SEGUE O MODO. É o estado que o CSS lê para decidir o lado;
  //    escrito só na abertura, o polegar ficaria parado no modo de ontem enquanto
  //    o `.active` (que o app já escrevia) diria o certo — as duas metades
  //    discordando, e só a errada visível.
  //
  // A caixa e a `transform` são lidas DEPOIS de assentar: a transição é de
  // 0,22 s, e um prazo fixo mediria o meio dela — prazo lido como veredito.
  const toggle = await pg.evaluate(async () => {
    const quadro = () => new Promise((r) => requestAnimationFrame(() => r()));
    const trilho = document.getElementById('appModeSeg');
    if (!trilho) return null;
    const polegar = () => getComputedStyle(trilho, '::before').transform;
    // Mesma disciplina do bloco da troca de modo: quem diz que a transição
    // acabou é `getAnimations()`, não um prazo nem duas amostras iguais — o
    // polegar fica PARADO no ponto de partida entre o clique e o primeiro
    // quadro da animação, e ali duas amostras iguais aprovam o lado de antes.
    const assentar = async () => {
      for (let volta = 0; volta < 8; volta++) {
        const anims = trilho.getAnimations ? trilho.getAnimations({ subtree: true }) : [];
        if (!anims.length) break;
        await Promise.all(anims.map((a) => a.finished.catch(() => {})));
        await quadro();
      }
      let ant = '', at = polegar();
      for (let i = 0; i < 30 && ant !== at; i++) { ant = at; await quadro(); at = polegar(); }
      return at;
    };
    const sonda = async (modo) => {
      trilho.querySelector('.fit-opt[data-mode="' + modo + '"]').click();
      const t = await assentar();
      const btns = [...trilho.querySelectorAll('.fit-opt')].map((b) => ({
        modo: b.dataset.mode,
        ativo: b.classList.contains('active'),
        // `backgroundColor` RENDERIZADO, e o teste é pelo ALFA: `none` computa
        // para `rgba(0, 0, 0, 0)`, e é a ausência de tinta que se quer provar —
        // um nome de token não diria se ele resolve para transparente.
        pintado: !/,\s*0\)$/.test(getComputedStyle(b).backgroundColor),
      }));
      return { modo: trilho.dataset.modo, polegar: t, btns };
    };
    const facil = await sonda('simple');
    const avancado = await sonda('full');
    return { facil, avancado };
  });
  if (!toggle) {
    checar(false, 'o seletor de modo do app existe na folha de Configurações');
  } else {
    checar(toggle.facil.polegar !== toggle.avancado.polegar,
      'o POLEGAR do seletor de modo ANDA de um lado para o outro — medido no '
      + '`transform` renderizado, que é o que uma troca de classe não cumpre',
      JSON.stringify([toggle.facil.polegar, toggle.avancado.polegar]));
    checar(!toggle.facil.btns.some((b) => b.pintado)
      && !toggle.avancado.btns.some((b) => b.pintado),
      'e os dois botões NÃO têm fundo próprio: o polegar é a única tinta do '
      + 'interruptor — eram quatro tons empilhados para uma escolha de duas posições');
    checar(toggle.facil.modo === 'simple' && toggle.avancado.modo === 'full',
      'e o `data-modo` do trilho SEGUE o modo em vigor — é por ele que o CSS '
      + 'decide o lado, e escrevê-lo só na abertura deixaria o polegar no modo de ontem',
      JSON.stringify([toggle.facil.modo, toggle.avancado.modo]));
    checar(toggle.facil.btns.find((b) => b.modo === 'simple').ativo
      && toggle.avancado.btns.find((b) => b.modo === 'full').ativo,
      'e a classe `.active` continua marcando o escolhido — ela carrega a COR do '
      + 'rótulo sobre o polegar, e três oráculos a leem');
  }

  // ---- O TRILHO MEDE A GRADE, E O RÓTULO É CENTRADO (v1.4.44) ----
  //
  // Relato do operador: *"verifique a largura total do seletor do modo, parece
  // não estar alinhado com os outros botões abaixo"* e *"centralize o título
  // 'modo do app'"*.
  //
  // A causa era um CARTÃO INVISÍVEL: a `.fade-row` pinta `--panel`, o mesmo tom
  // da folha, então ela não se via — o que se via era o `padding` dela recuando
  // o trilho 12,8px de cada lado (MEDIDO: 375,6px contra os 401,2px da grade,
  // numa viewport de 430). É a forma mais silenciosa deste defeito: nada está
  // errado na tela, só desalinhado, e o culpado não desenha nada.
  //
  // A CENTRALIZAÇÃO é medida no TEXTO PINTADO, por um `Range` sobre o nó de
  // texto — não na caixa do `<span>`, que é `stretch` e ocupa a linha inteira
  // nas duas versões: um teste da caixa passa com o rótulo colado à esquerda.
  // E não em `text-align`, que é ler de volta a regra que se acabou de escrever.
  //
  // O RÓTULO SOLTO SAIU na v1.7.2 e a palavra desceu para dentro das duas
  // metades. O que a v1.4.44 mediu do TRILHO fica (é a regra do cartão
  // invisível, e ela não mudou); o que ela media do TEXTO CENTRADO virou outra
  // asserção — a linha do modo não pode ter texto NENHUM fora do trilho, e as
  // duas metades têm de dizer a palavra. As duas metades juntas são o que
  // reprova quem apagar o rótulo sem pôr a palavra nos botões.
  const alinhamento = await pg.evaluate(() => {
    const linha = document.querySelector('.fade-row--modo');
    const trilho = document.getElementById('appModeSeg');
    const grade = document.querySelector('.qs-grade');
    if (!linha || !trilho || !grade) return null;
    const cx = (el) => { const r = el.getBoundingClientRect();
      return { l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width) }; };
    // "Fora do trilho" é qualquer texto da LINHA que não esteja dentro dele —
    // um `<span>` solto, e também um nó de texto cru, que um `querySelector`
    // não veria.
    let fora = '';
    for (const n of linha.childNodes) {
      if (n === trilho) continue;
      fora += (n.textContent || '').trim();
    }
    return {
      trilho: cx(trilho), grade: cx(grade), fora,
      rotulos: [...trilho.querySelectorAll('.fit-opt span')].map((s) => s.textContent.trim()),
    };
  });
  if (!alinhamento) {
    checar(false, 'a linha do modo do app e a grade existem na folha');
  } else {
    checar(alinhamento.trilho.l === alinhamento.grade.l
      && alinhamento.trilho.r === alinhamento.grade.r,
      'o trilho do modo mede EXATAMENTE a grade de tiles — um cartão invisível o '
      + 'recuava 12,8px de cada lado, e o que se via era só o desalinhamento',
      JSON.stringify([alinhamento.trilho, alinhamento.grade]));
    checar(alinhamento.fora === '',
      'e a linha do modo não tem TEXTO SOLTO: o rótulo "Modo do app" saiu na '
      + 'v1.7.2 e era o único texto sem controle desta folha',
      alinhamento.fora);
    checar(JSON.stringify(alinhamento.rotulos) === JSON.stringify(['Modo simples', 'Modo avançado']),
      'a palavra desceu para DENTRO de cada metade — sem esta, apagar o rótulo '
      + 'deixaria dois ícones sem nome',
      JSON.stringify(alinhamento.rotulos));
  }

  // ---- A VERSÃO E O PEDIR AJUDA NO CABEÇALHO, E O COPIAR SAIU ----
  //
  // Desde a v1.12.50 os dois moram no CABEÇALHO de Configurações — *"colocar o botão
  // de versão no topo, ao lado do título … apenas as letras … ao lado do botão de
  // fechar configurações, coloque um botão de apenas ícone"* —, e a faixa de dois
  // botões preenchidos (v1.8.65) saiu. O que este bloco guarda é o que fica de pé
  // dela: o número mora no botão de versão e não PINTA nada (é texto), o pedir ajuda
  // não pinta caixa, e o salvar do Registro continua só na Verificação. Medido na
  // cor RENDERIZADA: uma regra de fundo que não pegasse passaria num teste de classe.
  const rodape = await pg.evaluate(() => {
    const cab = document.querySelector('#fadePopup .popup-header');
    const v = document.getElementById('versaoBtn');
    const c = document.getElementById('contatoBtn');
    if (!cab || !v || !c) return null;
    const opaco = (el) => !/,\s*0\)$/.test(getComputedStyle(el).backgroundColor);
    return {
      noCabecalho: cab.contains(v) && cab.contains(c),
      pintam: [v, c, ...v.querySelectorAll('*')].filter(opaco).map((e) => e.id || e.className),
      copiar: !!document.getElementById('diagCopy'),
      // O `copiarTexto` FICA, e o consumidor dele também: o endereço da
      // transmissão é curto e existe para ser digitado noutro aparelho.
      copiarSobrevive: !!document.getElementById('castUrlCopy') && typeof copiarTexto === 'function',
      versaoDentro: v.contains(document.getElementById('appVersion')),
      // O REGISTRO SAIU DO RODAPÉ (v1.12.29): a porta dele é só a Verificação.
      salvarNaFaixa: !!document.getElementById('diagSave'),
      salvarNaVerificacao: !!document.querySelector('#testeSecao #testeSalvar'),
      faixaVelha: !!document.querySelector('.versao-faixa, .footer-diag, .diag-btn'),
    };
  });
  checar(rodape && rodape.noCabecalho && rodape.pintam.length === 0,
    'a versão e o pedir ajuda moram no CABEÇALHO de Configurações e nenhum dos dois PINTA fundo — a '
    + 'versão é só as letras, e o balão não é uma segunda caixa ao lado do ✕',
    rodape && JSON.stringify(rodape.pintam));
  checar(rodape && rodape.versaoDentro && !rodape.salvarNaFaixa && rodape.salvarNaVerificacao && !rodape.faixaVelha,
    'o número mora no botão de versão, a faixa velha não existe mais, e o salvar do Registro só na '
    + 'Verificação (v1.12.29: "agora vamos usar expressamente o método via verificador")',
    rodape && JSON.stringify(rodape));
  checar(rodape && !rodape.copiar,
    'o botão de COPIAR o Registro não existe mais — a área de transferência é o '
    + 'caminho que corta o texto no meio sem avisar, e o Registro só cresce');
  checar(rodape && rodape.copiarSobrevive,
    'mas o `copiarTexto` e o `.log-copy` FICAM, com o consumidor que os justifica: '
    + 'o endereço da transmissão, que é curto e existe para ser digitado noutro '
    + 'aparelho. Sem esta metade, apagar a função inteira passaria na de cima');

  // O QUE A v5.121 QUEBROU: o clique chamava uma função apagada. Um handler que
  // estoura não muda nada na tela — daí conferir o efeito (o pulso de
  // confirmação), e não só a ausência de erro. O alvo era o `#diagCopy` até a
  // v1.4.44; com ele fora, quem exerce o mesmo caminho é o outro `.log-copy`.
  //
  // O ENDEREÇO É SEMEADO no nó: quem o escreve no app é a enquete do
  // `mirrorEstado`, e sem transmissão no ar ele nasce vazio — o ouvinte volta
  // cedo, nada pulsa, e o oráculo culparia o botão pelo que é a ausência de um
  // cenário.
  //
  // E A FOLHA DELE É ABERTA: `pulsar` volta cedo em botão fora da tela
  // (`visivelNaTela`, que recusa o que está dentro de um `.popup-backdrop` sem
  // `.open`), e o bloco da transmissão mora no `#castPopup`. Sem isto o oráculo
  // mediria a AUSÊNCIA do cenário e culparia o botão. Ela é fechada logo depois
  // — as medições seguintes contam com a tela limpa.
  await pg.evaluate(() => {
    const folha = document.getElementById('castPopup');
    folha.classList.add('open');
    for (let el = document.getElementById('castUrlCopy'); el && el !== folha; el = el.parentElement) {
      el.hidden = false;
      if (getComputedStyle(el).display === 'none') el.style.removeProperty('display');
    }
    document.getElementById('castUrl').textContent = 'http://192.168.0.9:8080';
    document.getElementById('castUrlCopy').click();
  });
  await pg.waitForTimeout(300);
  const pulsou = await pg.$eval('#castUrlCopy', (el) => el.classList.contains('btn-pulso'));
  checar(pulsou, 'o botão de copiar do app responde ao toque (o endereço da transmissão)');
  const copiado = await pg.evaluate(() => navigator.clipboard.readText().catch(() => ''));
  checar(copiado.includes('192.168.0.9'),
    'e o texto foi de fato para a área de transferência — o pulso é a resposta na '
    + 'tela, e sozinho ele passaria com o `copiarTexto` sem efeito nenhum');
  await pg.evaluate(() => document.getElementById('castPopup').classList.remove('open'));
  await pg.waitForTimeout(250);

  // ==========================================================================
  // NÃO EXISTE ALERTA FLUTUANTE (v5.207) — e este é o oráculo da regra.
  //
  // O app já removeu um toast uma vez, e no lugar dele nasceu `avisar()`, cujo
  // próprio comentário afirmava "não flutua". O CSS dizia `position: fixed;
  // top: .5rem; z-index: 400`: era um toast com outro nome, e 35 pontos do app
  // respondiam por ele — sempre no topo da tela, para toques dados no rodapé,
  // no meio de uma lista ou dentro de uma folha aberta.
  //
  // Sem um teste, a terceira encarnação nasce na primeira vez que alguém
  // precisar responder a uma ação e não achar onde. A régua aqui é estrutural,
  // não de nome: **nenhum elemento fixo por cima da interface que não seja uma
  // folha/cortina/diálogo** — porque o próximo toast pode se chamar qualquer
  // coisa.
  // ==========================================================================
  await pg.evaluate(() => document.getElementById('fadePopupClose').click());
  await pg.waitForTimeout(250);

  // ---- A OUTRA METADE DA REGRA DE ORIGEM: as de BAIXO continuam subindo ----
  // Sem ela isto deixaria de ser "a gaveta entra pela borda do botão" e viraria
  // "toda folha nasce no teto" — e a metade que PROVA a regra é justamente a
  // que não mudou. Os botões destas duas moram na barra de controles, na base.
  for (const [abrir, sel, nome] of [
    [() => openPlPopup(), '#plPopup', 'a playlist'],
    // (O Histórico e as janelas da Tela e do Transferir subiam da base até a
    // v1.12.48; hoje são SEÇÕES de Configurações, que desce do teto.)
  ]) {
    await pg.evaluate(abrir);
    const g = await gaveta(sel);
    checar(g.base === 0 && g.topo > 0,
      nome + ' continua SUBINDO da base — o botão dela mora na barra de baixo', g);
    checar(/^\S+ \S+ 0px 0px$/.test(g.raio),
      'e com os cantos arredondados EM CIMA, do lado por onde ela sai', g.raio);
    await pg.evaluate((s2) => document.querySelector(s2).classList.remove('open'), sel);
    await pg.waitForTimeout(250);
  }

  checar(await pg.evaluate(() => typeof avisar === 'undefined'),
    'a função da faixa flutuante não existe mais');
  checar(await pg.$('#saveHint') === null, 'e nem o elemento dela');

  const flutuantes = await pg.evaluate(() => {
    // Os fixos LEGÍTIMOS: as folhas e o diálogo (que tomam o foco e pedem um
    // toque), a cortina do Modo Fácil, o próprio modo, e a barra de baixo.
    // O DIÁLOGO DO APP entra na lista: ele não é uma faixa que passa — toma o
    // foco, escurece o resto e exige um toque. É o canal do único caso sem
    // interface de origem (um compartilhamento que chega de fora e falha
    // inteiro); ver `registrarShareNativo`.
    // O VÉU DA GAVETA DOS CRONOGRAMAS (v1.12.54) também: ele não pinta nada e só
    // existe com a gaveta ou o menu do Cronograma abertos, para engolir o toque
    // de fora — sem ele esse toque projetaria a linha de baixo.
    // A PÍLULA DE VOLUME (v1.13.57) entra pelo mesmo motivo do véu: ela não é uma faixa que
    // passa por cima da interface — é um aviso de 1,5 s que a tecla física acende, mora no
    // `body` fora de qualquer barra e nasce `visibility: hidden`. A camada 350 é necessária
    // para ela aparecer sobre a tela do Modo Fácil e sobre a janela da Biblioteca.
    // (O CARTÃO DE VOLUME DA ABERTURA saiu na v1.14.71 com a seção "Inicialização", e a
    // classe dele saiu desta lista no mesmo lote: a varredura existe para a PRÓXIMA camada
    // fixa não passar sem alguém escrevê-la aqui.)
    const OK = ['popup-backdrop', 'popup-sheet', 'simple', 'simple-veil', 'bottombar',
      'appDialog', 'dialog-card', 'tab-ghost', 'crono-veu', 'vol-pill'];
    const achados = [];
    document.querySelectorAll('body *').forEach((el) => {
      const cs = getComputedStyle(el);
      if (cs.position !== 'fixed') return;
      const z = parseInt(cs.zIndex, 10) || 0;
      if (z < 100) return;                       // não disputa com o conteúdo
      const cls = el.className.toString();
      if (OK.some((k) => cls.includes(k) || (el.id || '').includes(k))) return;
      achados.push((el.id || cls || el.tagName).slice(0, 40));
    });
    return achados;
  });
  checar(flutuantes.length === 0,
    'nenhuma camada flutuante sobrou por cima da interface' + (flutuantes.length ? ' (achei: ' + flutuantes.join(', ') + ')' : ''));

// ── NENHUM CONTORNO, MEDIDO NO RENDERIZADO (v5.267) ──────────────────────
// A metade que faltava, e ela é a que o operador encontrou primeiro: *"os
// botões agora estão usando o sistema de sombras nativo padrão do sistema, isso
// está criando um contorno bicolor no geral nos botões que foi removido as
// linha de borda"*.
//
// `tools/tokens.test.mjs` varre a FONTE e prova que nenhuma regra NOSSA desenha
// contorno. Isso não basta, e o primeiro corte da v5.267 provou por quê: **o
// padrão do navegador não é "sem borda"**. A folha do UA dá a todo `<button>`
// um `border: 2px outset` e a todo campo um `2px inset` — e `outset` é um
// bisel, isto é, DUAS cores. Tirar a nossa declaração não removia borda
// nenhuma; deixava passar a dele. Um oráculo de fonte é estruturalmente cego
// para isso, porque o defeito é a AUSÊNCIA de uma declaração.
//
// A varredura é do computado, sobre as telas que o arquivo já abriu, e conta
// só o que DESENHA: largura > 0 com cor não transparente. Os dois desenhos de
// borda do app são pseudo-elementos (`.dl-ring::before`, o ✓ do seletor), e
// `querySelectorAll` não os alcança — eles ficam de fora sem precisar de
// exceção.
//
// A ÚNICA EXCEÇÃO NOMEADA é o campo de busca (v1.5.5), pedido do operador:
// *"abra uma única exceção ao conceito de sem bordas do app, para poder fazer a
// caixa de texto da busca … branca com a borda em cinza"*. Ela é nomeada aqui e
// no `tokens.test.mjs`, pelo ID, e é o NOME que a mantém única — não há regra
// que a próxima borda possa alegar cumprir. O que a borda faz e por que ela é
// necessária tem asserção PRÓPRIA no bloco do tom desta folha; aqui ela só sai
// da varredura.
try {
  const contornos = await pg.evaluate(async () => {
    const achados = new Set();
    const varrer = () => {
      for (const el of document.querySelectorAll('*')) {
        if (el.id === 'hymnSearchInput') continue;
        // A SEGUNDA, pelo NOME também (v1.14.81): o campo do Editar mídia
        // veste a mesma borda, a pedido — `.lib-search` dentro de `.sorteio-campo`.
        if (el.matches('.sorteio-campo .lib-search')) continue;
        // A MOLDURA DA BIBLIOTECA (v1.5.9): a autoridade que o operador deu é
        // um ESCOPO, e é ele que sai da varredura — a lista do acervo e o que
        // vive dentro dela. Uma borda em qualquer outro lugar continua
        // reprovando. (O `tokens.test.mjs` cobra o mesmo escopo na FONTE.)
        if (el.closest('.acervo')) continue;
        const c = getComputedStyle(el);
        const w = ['Top', 'Right', 'Bottom', 'Left'].map((s) => parseFloat(c['border' + s + 'Width']) || 0);
        if (!w.some((x) => x > 0)) continue;
        if (/rgba\(0, 0, 0, 0\)/.test(c.borderTopColor)) continue;
        achados.add((el.tagName.toLowerCase() + '.' + [...el.classList].join('.')).slice(0, 48)
          + ' → ' + w[0] + 'px ' + c.borderTopStyle);
      }
    };
    // As telas em que moram os controles — é aqui que a cobertura mora, e é por
    // isso que o caso ABRE cada uma em vez de medir só a inicial: os botões que
    // o operador viu (transporte, mixer) e os que só existem numa aba
    // (segmentados, chips, campos das Ferramentas) nunca estão na mesma tela.
    setAppMode('full'); varrer();
    // AS TELAS VIRARAM FOLHAS (v1.5.0): o app tem um lugar — o Cronograma — e
    // duas janelas sobre ele. A varredura abre as duas, porque os controles que
    // só existem numa delas (a grade da Bíblia, os segmentados e campos das
    // Ferramentas) continuam sendo a cobertura que este caso existe para ter.
    for (const abrir of [abrirBiblia, abrirFerramentas]) {
      try { abrir(); } catch (e) { /* porta que não existe neste bundle */ }
      await new Promise((r) => setTimeout(r, 60));
      varrer();
      try { fecharBiblia(); fecharFerramentas(); } catch (e) { /* idem */ }
      await new Promise((r) => setTimeout(r, 260));
    }
    // AS FERRAMENTAS ABREM NUMA GRADE (v1.13.3): o que a varredura de cima viu é só
    // a grade, e os controles de cada ferramenta só existem com ela aberta — cada
    // uma é aberta e varrida, e o Sorteio também com os "Números" ligados.
    for (const id of ['clock', 'stopwatch', 'timer', 'msg', 'draw']) {
      try { abrirFerramenta(id); } catch (e) { /* idem */ }
      await new Promise((r) => setTimeout(r, 60));
      varrer();
    }
    try {
      const k = draw.kind;
      drawSetKind(k === 'number' ? 'text' : 'number');
      await new Promise((r) => setTimeout(r, 60));
      varrer();
      drawSetKind(k);
      fecharFerramentas();
    } catch (e) { /* idem */ }
    await new Promise((r) => setTimeout(r, 260));
    openHymnSearch(false); await new Promise((r) => setTimeout(r, 400)); varrer();
    closeHymnSearch(); await new Promise((r) => setTimeout(r, 100));
    openFadePopup(); await new Promise((r) => setTimeout(r, 150)); varrer();
    // AS SEÇÕES DE CONFIGURAÇÕES (v1.12.48) nascem com botões novos — o
    // chevron sem caixa e o Cancelar da Verificação — e o padrão do navegador
    // é o bisel: cada uma é varrida aberta.
    for (const s of ['tela', 'pacote', 'edicao', 'hist', 'teste']) {
      trocarSecao(s, { animar: false }); await new Promise((r) => setTimeout(r, 60)); varrer();
    }
    recolherSecao({ animar: false });
    setAppMode('simple'); await new Promise((r) => setTimeout(r, 100)); varrer();
    setAppMode('full');
    return [...achados];
  });
  checar(contornos.length === 0,
    'e nenhum elemento RENDERIZADO desenha borda — nem a que o navegador põe '
    + 'sozinha em todo <button>',
    contornos.join('\n        '));
} catch (e) {
  checar(false, 'a varredura de contorno terminou sem exceção (' + (e && e.message) + ')');
}

  // E O CONTRÁRIO — os canais in-place existem. Sem esta metade, apagar o
  // feedback inteiro passaria no teste acima.
  const canais = await pg.evaluate(() => ({
    linha: typeof notaNoItem === 'function',
    botao: typeof pulsar === 'function',
    pasta: typeof statusPasta === 'function',
    // `falarNoOta` desde a v5.245: o rótulo de versão deixou de ser o alvo
    // (ele voltou a ser só um indicador) e quem responde é o botão de
    // atualização, no mesmo rodapé. O canal continua sendo o mesmo idioma —
    // a resposta nasce onde o toque nasceu.
    ota: typeof falarNoOta === 'function',
  }));
  checar(canais.linha && canais.botao && canais.pasta && canais.ota,
    'e os canais que responderam no lugar dela estão de pé (linha, botão, pasta, botão de atualização)');

  // ---- O EMPILHAMENTO DOS POPUPS ANINHADOS -------------------------------
  //
  // Um popup que abre DE DENTRO de outro precisa de um degrau próprio de
  // z-index: com o mesmo valor, quem decide é a ordem do documento, e esse
  // acaso já cobriu um popup por inteiro mais de uma vez neste arquivo. O
  // sintoma nunca é "está por baixo" — é "o toque não faz nada", ou, no caso
  // do leitor de QR, uma câmera acesa e imagem nenhuma na tela.
  //
  // O `controle.css` pedia atenção num comentário, e o comentário não bastou:
  // o leitor de QR nasceu no 200 padrão, um degrau ABAIXO da folha do espelho
  // que o abre. Por isso a regra virou asserção — ela custa três linhas e
  // pega uma classe inteira de defeito que só aparece em aparelho.
  const ANINHADOS = [
    // (Nenhum par hoje. O `songMenuPopup`/`folderPopup` saiu na v5.254 com o
    // seletor de pastas; o `castPopup`/`mirrorPopup` na v5.196, com a folha de
    // "Ajustes avançados"; o `mirrorPopup`/`qrPopup` na v5.185, com o leitor de
    // QR. A lista fica VAZIA de propósito: o próximo popup que abrir de dentro
    // de outro entra aqui numa linha, e é essa linha que impede o defeito de
    // voltar.)
  ];
  // (A regra
  // continua valendo para todo popup aninhado que existir — foi ela que pegou o
  // leitor nascendo um degrau ABAIXO da folha que o abria, com o sintoma sendo
  // uma câmera acesa e imagem nenhuma.)
  const z = await pg.evaluate((pares) => pares.map(([pai, filho]) => {
    const v = (id) => {
      const e = document.getElementById(id);
      return e ? parseInt(getComputedStyle(e).zIndex, 10) || 0 : NaN;
    };
    return { pai, filho, zPai: v(pai), zFilho: v(filho) };
  }), ANINHADOS);
  z.forEach((p) => {
    checar(p.zFilho > p.zPai,
      'o popup `' + p.filho + '` fica ACIMA do `' + p.pai + '`, de onde ele abre'
      + ' (' + p.zFilho + ' > ' + p.zPai + ')');
  });

  // Um `#rrggbb` de token vira o `rgb(...)` que o `getComputedStyle` devolve —
  // as asserções comparam o RENDERIZADO com o token resolvido, nunca com um
  // literal copiado para cá. (Ele mora acima dos dois blocos que o usam: era
  // declarado no segundo, e o primeiro passou a precisar dele na v5.224.)
  const paraRgb = (hex) => {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
    return m ? 'rgb(' + parseInt(m[1], 16) + ', ' + parseInt(m[2], 16) + ', ' + parseInt(m[3], 16) + ')' : hex;
  };

  // ---- A SEÇÃO DE CONEXÃO SEGUE O PADRÃO DO APP (v5.175) -----------------
  //
  // O `tools/tokens.test.mjs` prova que nenhum `var(--x)` aponta para um token
  // inexistente; este prova o efeito RENDERIZADO, que é o que o operador vê.
  // Os dois botões da folha "Conectar uma tela" pediam `var(--radius-md)` — um
  // token que nunca existiu —, e um `var()` inválido sem fallback computa para
  // o valor INICIAL da propriedade: eram os únicos cantos retos de um app
  // inteiro arredondado, na primeira tela do recurso mais novo.
  const padrao = await pg.evaluate(() => {
    const cast = document.getElementById('castPopup');
    if (cast) cast.classList.add('open');
    const raio = (sel) => {
      const el = document.querySelector(sel);
      return el ? parseFloat(getComputedStyle(el).borderTopLeftRadius) : NaN;
    };
    const cor = (sel, prop) => {
      const el = document.querySelector(sel);
      return el ? getComputedStyle(el)[prop] : '';
    };
    // AS DUAS FORMAS DE CONECTAR SÃO BOTÕES IRMÃOS (v5.226) — a segunda era um
    // interruptor. O que se mede aqui é que elas são a MESMA peça desligadas
    // (mesmo raio, mesmo preenchimento) e peças DIFERENTES ligadas, porque o
    // estado é a única coisa que as separa.
    const net = document.getElementById('castNetBtn');
    const fundoNet = () => getComputedStyle(net).backgroundColor;
    const netOff = net ? fundoNet() : '';
    if (net) net.classList.add('ligado');
    const netOn = net ? fundoNet() : '';
    if (net) net.classList.remove('ligado');
    const r = {
      // O RAIO É DO ENVELOPE, e o do botão é PARCIAL desde a v1.8.89: com o `?`
      // dentro dele, `.cast-acao` arredonda só o lado esquerdo (o direito é
      // reto, para os dois formarem UMA peça). `borderRadius` devolveria a
      // forma abreviada de quatro cantos e a comparação com o interruptor
      // reprovaria o desenho correto.
      acao: raio('.cast-acao-linha'), interruptor: raio('#castNetBtn'), endereco: raio('.cast-addr'),
      netOff, netOn,
      liveFill: getComputedStyle(document.documentElement).getPropertyValue('--live-fill').trim(),
      // E O PREENCHIMENTO TAMBÉM É DO ENVELOPE. Dois irmãos numa peça só não
      // podem cada um pintar o próprio fundo — a costura entre eles apareceria
      // no primeiro estado em que os dois divergissem —, então a superfície
      // subiu para `.cast-acao-linha` e o botão herda a tinta do TEXTO. Ler o
      // fundo do botão aqui devolve `transparent`, que é o desenho CERTO.
      acaoFundo: cor('.cast-acao-linha', 'backgroundColor'),
      acaoTexto: cor('.cast-acao', 'color'),
      // O valor do token, resolvido pelo navegador — a asserção compara o
      // RENDERIZADO com ele, e não com um literal copiado para cá.
      accentFill: getComputedStyle(document.documentElement).getPropertyValue('--accent-fill').trim(),
      onAccent: getComputedStyle(document.documentElement).getPropertyValue('--on-accent').trim(),
    };
    if (cast) cast.classList.remove('open');
    return r;
  });
  checar(padrao.acao > 0 && padrao.interruptor > 0,
    'os dois botões da folha de conectar são arredondados como o resto do app'
    + ' (' + padrao.acao + 'px / ' + padrao.interruptor + 'px)');
  checar(padrao.acao === padrao.interruptor && padrao.netOff === padrao.acaoFundo,
    'e DESLIGADOS eles são a mesma peça — mesmo raio, mesmo preenchimento',
    padrao.netOff + ' × ' + padrao.acaoFundo);
  // v5.267: o contorno vermelho virou PREENCHIMENTO vermelho. O que a asserção
  // afirma não mudou de sentido — ligada, a peça troca de cor e passa a vestir a
  // família do "está no ar" —, e continua sendo lida do token, não de um literal.
  checar(padrao.netOn !== padrao.netOff && padrao.netOn === paraRgb(padrao.liveFill),
    'LIGADA, a transmissão troca o preenchimento pelo VERMELHO de "no ar"'
    + ' (' + padrao.netOn + ')');

  // ---- E A FOLHA CRESCE EM VEZ DE SALTAR (v5.226) ------------------------
  //
  // O bloco do endereço aparece e some com a transmissão. Medido aqui pelo que
  // decide o salto: a ALTURA do bloco com e sem a classe que o abre. Recolhido
  // ele tem de valer zero — se um dia alguém trocar o `grid-template-rows` por
  // um `display: none`, o número continua zero mas a transição morre, e é por
  // isso que a segunda metade da asserção pergunta pela propriedade.
  const cresce = await pg.evaluate(async () => {
    const cast = document.getElementById('castPopup');
    cast.classList.add('open');
    const bloco = document.getElementById('castLive');
    bloco.classList.remove('aberto');
    const fechado = bloco.getBoundingClientRect().height;
    bloco.classList.add('aberto');
    // A ESPERA É A PRÓPRIA AFIRMAÇÃO: medir no mesmo turno devolveria zero
    // justamente PORQUE a altura é animada (a transição começa em 0fr). O
    // primeiro rascunho deste caso reprovou por isso, e a leitura certa é que
    // ele estava medindo o quadro inicial de uma animação que existe.
    await new Promise((r) => setTimeout(r, 420));
    const aberto = bloco.getBoundingClientRect().height;
    bloco.classList.remove('aberto');
    cast.classList.remove('open');
    return { fechado, aberto, transicao: getComputedStyle(bloco).transitionProperty };
  });
  checar(cresce.fechado < 1 && cresce.aberto > 20,
    'o bloco do endereço vale ZERO recolhido e tem altura aberto ('
    + cresce.fechado.toFixed(1) + 'px → ' + cresce.aberto.toFixed(1) + 'px)');
  checar(/grid-template-rows/.test(cresce.transicao),
    'e o que muda entre os dois é uma propriedade ANIMÁVEL — a folha cresce, não salta',
    cresce.transicao);
  checar(padrao.endereco > 0,
    'e o bloco do endereço também (raio ' + padrao.endereco + 'px)');

  // ---- E O ÂMBAR É O DA PALETA, NO PAPEL CERTO (v5.184) -----------------
  //
  // `--accent` e `--accent-fill` têm valores diferentes de propósito: o
  // primeiro é claro (para ser TEXTO sobre fundo escuro) e o segundo é escuro
  // (para RECEBER texto). Trocá-los não quebra nada de forma visível no CI —
  // sai um botão âmbar-claro com texto quase branco por cima, abaixo do piso
  // de contraste, e só um par de olhos no aparelho notaria. Daí a asserção.
  checar(padrao.acaoFundo === paraRgb(padrao.accentFill)
    && padrao.acaoTexto === paraRgb(padrao.onAccent),
    'o botão principal da folha é preenchido em --accent-fill com --on-accent por cima'
    + ' (' + padrao.acaoFundo + ' / ' + padrao.acaoTexto + ')');

  // ---- O ÍCONE DE CONECTAR DIZ "HÁ TELA RECEBENDO" (v5.176) --------------
  //
  // Ele tomou o lugar do cartão do espelho na barra de notificações — aquele
  // não pode ser removido (um serviço em primeiro plano é obrigado a ter uma
  // notificação, e é ele que mantém o espelho no ar com o app minimizado), mas
  // foi para `IMPORTANCE_MIN` e saiu da barra de status. Se o ícone não
  // acender, o operador fica sem NENHUM sinal de que há telas na rede — a troca
  // teria piorado o que veio consertar.
  //
  // Mesma classe do telão (`.connected`), de propósito: uma convenção só para
  // um fato só.
  const cast = await pg.evaluate(() => {
    const btn = document.getElementById('pvCastBtn');
    if (!btn) return { achou: false };
    const antes = mirrorEstado;
    const ler = () => { renderCastBtn(); return btn.classList.contains('connected'); };
    mirrorEstado = null;
    const desligado = ler();
    mirrorEstado = { ligado: true, telas: [] };
    const semTela = ler();
    mirrorEstado = { ligado: true, telas: [{ rotulo: 'A' }, { rotulo: 'B' }] };
    const comTelas = ler();
    const dica = btn.title;
    mirrorEstado = antes;
    renderCastBtn();
    return { achou: true, desligado, semTela, comTelas, dica };
  });
  checar(cast.achou, 'o ícone de conectar existe na preview');
  checar(cast.achou && !cast.desligado,
    'com o espelho desligado ele fica apagado');
  checar(cast.achou && !cast.semTela,
    'ligado e sem ninguém recebendo, também — "no ar" é ter alguém do outro lado');
  checar(cast.achou && cast.comTelas,
    'e com telas da rede recebendo ele acende, como acende com um telão');
  checar(cast.achou && /rede/i.test(cast.dica || ''),
    'e a dica do botão diz quantas são', cast.dica);

  // ---- O ECO DO TRANSPORTE (v5.162) --------------------------------------
  //
  // Quando a projeção são as telas da rede, a resposta de verdade de um botão
  // do transporte está a ~1 s de distância — e um botão que fica um segundo sem
  // responder é lido como botão que não funcionou: o operador toca de novo, e o
  // comando vai duas vezes. O eco é o "recebi" imediato.
  //
  // O caso trava as duas metades da decisão. A primeira é que ele APAREÇA; a
  // segunda, e é a que se perde numa refatoração, é que ele NÃO troque o
  // conteúdo do botão — o `.btn-pulso`, que é o outro sinal do app, esconde o
  // filho para pôr um ✓ no lugar, e fazer isso com o ▶ apagaria justamente o
  // ícone que carrega o estado do transporte.
  //
  // O CENÁRIO PRECISA DE UMA CENA (v1.8.52), e não é conveniência do oráculo: o
  // ▶ passou a APAGAR sem nada escolhido (a régua da v1.8.50, "o que não tem
  // função agora é apagado"), e um botão `disabled` engole o `click()` — o eco
  // não sairia, e o oráculo estaria medindo a guarda em vez do eco. Com a fila
  // vazia o transporte INTEIRO está apagado por construção, que é o app sendo
  // coerente; o eco existe para o toque que TEM resposta a esperar.
  const eco = await pg.evaluate(async () => {
    const b = document.getElementById('playpause');
    if (!b) return { achou: false };
    const m = await AVDB.addMedia(new Blob([new Uint8Array(8)], { type: 'audio/mpeg' }),
      { name: 'ECO', type: 'audio/mpeg', kind: 'audio', list: 'playlist' });
    await load();
    await send(m.id);
    await new Promise((r) => setTimeout(r, 300));
    if (b.disabled) return { achou: true, apagado: true };
    b.click();
    const glifo = b.querySelector('.msym');
    const visivel = glifo ? getComputedStyle(glifo).visibility : 'sem glifo';
    const tem = b.classList.contains('btn-eco');
    // v5.267: o anel virou `box-shadow` — a folha não tem mais uma única
    // declaração de contorno, e ele era a última que sobrava fora de um desenho.
    // O que se mede continua sendo "há um anel desenhado", não como ele é feito.
    const anel = tem ? getComputedStyle(b, '::before').boxShadow : '';
    await new Promise((r) => setTimeout(r, 700));
    const saiu = !b.classList.contains('btn-eco');
    // A LIMPEZA É PARTE DO CENÁRIO, não higiene: este arquivo é UM oráculo com
    // dezenas de blocos sobre a MESMA página, e uma linha a mais na fila faz o
    // bloco do "tirar da fila", lá adiante, mirar a linha errada. MEDIDO na
    // escrita — sem estas quatro linhas ele reprovava, e reprovava também
    // contra o código de ontem, que é como se soube que a culpa era daqui.
    await AVDB.listRemove('playlist', m.id);
    if (typeof stopClear === 'function') await stopClear();
    await load();
    return { achou: true, tem, visivel, anel, sumiu: saiu };
  });
  checar(eco.achou && !eco.apagado && eco.tem,
    'um toque no transporte responde na hora (classe `btn-eco`)',
    JSON.stringify(eco));
  checar(eco.visivel === 'visible',
    'e o eco NÃO esconde o ícone do botão — ele é anel, não ✓', eco.visivel);
  checar(!!eco.anel && eco.anel !== 'none', 'o anel do eco é de fato desenhado', eco.anel);
  checar(eco.sumiu, 'e ele sai sozinho, sem deixar o botão marcado');

  // ---- O CARROSSEL DE ABAS SAIU, E A AUSÊNCIA É A ASSERÇÃO (v1.5.0) ------
  //
  // Ele existiu da v5.193 até aqui, e custou QUATRO correções do mesmo
  // mecanismo — a última reescreveu o ciclo de toque inteiro porque o
  // navegador cancelava o fluxo de `pointer*` no primeiro scroller do caminho.
  // Com o Cronograma virando a tela única não há para onde deslizar: a Bíblia
  // é uma FOLHA, e abrir uma janela não é um passo lateral.
  //
  // A asserção é uma AUSÊNCIA, e ausência não tem sintoma de tela: o que ela
  // pega é o mecanismo voltando por engano — um ouvinte de `touchmove` que
  // sobrevivesse a esta limpeza roubaria o eixo horizontal da lista inteira,
  // e o que se veria é a rolagem vertical falhando de vez em quando. Daí medir
  // o COMPORTAMENTO com um toque de verdade (CDP), e não a ausência do símbolo.
  const cdp = await ctx.newCDPSession(pg);
  const deslizar = async (x0, y0, dx) => {
    const p = (x, y) => [{ x, y, radiusX: 6, radiusY: 6, force: 1, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: p(x0, y0) });
    for (let i = 1; i <= 6; i++) {
      await cdp.send('Input.dispatchTouchEvent',
        { type: 'touchMove', touchPoints: p(x0 + (dx * i) / 6, y0) });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await pg.waitForTimeout(120);
  };
  const semCarrossel = await pg.evaluate(() => {
    setAppMode('full');
    closeFadePopup();
    fecharBiblia(); fecharFerramentas();
    const m = document.querySelector('main');
    const r = m.getBoundingClientRect();
    return {
      // A máquina de abas não existe mais em lugar nenhum do módulo.
      sobrouSwitch: typeof switchTab !== 'undefined',
      sobrouFaixa: !!document.querySelector('.tabs'),
      x: r.x + r.width / 2, y: r.y + Math.min(r.height / 2, 160),
    };
  });
  checar(!semCarrossel.sobrouSwitch && !semCarrossel.sobrouFaixa,
    'a faixa de abas e o `switchTab` que ela movia não existem mais — o app tem '
    + 'UM lugar e duas folhas', JSON.stringify(semCarrossel));
  await deslizar(semCarrossel.x + 90, semCarrossel.y, -160);
  const depoisDoDeslize = await pg.evaluate(() => ({
    biblia: bibliaAberta(), ferramentas: ferramentasAbertas(),
    biblioteca: document.getElementById('hymnSearchPopup').classList.contains('open'),
  }));
  checar(!depoisDoDeslize.biblia && !depoisDoDeslize.ferramentas && !depoisDoDeslize.biblioteca,
    'e deslizar sobre a lista não abre NADA: o eixo horizontal voltou a ser da '
    + 'lista, que é de quem ele sempre foi', JSON.stringify(depoisDoDeslize));

  // ---- OS DOIS TEMAS, E O PALCO QUE NÃO SEGUE NENHUM (v5.192) ------------
  //
  // O tema claro é um DELTA sobre o escuro (`:root[data-tema="claro"]` em
  // tokens.css). Três coisas podem quebrar nessa montagem sem que nada
  // reclame, e as três estão travadas aqui:
  //
  // 1. **O PALCO seguir o tema.** `--stage-*`, `--wallpaper` e
  //    `--lyrics-frame-bg` moram num bloco à parte de propósito: o Display não
  //    tem tema (ele nunca escreve o atributo), mas a PREVIEW do Controle roda
  //    no documento que TEM — e ela existe para espelhar o telão. Bastaria
  //    alguém redeclarar `--stage-bg` dentro do bloco claro para a preview
  //    parar de mostrar o que a TV mostra, e nenhum outro teste veria isso.
  // 2. **A superfície não INVERTER dentro do cartão.** A regra ("flutua sobre
  //    a página, afunda dentro do cartão") virou token na v5.192 justamente
  //    para poder mudar de tema; escrita errada, o tema claro herdaria o
  //    recesso de 24% de preto do escuro e todo cartão viraria um bloco cinza.
  // 3. **A escolha não sobreviver à recarga.** Ela é lida do `localStorage`
  //    ANTES do primeiro quadro (mesma razão do modo do app); um erro aí
  //    aparece como um flash escuro a cada abertura, que é exatamente o tipo
  //    de coisa que ninguém reporta e todo mundo aguenta.
  const tema = await pg.evaluate(() => {
    const raiz = document.documentElement;
    const meta = document.getElementById('temaMeta');
    const ler = () => {
      const s = getComputedStyle(raiz);
      const v = (t) => s.getPropertyValue(t).trim();
      // Um cartão de verdade, para ver a superfície AFUNDADA em vigor.
      const cartao = document.querySelector('.fade-row');
      const sc = cartao ? getComputedStyle(cartao) : null;
      // E O PALCO PINTADO, não só os tokens dele (v5.218).
      //
      // A versão anterior comparava QUATRO NOMES de token, e o defeito passou
      // por baixo dela: os tokens do palco estavam certos, e as REGRAS do palco
      // apontavam para tokens de TEMA (`--brand`, `--live-strong`, `--bg`,
      // `--accent-glow`). No tema claro, o título do slide de capa da preview
      // era desenhado em denim escuro sobre o preto — 2,73:1, ilegível, e foi
      // assim que o operador o encontrou.
      //
      // Perguntar pela COR COMPUTADA de cada camada fecha a classe inteira: não
      // importa por qual token ela chegou, ela tem de ser a mesma nos dois
      // temas. As classes são as que o app de fato escreve (`cover`,
      // `mode-chrono chrono-over`, `mode-draw draw-rolling`) e são desfeitas na
      // mesma linha — o que se mede é a folha, não o estado da tela.
      const cor = (sel) => getComputedStyle(document.querySelector(sel)).color;
      const comClasse = (host, classes, sel) => {
        const h = document.querySelector(host);
        h.classList.add(...classes);
        const c = cor(sel);
        h.classList.remove(...classes);
        return c;
      };
      const palcoPintado = [
        comClasse('#pvLyricsContent', ['cover'], '#pvLyricsLine'),
        comClasse('#pvLyricsContent', ['cover'], '#pvLyricsNum'),
        comClasse('#pvLyricsContent', ['cover'], '#pvLyricsAux'),
        cor('#pvLyricsLine'), cor('#pvLyricsAux'),
        cor('#pvTextMain'), cor('#pvTextSub'),
        comClasse('#pvTextContent', ['mode-chrono', 'chrono-over'], '#pvTextMain'),
        comClasse('#pvTextContent', ['mode-draw', 'draw-rolling'], '#pvTextMain'),
        getComputedStyle(document.querySelector('.pv-lyrics-bg')).backgroundColor,
      ].join(' · ');
      return {
        bg: v('--bg'), texto: v('--text'), accent: v('--accent'), fill: v('--accent-fill'),
        palco: v('--stage-bg') + '|' + v('--stage-text') + '|' + v('--wallpaper')
          + '|' + v('--lyrics-frame-bg'),
        palcoPintado,
        superficie: v('--surface'),
        afundada: sc ? sc.getPropertyValue('--surface').trim() : '',
        barra: meta ? meta.getAttribute('content') : '',
      };
    };
    const escuro = ler();
    // O TEMA VIROU UM TILE que ALTERNA (v1.4.38): não há mais dois segmentos
    // para escolher um, há um botão que vai para o outro estado. O toque é o
    // mesmo do operador, e o `data-estado` é o que a pintura escreve.
    //
    // DOIS ESTADOS desde a v1.8.64 (o automático saiu): o app nasce no ESCURO,
    // que é a ausência da chave, e o primeiro toque é exatamente a transição
    // que este bloco sempre mediu — escuro → claro.
    document.getElementById('temaTile').click();
    const claro = ler();
    return {
      escuro, claro, atributo: raiz.dataset.tema,
      guardado: localStorage.getItem('av.tema'),
      escolha: raiz.dataset.temaEscolha || null,
    };
  });
  checar(tema.escuro.bg !== tema.claro.bg && tema.escuro.texto !== tema.claro.texto,
    'trocar o tema troca fundo e texto (' + tema.escuro.bg + ' → ' + tema.claro.bg + ')');
  checar(tema.escuro.palco === tema.claro.palco,
    'e NÃO troca uma vírgula do palco — a preview continua espelhando o telão',
    tema.claro.palco);
  checar(tema.escuro.palcoPintado === tema.claro.palcoPintado,
    'nem uma vírgula do que o palco PINTA — nenhuma camada dele lê um token de tema',
    'escuro: ' + tema.escuro.palcoPintado + '\n        claro:  ' + tema.claro.palcoPintado);
  // No claro a página é BRANCA como o cartão desde a v1.14.80: o controle afunda
  // nos dois lugares, e o flutuante É o afundado — divergir ali seria um botão
  // branco sobre a página branca (1,00:1).
  checar(tema.escuro.superficie !== tema.escuro.afundada
    && tema.claro.superficie === tema.claro.afundada,
    'a superfície afunda dentro do cartão no escuro, e no claro (página branca) afunda em toda parte'
    + ' (escuro ' + tema.escuro.superficie + ' → ' + tema.escuro.afundada
    + ' · claro ' + tema.claro.superficie + ' → ' + tema.claro.afundada + ')');
  checar(tema.escuro.accent !== tema.escuro.fill,
    'no escuro o accent de TEXTO e o de PREENCHIMENTO seguem diferentes'
    + ' (' + tema.escuro.accent + ' / ' + tema.escuro.fill + ')');
  checar(tema.escuro.barra !== tema.claro.barra && /^#[0-9a-f]{6}$/i.test(tema.claro.barra),
    'e o `theme-color` acompanha (' + tema.escuro.barra + ' → ' + tema.claro.barra + ')');
  // O CARRIER É UM SÓ desde a v1.8.64: o `data-tema-escolha` saiu com o
  // automático, porque sem terceiro estado "qual é o tema?" e "houve escolha?"
  // deixaram de ser duas perguntas.
  checar(tema.atributo === 'claro' && tema.guardado === 'claro' && tema.escolha === null,
    'a escolha vai para o `localStorage` e para o `data-tema` — o primeiro é '
    + 'lido antes do primeiro quadro, o segundo é o carrier que o `controle.js` '
    + 'lê, e não há mais um segundo atributo ao lado',
    JSON.stringify(tema.atributo + '|' + tema.guardado + '|' + tema.escolha));

  await pg.reload({ waitUntil: 'domcontentloaded' });
  await pg.waitForFunction(() => typeof window.__avBack === 'function', null, { timeout: 20000 });
  // A CORTINA SOBE DE NOVO A CADA CARGA, e este `reload` é o meio do arquivo:
  // sem esta espera, todo hit-test DAQUI PARA BAIXO mede o `#splash`. Foi assim
  // que ela apareceu — o `esperarCortina` do topo cobria só até aqui.
  await esperarCortina(pg);
  const depois = await pg.evaluate(() => ({
    atributo: document.documentElement.dataset.tema,
    bg: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
  }));
  checar(depois.atributo === 'claro' && depois.bg === tema.claro.bg,
    'e ela sobrevive à recarga da página (' + depois.atributo + ' · ' + depois.bg + ')');

  // ---- DOIS ESTADOS, E TODO TOQUE MUDA A COR (v1.8.64) ------------------
  //
  // O AUTOMÁTICO SAIU a pedido do operador: *"deixe apenas as opções de claro e
  // escuro, remova o auto, não está sendo eficaz essa opção"*. Ele existiu da
  // v1.8.49 à v1.8.63 e custou dois lotes: a v1.8.62 consertou a ORDEM do ciclo
  // (o primeiro toque ia para o claro mesmo num aparelho já claro, e não mudava
  // um pixel) e a v1.8.63 lhe deu indicação na tela, porque três estados sobre
  // DOIS desenhos deixavam dois deles idênticos byte a byte.
  //
  // AS TRÊS ASSERÇÕES SÃO A REVOGAÇÃO, e a terceira é a que tem dente: com dois
  // estados sobre duas cores, **todo** toque muda a cor — é a promessa que o
  // terceiro estado não conseguia fazer, e ela é medida no ciclo inteiro.
  await pg.evaluate(() => { try { localStorage.removeItem('av.tema'); } catch (_) { /* */ } });
  await pg.emulateMedia({ colorScheme: 'light' });
  await pg.reload({ waitUntil: 'domcontentloaded' });
  await pg.waitForFunction(() => typeof window.__avBack === 'function', null, { timeout: 20000 });
  await esperarCortina(pg);
  const semChave = await pg.evaluate(() => ({
    atributo: document.documentElement.dataset.tema || 'escuro',
    escolha: document.documentElement.dataset.temaEscolha || null,
    guardado: localStorage.getItem('av.tema'),
  }));
  // O APARELHO EMULADO É CLARO de propósito: é ele que separa "o escuro é o
  // padrão" de "o app segue o sistema". Com o automático de pé esta asserção
  // dizia o CONTRÁRIO (`atributo === 'claro'`), e é essa troca de sinal que a
  // faz ser a revogação e não um número corrigido de passagem.
  checar(semChave.atributo === 'escuro' && semChave.escolha === null
    && semChave.guardado === null,
    'SEM chave guardada o app abre no ESCURO, mesmo num aparelho CLARO — o '
    + '`prefers-color-scheme` deixou de ser lido, e a ausência da chave não é '
    + 'mais um terceiro estado', JSON.stringify(semChave));
  // E NADA de `data-tema-escolha`: o carrier do terceiro estado saiu junto, e um
  // atributo órfão é o mecanismo sobrevivendo ao recurso que o justificava.
  const trio = await pg.evaluate(async () => {
    const z = (ms) => new Promise((f) => setTimeout(f, ms));
    const t = document.getElementById('temaTile');
    const ler = () => ({
      tema: document.documentElement.dataset.tema || 'escuro',
      chave: localStorage.getItem('av.tema'),
      estado: t.dataset.estado, aria: t.getAttribute('aria-label'),
      texto: (t.textContent || '').replace(/\s+/g, ' ').trim(),
      marca: !!t.querySelector('.ico-auto'),
    });
    const passos = [ler()];
    for (let i = 0; i < 4; i++) { t.click(); await z(120); passos.push(ler()); }
    return passos;
  });
  const mudouSempre = trio.slice(1).every((x, i) => x.tema !== trio[i].tema);
  checar(mudouSempre && trio.every((x) => x.texto === 'Tema' && !x.marca),
    'e TODO toque muda a cor — quatro toques, quatro trocas —, com o tile '
    + 'dizendo só "Tema": a marca do automático e a linha de estado saíram com o '
    + 'estado que elas indicavam', JSON.stringify(trio.map((x) => x.tema + '/' + x.texto)));
  checar(trio.slice(1).every((x) => x.chave === x.tema)
    && trio.every((x) => /^Tema: (Claro|Escuro)$/.test(x.aria) && /^(claro|escuro)$/.test(x.estado)),
    'e a escolha é SEMPRE guardada, com o `data-estado` e o `aria-label` em dois '
    + 'valores só — o composto `auto-claro` da v1.8.63 saiu com o terceiro estado',
    JSON.stringify(trio.map((x) => x.estado + '|' + x.chave + '|' + x.aria)));

  await pg.emulateMedia({ colorScheme: 'dark' });
} catch (e) {
  checar(false, 'o percurso terminou sem exceção (' + (e && e.message) + ')');
}

// ---------------------------------------------------------------------------
// O RESPIRO ENTRE ESTROFES — a leitura da letra, nos DOIS modos (v5.226)
//
// A estrutura de estrofes sempre esteve inteira (o banco entrega uma estrofe por
// entrada de `lyric`, e `lvBuildSong` desenha assim desde a v5.42) — mas o
// ESPAÇAMENTO estava invertido, e é ele que decide se a letra respira: 8,8 px
// (avançado) e 8,0 px (simples) entre estrofes DIFERENTES contra 11,4 px entre
// dois blocos da MESMA. Duas estrofes ficavam mais juntas que o miolo de uma, e
// a hierarquia se lia ao contrário.
//
// A asserção é a REGRA, não o número: uma fronteira de estrofe tem de valer o
// mesmo nos três lugares onde existe (entre slides, dentro de um slide, nos dois
// modos) e tem de ser pelo menos uma LINHA — que é literalmente o que a fonte
// codifica com `<br><br>`. Escrever o pixel aqui faria o oráculo reprovar numa
// mudança legítima de fonte; escrever a razão o mantém verdadeiro.
try {
  const gaps = await pg.evaluate(() => {
    const medir = (cls) => {
      const box = document.createElement('div');
      box.className = cls;
      box.style.cssText = 'position:fixed;left:0;top:0;width:380px;height:700px;';
      const mk = (blocos) => {
        const row = document.createElement('div');
        row.className = 'lv-row';
        for (const b of blocos) {
          const t = document.createElement('div');
          t.className = 'lv-text';
          t.textContent = b;
          row.appendChild(t);
        }
        return row;
      };
      const e1 = mk(['A1\nA2\nA3\nA4']);
      const e2 = mk(['B1\nB2', 'C1\nC2']);   // duas estrofes DENTRO de um slide
      box.appendChild(e1); box.appendChild(e2);
      document.body.appendChild(box);
      const d = e2.querySelectorAll('.lv-text');
      const cs = getComputedStyle(e1);
      const out = {
        entre: e2.getBoundingClientRect().top - e1.getBoundingClientRect().bottom,
        dentro: d[1].getBoundingClientRect().top - d[0].getBoundingClientRect().bottom,
        linha: parseFloat(cs.lineHeight),
        // A ENTRELINHA DA PRÓPRIA ESTROFE: o branco que já separa duas linhas
        // seguidas do mesmo bloco (`line-height` menos o corpo da letra). É
        // contra ELE que a fronteira precisa se destacar — ver a asserção.
        entrelinha: parseFloat(cs.lineHeight) - parseFloat(cs.fontSize),
      };
      box.remove();
      return out;
    };
    return { avancado: medir('lyricsview-body'), simples: medir('simple-lyrics') };
  });
  for (const [modo, g] of Object.entries(gaps)) {
    const detalhe = ' (entre ' + g.entre.toFixed(1) + 'px · dentro ' + g.dentro.toFixed(1)
      + 'px · entrelinha ' + g.entrelinha.toFixed(1) + 'px · linha ' + g.linha.toFixed(1) + 'px)';
    checar(g.entre >= g.dentro - 0.5,
      'no modo ' + modo + ', duas estrofes não ficam mais juntas que o miolo de uma' + detalhe);
    // A REGRA MUDOU DE PISO NA v1.1.5, e o defeito que ela impede é o MESMO.
    //
    // Era "a fronteira vale ao menos uma LINHA em branco", porque é o que a
    // fonte codifica (`<br><br>`). Com a letra em `1.4rem` uma linha em branco
    // custa 2,1rem, e três estrofes empurram a quarta para fora da tela — o
    // operador pediu o respiro menor, e o que ele revoga é o TAMANHO, não a
    // fronteira.
    //
    // O que sobrevive é o piso que sempre importou: a fronteira tem de
    // acrescentar MAIS branco do que a entrelinha que já separa duas linhas
    // seguidas da mesma estrofe. Abaixo disso, uma fronteira de estrofe fica
    // MENOS visível que uma quebra de linha comum — que é a v5.225 outra vez,
    // com outro número. E continua sendo a REGRA, nunca o pixel: escrever o
    // valor aqui faria o oráculo reprovar na próxima mudança de fonte.
    checar(g.entre >= g.entrelinha - 0.5,
      'e ela se destaca da ENTRELINHA da própria estrofe — abaixo disso a '
      + 'fronteira sumiria dentro do texto' + detalhe);
  }
  checar(Math.abs(gaps.avancado.entre - gaps.simples.entre) < 0.5,
    'e o respiro é o MESMO nos dois modos — a mesma letra não muda de ritmo');
} catch (e) {
  checar(false, 'a medição do respiro entre estrofes terminou sem exceção (' + (e && e.message) + ')');
}

// ── A ALTURA DA LINHA DE UMA FAIXA (v5.240) ──────────────────────────────
// Relato do operador: os cards da lista de um álbum estão "muito volumosos
// verticalmente, limitando o número de itens na visualização" e "ficando muito
// diferente do tamanho que já são títulos dos álbuns".
//
// Medido: a barra do álbum tinha 51,6 px e a linha de uma faixa DENTRO dele,
// 66 px — 28% mais alta que o cartão que a contém, com um passo de 71,6 px.
//
// O que este caso trava é a RAZÃO, não o pixel: escrever "51,6" faria ele
// reprovar numa mudança legítima de fonte, e a queixa nunca foi sobre um número
// — foi sobre a linha ser maior que o título. E a outra metade é o piso de
// toque: encolher até o texto trocaria densidade por erro de mira no meio de um
// culto, então o alvo do ▶ não pode cair abaixo de `--hit`.
// ===== UMA SEÇÃO DE COLEÇÃO, para os casos que medem SEÇÃO =====
//
// Até a v1.0 estes casos abriam o grupo "Hinários", que vinha de graça: os dois
// hinários moravam dentro dele. Na v1.0.1 as quatro coleções fixas subiram para
// a RAIZ (um toque a menos até a lista de faixas) e os dois cabeçalhos fixos
// deixaram de existir — sobrou só "Favoritos", que está SEMPRE aberta e que
// todo `:not(.coll-group--fav)` daqui exclui de propósito.
//
// O que estes casos afirmam é COMO UMA SEÇÃO SE DESENHA (um bloco só, a escada
// de tons, o rótulo em caixa alta), não QUAL seção existe. Então a seção passa a
// ser semeada: uma categoria de álbum, criada uma vez e mantida pelo resto do
// arquivo. Ela não é apagada em lugar nenhum — quem a apagasse devolveria as 26
// reprovações que ela existe para evitar.
const SECAO = 'Álbuns de exemplo';
// ELA É REAPLICÁVEL, e desde a v1.1.4 tem de ser: `closeHymnSearch` devolve a
// Biblioteca ao estado padrão (`resetarBiblioteca`), e `setAppMode('full')` —
// que quase todo bloco abaixo chama — passa por ele. O `expanded` do álbum, que
// esta semente escrevia UMA vez para o arquivo inteiro, morria ali; o terceiro
// degrau da escada (o card DENTRO da seção) deixava de existir e as medidas
// viravam `AUSENTE`.
//
// A semente do CATÁLOGO continua valendo para o arquivo todo — o que precisa ser
// reposto é só o estado de ABERTURA, que agora é transiente por decisão do app.
await pg.evaluate((nome) => {
  window.__semearSecao = () => {
    albumCatalog.categories = [{ name: nome,
      albums: [{ id_album: 77, name: 'Álbum de exemplo' }] }];
    albumCatalog.albums = [{ id_album: 77, name: 'Álbum de exemplo' }];
    // COM ESTADO E ABERTO: a escada de tons tem TRÊS degraus (folha → seção →
    // card) e o terceiro só existe se houver um card DENTRO da seção. Um álbum
    // vazio desenharia a seção e mais nada.
    const songs = [];
    for (let i = 1; i <= 4; i++) {
      songs.push({ id_music: 's' + i, name: 'Faixa de exemplo ' + i, track: i,
        has_instrumental_music: false, duration: '3:20' });
    }
    collState['album-77'] = { indexSyncedAt: Date.now(), songs };
    ui('album-77').expanded = true; ui('album-77').shown = 100;
  };
  window.__semearSecao();
}, SECAO);

try {
  const linha = await pg.evaluate(() => {
    setAppMode('full');
    const c = allCollections().find((x) => x.kind === 'hymnal');
    const songs = [];
    for (let i = 1; i <= 4; i++) {
      songs.push({ id_music: 'm' + i, name: 'Hino de exemplo número ' + i, track: i,
        has_instrumental_music: false, duration: '3:47' });
    }
    collState[c.id] = { indexSyncedAt: Date.now(), songs, isHymnal: true };
    window.__semearSecao();   // o `setAppMode` acima passou pelo reset (v1.1.4)
    grupoAberto = 'Álbuns de exemplo';
    ui(c.id).expanded = true; ui(c.id).shown = 100;
    // Uma lista PRÓPRIA e VISÍVEL, com a largura de um celular: dentro do popup
    // fechado toda medida é zero, e zeros comparados com zeros passam sem medir
    // nada (a lição da v5.208).
    const lista = document.createElement('ul');
    lista.className = 'hymnal-list';
    lista.style.width = '390px';
    document.body.appendChild(lista);
    renderCollectionsList(lista, () => {}, { semTotal: true });
    const bar = lista.querySelector('.coll-bar');
    const linhas = [...lista.querySelectorAll('.coll-songs > .hymn-result')];
    const alt = (el) => (el ? el.getBoundingClientRect().height : 0);
    const piso = parseFloat(getComputedStyle(document.documentElement)
      .getPropertyValue('--hit')) || 34;
    const r = {
      barra: alt(bar),
      item: alt(linhas[0]),
      // O ALVO DE TOQUE é a LINHA INTEIRA desde a v5.285 — o ▶ que ficava
      // aqui deixou de ser botão. Medir o quadrado seria medir um indicador; o
      // piso vale para o que de fato recebe o dedo.
      toque: alt(linhas[0]),
      piso,
      // O passo entre duas linhas é o que decide quantas cabem na tela.
      passo: linhas.length > 1
        ? linhas[1].getBoundingClientRect().top - linhas[0].getBoundingClientRect().top : 0,
      // E a fonte: o item não pode ser desenhado maior que o título que o contém.
      fonteItem: parseFloat(getComputedStyle(linhas[0].querySelector('.hymn-name')).fontSize),
      fonteAlbum: parseFloat(getComputedStyle(bar.querySelector('.coll-bar-name')).fontSize),
      // A ESCALA INTEIRA (v5.262). Os três níveis e os dois subtítulos, medidos
      // no mesmo desenho — é a única forma de afirmar uma RELAÇÃO em vez de
      // cinco números soltos, cada um verdadeiro sozinho.
      fonteSecao: parseFloat(getComputedStyle(
        lista.querySelector('.coll-group-name') || document.body).fontSize),
      // Os dois SUBTÍTULOS por um elemento de prova, e não pelo desenho: eles só
      // existem quando há metadado, e um fixture sem subtítulo devolveria o
      // tamanho herdado do `<body>` — 16px nos dois, isto é, uma igualdade que
      // passa sem medir nada (a lição da v5.208).
      subAlbum: (() => {
        const e = document.createElement('span'); e.className = 'coll-bar-sub';
        document.body.appendChild(e);
        const v = parseFloat(getComputedStyle(e).fontSize); e.remove(); return v;
      })(),
      subItem: (() => {
        const e = document.createElement('span'); e.className = 'hymn-sub';
        document.body.appendChild(e);
        const v = parseFloat(getComputedStyle(e).fontSize); e.remove(); return v;
      })(),
    };
    lista.remove();
    delete collState[c.id];
    grupoAberto = ''; favAberto = true;
    return r;
  });
  checar(linha.item > 0 && linha.item <= linha.barra * 1.05,
    'a linha de uma faixa não é mais alta que a barra do álbum que a contém ('
    + Math.round(linha.item) + 'px contra ' + Math.round(linha.barra) + 'px)');
  checar(linha.passo > 0 && linha.passo < 60,
    'e o passo entre faixas cabe numa lista densa — ' + Math.floor(900 / linha.passo)
    + ' itens numa tela de 900px (eram 12)');
  checar(linha.toque >= linha.piso,
    'sem furar o piso de toque do app: a LINHA (que é o alvo desde a v5.285) tem '
    + Math.round(linha.toque) + 'px, e o piso é ' + linha.piso + 'px');
  // ── A ESCALA DE TÍTULOS (v5.262) ────────────────────────────────────────
  // Relato do operador: *"há uma desproporção, onde o título das coleções está
  // pequeno, o dos álbuns maior e o dos items diferente… o texto dos itens
  // precisa dar uma leve reduzida."*
  //
  // O que se afirma são RELAÇÕES, e cada uma responde a um pedaço da frase.
  // Números soltos aqui reprovariam numa mudança legítima de fonte e, pior,
  // seriam verdadeiros um a um enquanto a escala continuasse sem sistema — que
  // era exatamente o estado anterior (11,84 · 15,2 · 15,2).
  checar(linha.fonteItem < linha.fonteAlbum,
    'o nome da faixa é MENOR que o título do álbum que a contém — eles EMPATAVAM,'
    + ' e é o empate que fazia o item não ler nível nenhum ('
    + linha.fonteItem + 'px contra ' + linha.fonteAlbum + 'px)');
  checar(linha.fonteAlbum < 15,
    'e o teto da escala caiu: nada na Biblioteca é desenhado nos 15,2px de antes,'
    + ' que era o que cortava (' + linha.fonteAlbum + 'px)');
  // ESTRITAMENTE decrescente para dentro (v5.263, "pode deixar maior o tamanho
  // dos títulos das coleções"): a v5.262 se contentou com "a seção chega perto
  // do álbum", e perto não é uma escala. Agora os três degraus são ordenados, e
  // o mais externo é o maior — que é a única leitura que uma árvore oferece de
  // graça.
  checar(linha.fonteSecao > linha.fonteAlbum,
    'e a seção é o MAIOR dos três: a escala decresce para dentro, do mais externo'
    + ' ao mais interno (' + linha.fonteSecao + ' > ' + linha.fonteAlbum + ' > '
    + linha.fonteItem + 'px)');
  checar(linha.subAlbum === linha.subItem,
    'e "subtítulo da Biblioteca" é UM valor: o do card e o da faixa deixaram de '
    + 'diferir por meio ponto (' + linha.subItem + 'px)');
} catch (e) {
  checar(false, 'a medição da linha da faixa terminou sem exceção (' + (e && e.message) + ')');
}

// ── A ESCADA DE CAMADAS DA BIBLIOTECA (v5.241, refeita na v5.267) ────────
// Relato do operador na v5.241: *"todo o esquema de cores e design está
// inconsistente"*. Medido no escuro, do fundo para dentro: folha 44 → barra de
// seção FECHADA ~69 → a mesma barra ABERTA 44 → card do álbum 59 → faixa 44.
// Subia, descia, subia e descia, em cinco níveis aninhados.
//
// A v5.241 respondeu com DOIS tons alternados, e a v5.267 revoga essa metade
// porque o operador voltou com o mesmo sintoma por outra porta: *"elas funcionam
// em camadas de ramificações que visualmente se parecem muito, dificultando
// discernir se estou em uma camada ou subcamada"*. Alternar dois tons faz um
// AVÔ e um NETO terem a mesma cor — e era literalmente o caso, porque a barra
// da seção e o card do álbum dividiam o `--panel-2` "de contêiner" enquanto o
// corpo da seção ficava com a cor da FOLHA. O card pousava no mesmo fundo em que
// a barra da seção pousa, isto é, lia-se como irmão dela.
//
// A regra nova é uma ESCADA de três degraus, e é ela que este caso trava, nos
// DOIS TEMAS (a causa raiz da v5.241 era justamente uma direção que se invertia
// entre eles):
//
//   folha (tela cheia) → seção → card do álbum, cada um distinto do anterior;
//   a direção é a MESMA nos três degraus (sobe no escuro, desce no claro);
//   a seção não troca de cor com o estado;
//   a faixa dentro do álbum não tem caixa nem filete — o que a separa da vizinha
//   é o espaço, com o tom do álbum aparecendo no meio.
for (const tema of ['escuro', 'claro']) {
  try {
    const t = await pg.evaluate(async (tema) => {
      document.documentElement.setAttribute('data-tema', tema);
      setAppMode('full');
      const c = allCollections().find((x) => x.kind === 'hymnal');
      const songs = [];
      for (let i = 1; i <= 3; i++) {
        songs.push({ id_music: 'n' + i, name: 'Hino ' + i, track: i,
          has_instrumental_music: false, duration: '3:47' });
      }
      collState[c.id] = { indexSyncedAt: Date.now(), songs, isHymnal: true };
      window.__semearSecao();   // o `setAppMode` acima passou pelo reset (v1.1.4)
      grupoAberto = 'Álbuns de exemplo';
      ui(c.id).expanded = true; ui(c.id).shown = 100;
      // A LISTA PRECISA MORAR NA FOLHA DE VERDADE (v5.267): o tom de cada nível
      // é herdado do contêiner (`--camada`), então medir a árvore num `<ul>`
      // solto no `<body>` mediria uma árvore que não existe no app.
      //
      // E A FOLHA PRECISA ESTAR ABERTA (v1.5.2): o CHÃO da escada — o `--bg`
      // dela — só é pintado com a janela no ar. Fechada ela não pinta nada, e
      // isso não é economia: o que sobra à vista fechada é só a barra, que é uma
      // linha da caixa de controles, e um retângulo `--bg` atrás dela seria o
      // "zoneamento" que o operador mandou tirar. Medir a escada fechada é medir
      // uma tela que ninguém vê.
      const camada = document.getElementById('hymnSearchPopup');
      const estavaAberta = camada.classList.contains('open');
      camada.classList.add('open');
      const folha = document.querySelector('#hymnSearchPopup .popup-sheet--lib');
      const lista = document.createElement('ul');
      lista.className = 'popup-list';
      lista.style.width = '390px';
      folha.appendChild(lista);
      renderCollectionsList(lista, () => {}, { semTotal: true });
      const bg = (sel) => {
        const el = lista.querySelector(sel);
        return el ? getComputedStyle(el).backgroundColor : 'AUSENTE';
      };
      // A barra FECHADA precisa de um segundo grupo, que este não abriu. A dos
      // FAVORITOS fica de fora porque ela está SEMPRE aberta (v5.276) — ela
      // nunca seria uma barra fechada, e o `:not` só torna isso explícito.
      // (Da v5.273 à v5.281 o motivo era outro, e mais forte: ela tinha tom
      // próprio, então medi-la aqui compararia duas peças diferentes e chamaria
      // isso de "trocou de cor com o estado". O tom saiu na v5.282.)
      const fechada = (() => {
        const g = [...lista.querySelectorAll('.coll-group--drop:not(.aberto):not(.coll-group--fav)')];
        return g.length ? getComputedStyle(g[0]).backgroundColor : null;
      })();
      const dentro = (sel) => lista.querySelector(
        '.coll-group--drop.aberto:not(.coll-group--fav) ' + sel);
      const faixa = dentro('.coll-songs > .hymn-result');
      const r = {
        folha: getComputedStyle(folha).backgroundColor,
        // A seção de COLEÇÃO aberta. A dos Favoritos está sempre aberta (ela é
        // a primeira do documento), e o `:not` é o que garante que esta escada
        // seja medida numa coleção de verdade — desde a v5.282 as duas vestem o
        // mesmo tom, e o caso ao lado é quem afirma isso.
        secao: bg('.coll-group--drop.aberto:not(.coll-group--fav)'),
        secaoFechada: fechada,
        // A barra e o corpo são faixas do bloco da seção, sem fundo próprio.
        barra: bg('.coll-group--drop.aberto:not(.coll-group--fav) > .coll-group-bar'),
        corpo: bg('.coll-group--drop.aberto:not(.coll-group--fav) > .coll-group-corpo'),
        card: bg('.coll-group--drop.aberto:not(.coll-group--fav) .hymnal-card'),
        faixa: faixa ? getComputedStyle(faixa).backgroundColor : 'AUSENTE',
        faixaFilete: faixa ? getComputedStyle(faixa).borderTopWidth : 'AUSENTE',
        // O NOME DA FAIXA e o fundo EFETIVO sob ele (v5.296). A cor da faixa é
        // um OVERLAY (`--surface`), então `backgroundColor` devolve o alfa e
        // não a composição: medir contraste contra ele compararia o texto com
        // um preto a 14%, e diria a mesma coisa com o defeito no lugar. Quem o
        // navegador pinta é a pilha composta até o primeiro fundo opaco.
        nomeCor: faixa && faixa.querySelector('.hymn-name')
          ? getComputedStyle(faixa.querySelector('.hymn-name')).color : 'AUSENTE',
        nomeTam: faixa && faixa.querySelector('.hymn-name')
          ? parseFloat(getComputedStyle(faixa.querySelector('.hymn-name')).fontSize) : 0,
        faixaEfetiva: (() => {
          if (!faixa) return 'AUSENTE';
          const pilha = [];
          for (let n = faixa; n; n = n.parentElement) {
            const m = (getComputedStyle(n).backgroundColor.match(/[\d.]+/g) || []).map(Number);
            if (m.length < 3) continue;
            const a = m.length > 3 ? m[3] : 1;
            if (a === 0) continue;
            pilha.push([m[0], m[1], m[2], a]);
            if (a === 1) break;
          }
          // O branco de partida é o do documento: uma pilha inteiramente
          // translúcida (que aqui não acontece) sairia sobre a página, não
          // sobre preto — que é o erro que a guarda de opacidade abaixo
          // descreve, um nível acima.
          let c = [255, 255, 255];
          for (let k = pilha.length - 1; k >= 0; k--) {
            const [vr, vg, vb, va] = pilha[k];
            c = [vr * va + c[0] * (1 - va), vg * va + c[1] * (1 - va), vb * va + c[2] * (1 - va)];
          }
          return 'rgb(' + c.map(Math.round).join(', ') + ')';
        })(),
        // A METADE NEGATIVA: a barra da seção continua tendo cor de RÓTULO em
        // ALGUMA peça (desde a v1.5.11, no CONTADOR — o nome subiu para
        // `--text`). Sem ela, apagar a regra do rótulo em vez de tirá-la do
        // bloco passaria, e a Biblioteca perderia a distinção entre um
        // cabeçalho e uma linha.
        rotulo: (() => {
          const el = lista.querySelector('.coll-group--drop.aberto:not(.coll-group--fav) '
            + '> .coll-group-bar .coll-group-name');
          if (!el) return null;
          const c = getComputedStyle(el);
          return { cor: c.color, tt: c.textTransform, ls: c.letterSpacing };
        })(),
        // O CONTADOR da mesma barra — o METADADO que continua em `--muted`
        // depois de o NOME subir para `--text` (v1.5.11). Sem ele, nivelar a
        // barra inteira passaria.
        rotuloNumero: (() => {
          const el = lista.querySelector('.coll-group--drop.aberto:not(.coll-group--fav) '
            + '> .coll-group-bar .coll-group-count');
          return el ? getComputedStyle(el).color : null;
        })(),
        // E o TÍTULO de um card, que é o vizinho contra o qual o nome da seção
        // se padroniza — a régua é ele, nunca um valor escrito aqui.
        tituloCor: (() => {
          const el = lista.querySelector('.hymnal-card .coll-bar-name');
          return el ? getComputedStyle(el).color : null;
        })(),
        // E A TIPOGRAFIA do que a seção CONTÉM (v5.297): o vazamento não era só
        // de cor. `text-transform` e `letter-spacing` também herdam, e ninguém
        // os reescreve lá dentro.
        nomeTipo: (() => {
          const el = faixa && faixa.querySelector('.hymn-name');
          if (!el) return null;
          const c = getComputedStyle(el);
          return { tt: c.textTransform, ls: c.letterSpacing };
        })(),
        tituloTipo: (() => {
          const el = lista.querySelector('.hymnal-card .coll-bar-name');
          if (!el) return null;
          const c = getComputedStyle(el);
          return { tt: c.textTransform, ls: c.letterSpacing };
        })(),
        // A cor do TEXTO da folha, para a regra de direção abaixo. Ela é a
        // pergunta inteira: "de que lado a linha tem de ficar?".
        textoCor: getComputedStyle(folha).color,
        // ===== AS MOLDURAS (v1.5.9) =====
        // A largura da borda de cada nível — é ela que carrega a hierarquia
        // desde que a paleta saiu. Zero no nível 3 é asserção, não ausência.
        molduraSecao: (() => {
          const el = lista.querySelector('.coll-group--drop');
          return el ? getComputedStyle(el).borderTopWidth : 'AUSENTE';
        })(),
        // ===== O EMPILHAMENTO GRUDENTO (v1.5.14) =====
        // As duas barras e o `top` de cada uma. É o mecanismo que substituiu a
        // moldura como resposta a *"dentro de quê eu estou?"* — e o único que
        // continua respondendo DEPOIS de a lista rolar, que é quando a pergunta
        // é feita. Medido no RENDERIZADO: `position` declarado prova a intenção,
        // o `top` resolvido prova que a conta fecha.
        grudento: (() => {
          const sec = lista.querySelector(
            '.coll-group--drop.aberto:not(.coll-group--fav) > .coll-group-bar');
          const card = lista.querySelector(
            '.coll-group--drop.aberto:not(.coll-group--fav) .hymnal-card.expanded > .coll-bar');
          const ler = (el) => (el ? {
            pos: getComputedStyle(el).position,
            top: parseFloat(getComputedStyle(el).top),
            alt: Math.round(el.getBoundingClientRect().height * 10) / 10,
          } : null);
          // E O DA RAIZ (v1.5.15): um hinário ou uma série é NÍVEL 1, irmão das
          // seções, e não tem barra nenhuma acima — o `top` dele é zero.
          const raiz = lista.querySelector(':scope > .hymnal-card.expanded > .coll-bar');
          return { secao: ler(sec), card: ler(card), raiz: ler(raiz) };
        })(),
        // ===== A PLACA DE PAPEL DE UMA COLEÇÃO DA RAIZ (v1.5.15) =====
        // A cor EFETIVA (composta) de: o bloco de uma coleção da raiz, a placa
        // dentro dele, e a faixa que pousa na placa. Ver a asserção.
        raizPlaca: (() => {
          const efetiva = (el) => {
            if (!el) return 'AUSENTE';
            const pilha = [];
            for (let n = el; n; n = n.parentElement) {
              const m = (getComputedStyle(n).backgroundColor.match(/[\d.]+/g) || []).map(Number);
              if (m.length < 3) continue;
              const a = m.length > 3 ? m[3] : 1;
              if (a === 0) continue;
              pilha.push([m[0], m[1], m[2], a]);
              if (a === 1) break;
            }
            let c = [255, 255, 255];
            for (let k = pilha.length - 1; k >= 0; k--) {
              const [vr, vg, vb, va] = pilha[k];
              c = [vr * va + c[0] * (1 - va), vg * va + c[1] * (1 - va), vb * va + c[2] * (1 - va)];
            }
            return 'rgb(' + c.map(Math.round).join(', ') + ')';
          };
          const q = (sel) => lista.querySelector(':scope > .hymnal-card.expanded ' + sel);
          return {
            bloco: efetiva(lista.querySelector(':scope > .hymnal-card.expanded')),
            placa: efetiva(q('> .coll-open')),
            faixa: efetiva(q('> .coll-open > .coll-songs > .hymn-result')),
          };
        })(),
        // ===== O RESPIRO DE CIMA DO SCROLLER (v1.5.15 → v1.5.20) =====
        // O que sobra ENTRE o topo do scrollport e o primeiro bloco. Até a
        // v1.5.19 tinha de ser ZERO: a régua era a GEOMETRIA, porque o vão de
        // então era `padding-top` do SCROLLER, que é scrollport — a lista rola
        // por ali À VISTA, e uma tampa grudada em `top: 0` não o alcança (ela
        // para no topo do CONTEÚDO).
        //
        // A v1.5.20 devolveu o respiro, mas como MARGEM do primeiro FILHO
        // (o importar, `.acervo > .lib-importar`), não como padding do scroller — e
        // margem não é scrollport: ela não desloca onde um `top: 0` sticky
        // docka (isso continua sendo o padding-box do CONTÊINER, que segue em
        // 0), só empurra o PRIMEIRO bloco para baixo, uma vez, antes de
        // qualquer rolagem. Por isso a régua agora é DUPLA — o padding do
        // scroller continua tendo de ser zero (é ele que causava o vazamento
        // de 2026-08), e o respiro RENDERIZADO passa a ser o `--sp-5` que a
        // regra declara (o relato do operador: *"a margem ... está
        // desproporcional aos espaçamentos que já temos entre as coleções ...
        // colar no topo"*). A RÉGUA É O TOKEN, não o `gap` DESTA lista: esta
        // é uma `<ul class="popup-list">` avulsa (ver a nota do host, acima) e
        // o `gap` genérico dela (`--sp-3`) não é o do `#hymnResults` de
        // verdade (`--sp-5`) — comparar contra ele reprovaria um desenho
        // certo por um detalhe de host que já está dito.
        paddingTopoScroller: parseFloat(getComputedStyle(lista).paddingTop) || 0,
        respiroDoTopo: (() => {
          const p1 = lista.firstElementChild;
          if (!p1) return null;
          return Math.round((p1.getBoundingClientRect().top
            - lista.getBoundingClientRect().top) * 10) / 10;
        })(),
        // O `--sp-5` RESOLVIDO em px, lido de onde ele é DEFINIDO em produção
        // (`#hymnResults { gap: var(--sp-5) }`) — não da string do token
        // (`getPropertyValue` devolveria "0.6rem", e `parseFloat` leria 0.6,
        // não o pixel): o elemento existe sempre no documento, populado ou
        // não, então a folha resolve o `gap` dele de qualquer jeito.
        sp5Px: (() => {
          const h = document.getElementById('hymnResults');
          return h ? parseFloat(getComputedStyle(h).rowGap) || 0 : 0;
        })(),
        // A COR da moldura — desde a v1.5.10 é ela que separa a caixa da base,
        // e não mais o degrau de tom (ver a asserção da escada, mais abaixo).
        molduraCor: (() => {
          const el = lista.querySelector('.coll-group--drop');
          return el ? getComputedStyle(el).borderTopColor : 'AUSENTE';
        })(),
        // A SUPERFÍCIE DE UM BOTÃO DE AÇÃO da própria barra — a régua do tom das
        // caixas desde a v1.5.10. Ela é um VIZINHO RENDERIZADO e não o token
        // escrito aqui: `--btn-accent` lido de volta provaria que a folha
        // declara o que declara.
        botaoAcao: (() => {
          const el = lista.querySelector('.coll-group-acao, .coll-bar-dl');
          return el ? getComputedStyle(el).backgroundColor : 'AUSENTE';
        })(),
        // ===== E O QUE A MOLDURA FEZ COM O ESPAÇO (v1.5.10) =====
        // Os dois relatos de espaçamento deste lote, medidos em pixel. O
        // primeiro é a FAIXA acima da barra da caixa: com a moldura, tudo o que
        // sobra entre o topo do bloco e o topo da barra aparece DENTRO da caixa
        // — e ali sobravam 3,2px de `padding-top`.
        faixaAcimaDaBarra: (() => {
          const el = lista.querySelector('.coll-group--drop');
          const barra = el && el.querySelector(':scope > .coll-group-bar');
          if (!el || !barra) return null;
          return Math.round((barra.getBoundingClientRect().top
            - el.getBoundingClientRect().top) * 10) / 10;
        })(),
        molduraSecaoPx: (() => {
          const el = lista.querySelector('.coll-group--drop');
          return el ? Math.round(parseFloat(getComputedStyle(el).borderTopWidth) * 10) / 10 : null;
        })(),
        // O segundo é o vão entre a TAMPA de uma seção aberta e o primeiro card
        // dela, contra o `gap` que separa dois cards — a régua do relato é a
        // comparação, não um número.
        ...(() => {
          const sec = lista.querySelector('.coll-group--drop.aberto:not(.coll-group--fav)');
          const barra = sec && sec.querySelector(':scope > .coll-group-bar');
          const corpo = sec && sec.querySelector(':scope > .coll-group-corpo');
          const cards = corpo ? [...corpo.querySelectorAll(':scope > .hymnal-card')] : [];
          if (!barra || !cards.length) return { vaoTampaPrimeiro: null, gapEntreCards: null };
          return {
            vaoTampaPrimeiro: Math.round((cards[0].getBoundingClientRect().top
              - barra.getBoundingClientRect().bottom) * 10) / 10,
            gapEntreCards: Math.round((parseFloat(getComputedStyle(corpo).rowGap) || 0) * 10) / 10,
          };
        })(),
        molduraCard: (() => {
          const el = lista.querySelector('.hymnal-card');
          return el ? getComputedStyle(el).borderTopWidth : 'AUSENTE';
        })(),
        molduraFaixa: (() => {
          const el = lista.querySelector('.coll-songs > .hymn-result');
          return el ? getComputedStyle(el).borderTopWidth : 'AUSENTE';
        })(),
        // A TAMPA DE UM CARD nos DOIS estados — a régua do "abrir não troca a
        // cor de nada". A leitura é do MESMO card, alternando a classe: dois
        // cards diferentes poderiam divergir por outro motivo.
        ...(() => {
          const card = lista.querySelector('.hymnal-card');
          const tampa = card && card.querySelector(':scope > .coll-bar');
          if (!tampa) return { tampaFechada: 'AUSENTE', tampaAberta: 'AUSENTE' };
          const estava = card.classList.contains('expanded');
          card.classList.remove('expanded');
          const fechada = getComputedStyle(tampa).backgroundColor;
          card.classList.add('expanded');
          const aberta = getComputedStyle(tampa).backgroundColor;
          card.classList.toggle('expanded', estava);
          return { tampaFechada: fechada, tampaAberta: aberta };
        })(),
        // O espaço entre duas faixas — é ele que substitui o filete.
        faixaGap: (() => {
          const ul = lista.querySelector('.coll-songs');
          return ul ? parseFloat(getComputedStyle(ul).rowGap) : -1;
        })(),
      };
      lista.remove(); delete collState[c.id]; grupoAberto = ''; favAberto = true;
      if (!estavaAberta) camada.classList.remove('open');
      document.documentElement.setAttribute('data-tema', 'escuro');
      return r;
    }, tema);
    const transparente = (v) => /rgba\(0, 0, 0, 0\)/.test(v) || v === 'transparent';
    // A MATIZ de uma cor, em graus — ou -1 para um cinza (que não tem nenhuma).
    // Ela é a régua das duas afirmações de COR desta seção: a ordem de espectro
    // dos oito tons e o corpo carregando a matiz da mãe. Nenhuma das duas é
    // dizível em luminância, que é o que todo o resto deste bloco mede.
    const matiz = (v) => {
      const [r, g, b] = (v.match(/\d+/g) || []).map(Number);
      const mx = Math.max(r, g, b); const mn = Math.min(r, g, b);
      if (mx === mn) return -1;
      const d = mx - mn;
      const h = mx === r ? ((g - b) / d + (g < b ? 6 : 0))
        : mx === g ? ((b - r) / d + 2) : ((r - g) / d + 4);
      return h * 60;
    };
    // Luminância relativa, para afirmar a DIREÇÃO da escada sem escrever cor
    // nenhuma aqui: um literal copiado para o teste envelhece na primeira troca
    // de paleta, e envelhece parecendo correto.
    const lum = (v) => {
      const m = v.match(/\d+(\.\d+)?/g) || [];
      const c = m.slice(0, 3).map((x) => {
        const n = Number(x) / 255;
        return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const razao = (a, b) => {
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
      return (x + 0.05) / (y + 0.05);
    };
    checar(t.secaoFechada === null || t.secaoFechada === t.secao,
      '[' + tema + '] a seção tem UM fundo só, aberta ou fechada — a peça não '
      + 'troca de cor com o estado (' + t.secao + ')');
    // ===== A HIERARQUIA DA BIBLIOTECA É DESENHADA COM MOLDURA (v1.5.9) =====
    //
    // **Isto REVOGA a paleta da v1.5.7/v1.5.8 inteira** — a tampa tingida, os
    // oito tons em ordem de espectro, as três famílias por coleção. Pedido do
    // operador, com três capturas do defeito: *"está errado, reformule o sistema
    // de coloração e organização de grupos e subgrupos … vou lhe dar autoridade
    // para usar sistemas visuais de design e organização usando bordas, mas
    // apenas para a biblioteca. pois temos 3 niveis de listagens na biblioteca e
    // o sistema de separação apenas por cor sólida de cards está limitando
    // nossas opções"*.
    //
    // O que se afirma agora são as TRÊS metades do desenho novo, e nenhuma basta
    // sozinha: cada nível de agrupamento tem MOLDURA (era o relato — *"a
    // primeira camada de lista de coleções não está criando uma caixa ou moldura
    // ao redor do seu agrupamento"*), a seção é uma ÁREA e o card uma FICHA
    // dentro dela (sem esse degrau a moldura sozinha não fecha o grupo: foi o
    // corte anterior deste lote, medido), e o nível 3 NÃO ganha moldura — senão
    // a lista inteira vira uma grade de caixinhas.
    // `opaco` mora mais abaixo neste bloco (junto da escada); aqui a pergunta é a
    // mesma e precisa vir antes.
    const ehOpaco = (v) => !transparente(v) && v !== 'AUSENTE';
    const molduraDe = (v) => (v && v !== 'AUSENTE' && parseFloat(v) > 0);
    // ===== NENHUM NÍVEL TEM MOLDURA (v1.5.14) =====
    // Este caso EXIGIA a moldura nos dois níveis (v1.5.9) e agora exige a
    // AUSÊNCIA dela nos três. A inversão é o pedido do operador — *"poucas
    // bordas, sem traços finos"* —, e o que a torna possível é o degrau ter
    // voltado a existir: a moldura de 1px era a única coisa da Biblioteca com
    // contraste de verdade (2,51:1 no claro) porque TODOS os pares de
    // superfície estavam abaixo do piso. Com papel → poço → papel eles medem
    // 1,35:1 e 1,43:1, e o traço deixa de ter trabalho.
    checar(!molduraDe(t.molduraSecao) && !molduraDe(t.molduraCard),
      '[' + tema + '] NENHUM nível de agrupamento tem moldura: o que fecha a '
      + 'caixa é o degrau de superfície, não um traço de 1px',
      'seção ' + t.molduraSecao + ' · card ' + t.molduraCard);
    checar(!molduraDe(t.molduraFaixa),
      '[' + tema + '] e o NÍVEL 3 não tem: uma faixa é conteúdo, não agrupamento '
      + '— emoldurá-la faria a lista virar uma grade de caixinhas',
      t.molduraFaixa);
    // ===== E OS DOIS CABEÇALHOS GRUDAM, EMPILHADOS (v1.5.14) =====
    // O que substituiu a moldura. A barra do álbum já era `sticky` desde a
    // v5.242, com a razão escrita lá (*"a outra metade da pergunta 'onde eu
    // estou?'"*); a da seção não era — e o nível 1 é justamente o que o
    // operador relatava não distinguir (*"dificultando discernir se estou em
    // uma camada ou subcamada"*, v5.267).
    //
    // A METADE QUE IMPORTA É O `top` DO ÁLBUM. Empatados em zero, o cabeçalho
    // de dentro cobre o de fora e a pergunta fica sem resposta exatamente
    // quando ela é feita — e isso não dá erro nenhum, só um cabeçalho a menos.
    // A régua é a ALTURA RENDERIZADA da barra da seção, nunca o token: um
    // número lido de volta provaria só que a folha declara o que declara.
    const g = t.grudento || {};
    checar(g.secao && g.secao.pos === 'sticky' && g.card && g.card.pos === 'sticky',
      '[' + tema + '] os DOIS cabeçalhos grudam: é o mecanismo que responde '
      + '"dentro de quê eu estou?" depois de a lista rolar, e nenhuma cor faz isso',
      'seção ' + (g.secao && g.secao.pos) + ' · álbum ' + (g.card && g.card.pos));
    checar(g.secao && g.card && g.secao.top === 0
      && Math.abs(g.card.top - g.secao.alt) <= 1,
      '[' + tema + '] e o do álbum gruda ABAIXO do da seção, não por cima dele — '
      + 'a folga é a altura RENDERIZADA da barra de fora',
      'seção top ' + (g.secao && g.secao.top) + ' alt ' + (g.secao && g.secao.alt)
      + ' · álbum top ' + (g.card && g.card.top));
    // ===== E O `top` É A PROFUNDIDADE, NUNCA O TIPO DO BLOCO (v1.5.15) =====
    // A v1.5.14 deu a TODO `.hymnal-card.expanded` o `top` do segundo degrau —
    // inclusive aos hinários e às séries, que moram na RAIZ e não têm barra
    // nenhuma acima. O vão que sobrava não é neutro: ele É o scrollport, então
    // a lista rolava por ali À VISTA. Os DOIS relatos do operador saem dele —
    // *"a lista está vazando acima"* (as faixas do próprio card aparecendo por
    // cima da barra que as encabeça) e *"essa sobreposição também permanece,
    // mesmo após terminar a lista de um álbum… parecendo que um álbum está
    // pertencendo a outro"* (a barra DESGRUDANDO: ela sobe do slot dela até
    // sumir, e nesse trecho continua inteira no topo, pintada por cima das
    // coleções seguintes, que já estão à vista).
    //
    // A régua é a COMPARAÇÃO com o álbum aninhado, medida na mesma passada: as
    // duas são a mesma classe e o que as separa é onde elas moram. Um `top`
    // escrito por TIPO passa numa das duas e reprova na outra.
    checar(g.raiz && g.raiz.pos === 'sticky' && g.raiz.top === 0,
      '[' + tema + '] e a coleção da RAIZ gruda no topo do scrollport: ela é '
      + 'nível 1 como a seção, e não há barra nenhuma acima dela',
      'raiz top ' + (g.raiz && g.raiz.top) + ' · álbum aninhado top '
      + (g.card && g.card.top));
    // ===== E NADA DA LISTA ROLA ACIMA DE UMA TAMPA COLADA (v1.5.15) =====
    // A metade FINA do mesmo relato: o `padding` de um scroller fica DENTRO do
    // scrollport, então as faixas apareciam por .5rem acima da barra que as
    // encabeça — em qualquer nível, inclusive na seção. Como MARGEM o vão é o
    // mesmo e fica FORA, e nada rola por ali — a régua correta é o `padding`
    // do SCROLLER, não a posição renderizada do primeiro filho (ver abaixo).
    checar(t.paddingTopoScroller === 0,
      '[' + tema + '] e o SCROLLER continua sem padding-top: é ele que é '
      + 'scrollport, e a lista rolaria por ele à vista', t.paddingTopoScroller + 'px');
    // ===== E O PRIMEIRO CARD VOLTOU A RESPIRAR DA BARRA DE BUSCA (v1.5.20) =====
    // Relato do operador: *"a margem do card da coleção favoritos, na
    // biblioteca e a barra de buscas no topo, está desproporcional aos
    // espaçamentos que já temos entre as coleções. Fazendo a coleção colar no
    // topo, e errando o design correto"*.
    //
    // Até a v1.5.19 este caso exigia ZERO aqui — era a mesma régua do padding
    // acima, porque na época o único jeito de haver respiro ERA padding do
    // scroller. A v1.5.20 separa as duas perguntas: o padding do scroller
    // segue proibido (caso de cima), mas o respiro do PRIMEIRO FILHO
    // (`margin-top`, que não é scrollport) voltou a existir — do MESMO
    // tamanho do `--sp-5` que separa duas coleções no `#hymnResults` de
    // verdade (ver `lista-da-biblioteca.test.mjs`, que mede a comparação
    // completa nessa lista real; aqui, sem o id, a régua é o TOKEN).
    checar(t.respiroDoTopo !== null && Math.abs(t.respiroDoTopo - t.sp5Px) <= 0.6,
      '[' + tema + '] e o primeiro card respira da barra de busca — nem '
      + 'colado (o defeito relatado), nem um valor à parte do `--sp-5`',
      t.respiroDoTopo + 'px contra --sp-5 de ' + t.sp5Px + 'px');
    // ===== E A FAIXA DE UMA COLEÇÃO DA RAIZ POUSA EM PAPEL (v1.5.15) =====
    // Relato do operador sobre a v1.5.14: *"isso era pra ser assim? fundo azul
    // nos itens do provai e vede? e etc...?"*.
    //
    // A árvore da Biblioteca não tem profundidade uniforme: uma seção contém
    // CARDS, uma coleção da raiz contém FAIXAS. Sem fundo próprio, a MESMA
    // `.hymn-result` pousava em duas bases — papel dentro de uma seção, POÇO
    // num hinário ou numa série da raiz, que é nível 1. A regra completa é que
    // o poço é a MOLDURA de um agrupamento e o papel é onde o conteúdo pousa,
    // e a placa é o degrau de baixo que faltava.
    //
    // AS DUAS METADES: a placa tem degrau de VERDADE contra o poço em volta
    // (senão ela não existe), e ela vale o MESMO que o card de álbum de dentro
    // de uma seção (senão a faixa continua pousando em duas cores conforme onde
    // a coleção calha de morar, que é o relato).
    const rp = t.raizPlaca || {};
    const dPoçoPlaca = razao(rp.bloco, rp.placa);
    checar(ehOpaco(rp.bloco) && ehOpaco(rp.placa) && dPoçoPlaca >= 1.28,
      '[' + tema + '] a lista de uma coleção da RAIZ pousa numa placa com degrau '
      + 'de verdade contra o poço em volta', dPoçoPlaca.toFixed(2) + ':1');
    checar(ehOpaco(t.card) && razao(rp.placa, t.card) < 1.05,
      '[' + tema + '] e essa placa vale o MESMO que o card de álbum: a faixa '
      + 'pousa na mesma cor em qualquer lugar do acervo, que é o relato',
      'placa ' + rp.placa + ' · card de álbum ' + t.card);
    checar(razao(rp.faixa, rp.placa) < 1.05,
      '[' + tema + '] e a faixa continua sem fundo próprio dentro dela — a placa '
      + 'é do agrupamento, não da linha', 'faixa ' + rp.faixa + ' · placa ' + rp.placa);
    // ===== E A MOLDURA NÃO PODE TER NADA DENTRO DELA ANTES DA BARRA (v1.5.10) =====
    // Relato do operador: *"verifique o tamanho e espaçamento dos favoritos,
    // pois está deslocado o seu card de topo em relação a caixa dele"*.
    // Um `padding-top: .2rem` no primeiro grupo fazia a lista não começar
    // colada no topo. Enquanto a seção não tinha caixa aquilo era o respiro da
    // LISTA; com a moldura da v1.5.9 ele virou uma faixa de 3,2px DENTRO da
    // caixa — MEDIDO: caixa em 59,2 e barra em 63,4.
    //
    // A régua é a MOLDURA, e não zero: 1px de borda é exatamente o que tem de
    // sobrar entre o topo do bloco e o topo da barra, e escrever "0" aqui
    // reprovaria o desenho certo.
    //
    // E O HOST DESTE CASO NÃO É O DO APP (v1.5.17). A lista medida aqui é uma
    // `<ul class="popup-list">` PRÓPRIA, criada e anexada à folha (ver o
    // `montarLista` lá em cima), e o que este caso guarda é o que ela nomeia:
    // que nenhum RECUO DA LISTA vaze para dentro do bloco. No `#hymnResults` de
    // verdade sobram ~4,8px acima da barra desde a v1.5.17 — mas eles não são
    // recuo da lista: são o BLOCO crescendo para preencher a tela, e o alvo e o
    // `--press` crescem com ele (o `lista-da-biblioteca.test.mjs`, bloco D6, é
    // quem prova isso). Dois hosts, duas perguntas; medir aqui o `#hymnResults`
    // faria este caso reprovar um desenho deliberado.
    checar(t.faixaAcimaDaBarra !== null
      && Math.abs(t.faixaAcimaDaBarra - t.molduraSecaoPx) <= 0.6,
      '[' + tema + '] entre o topo da caixa e a barra só há a MOLDURA: nenhum '
      + 'recuo da lista vaza para dentro do bloco',
      t.faixaAcimaDaBarra + 'px acima da barra, moldura de ' + t.molduraSecaoPx + 'px');
    // ===== E O PRIMEIRO CARD NÃO NASCE COLADO NA TAMPA (v1.5.10) =====
    // Relato: *"verifique o espaçamento entre o card de titulo da coleção e o
    // primeiro item desta coleção, parece estar sem espaçamento correto"*. O
    // corpo aberto era `padding: 0 .4rem .45rem` — sem recuo em cima —, então o
    // primeiro card começava EXATAMENTE onde a barra acaba (MEDIDO: vão de 0px)
    // enquanto os seguintes eram separados por .35rem. A régua é a COMPARAÇÃO
    // com esse `gap`: o número em si é decisão de desenho, o que não pode é a
    // primeira vizinha da coluna valer menos que as outras.
    checar(t.vaoTampaPrimeiro !== null && t.gapEntreCards > 0
      && Math.abs(t.vaoTampaPrimeiro - t.gapEntreCards) <= 0.6,
      '[' + tema + '] e o primeiro card respira da tampa o MESMO que os cards '
      + 'respiram entre si',
      t.vaoTampaPrimeiro + 'px contra um gap de ' + t.gapEntreCards + 'px');
    // ===== E OS DOIS DIVIDEM O TOM: quem os separa é a LINHA =====
    // É a troca inteira dita como asserção — antes o degrau de tom era o único
    // separador e não havia degrau para três níveis; agora os dois níveis de
    // agrupamento pintam o MESMO e a moldura faz o trabalho. Um degrau entre
    // eles não seria erro, mas seria a escada de volta competindo com a linha.
    //
    // **A metade que importa é a de BAIXO**: a faixa (nível 3) tem de se ver
    // dentro do card, e é ela que decide o tom das caixas. `--item-fill` é
    // branco a 80% no tema claro — desenhado para pousar num card acinzentado.
    // MEDIDO com as caixas em `--panel`: a faixa a **1,00:1** do card, isto é,
    // sumida.
    // ===== A ALTERNÂNCIA: PAPEL → POÇO → PAPEL (v1.5.14) =====
    // Este caso EXIGIA que seção e card dividissem o tom (1,00:1), porque a
    // moldura fazia o trabalho e a escada não tinha degrau para os dois. Hoje
    // ele exige o oposto, e é a troca de premissa inteira dita como asserção:
    // a escada ACUMULA e acaba (quatro níveis sobre branco põem o nível 3 em
    // #b3b3b3, o cinza que o operador recusou); a alternância não acumula, e
    // por isso não tem teto. O card volta ao tom da JANELA — é isso que
    // dispensa um quarto tom — e o poço se destaca dos dois.
    const dJanelaSecao = razao(t.folha, t.secao);
    const dSecaoCard = razao(t.secao, t.card);
    checar(ehOpaco(t.secao) && ehOpaco(t.card) && dSecaoCard >= 1.28,
      '[' + tema + '] o card se destaca do poço da seção com degrau de VERDADE '
      + '— é ele que substitui a moldura', dSecaoCard.toFixed(2) + ':1');
    checar(ehOpaco(t.folha) && dJanelaSecao >= 1.28,
      '[' + tema + '] e o poço se destaca da janela pelo mesmo degrau',
      dJanelaSecao.toFixed(2) + ':1');
    // E O CARD VOLTA AO TOM DA JANELA — a metade que prova que isto é
    // ALTERNÂNCIA e não uma escada com um degrau a mais. Sem ela, um terceiro
    // tom passaria aqui e o problema de 2026 voltaria pela porta dos fundos:
    // uma escada de quatro é o que não cabe.
    checar(ehOpaco(t.card) && razao(t.folha, t.card) < 1.05,
      '[' + tema + '] e o card veste o MESMO tom da janela: a profundidade '
      + 'alterna entre DUAS superfícies, nunca empilha uma terceira',
      'janela ' + t.folha + ' · card ' + t.card);
    // O NÍVEL 3 NÃO TEM PREENCHIMENTO. Ele é conteúdo do card, não um
    // agrupamento: o que o separa da vizinha é o espaço (a regra R0), e o
    // preenchimento fica reservado ao ESTADO — é isso que faz "no ar" saltar
    // numa lista em que nada mais é pintado.
    checar(transparente(t.faixa),
      '[' + tema + '] e a FAIXA não tem fundo próprio: preenchimento na '
      + 'Biblioteca passou a significar ESTADO, e nada mais', t.faixa);
    // ===== E ABRIR NÃO TROCA A COR DE NADA (v1.5.9) =====
    // Relato do operador: *"verifique também a mudança para tons cinzas ao
    // selecionar o item, pois está sendo inconsistente com sua cor real"*. A
    // tampa de um card ABERTO lia `--camada`, que o `.expanded` redeclarava —
    // então abrir trocava o tom dela, e sobre um card tingido isso saía CINZA.
    //
    // **ISTO É UMA GUARDA, e não a prova da correção — dito porque a diferença
    // importa.** O defeito morreu com a paleta: sem matiz, o `--panel-2` que o
    // `.expanded` reservava deixou de contradizer o que o card pinta, e hoje a
    // tampa tem tom PRÓPRIO nos dois estados (a regra `> .coll-bar` do
    // `.acervo`), o que a torna imune por construção. Nenhuma reversão pequena
    // reprova aqui — verificado. O que este caso faz é impedir que a
    // dependência volte: quem reintroduzir uma tampa que lê `--camada` num
    // estado e não no outro encontra esta linha.
    // A régua é a IGUALDADE entre os dois estados, porque quem diz que a caixa
    // abriu é o corpo à vista e a seta girada (*"ABERTO = não é cor"*).
    checar(t.tampaFechada !== 'AUSENTE' && t.tampaFechada === t.tampaAberta,
      '[' + tema + '] e a tampa de um card tem o MESMO tom fechada e aberta: '
      + 'abrir não troca a cor de nada',
      'fechada ' + t.tampaFechada + ' · aberta ' + t.tampaAberta);
    // ===== O TOM DA CAIXA É O AZUL FRACO, NUNCA O CINZA ESCURO (v1.5.10) =====
    // Pedido do operador, com as duas capturas: *"essa predominância cinza
    // escura está muito ruim em especial no tema claro. porque não usou o azul
    // fraco como cor principal dos cards?"*.
    //
    // **A PRESSÃO PARA DESFAZER ISTO É REAL, e é por ela que o caso existe.** O
    // nível 3 (`--item-fill`, branco a 80% no claro) se lê MELHOR sobre o cinza
    // escuro — 1,32:1 contra 1,17:1 —, então quem for apertar aquele número
    // encontra `--panel-2` como a resposta óbvia e desfaz o pedido sem saber que
    // desfez. A régua é um VIZINHO RENDERIZADO: o botão de ação que mora na
    // barra da própria seção veste `--btn-accent`, e a caixa tem de vestir a
    // mesma superfície. Comparar com o token lido de volta provaria só que a
    // folha declara o que declara.
    // O POÇO É PARENTE DO AZUL FRACO, NÃO IGUAL A ELE (v1.5.14). Este caso
    // exigia igualdade com `--btn-accent` (a superfície do botão de ação da
    // própria barra), e a igualdade era o defeito: `--btn-accent` mede 1,21:1
    // contra a janela branca, abaixo do piso, e foi por isso que a caixa
    // precisava de uma moldura para existir. O poço é o MESMO azul aprofundado
    // até o degrau ser real — então ele tem de diferir do botão, e o botão
    // continua se vendo DENTRO dele.
    checar(t.botaoAcao !== 'AUSENTE' && ehOpaco(t.secao)
      && razao(t.secao, t.botaoAcao) > 1.03,
      '[' + tema + '] o poço difere do botão de ação que mora na barra dele — '
      + 'o azul fraco não tinha degrau contra a janela, e é essa a razão de o '
      + 'poço existir', 'poço ' + t.secao + ' · botão ' + t.botaoAcao);
    // ===== A CAIXA SE VÊ SOBRE A JANELA — E QUEM A FECHA É A LINHA (v1.5.10) =====
    //
    // Este caso EXIGIA 1,28:1 entre a janela e a seção, isto é, o degrau da
    // escada fazendo sozinho o trabalho. **Isso deixou de ser verdade quando o
    // operador escolheu o tom:** *"essa predominância cinza escura está muito
    // ruim em especial no tema claro. porque não usou o azul fraco como cor
    // principal dos cards?"*. `--btn-accent` é uma superfície CLARA nos dois
    // temas — MEDIDO, 1,21:1 contra a janela branca e 1,14:1 no escuro —, e
    // exigir o degrau antigo aqui reprovaria o desenho que o operador pediu.
    //
    // A régua nova é a do desenho da v1.5.9, escrita por extenso: a caixa não
    // pode COINCIDIR com a base (o 1,00:1 é o defeito da v5.241, e é o único
    // desfecho inaceitável), e quem a FECHA é a moldura — que precisa de
    // contraste de verdade contra a janela, senão a linha existe no CSS e não
    // na tela. As duas metades são inseparáveis: sem a primeira, um tom igual
    // ao da base passa "porque tem borda"; sem a segunda, uma borda da cor do
    // fundo passa "porque o tom difere".
    const d2 = razao(t.folha, t.secao);
    const dMoldura = razao(t.molduraCor, t.folha);
    checar(ehOpaco(t.folha) && ehOpaco(t.secao) && d2 >= 1.10,
      '[' + tema + '] a caixa da seção não coincide com a base da janela',
      d2.toFixed(2) + ':1');
    checar(t.molduraCor !== 'AUSENTE' && ehOpaco(t.molduraCor) && dMoldura >= 1.5,
      '[' + tema + '] e quem FECHA a caixa é a moldura, com contraste de verdade '
      + 'contra a janela — sem isso a linha existe no CSS e não na tela',
      dMoldura.toFixed(2) + ':1');
    // ...e NENHUM par de níveis pode coincidir, adjacente ou não — o "avô com a
    // cor do neto" é o defeito que a alternância de dois tons produzia por
    // construção, e ele reapareceria numa refatoração que voltasse a ela.
    //
    // O piso deste par é 1,05:1 e não os 1,28:1 dos adjacentes, e a razão é
    // aritmética, não preguiça: no tema CLARO a escada NÃO pode ser monotônica.
    // A página é cinza e o nível 1 é branco (a convenção de toda UI clara, e a
    // que a paleta adota desde a v5.192), então o primeiro degrau sobe e os
    // seguintes só podem descer — folha #dfe3e7 → seção #ffffff → card #d4dae2,
    // com folha × card em 1,09:1 (a página é BRANCA desde a v1.14.80; o piso
    // de 1,05 continua sendo o que vale para o par que não se encosta). Isso não se lê como ambiguidade porque os dois
    // NUNCA se encostam: entre eles há sempre a moldura branca da seção. Exigir
    // monotonia aqui reprovaria um desenho correto (verificado: foi o que a
    // primeira versão deste caso fez).
    // E NENHUM PAR COINCIDE — agora o par que se pula é a TAMPA contra o CARD, os
    // dois blocos que de fato aparecem juntos numa seção aberta. (Era folha ×
    // card, que com a seção fora da conta virou o par medido logo acima.)
    const dPula = razao(t.barra, t.card);
    checar(ehOpaco(t.card) && dPula >= 1.05,
      '[' + tema + '] e a tampa da seção não coincide com o card que ela abre',
      'tampa × card ' + dPula.toFixed(2) + ':1');
    // v5.271: a faixa GANHOU preenchimento. A v5.267 tirou o filete e pôs o
    // espaço no lugar, mas deixou a faixa sem fundo — e um vão da mesma cor dos
    // dois lados não separa nada, que foi o relato do operador ("os itens ficam
    // soltos no mesmo ambiente, dificultando a visualização de sua área de
    // toque"). O que este caso trava agora são as três metades: ela PINTA, ela
    // não desenha filete, e o espaço entre duas continua existindo — sem o
    // último, um bloco colado no outro volta a não ter área de toque legível.
    // INVERTIDO na v1.5.14: a faixa NÃO tem preenchimento. Ela é conteúdo do
    // card, não um agrupamento, e o que a separa da vizinha é o ESPAÇO — a
    // regra R0 do projeto (*"o quarto degrau é o espaço"*), que subiu um nível
    // porque saiu uma camada de caixas. O filete continua tendo de ser zero: o
    // que mudou é que agora ele é zero em TODA a Biblioteca.
    checar(transparente(t.faixa) && parseFloat(t.faixaFilete) === 0 && t.faixaGap > 0,
      '[' + tema + '] a faixa não tem preenchimento NEM filete: o que a separa '
      + 'da vizinha é o espaço (' + t.faixa + ', gap ' + t.faixaGap + 'px)');
    // ===== E O TEXTO DELA É LEGÍVEL SOBRE ESSE PREENCHIMENTO (v5.296) =====
    //
    // Relato do operador: *"a cor do texto dos itens dentro do álbum na
    // biblioteca, pois no tema claro, o fundo dos cards está escuro"*. MEDIDO
    // antes de mexer: **3,45:1** no tema claro, a 13,12px — reprova AA.
    //
    // A causa era HERANÇA: `.coll-group` é a regra do RÓTULO da seção (caixa
    // alta, `--muted`) e, desde que a seção virou o BLOCO que contém a barra e
    // o corpo (v5.237), ela é o contêiner de tudo o que a Biblioteca desenha —
    // então o nome de cada faixa saía na cor de um cabeçalho. Nenhum teste
    // olhava para a COR DO TEXTO desta árvore: os casos daqui mediam os FUNDOS,
    // e a escada de tons estava (e continua) correta.
    //
    // O piso é o de AA para texto pequeno, e a asserção é de RAZÃO e nunca de
    // cor: um literal copiado para cá envelhece na primeira troca de paleta, e
    // envelhece parecendo correto.
    const dTexto = t.nomeCor !== 'AUSENTE' && t.faixaEfetiva !== 'AUSENTE'
      ? razao(t.nomeCor, t.faixaEfetiva) : 0;
    checar(dTexto >= 4.5,
      '[' + tema + '] e o NOME dentro dela é legível sobre esse preenchimento: '
      + dTexto.toFixed(2) + ':1 a ' + t.nomeTam + 'px (era 3,45:1 no claro — a '
      + 'linha herdava a cor do RÓTULO da seção)');
    // O outro lado, e ele é o que impede a correção de virar "tudo virou
    // `--text`": a cor de RÓTULO da barra continua existindo e continua sem
    // alcançar as linhas. Cor de rótulo e cor de conteúdo são duas coisas, e o
    // defeito da v5.296 era exatamente uma valendo pela outra.
    //
    // **A PEÇA MEDIDA MUDOU na v1.5.11, e a regra não.** Era o NOME da seção,
    // que subiu para `--text` junto com o título do card (*"padronize em caixa
    // alta, ou em formatação normal"*, mais o pedido de afastar o texto do
    // azul). Quem carrega o `--muted` da barra hoje é o CONTADOR, e é contra
    // ele que a não-contaminação se afirma — nivelar a barra inteira continua
    // reprovando aqui.
    checar(!!t.rotuloNumero && t.rotuloNumero !== t.nomeCor,
      '[' + tema + '] mas a cor de RÓTULO da barra continua existindo e não '
      + 'alcança as linhas (' + (t.rotuloNumero || '?') + ' contra ' + t.nomeCor
      + ' da linha)');
    // ===== A LINHA DE CONTEÚDO SE AFASTA DO TEXTO (v5.297) =====
    //
    // A regra que o relato *"não melhorou a leitura"* obrigou a escrever. A
    // faixa vestia `--surface`, e recesso é uma regra sobre PROFUNDIDADE: no
    // escuro ela afasta do texto claro, no CLARO ela empurra na direção dele —
    // rgb(182,187,194), ~50% de luminância, o meio-tom exato. Ali `--text` dava
    // 4,59:1 (passava AA e não se lia) e branco daria 1,93:1: não havia cor de
    // texto que resolvesse, porque o defeito era a SUPERFÍCIE.
    //
    // A asserção é a REGRA e não um valor, e por isso vale nos dois temas sem
    // um `if` de tema: **a linha que carrega o texto contrasta com ele MAIS que
    // o contêiner dela.** Um recesso de volta a reprova no claro (verificado) e
    // continua passando no escuro, que é exatamente a assimetria do defeito.
    const dLinha = t.textoCor && t.faixaEfetiva !== 'AUSENTE'
      ? razao(t.textoCor, t.faixaEfetiva) : 0;
    const dCartao = t.textoCor && ehOpaco(t.card) ? razao(t.textoCor, t.card) : 0;
    // O PISO PASSOU DE `>` PARA `>=` na v1.5.14, e a razão é que o defeito
    // deixou de ser alcançável por este caminho: sem preenchimento na faixa, a
    // superfície que carrega o texto É a do card, e as duas razões são iguais
    // por construção. A guarda continua valendo e continua sendo a mesma regra
    // — quem reintroduzir um recesso na faixa derruba `dLinha` abaixo de
    // `dCartao` no tema claro (o meio-tom da v5.297) e reprova aqui.
    checar(dLinha >= dCartao && dLinha >= 4.5,
      '[' + tema + '] e a superfície que carrega o texto NUNCA o aproxima do '
      + 'fundo: a faixa contrasta pelo menos tanto quanto o card que a contém ('
      + dLinha.toFixed(2) + ':1 contra ' + dCartao.toFixed(2) + ':1)');
    // ===== E O CONTEÚDO NÃO É DESENHADO COMO UM RÓTULO (v5.297) =====
    //
    // A outra metade do mesmo vazamento, e a que o operador de fato via: a
    // Biblioteca INTEIRA saía em MAIÚSCULAS com espaçamento de rótulo, porque
    // `text-transform` e `letter-spacing` herdam e nada lá dentro os reescreve.
    // Caixa alta a 13px é mais lenta de ler e mais larga — era ela que truncava
    // "001. SANTO, SANTO, SANTO! (CANTAD…" numa linha que cabia.
    const normal = (o) => !!o && o.tt === 'none' && o.ls === 'normal';
    checar(normal(t.nomeTipo) && normal(t.tituloTipo),
      '[' + tema + '] e nem o nome da faixa nem o título do álbum são desenhados '
      + 'como RÓTULO — sem caixa alta e sem espaçamento de cabeçalho ('
      + (t.nomeTipo ? t.nomeTipo.tt + '/' + t.nomeTipo.ls : '?') + ')');
    // ===== E A BARRA DA SEÇÃO ENTROU NA MESMA REGRA (v1.5.11) =====
    // Este caso era a metade NEGATIVA do de cima — *"mas a BARRA da seção
    // continua em caixa alta e espaçada"* —, e o pedido do operador o revoga:
    // *"Nessas coleções, padronize em caixa alta, ou em formatação normal"*. Na
    // raiz da Biblioteca uma seção e um card fixo são LINHAS IRMÃS, e saíam em
    // caixas diferentes ("CDS OFICIAIS" ao lado de "Hinário Adventista 2022").
    //
    // A escolha é a normal pela medição que o caso acima já cita: caixa alta a
    // 14px é mais lenta de ler e mais LARGA, e os nomes desta lista são longos.
    // O que ela carregava — o ranqueamento da seção sobre o card (v1.3.14) —
    // passou para a MOLDURA na v1.5.9, que é o que torna a remoção segura.
    //
    // A metade que impede o nivelamento largo demais vem logo abaixo: o NÚMERO
    // continua sendo metadado.
    checar(!!t.rotulo && t.rotulo.tt === 'none' && t.rotulo.ls === 'normal',
      '[' + tema + '] e a BARRA da seção entrou na MESMA formatação: uma seção e '
      + 'um card fixo são linhas irmãs na raiz, e agora se escrevem igual',
      (t.rotulo ? t.rotulo.tt + '/' + t.rotulo.ls : '?'));
    // ===== O NOME DA SEÇÃO VESTE A COR DE NOME, E O NÚMERO NÃO (v1.5.11) =====
    // Pedido: *"aproveite para pôr o texto em branco no tema claro para os
    // textos sobre o azul"*. **Branco não é possível** — MEDIDO, sobre a tampa
    // (`#bdcada` no claro) ele dá 1,66:1, e AA pede 4,5:1. O que o pedido
    // alcança é o outro lado: o texto tem de se AFASTAR do azul, e no tema
    // claro isso só se faz escurecendo. O nome herdava `--muted` (4,00:1,
    // abaixo de AA) e passou a `--text` (5,33:1).
    //
    // A régua é o TÍTULO DO CARD ao lado — o vizinho renderizado com que ele se
    // padroniza —, e a segunda metade é o que impede a correção de virar um
    // nivelamento da barra inteira: o CONTADOR continua em metadado. Sem ela,
    // pintar tudo de `--text` passaria.
    checar(!!t.rotulo && !!t.tituloCor && t.rotulo.cor === t.tituloCor,
      '[' + tema + '] e o NOME dela veste a cor do título do card ao lado — o '
      + 'branco que o pedido nomeia mede 1,66:1 sobre a tampa, e o caminho '
      + 'legível é o oposto dele',
      'seção ' + (t.rotulo ? t.rotulo.cor : '?') + ' · card ' + t.tituloCor);
    checar(!!t.rotuloNumero && !!t.tituloCor && t.rotuloNumero !== t.tituloCor,
      '[' + tema + '] mas o CONTADOR continua sendo metadado: a regra é NOME em '
      + '`--text` e NÚMERO em `--muted`, não a barra inteira nivelada',
      t.rotuloNumero);
    // ===== E NO TEMA CLARO ESSE TEXTO É PRETO, NÃO O `night` (v1.5.12) =====
    // Terceira e última rodada do operador sobre a legibilidade desta tela:
    // *"então use a cor preta pra os textos e não cinza como me parece ser
    // hoje"*.
    //
    // **É UM DESVIO DECLARADO DA PALETA OFICIAL, e é por isso que ele precisa
    // de caso.** `#4a4a4a` é o `night` — um dos dezoito valores da identidade
    // IASD e o texto que ela prescreve —, então quem for conferir a paleta
    // contra a marca encontra o preto, conclui que é um deslize e o "corrige"
    // de volta, em silêncio e de boa-fé. A régua aqui é um LITERAL de
    // propósito: a decisão É um valor escolhido contra a paleta, e não há
    // vizinho renderizado que a carregue.
    //
    // Só no tema CLARO: no escuro o texto é o off-white de sempre, e preto ali
    // seria invisível.
    if (tema === 'claro') {
      checar(t.tituloCor === 'rgb(0, 0, 0)',
        '[claro] e o texto deste tema é PRETO, não o `night` oficial (#4a4a4a) — '
        + 'desvio pedido pelo operador, com a identidade dizendo o contrário',
        t.tituloCor);
    }
  } catch (e) {
    checar(false, 'a medição da escada de camadas (' + tema + ') terminou sem exceção ('
      + (e && e.message) + ')');
  }
}

// ── OS FAVORITOS OCUPAM O VÃO, E VESTEM O TOM DAS OUTRAS (v5.273 → v5.282) ─
// Pedido do operador: *"a seção dos favoritos ocupa a altura que sobra além do
// espaço das outras seções no formato colapsado (mesmo que não haja nenhum
// favorito), dessa forma a visão comum inicial vai ser as listas de coleções
// empilhadas na base"*, mais *"aumentar ligeiramente o espaço entre as outras
// coleções, elas estão muito coladas entre si"*.
//
// E O TOM PRÓPRIO SAIU (v5.282): *"ajuste as cores dela para que ela fique
// igual as outras coleções"*. A asserção INVERTEU — de "distinto" para
// "idêntico" —, e ela é medida nos DOIS níveis (a seção e a linha dentro dela),
// porque o tom que saiu arrastava um degrau de dentro junto: pintar só o nível
// externo de volta ao padrão deixaria as linhas num tom que não é o das outras,
// e nenhuma medida da seção sozinha pegaria isso.
//
// A medição é na LISTA DE VERDADE (`#hymnResults`, dentro da folha) e com a
// folha em altura FIXA: as três regras deste lote são de layout, e um `<ul>`
// solto no `<body>` não tem vão nenhum a repartir — ele cresce com o conteúdo,
// e "a seção ocupa o que sobra" seria verdade por vacuidade.
for (const tema of ['escuro', 'claro']) {
  try {
    const v = await pg.evaluate(async (tema) => {
      document.documentElement.setAttribute('data-tema', tema);
      setAppMode('full');
      openHymnSearch(false);
      // A JANELA ASSENTA ANTES DE SER MEDIDA (v1.5.0): ela SOBE agora, e este
      // caso mede caixas — a barra abaixo dela, a base da lista. Medida no meio
      // da subida, a folha responde o ponto de partida.
      await new Promise((r) => setTimeout(r, 500));
      grupoAberto = ''; favAberto = true;
      // TUDO FECHADO É A PRECONDIÇÃO, e desde a v1.0.1 `grupoAberto = ''` não
      // basta para dizê-la: as coleções fixas moram na RAIZ, então um card que
      // um caso anterior deixou expandido não está mais dentro de uma seção
      // fechada (`display: none`) — ele fica no ar, com a lista de faixas
      // inteira, e a tela deixa de ter o vão que este caso mede.
      allCollections().forEach((c) => { ui(c.id).expanded = false; });
      hymnResultsEl.innerHTML = '';   // `renderCollectionsList` ACRESCENTA (v5.232)
      renderCollectionsList(hymnResultsEl, () => {}, { semTotal: true });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const secoes = [...hymnResultsEl.querySelectorAll('.coll-group--drop')];
      const fav = secoes.find((s) => s.classList.contains('coll-group--fav'));
      const outras = secoes.filter((s) => !s.classList.contains('coll-group--fav'));
      const cx = (el) => getComputedStyle(el);
      const r = {
        // A seção aberta (a dos favoritos, no estado em que a tela abre) mede
        // muito mais que uma barra fechada: é ela que come o vão.
        altFav: fav ? fav.getBoundingClientRect().height : 0,
        altOutra: outras.length ? outras[0].getBoundingClientRect().height : 0,
        // E as fechadas ficam EMPILHADAS NA BASE: a última delas termina onde a
        // lista termina (descontado o padding de baixo).
        fundoUltima: outras.length
          ? outras[outras.length - 1].getBoundingClientRect().bottom : 0,
        fundoLista: hymnResultsEl.getBoundingClientRect().bottom
          - parseFloat(cx(hymnResultsEl).paddingBottom),
        // O TETO da tampa: desde a v1.13.12 a sobra é das coleções, até ele.
        teto: parseFloat(cx(hymnResultsEl).getPropertyValue('--lib-teto-px')),
        // O TOM DA SEÇÃO, e o das outras ao lado: desde a v5.282 a afirmação é
        // que os dois são IGUAIS.
        corFav: fav ? cx(fav).backgroundColor : 'AUSENTE',
        corOutra: outras.length ? cx(outras[0]).backgroundColor : 'AUSENTE',
        // A base da janela — é contra ela que o DEGRAU de uma seção é medido
        // (v1.5.8): com cada coleção na própria matiz, "mesma cor" deixou de ser
        // dizível e o que se afirma é "mesmo degrau".
        baseJanela: cx(document.querySelector('.popup-sheet--lib')).backgroundColor,
        // (O par "linha dos favoritos × linha de uma coleção" foi medido aqui
        // na v5.282 e saiu na v5.283: a linha de favorito DEIXOU de vestir o
        // tom de card, que era o defeito seguinte. Quem afirma o degrau de
        // dentro agora é o bloco `item`, montado logo abaixo com uma FAIXA de
        // álbum de verdade ao lado.)
        // O ESPAÇO entre seções, contra o das linhas de uma lista comum: a
        // relação é a afirmação (um número aqui envelheceria na primeira troca
        // de medida), e ela é o pedido — uma seção não é uma linha.
        gapSecoes: parseFloat(cx(hymnResultsEl).rowGap),
        // ===== A BARRA E AS LINHAS PREENCHEM A SEÇÃO (v5.273) =====
        // Relato do operador: *"os cards ficaram com seus elementos
        // centralizados de forma incorreta, desalinhando e espremendo
        // cabeçalhos e listas"*. A causa: `.coll-group` é `display: flex;
        // align-items: center`, e o `--drop` a neutralizava com
        // `display: block` — pôr a seção aberta em `display: flex` RESSUSCITOU
        // aquele `align-items`, e a barra passou a encolher ao próprio texto
        // (centrada) enquanto as linhas mais largas vazavam pelos dois lados.
        // A largura é a asserção: um filho que se recusa a esticar mede menos
        // que o contêiner, e um que vaza mede mais.
        larguras: (() => {
          const abertas = secoes.filter((x) => x.classList.contains('aberto'));
          const alvo = abertas[0] || fav;
          if (!alvo) return null;
          const dentro = alvo.getBoundingClientRect().width;
          const barra = alvo.querySelector('.coll-group-bar');
          const corpo = alvo.querySelector('.coll-group-corpo');
          const linha = corpo && corpo.firstElementChild;
          return {
            secao: dentro,
            barra: barra ? barra.getBoundingClientRect().width : 0,
            corpo: corpo ? corpo.getBoundingClientRect().width : 0,
            linha: linha ? linha.getBoundingClientRect().width : 0,
            // E o texto do cabeçalho começa na ESQUERDA, junto da seta.
            esqBarra: barra ? barra.getBoundingClientRect().left : 0,
            esqSecao: alvo.getBoundingClientRect().left,
          };
        })(),
        gapLista: (() => {
          const u = document.createElement('ul');
          u.className = 'popup-list';
          document.body.appendChild(u);
          const g = parseFloat(getComputedStyle(u).rowGap);
          u.remove();
          return g;
        })(),
      };
      // E UMA COLEÇÃO ABERTA MEDE O CONTEÚDO DELA, nada mais (v5.276). A v5.273
      // fazia a seção ABERTA crescer, qualquer que fosse, e o operador achou o
      // preço: *"coleções com menos itens como o hinário… expandem mais do que
      // precisaria em relação à quantidade e altura necessária para os itens"*.
      // O vão é dos Favoritos; uma coleção que o tomasse ficaria com meia tela
      // de fundo vazio embaixo de dois cards.
      window.__semearSecao();   // o `setAppMode` acima passou pelo reset (v1.1.4)
      grupoAberto = 'Álbuns de exemplo';
      hymnResultsEl.innerHTML = '';   // `renderCollectionsList` ACRESCENTA (v5.232)
      renderCollectionsList(hymnResultsEl, () => {}, { semTotal: true });
      await new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f)));
      const todas = [...hymnResultsEl.querySelectorAll('.coll-group--drop')];
      const colecao = todas.find((x) => x.classList.contains('aberto')
        && !x.classList.contains('coll-group--fav'));
      const favSecao = todas.find((x) => x.classList.contains('coll-group--fav'));
      const sobra = (el) => (el ? el.getBoundingClientRect().height
        - [...el.children].reduce((n, c) => n + c.getBoundingClientRect().height, 0) : -1);
      r.outra = {
        // O VAZIO dentro da coleção aberta: ela não pode absorver nada além do
        // padding próprio.
        sobraColecao: sobra(colecao),
        // E A ALTURA DOS FAVORITOS, para comparar com a de antes: é ela que a
        // v5.277 fixa.
        altFav: favSecao ? favSecao.getBoundingClientRect().height : -1,
      };
      // ===== UM FAVORITO É UM ITEM, NÃO UM ÁLBUM (v5.283) =====
      //
      // Pedido do operador: *"torne os itens na lista de favoritos, com sua cor
      // de card igual as cores dos itens individuais dentro dos álbuns, para
      // diferenciar entre álbum e item"*. Medido antes de mexer, nos dois
      // temas: linha de favorito e card de álbum pintavam **1,00:1** — a mesma
      // cor, literalmente.
      //
      // A COR EFETIVA, e não o `backgroundColor` declarado: os recessos deste
      // app são overlays com ALFA, e `getComputedStyle` devolve o alfa, não a
      // composição — uma asserção sobre o valor declarado compararia
      // `rgba(0,0,0,.24)` com um `#3c4753` opaco e diria que eles "diferem"
      // sem ter medido cor nenhuma. Subir a árvore compondo até o primeiro
      // fundo opaco é exatamente o que o navegador pinta.
      const efetiva = (el) => {
        if (!el) return null;
        const pilha = [];
        for (let n = el; n; n = n.parentElement) {
          const m = getComputedStyle(n).backgroundColor.match(/[\d.]+/g);
          if (!m) continue;
          const a = m.length > 3 ? Number(m[3]) : 1;
          if (a === 0) continue;
          pilha.push([Number(m[0]), Number(m[1]), Number(m[2]), a]);
          if (a === 1) break;
        }
        let c = [0, 0, 0];
        for (let k = pilha.length - 1; k >= 0; k--) {
          const [vr, vg, vb, va] = pilha[k];
          c = [vr * va + c[0] * (1 - va), vg * va + c[1] * (1 - va), vb * va + c[2] * (1 - va)];
        }
        return c.map(Math.round).join(', ');
      };
      // Uma FAIXA de álbum de verdade, no MESMO documento: a comparação inteira
      // é entre dois pontos da árvore real. Montar a marcação à mão mediria a
      // minha marcação; o que se monta aqui é o ESTADO (`expanded`) de que o
      // app precisa para desenhar as faixas ele mesmo.
      //
      // É O ÁLBUM SEMEADO (`album-77`), e não um hinário (v1.0.1): as coleções
      // fixas subiram para a RAIZ, e o par medido aqui — favorito × faixa de
      // álbum — só significa alguma coisa DENTRO da seção aberta, que é onde o
      // operador vê os dois lado a lado. Um hinário expandido desenharia as
      // faixas dele na raiz, fora do escopo que as sondas abaixo pedem.
      ui('album-77').expanded = true; ui('album-77').shown = 100;
      const favRec = await AVDB.addMedia(new Blob(['f'], { type: 'audio/mpeg' }),
        { name: 'Louvor favorito', list: 'favs' });
      // E UMA PASTA SINCRONIZADA na mesma lista (v5.284): ela é o outro lado do
      // par, e sem ela este caso mediria metade da regra. A lista `opfsFolders`
      // é o que `renderFolderList` lê — não há banco a montar.
      opfsFolders.push({ id: 'pasta-smoke', name: 'Vídeos do culto', count: 12 });
      await recarregarFavoritos();
      hymnResultsEl.innerHTML = '';
      renderCollectionsList(hymnResultsEl, () => {}, { semTotal: true });
      await new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f)));
      const favCorpo = hymnResultsEl.querySelector('[data-fav-corpo]');
      r.item = {
        // A SONDA DO ITEM não cita a placa DE PROPÓSITO: um seletor que só
        // existe na forma nova falha por "não achei" em qualquer forma antiga,
        // e uma asserção que reprova por seletor ausente não mediu cor nenhuma
        // — ela diria a mesma coisa se o item estivesse com a cor certa. Pelo
        // que ele NÃO é (uma pasta), ela mede em qualquer arranjo.
        favLinha: efetiva(favCorpo && favCorpo.querySelector('.lib-item:not(.folder-opfs)')),
        // DENTRO DA SEÇÃO ABERTA, e o escopo é o caso (v1.0.1): as quatro
        // coleções fixas passaram a ser cards da RAIZ, então um seletor solto
        // pega o primeiro delas — que se apoia na FOLHA, não numa seção. As
        // duas cores comparadas aqui só significam alguma coisa no mesmo
        // aninhamento em que o operador as vê.
        faixa: efetiva(hymnResultsEl.querySelector(
          '.coll-group--drop.aberto:not(.coll-group--fav) .coll-songs > .hymn-result')),
        cardAlbum: efetiva(hymnResultsEl.querySelector(
          '.coll-group--drop.aberto:not(.coll-group--fav) .hymnal-card')),
        pasta: efetiva(favCorpo && favCorpo.querySelector('.folder-opfs')),
        // E A ESTRUTURA, dos DOIS lados: o item DENTRO da placa, a pasta IRMÃ
        // dela. É o que dá a cada um a base que o faz aparecer, e sem os dois
        // uma pasta empurrada para dentro da placa passaria na medida de cor no
        // dia em que a placa e o corpo voltassem a ter o mesmo tom.
        itemNaPlaca: !!(favCorpo && favCorpo.querySelector('.fav-itens > .lib-item')),
        pastaSolta: !!(favCorpo && favCorpo.querySelector(':scope > .folder-opfs')),
        // ===== AS MÃES (v1.5.8) =====
        // Com cada coleção vestindo a própria matiz, comparar cores ABSOLUTAS
        // entre duas seções deixou de significar alguma coisa: o que se quer
        // afirmar nunca foi "estas duas peças são da mesma cor", era "estas duas
        // peças ocupam o mesmo DEGRAU". Com as mães na mão, o degrau é uma razão
        // — e ela sobrevive à cor.
        // A MÃE DA LINHA É A PLACA (`.fav-itens`), não a seção: é ela que pinta
        // e é sobre ela que a linha compõe. Medir contra a seção dá 1,03:1 e faz
        // o caso reprovar um app que está certo — foi o primeiro corte.
        maeFav: efetiva(favCorpo && favCorpo.querySelector('.fav-itens')),
        // A da PASTA é a seção: ela é IRMÃ da placa, não filha dela.
        maePasta: efetiva(favCorpo && favCorpo.closest('.coll-group--drop')),
        maeFaixa: efetiva(hymnResultsEl.querySelector(
          '.coll-group--drop.aberto:not(.coll-group--fav) .hymnal-card')),
        maeCard: efetiva(hymnResultsEl.querySelector(
          '.coll-group--drop.aberto:not(.coll-group--fav)')),
        // AS MOLDURAS do par pasta × item (v1.5.9): é a linha que os separa
        // desde que os dois passaram a pousar na mesma área.
        molduraPasta: (() => {
          const el = favCorpo && favCorpo.querySelector('.folder-opfs');
          return el ? getComputedStyle(el).borderTopWidth : 'AUSENTE';
        })(),
        molduraFavLinha: (() => {
          const el = favCorpo && favCorpo.querySelector('.fav-itens > .lib-item');
          return el ? getComputedStyle(el).borderTopWidth : 'AUSENTE';
        })(),
      };
      opfsFolders.length = 0;
      await AVDB.listRemove('favs', favRec.id);
      await recarregarFavoritos();
      // `album-77` fica ABERTO: é o estado declarado do fixture da seção (ver
      // `SECAO`, no topo), e os casos seguintes contam com ele.
    // ===== A BARRA SAIU DA FOLHA (v1.5.0) =====
    // Ela era o topo da Biblioteca (v5.280/v5.281) e virou a `.lib-bar` da caixa
    // de controles — o pedido do operador foi *"vamos trazer toda a barra de
    // buscas da biblioteca, ela vai ficar agora ali fora da biblioteca"*. O que
    // se mede aqui muda de lugar mas não de natureza: a lista continua sendo a
    // única coisa que rola, e a barra continua parada enquanto ela rola. A
    // diferença é que agora a barra está FORA — e é isso que a asserção da
    // ausência (`semBarraDentro`) prende: duas barras seriam duas verdades sobre
    // o mesmo campo, e a de dentro sumiria atrás da de fora.
    //
    // MEDIDA DEPOIS do bloco acima, e de propósito: a rolagem só existe com
    // uma COLEÇÃO ABERTA — com tudo colapsado o vão dos favoritos é
    // justamente o que sobra, a lista cabe inteira e não haveria rolagem a
    // afirmar (a mesma propriedade do desenho que o caso do reset da
    // Biblioteca já tinha encontrado).
    r.barra = (() => {
        const folha = document.querySelector('#hymnSearchPopup .popup-sheet');
        const bar = document.querySelector('.lib-bar');
        const fechar = document.getElementById('hymnSearchToggle');
        const campo = document.getElementById('hymnSearchInput');
        const cx2 = (el) => el.getBoundingClientRect();
        // Uma rolagem de VERDADE na lista, com o conteúdo que este caso já
        // montou (a seção aberta transborda). `scrollTop` aqui é legítimo: o
        // que se mede é se a BARRA acompanha, não se a lista aceita o dedo.
        const barraAntes = cx2(bar).top;
        hymnResultsEl.scrollTop = 200;
        const rolou = hymnResultsEl.scrollTop;
        const barraDepois = cx2(bar).top;
        hymnResultsEl.scrollTop = 0;
        return {
          semCabecalho: !document.querySelector('#hymnSearchPopup .popup-header'),
          semTitulo: !document.getElementById('hymnSearchTitle'),
          // A BARRA É A CABEÇA DA JANELA (v1.5.1): ela vive DENTRO dela, e é o
          // primeiro filho — é isso que a faz subir junto e parar no topo.
          barraDentro: folha.firstElementChild === bar,
          // O miolo é UM por vez: a lista, ou o sorteio no lugar dela.
          listaDepois: bar.nextElementSibling === document.getElementById('hymnResults')
            && [...folha.children].slice(1).filter((n) => getComputedStyle(n).display !== 'none').length === 1,
          // E ELA É O TOPO da janela quando aberta: com o campo ali, o teclado
          // — que sobe da base — não tem como cobri-lo.
          barraNoTopo: Math.abs(cx2(bar).top - cx2(folha).top) <= 1,
          listaAbaixo: Math.round(cx2(hymnResultsEl).top) >= Math.round(cx2(bar).bottom) - 1,
          fecharL: cx2(fechar).width, fecharA: cx2(fechar).height,
          campoA: cx2(campo).height,
          barraAntes, barraDepois, rolou,
          overscroll: cx(hymnResultsEl).overscrollBehaviorY,
          overscrollRaiz: cx(document.documentElement).overscrollBehaviorY,
        };
      })();
      grupoAberto = ''; favAberto = true;
      closeHymnSearch();
      document.documentElement.setAttribute('data-tema', 'escuro');
      return r;
    }, tema);
    const lum = (s) => {
      const m = s.match(/[\d.]+/g) || [];
      const c = m.slice(0, 3).map((x) => {
        const n = Number(x) / 255;
        return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const razao = (a, b) => {
      const x = lum(a); const y = lum(b);
      return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    };
    // ELA TEM A ALTURA DO QUE MOSTRA (v1.13.12, revogando o vão da v5.273):
    // *"remova o sistema de preencher o espaço disponível… o sistema prefere
    // distribuir o espaço livre no dimensionamento de todas as coleções juntas"*.
    // A sobra vai para as FECHADAS — até o teto da tampa; o que passa dele fica
    // abaixo da última.
    checar(Math.abs(v.fundoUltima - v.fundoLista) <= 1 || v.altOutra >= v.teto - 0.5,
      '[' + tema + '] a sobra da tela vai para as coleções fechadas: ou a última termina '
      + 'onde a lista termina, ou elas estão no teto (' + Math.round(v.altOutra) + 'px de '
      + Math.round(v.teto) + ' · ' + Math.round(v.fundoUltima) + ' contra '
      + Math.round(v.fundoLista) + ')');
    // ===== ELA VESTE O TOM DAS OUTRAS (v5.282 → v1.5.8) =====
    // A afirmação INVERTEU duas vezes. Da v5.273 à v5.281 este par era
    // "distinto", com piso de 1,15:1; a v5.282 o fez IGUAL, por string, a pedido
    // (*"ajuste as cores dela para que ela fique igual as outras coleções"*).
    // A v1.5.8 deu a cada coleção a própria matiz — logo "igual" deixou de ser
    // dizível, e o que sobrevive do pedido é o que ele queria: **a dos Favoritos
    // não tem tom PRÓPRIO, ela é mais uma da fileira.** A régua passou a ser a
    // ESCADA: ela está no mesmo degrau que as outras (mesma razão contra a base
    // da janela), e não uma peça com regra só dela.
    const degrauFav = v.corFav !== 'AUSENTE' ? razao(v.corFav, v.baseJanela) : 0;
    const degrauOutra = v.corOutra !== 'AUSENTE' ? razao(v.corOutra, v.baseJanela) : 0;
    checar(degrauFav > 0 && Math.abs(degrauFav - degrauOutra) < 0.06,
      '[' + tema + '] ela veste o MESMO tom das outras seções, sem cor própria ('
      + v.corFav + ' contra ' + v.corOutra + ')');
    // ===== E A LINHA DE FAVORITO É UM ITEM, NÃO UM ÁLBUM (v5.283 → v1.5.8) =====
    //
    // **A RÉGUA DEIXOU DE SER A COR E PASSOU A SER O DEGRAU.** Os dois pares
    // deste bloco comparavam cores ABSOLUTAS entre DUAS seções — a dos Favoritos
    // e a de um álbum —, e isso funcionava enquanto todas as coleções eram
    // cinzas. Com cada uma vestindo a própria matiz (v1.5.8), "estas duas peças
    // são da mesma cor" deixou de ser dizível; o que os pedidos queriam dizer,
    // e continua verdade, é **"estas duas peças ocupam o mesmo DEGRAU"** — a
    // mesma razão contra o que as hospeda.
    //
    // A metade do PROPÓSITO fica, e migra para dentro de UMA seção: o item e a
    // pasta moram nos Favoritos, e é ali que "um desce e o outro não" se vê.
    const it = v.item || {};
    const grau = (a, b) => (a && b ? razao('rgb(' + a + ')', 'rgb(' + b + ')') : 0);
    const gFav = grau(it.favLinha, it.maeFav);
    const gFaixa = grau(it.faixa, it.maeFaixa);
    // A RÉGUA MUDOU DE NOVO na v1.5.14, e o PROPÓSITO é o mesmo desde a v5.283:
    // um item é um item nos dois lugares. Era "o mesmo degrau"; hoje o nível 3
    // não tem degrau nenhum — nem aqui nem no álbum —, então a igualdade se
    // afirma sobre a AUSÊNCIA. Separá-los devolveria duas receitas para o mesmo
    // papel, que é o defeito que a v5.297 fechou.
    checar(Math.abs(gFav - gFaixa) < 0.08,
      '[' + tema + '] a linha de favorito e a faixa de um álbum têm o MESMO '
      + 'tratamento — nenhuma das duas tem preenchimento próprio ('
      + gFav.toFixed(2) + ':1 contra ' + gFaixa.toFixed(2) + ':1)',
      it.favLinha + ' sobre ' + it.maeFav + ' · ' + it.faixa + ' sobre ' + it.maeFaixa);
    // ===== MAS A PASTA SINCRONIZADA CONTINUA SENDO UM ÁLBUM (v5.284) =====
    // Pedido do operador: *"mantenha apenas as pastas sincronizadas dos
    // favoritos como cores de álbum"*. Uma pasta guarda muitos arquivos — ela é
    // um contêiner —, e é o "apenas" que faz deste par uma REGRA em vez de duas
    // cores: o item desce, a pasta não.
    const gPasta = grau(it.pasta, it.maePasta);
    const gCard = grau(it.cardAlbum, it.maeCard);
    checar(gPasta > 0 && Math.abs(gPasta - gCard) < 0.10,
      '[' + tema + '] mas a PASTA sincronizada ocupa o degrau de um ÁLBUM ('
      + gPasta.toFixed(2) + ':1 contra ' + gCard.toFixed(2) + ':1)',
      it.pasta + ' sobre ' + it.maeFav + ' · ' + it.cardAlbum + ' sobre ' + it.maeCard);
    // ===== E O QUE A SEPARA DO ITEM VOLTOU A SER O DEGRAU (v1.5.14) =====
    // Este par já foi afirmado por TOM (v5.284), depois por MOLDURA (v1.5.9) e
    // agora por tom de novo — e a ida e volta não é indecisão: a moldura só
    // entrou porque a escada tinha ficado sem degrau para gastar, e com o poço
    // ela voltou a ter. A pasta é um CONTÊINER (nível 2, papel) e o item ao
    // lado é conteúdo (nível 3, sem preenchimento), então o degrau existe de
    // novo e não custa um traço.
    // A ESTRUTURA continua sendo afirmada junto (a pasta solta, o item na
    // placa): sem ela, uma pasta empurrada para dentro da placa passaria na
    // medida de cor.
    const temMoldura = (x) => (x && x !== 'AUSENTE' && parseFloat(x) > 0);
    checar(!temMoldura(it.molduraPasta) && !temMoldura(it.molduraFavLinha)
      && gPasta >= 1.28 && gFav < 1.05
      && it.pastaSolta && it.itemNaPlaca,
      '[' + tema + '] e ela se separa do ITEM ao lado por DEGRAU, sem traço — a '
      + 'pasta é IRMÃ da placa e o item mora DENTRO dela (pasta '
      + gPasta.toFixed(2) + ':1, item ' + gFav.toFixed(2) + ':1, molduras '
      + it.molduraPasta + '/' + it.molduraFavLinha
      + (it.pastaSolta ? '' : ', mas a pasta está dentro da placa')
      + (it.itemNaPlaca ? '' : ', mas o item está fora dela') + ')');
    const L = v.larguras;
    // A TOLERÂNCIA É A MOLDURA (v1.5.9): a caixa da seção ganhou 1px de linha de
    // cada lado, e a barra e o corpo preenchem a caixa de CONTEÚDO — que é 2px
    // mais estreita que a de borda, e é a de borda que `offsetWidth` devolve.
    // Isso é a linha existindo, não uma peça encolhida ao próprio texto (que é o
    // defeito que este caso pega, e que vale dezenas de pixels).
    checar(!!L && Math.abs(L.barra - L.secao) <= 3 && Math.abs(L.corpo - L.secao) <= 3,
      '[' + tema + '] a barra e o corpo PREENCHEM a seção aberta — nada é centrado '
      + 'nem encolhido ao próprio texto (' + (L ? Math.round(L.barra) + '/'
      + Math.round(L.corpo) + ' de ' + Math.round(L.secao) : '?') + 'px)');
    checar(!!L && L.linha > 0 && L.linha <= L.secao + 1 && L.esqBarra >= L.esqSecao - 1,
      '[' + tema + '] e uma linha de dentro não vaza para fora dela ('
      + (L ? Math.round(L.linha) + 'px numa seção de ' + Math.round(L.secao) : '?') + 'px)');
    // ===== O VÃO NÃO É REPARTIDO (v5.277) =====
    // A queixa daquele lote escrita como medida: a altura da seção dos
    // Favoritos é a MESMA com uma coleção aberta e com nenhuma. Com o
    // `flex-grow` de antes ela encolhia para repartir o vão com a coleção —
    // *"ao abrir uma coleção, ele encolhe os favoritos para dar espaço à
    // coleção aberta"*.
    //
    // Ela continua verdadeira depois de o vão virar um PISO (v5.282) porque
    // aqui a lista de favoritos está VAZIA: nada empurra a seção além do
    // mínimo. Quem afirma o outro lado — que ela CRESCE quando a lista pede
    // mais — é o `boot-nativo.test.mjs`, que é o único que sabe pôr favoritos
    // no banco.
    checar(Math.abs(v.outra.altFav - v.altFav) <= 1,
      '[' + tema + '] e essa altura NÃO MUDA quando uma coleção abre: o vão é '
      + 'do vizinho, não repartido (' + Math.round(v.altFav) + 'px → '
      + Math.round(v.outra.altFav) + 'px)');
    // E a coleção aberta mede o CONTEÚDO dela: o vazio dentro dela é só o
    // padding próprio, nunca metade da tela.
    checar(v.outra.sobraColecao >= 0 && v.outra.sobraColecao < v.altOutra,
      '[' + tema + '] e a COLEÇÃO aberta mede o conteúdo dela, sem inchar ('
      + Math.round(v.outra.sobraColecao) + 'px de vazio dentro dela)');
    // A JANELA É UMA COLUNA `[barra][miolo]` (v1.5.1): sem cabeçalho e sem
    // título, com a barra como CABEÇA dela. O cabeçalho saiu na v5.258 (era uma
    // faixa repetindo o nome do botão que abre a tela), e o que ocupa o topo
    // desde então é a barra de busca — que é o que faz o teclado, que sobe da
    // base, não ter como cobrir o campo.
    checar(v.barra.semCabecalho && v.barra.semTitulo
      && v.barra.barraDentro && v.barra.listaDepois,
      '[' + tema + '] a janela é uma coluna `[barra][miolo]`: sem cabeçalho e sem '
      + 'título — a barra É a cabeça dela');
    checar(v.barra.barraNoTopo && v.barra.listaAbaixo,
      '[' + tema + '] e ela é o TOPO da janela aberta: com o campo ali, o teclado '
      + '— que sobe da base — não tem como cobri-lo');
    // ===== E A LISTA ROLA SEM LEVAR A BARRA JUNTO (v5.281) =====
    // O relato do operador era que a barra não fica fixa durante a rolagem. A
    // estrutura sempre esteve certa — e é isso que a primeira metade mede, com
    // uma rolagem de verdade. A segunda é a causa do que ele viu no APARELHO:
    // sem `overscroll-behavior`, a rolagem que chega ao fim ENCADEIA para a
    // página, e do Android 12 em diante isso é o efeito STRETCH, que desloca a
    // camada inteira — barra fixa incluída. Um navegador de mesa não reproduz o
    // stretch, então o que se afirma aqui é a regra que o desliga.
    checar(v.barra.rolou > 0 && Math.abs(v.barra.barraDepois - v.barra.barraAntes) <= 1,
      '[' + tema + '] e a lista rola SEM levar a barra junto ('
      + Math.round(v.barra.rolou) + 'px de rolagem, a barra parada em '
      + Math.round(v.barra.barraDepois) + ')');
    checar(v.barra.overscroll === 'contain' && v.barra.overscrollRaiz === 'none',
      '[' + tema + '] e a rolagem PARA na lista: sem o encadeamento, o stretch '
      + 'do Android não desloca a camada inteira',
      'lista ' + v.barra.overscroll + ' · raiz ' + v.barra.overscrollRaiz);
    // A ALTURA é a do CAMPO — quem manda na linha é ele. **A LARGURA saiu daqui
    // na v1.5.5**: ela virou a da coluna do transporte (pedido do operador), o
    // que revogou o QUADRADO da v5.277, e é o `barra-em-qualquer-tela.test.mjs`
    // que a mede — em QUATRO larguras de tela, porque uma medida fixa alinha com
    // uma grade proporcional numa largura e erra em todas as outras.
    checar(v.barra.fecharL > 0 && Math.abs(v.barra.fecharA - v.barra.campoA) <= 1,
      '[' + tema + '] o ✕ tem a ALTURA do campo ('
      + Math.round(v.barra.fecharL) + '×' + Math.round(v.barra.fecharA)
      + ', campo ' + Math.round(v.barra.campoA) + 'px de altura)');
    checar(v.gapSecoes > v.gapLista,
      '[' + tema + '] e uma SEÇÃO respira mais que uma linha de lista ('
      + v.gapSecoes + 'px contra ' + v.gapLista + 'px)');
  } catch (e) {
    checar(false, 'a medição do vão dos favoritos (' + tema + ') terminou sem exceção ('
      + (e && e.message) + ')');
  }
}

// ── A LINHA INTEIRA É O ALVO (v5.278 → v5.285) ───────────────────────────
// Relato que abriu o caso, na v5.278: *"é extremamente comum tentar clicar em
// adicionar e acabar tocando no corpo do card, abrindo os detalhes da letra"*.
// Aquela versão cresceu o alvo dos DOIS botões por um `::after` até as bordas
// da linha; a v5.285 removeu os botões, a pedido do operador, e com eles a
// classe inteira de erro: não há mais dois desfechos a confundir.
//
// O caso continua medindo o que o DEDO encontra (`elementFromPoint`), e a
// afirmação ficou mais forte: TODO ponto da linha — os quatro cantos, as
// bordas e o meio — leva ao mesmo lugar. Um botão que voltasse a aparecer ali
// reprova aqui, que é exatamente o que este caso existe para impedir.
//
// ELE ESPERA A JANELA DA BIBLIOTECA POUSAR (v1.5.1), e isto é sobre o que o
// dedo encontra, não zelo de oráculo. A janela é de tela cheia e recebe toque
// SEMPRE — fechada inclusive, porque a barra vive nela —, então enquanto ela
// desce ela cobre o que está por baixo. Medido aqui: o bloco anterior a fechou,
// nenhum quadro foi desenhado desde então, e a transição continuava no primeiro
// instante dela (`currentTime: 0`, transform IDENTIDADE) — todo ponto da linha
// respondia `LI.coll-group`, o conteúdo da janela em queda. Esperar pelo FIM da
// animação é a técnica do `gaveta()` lá em cima, e pelo mesmo motivo: esperar
// pelo FATO, nunca pelo valor que se vai afirmar.
await pg.evaluate(() => closeHymnSearch());
await pg.waitForFunction(() => {
  const el = document.querySelector('#hymnSearchPopup .popup-sheet');
  return !!el && el.getAnimations().every((a) => a.playState !== 'running');
}, null, { timeout: 5000 });
try {
  const alvo = await pg.evaluate(() => {
    setAppMode('full');
    const c = allCollections().find((x) => x.kind === 'hymnal');
    collState[c.id] = { indexSyncedAt: Date.now(), isHymnal: true,
      songs: [1, 2, 3].map((i) => ({ id_music: 'q' + i, name: 'Hino ' + i, track: i,
        has_instrumental_music: false, duration: '3:47' })) };
    ui(c.id).expanded = true; ui(c.id).shown = 100;
    const lista = document.createElement('ul');
    lista.className = 'hymnal-list';
    // POR CIMA DE TUDO: solta no fim do `<body>`, a linha caía na altura da barra da Biblioteca
    // fechada, e o ponto de baixo media a barra.
    lista.style.cssText = 'width:390px;margin:0;position:fixed;left:11px;top:0;z-index:400';
    document.body.appendChild(lista);
    window.__semearSecao();   // o `setAppMode` acima passou pelo reset (v1.1.4)
    grupoAberto = 'Álbuns de exemplo';
    renderCollectionsList(lista, () => {}, { semTotal: true });
    const linha = lista.querySelector('.coll-songs > .hymn-result');
    const lb = linha.getBoundingClientRect();
    // O que o toque encontra: a própria linha, ou um alvo CONCORRENTE dentro
    // dela. Qualquer `button` conta como concorrente — o caso não conhece os
    // nomes dos que saíram, e é isso que o faz valer para o próximo que
    // aparecer.
    const quem = (x, y) => {
      const e = document.elementFromPoint(x, y);
      if (!e) return 'nada';
      if (!linha.contains(e)) return 'fora';
      return e.closest('button') ? 'BOTÃO' : 'linha';
    };
    // O CANTO É MEDIDO POR DENTRO DO RAIO, e isto não é afrouxar a asserção.
    // A linha tem `border-radius: var(--radius-btn)` (8px), e um canto
    // arredondado NÃO é da linha: `elementFromPoint` ali devolve o pai, que é o
    // comportamento CERTO do CSS. Cravar 2px no canto geométrico afirmava algo
    // FALSO sobre um retângulo redondo — e a asserção só passava por acidente de
    // layout: no runner do CI ela reprovava desde a v5.314 (medido: mesma caixa
    // 355×48, mesmo `cantoDir: "UL.coll-songs"`), verde na máquina de quem a
    // escreveu. Com `continue-on-error` no passo, o run ficava VERDE com 14/15.
    //
    // O que a asserção quer dizer continua inteiro: a REGIÃO do canto leva à
    // linha, e não a um alvo concorrente. O ponto medido é o mais próximo do
    // canto que a linha de fato PINTA.
    const raio = parseFloat(getComputedStyle(linha).borderTopRightRadius) || 0;
    const pontos = {
      meio: quem(lb.left + lb.width / 2, lb.top + lb.height / 2),
      esquerda: quem(lb.left + 4, lb.top + lb.height / 2),
      direita: quem(lb.right - 2, lb.top + lb.height / 2),
      topo: quem(lb.left + lb.width / 2, lb.top + 2),
      base: quem(lb.left + lb.width / 2, lb.bottom - 2),
      cantoDir: quem(lb.right - raio - 1, lb.top + raio + 1),
      // O quadrado da esquerda é onde o ▶ vivia: é o ponto que mais precisa
      // levar à linha agora, porque é onde o dedo aprendeu a mirar.
      quadrado: quem(lb.left + 20, lb.top + lb.height / 2),
    };
    const r = {
      pontos,
      // A GEOMETRIA VIAJA JUNTO, e não por zelo: esta asserção reprovou no CI e
      // passou em toda máquina de desenvolvimento, e o log dizia só a frase.
      // Sem a caixa e sem o elemento que cada ponto de fato encontrou, o único
      // caminho é adivinhar — ou publicar um lote só para instrumentar.
      caixa: [Math.round(lb.left), Math.round(lb.top), Math.round(lb.width), Math.round(lb.height)],
      raio,
      janela: [window.innerWidth, window.innerHeight],
      achou: Object.fromEntries(Object.entries({
        meio: [lb.left + lb.width / 2, lb.top + lb.height / 2],
        esquerda: [lb.left + 4, lb.top + lb.height / 2],
        direita: [lb.right - 2, lb.top + lb.height / 2],
        topo: [lb.left + lb.width / 2, lb.top + 2],
        base: [lb.left + lb.width / 2, lb.bottom - 2],
        cantoDir: [lb.right - raio - 1, lb.top + raio + 1],
        quadrado: [lb.left + 20, lb.top + lb.height / 2],
      }).map(([k, [x, y]]) => {
        const e = document.elementFromPoint(x, y);
        return [k, e ? e.tagName + '.' + String(e.className || '').split(' ')[0] : 'nada'];
      })),
      botoesNaLinha: linha.querySelectorAll('.row button').length,
      // E a LARGURA do nome, que é o que a remoção devolve: ela não vira número
      // fixo aqui (depende da fonte), mas a fração da linha é a afirmação.
      fracaoDoNome: linha.querySelector('.hymn-name').getBoundingClientRect().width / lb.width,
    };
    lista.remove(); delete collState[c.id]; grupoAberto = '';
    return r;
  });
  checar(alvo.botoesNaLinha === 0,
    'a faixa da Biblioteca não tem BOTÃO nenhum na linha: o ▶ e o + saíram, e o '
    + 'toque é do corpo inteiro (v5.285)',
    alvo.botoesNaLinha + ' botão(ões)');
  const todos = Object.entries(alvo.pontos);
  const errados = todos.filter(([, v]) => v !== 'linha');
  checar(errados.length === 0,
    'e TODO ponto dela leva ao mesmo lugar — cantos, bordas e meio, inclusive o '
    + 'quadrado onde o ▶ vivia: não há dois desfechos a confundir',
    errados.length
      ? JSON.stringify({ errados: Object.fromEntries(errados), achou: alvo.achou,
        caixa: alvo.caixa, janela: alvo.janela })
      : todos.length + ' pontos');
  checar(alvo.fracaoDoNome > 0.6,
    'e o NOME recebeu a largura que os dois botões ocupavam ('
    + Math.round(alvo.fracaoDoNome * 100) + '% da linha)');
} catch (e) {
  checar(false, 'a medição do alvo da faixa terminou sem exceção ('
    + (e && e.message) + ')');
}

// ── A GAVETA DE OPÇÕES DA FAIXA (v5.286) ─────────────────────────────────
// Sete pedidos do operador sobre a gaveta que a v5.285 criou, e dois deles são
// defeitos que ela introduziu — o caso cobre os dois grupos porque eles vivem
// na mesma peça e um conserto pode desfazer o outro.
try {
  const g = await pg.evaluate(async () => {
    setAppMode('full');
    const c = allCollections().find((x) => x.kind === 'hymnal');
    // DUAS músicas, e a segunda não é enfeite: a queixa da v5.287 é que a
    // gaveta se mescla com "a lista dos outros itens abaixo", e sem uma linha
    // VIZINHA não há o que comparar.
    collState[c.id] = { indexSyncedAt: Date.now(), isHymnal: true,
      songs: [
        { id_music: 'g1', name: 'Meu Lugar no Mundo', track: 1,
          has_instrumental_music: true, duration: '3:47' },
        { id_music: 'g2', name: 'Vem, Senhor Jesus', track: 2,
          has_instrumental_music: true, duration: '4:02' },
      ] };
    ui(c.id).expanded = true; ui(c.id).shown = 100;
    const lista = document.createElement('ul');
    lista.className = 'hymnal-list'; lista.style.width = '390px';
    // ELA SAI DO FLUXO (v1.5.2), e a razão é o que este bloco faz depois: ele
    // PRESSIONA de verdade, com o mouse, em coordenadas da tela. Solta no
    // `<body>`, a fixture cai onde o layout a puser — e uma delas é a faixa em
    // que a barra da Biblioteca repousa, que é um overlay e recebe o toque. No
    // app essa faixa é o `padding-top` da caixa de controles e não hospeda nada;
    // aqui ela engolia a pressão, e o que reprovava era o `:active` que nunca
    // aconteceu. Fixada no topo e acima da camada da janela, a fixture é sempre
    // quem o dedo encontra. Os tons medidos não mudam: o pai continua sendo o
    // `<body>`, isto é, o nível da página.
    lista.style.position = 'fixed'; lista.style.top = '0'; lista.style.left = '0';
    lista.style.zIndex = '250';
    document.body.appendChild(lista);
    window.__semearSecao();   // o `setAppMode` acima passou pelo reset (v1.1.4)
    grupoAberto = 'Álbuns de exemplo';
    renderCollectionsList(lista, () => {}, { semTotal: true });
    // DENTRO DA SEÇÃO ABERTA (v1.0.1): a gaveta é comparada com a FAIXA VIZINHA
    // e com o CARD que a contém, e as três cores só se comparam no mesmo
    // aninhamento. Solto, o seletor passou a pegar as faixas de uma coleção da
    // RAIZ, que se apoia na folha — outro fundo, outra conta.
    const naSecao = '.coll-group--drop.aberto:not(.coll-group--fav) ';
    const linhas = [...lista.querySelectorAll('.coll-songs > .hymn-result')];
    const li = linhas[0];
    li.querySelector('.row').click();
    await new Promise((r) => setTimeout(r, 350));
    const op = li.querySelector('.hymn-opcoes');
    const efetiva = (el) => {
      if (!el) return null;
      const pilha = [];
      for (let n = el; n; n = n.parentElement) {
        const m = getComputedStyle(n).backgroundColor.match(/[\d.]+/g);
        if (!m) continue;
        const a = m.length > 3 ? Number(m[3]) : 1;
        if (a === 0) continue;
        pilha.push([Number(m[0]), Number(m[1]), Number(m[2]), a]);
        if (a === 1) break;
      }
      let c2 = [0, 0, 0];
      for (let k = pilha.length - 1; k >= 0; k--) {
        const [vr, vg, vb, va] = pilha[k];
        c2 = [vr * va + c2[0] * (1 - va), vg * va + c2[1] * (1 - va), vb * va + c2[2] * (1 - va)];
      }
      return c2.map(Math.round).join(', ');
    };
    const r = {
      // 1 · OS MARCADORES DE LISTA (defeito da v5.285): a `<ul>` do corpo não
      // herdava `list-style: none` de ninguém, e o navegador desenhava os
      // quadradinhos que o operador viu à esquerda dos cards.
      marcador: getComputedStyle(op).listStyleType,
      // 2 · O SELETOR tem TRÊS segmentos, e "Letra" é um deles.
      seg: [...op.querySelectorAll('.song-menu-seg .fit-opt')].map((e) => e.textContent),
      // 3 · OS DESTINOS SÃO BOTÕES DIRETOS (v1.13.34): uma fileira de quadrados,
      // "Tocar agora" na ponta esquerda e o auxiliar de leitura na direita — sem
      // caixa de marcar e sem Confirmar.
      botoes: [...op.querySelectorAll('.dest-botoes > button')].map((b) => b.dataset.dest),
      rotulos: [...op.querySelectorAll('.dest-botoes > button')].map((b) => b.getAttribute('aria-label')),
      semMarcar: !op.querySelector('.song-menu-check, .song-menu-go'),
      quadrados: [...op.querySelectorAll('.dest-botoes > button')].map((b) => {
        const q = b.getBoundingClientRect();
        return [+q.width.toFixed(1), +q.height.toFixed(1)];
      }),
      umaFileira: new Set([...op.querySelectorAll('.dest-botoes > button')]
        .map((b) => Math.round(b.getBoundingClientRect().top))).size === 1,
      fundoBotao: efetiva(op.querySelector('.dest-btn')),
      // 5 · O CONTRASTE DA GAVETA (v5.287), nos DOIS TEMAS — e são dois porque
      // o tom dela INVERTE de direção entre eles (poço no escuro, folha no
      // claro; a medição está em `tokens.css`). Medir um só aprovaria metade do
      // desenho, e foi justamente o tema escuro que reprovou no aparelho.
      cores: (() => {
        const antes = document.documentElement.getAttribute('data-tema');
        const out = {};
        for (const tema of ['escuro', 'claro']) {
          document.documentElement.setAttribute('data-tema', tema);
          out[tema] = {
            gaveta: efetiva(li.querySelector('.hymn-gaveta')),
            botao: efetiva(op.querySelector('.dest-btn')),
            vizinha: efetiva(linhas[1]),
            card: efetiva(lista.querySelector('.hymnal-card')),
          };
        }
        if (antes) document.documentElement.setAttribute('data-tema', antes);
        else document.documentElement.removeAttribute('data-tema');
        return out;
      })(),
      // 6 · E NUMA MÚSICA O QUINTO BOTÃO ABRE O LEITOR (v1.2.25 → v1.13.34): o
      // auxiliar de leitura do transporte, apontado para esta faixa e sem levar
      // nada ao telão. A caixa de texto da letra não existe mais aqui dentro.
      caixaDeLetra: !!li.querySelector('.hymn-lyrics'),
      leitor: await (async () => {
        const ver = op.querySelector('.dest-botoes > [data-dest="leitura"]');
        if (!ver) return null;
        const rotulo = ver.getAttribute('aria-label');
        const largura = Math.round(ver.getBoundingClientRect().width);
        ver.click();   // o ouvinte é `async`: monta o alvo antes de abrir
        for (let i = 0; i < 120 && !lyricsPopupEl.classList.contains('open'); i++) {
          await new Promise((r2) => setTimeout(r2, 25));
        }
        const r2 = {
          rotulo,
          largura,
          aberto: lyricsPopupEl.classList.contains('open'),
          titulo: (document.getElementById('lyricsPopupTitle') || {}).textContent || '',
          // A LARGURA NÃO MUDA (v5.287): aqui ela não pode mudar por
          // construção — há uma frase só —, e é isso que a asserção diz.
          larguraDepois: Math.round(
            op.querySelector('.dest-botoes > [data-dest="leitura"]').getBoundingClientRect().width),
        };
        // FECHADO antes de sair: a pressão de verdade lá fora mira a gaveta, e
        // um backdrop aberto por cima dela mediria o toque em outra coisa.
        closeLyricsPopup();
        return r2;
      })(),
    };
    // Deixa a lista NO DOCUMENTO para a pressão de verdade lá fora; quem a
    // remove é o segundo `evaluate`.
    window.__gaveta = { lista, li, op };
    return r;
  });
  // ===== O FEEDBACK NÃO ENCOLHE A SEÇÃO INTEIRA (v5.286) =====
  // Relato do operador: *"o feedback de toque está encolhendo toda a seção de
  // opções do item, ao tocar em apenas uma das opções"*. A causa é o `:active`
  // do `.lib-item` sendo satisfeito por um botão DENTRO dele — e o que se mexe
  // é a linha mais a gaveta, meia tela por causa de um toque de 40px.
  //
  // A pressão é de VERDADE (`mouse.down`), porque `:active` não se simula com
  // classe: o que se mede é o `transform` computado da linha ENQUANTO o botão
  // está pressionado, que é exatamente o instante do relato.
  const press = await (async () => {
    const cx = await pg.evaluate(() => {
      const b = window.__gaveta.op.querySelector('.dest-btn');
      const r2 = b.getBoundingClientRect();
      return { x: Math.round(r2.left + r2.width / 2), y: Math.round(r2.top + r2.height / 2) };
    });
    await pg.mouse.move(cx.x, cx.y);
    await pg.mouse.down();
    const durante = await pg.evaluate(() => ({
      linha: getComputedStyle(window.__gaveta.li).transform,
      botao: getComputedStyle(
        window.__gaveta.op.querySelector('.dest-btn')).transform,
    }));
    await pg.mouse.up();
    return durante;
  })();
  // ===== E UM TOQUE, UM ENCOLHIMENTO SÓ (v1.2.27) =====
  //
  // Relato do operador: *"ao encolher, as bordas do card de título ficam com uma
  // marca de encolhimento nas laterais direita e esquerda"*. `:active` casa
  // também nos ANCESTRAIS, então o toque na linha satisfazia o `.lib-item` E a
  // `.hymn-row` de dentro: dois `--press` sobre o mesmo dedo, e o título ficava
  // 7px mais estreito de cada lado que a gaveta logo abaixo, com o branco do
  // cartão aparecendo nessa fresta.
  //
  // A asserção é a FRESTA, medida em pixels durante uma pressão de verdade:
  // linha e gaveta são o mesmo bloco, então as bordas das duas têm de coincidir.
  // Comparar `transform` não serviria — o `none` da linha seria satisfeito
  // também por um cartão que parasse de encolher, que é outro desenho.
  const pressLinha = await (async () => {
    const cx = await pg.evaluate(() => {
      const r2 = window.__gaveta.li.querySelector('.hymn-row').getBoundingClientRect();
      return { x: Math.round(r2.left + r2.width / 2), y: Math.round(r2.top + r2.height / 2) };
    });
    await pg.mouse.move(cx.x, cx.y);
    await pg.mouse.down();
    const durante = await pg.evaluate(() => {
      const li = window.__gaveta.li;
      const cx2 = (el) => {
        const r2 = el.getBoundingClientRect();
        return { l: Math.round(r2.left), r: Math.round(r2.right), w: Math.round(r2.width) };
      };
      return {
        cartao: cx2(li),
        linha: cx2(li.querySelector('.hymn-row')),
        gaveta: cx2(li.querySelector('.hymn-gaveta')),
        // E O CARTÃO RESPONDE MESMO: sem isto, "nada se mexe" passaria — e o
        // feedback de toque teria sumido em vez de ficar inteiro. Desde a
        // v1.3.14 quem responde num BLOCO é a LUZ (`--press-luz`, um `filter`),
        // não a geometria: um contêiner que hospeda outros controles não se
        // move, e é a luz que diz "recebi". Medir `transform` aqui aprovaria o
        // desenho velho e reprovaria o novo — a asserção é a RESPOSTA, não o
        // mecanismo.
        respondeu: getComputedStyle(li).filter,
        moveu: getComputedStyle(li).transform,
      };
    });
    await pg.mouse.up();
    return durante;
  })();
  checar(pressLinha.linha.l === pressLinha.gaveta.l
    && pressLinha.linha.r === pressLinha.gaveta.r,
    'o toque na LINHA não abre fresta entre o título e a gaveta — eram dois '
    + '`--press` no mesmo dedo (0,96 × 0,96)',
    JSON.stringify(pressLinha));
  checar(pressLinha.respondeu !== 'none' && pressLinha.cartao.w > 0,
    'e o cartão RESPONDE de verdade: a luz do toque ficou, o feedback não sumiu',
    JSON.stringify(pressLinha));
  // ===== E O BLOCO NÃO SE MEXE (v1.7.4) =====
  //
  // Pedido do operador: *"Há um efeito de encolhimento que distorce os
  // elementos, remova esse efeito, deixe apenas um efeito de
  // coloração/sombreamento ao toque sem encolhimento."*
  //
  // Esta asserção era o oposto — ela exigia `matrix(1,0,0,1,0,2)` no cartão —, e
  // o comentário logo acima já dizia a regra certa desde a v1.3.14: *"quem
  // responde num BLOCO é a LUZ, não a geometria"*. As duas conviveram porque o
  // recuo absoluto não abria a fresta que aquele caso mede; o que ele fazia era
  // deslocar a pílula inteira 2px a cada dedo, numa lista de trinta linhas.
  //
  // A metade de cima (`respondeu !== 'none'`) continua sendo o que impede isto
  // de virar "o feedback sumiu": o par diz a regra inteira — o bloco RESPONDE, e
  // responde SEM se mexer.
  checar(pressLinha.moveu === 'none',
    'e o BLOCO não se mexe: o recuo fica para o CONTROLE FOLHA, que é onde ele '
    + 'significa alguma coisa — num contêiner ele desliza o conteúdo dentro de '
    + 'uma caixa parada, que foi o que o operador leu como distorção',
    JSON.stringify(pressLinha));
  await pg.evaluate(() => {
    window.__gaveta.lista.remove();
    delete window.__gaveta;
    grupoAberto = ''; songMenuFor = null;
  });
  checar(press.linha === 'none',
    'o toque numa OPÇÃO não encolhe a linha nem a gaveta — o feedback é do botão '
    + 'tocado, não da caixa de meia tela em volta dele',
    'transform da linha: ' + press.linha);
  checar(press.botao !== 'none',
    'e o BOTÃO continua encolhendo: o toque não deixou de responder',
    'transform do botão: ' + press.botao);
  // `razao` mora dentro do laço de temas lá em cima; aqui a medição é de um
  // tema só (o padrão), e o par local basta.
  const lum2 = (str) => {
    const m = (str.match(/[\d.]+/g) || []).slice(0, 3).map((x) => {
      const n = Number(x) / 255;
      return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2];
  };
  const razao2 = (a, b) => {
    const x = lum2(a); const y = lum2(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  checar(g.marcador === 'none',
    'a lista de opções não desenha MARCADOR de lista — os "pontos à esquerda dos '
    + 'cards" eram o `<ul>` do corpo sem `list-style` (defeito da v5.285)',
    'list-style-type: ' + g.marcador);
  checar(g.seg.join(' · ') === 'Cantada · Playback · Letra',
    'o seletor tem as TRÊS variantes — "Apenas a letra" virou uma delas',
    JSON.stringify(g.seg));
  checar(g.botoes.join(' | ') === 'tocar | cronograma | playlist | favoritos | leitura' && g.semMarcar,
    'os destinos são BOTÕES DIRETOS (v1.13.34): "Tocar agora", os três da tabela e o auxiliar de '
    + 'leitura, sem caixa de marcar e sem Confirmar', JSON.stringify(g));
  // Os QUATRO que mandam a mídia a algum lugar são QUADRADOS; o quinto ("Ver a
  // letra") é LARGO, com rótulo (v1.13.35) — o `destinos-diretos` mede a geometria.
  checar(g.rotulos.every(Boolean) && g.quadrados.length === 5
      && g.quadrados.slice(0, 4).every(([w, h]) => w > 0 && Math.abs(w - h) <= 0.5)
      && g.quadrados[4][0] > g.quadrados[0][0] * 1.5 && g.umaFileira,
    'e os destinos são QUADRADOS (sem rótulo, o nome no `aria-label`) e o "Ver a letra" LARGO, numa fileira só',
    JSON.stringify({ quadrados: g.quadrados, rotulos: g.rotulos }));
  // ===== A GAVETA SE SEPARA DA LISTA, E OS BOTÕES DELA (v5.287) =====
  //
  // Relato do operador: *"ainda está pouco o contraste entre os botões e pior,
  // toda a seção das opções de play estão se mesclando com a lista dos outros
  // itens abaixo, dificultando a percepção da seção e a qual item ela
  // pertence"*.
  //
  // MEDIDO com o código anterior, no tema ESCURO: a gaveta ficava a **1,03:1**
  // da faixa de uma linha vizinha (as duas em torno de rgb(45,53,61)) e os
  // botões a 1,18:1 dela. O piso aqui é o mesmo 1,28 que este app usa para
  // separar duas superfícies em qualquer outro lugar.
  //
  // Os TRÊS pares, e nenhum basta sozinho: contra a VIZINHA é a queixa
  // literal; contra o CARD é o que impede a saída fácil no escuro (subir para
  // `--panel-2` daria a cor exata do fundo do álbum, que aparece nos vãos entre
  // as linhas); e o BOTÃO contra a gaveta é a primeira metade do relato.
  for (const tema of ['escuro', 'claro']) {
    const t = g.cores[tema];
    const par = (a, b) => razao2('rgb(' + a + ')', 'rgb(' + b + ')');
    checar(par(t.botao, t.gaveta) >= 1.28,
      '[' + tema + '] os BOTÕES da gaveta se separam do fundo dela ('
      + par(t.botao, t.gaveta).toFixed(2) + ':1)');
    checar(par(t.gaveta, t.vizinha) >= 1.28,
      '[' + tema + '] e a GAVETA se separa da faixa das linhas vizinhas — era o '
      + '"se mesclando com a lista dos outros itens abaixo" ('
      + par(t.gaveta, t.vizinha).toFixed(2) + ':1)', JSON.stringify(t));
    checar(par(t.gaveta, t.card) >= 1.28,
      '[' + tema + '] e do CARD do álbum, que é a cor que aparece nos vãos entre '
      + 'as linhas (' + par(t.gaveta, t.card).toFixed(2) + ':1)');
  }
  checar(g.caixaDeLetra === false,
    'numa MÚSICA a gaveta não revela caixa de letra nenhuma aqui dentro', JSON.stringify({ caixaDeLetra: g.caixaDeLetra }));
  checar(!!g.leitor && g.leitor.aberto && /auxiliar de leitura/i.test(g.leitor.rotulo),
    'o toque nele abre o LEITOR — a mesma folha do transporte (letra, cifra, '
    + 'tom, corpo e rolagem), apontada para esta faixa e sem levar nada ao telão',
    JSON.stringify(g.leitor));
  checar(!!g.leitor && g.leitor.largura > 0 && g.leitor.largura === g.leitor.larguraDepois,
    'e ele não muda de largura ao ser tocado: nada na fileira se mexe debaixo do dedo',
    JSON.stringify(g.leitor));
} catch (e) {
  checar(false, 'a medição da gaveta de opções terminou sem exceção ('
    + (e && e.message) + ')');
}

// ── O CARD DO ÁLBUM ABRE POR QUALQUER PIXEL (v5.288) ─────────────────────
//
// Relato do operador: *"nos álbuns há um toque em uma margem à esquerda da seta
// que abre o álbum, que encolhe os itens dentro do card, mas não abre o
// álbum"*.
//
// A causa não é o pixel, é o FEEDBACK: `.coll-bar` está na lista do `:active`,
// cujo `--press` é `scale(.96)` — numa barra de ~395px isso a encolhe ~8px de
// cada lado. O `pointerdown` acerta a barra (e dispara o encolhimento); no
// `pointerup` ela já não está ali, e o `click` é entregue ao ancestral que
// sobrou, o card, que não tinha ouvinte nenhum.
//
// O caso mede o que o operador mediu com o dedo: um CLIQUE DE VERDADE
// (`mouse.click`, porque um `el.click()` sintético não passa por hit-test
// nenhum e aprovaria o defeito inteiro) a 2px da borda do card. E cobra as duas
// metades — com o álbum ABERTO, o mesmo toque na tampa FECHA, e um toque numa
// FAIXA não fecha nada.
try {
  const prep = async (aberto) => pg.evaluate(async (ab) => {
    setAppMode('full');
    if (!hymnSearchPopupEl.classList.contains('open')) openHymnSearch();
    const c = allCollections().find((x) => x.kind === 'hymnal');
    window.__cid = c.id;
    collState[c.id] = { indexSyncedAt: Date.now(), isHymnal: true,
      songs: [1, 2, 3].map((i) => ({ id_music: 'a' + i, name: 'Hino ' + i, track: i,
        has_instrumental_music: false, duration: '3:47' })) };
    window.__semearSecao();   // o `setAppMode` acima passou pelo reset (v1.1.4)
    grupoAberto = 'Álbuns de exemplo'; favAberto = false;
    ui(c.id).expanded = !!ab; ui(c.id).shown = 100;
    redesenharAcervo();
    await new Promise((r) => setTimeout(r, 500));
    const card = document.querySelector('#hymnResults .hymnal-card');
    card.scrollIntoView({ block: 'center' });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const cr = card.getBoundingClientRect();
    const ico = card.querySelector('.coll-bar-icon').getBoundingClientRect();
    const faixa = card.querySelector('.coll-songs > .hymn-result');
    const fr = faixa ? faixa.getBoundingClientRect() : null;
    return {
      borda: { x: Math.round(cr.left + 2), y: Math.round(ico.top + ico.height / 2) },
      faixa: fr ? { x: Math.round(fr.left + fr.width / 2), y: Math.round(fr.top + fr.height / 2) } : null,
      antes: ui(c.id).expanded,
    };
  }, aberto);
  const estado = () => pg.evaluate(() => !!ui(window.__cid).expanded);
  const alvo = () => pg.evaluate(() => {
    const p2 = document.querySelector('#hymnResults .hymnal-card');
    return p2 ? getComputedStyle(p2).paddingLeft : null;
  });
  // 1. FECHADO: 2px da borda abre.
  const a = await prep(false);
  await pg.mouse.click(a.borda.x, a.borda.y);
  await pg.waitForTimeout(400);
  const abriuNaBorda = await estado();
  const padCard = await alvo();
  // 2. ABERTO: a mesma borda (agora a tampa) FECHA.
  const b = await prep(true);
  await pg.mouse.click(b.borda.x, b.borda.y);
  await pg.waitForTimeout(400);
  const fechouNaBorda = !(await estado());
  // 3. ABERTO: um toque numa FAIXA não fecha o álbum.
  const c2 = await prep(true);
  await pg.mouse.click(c2.faixa.x, c2.faixa.y);
  await pg.waitForTimeout(400);
  const faixaNaoFecha = await estado();
  await pg.evaluate(() => {
    ui(window.__cid).expanded = false; grupoAberto = ''; favAberto = true;
    closeHymnSearch();
  });
  checar(abriuNaBorda,
    'O CARD DO ÁLBUM ABRE a 2px da borda (v5.288) — era a "margem à esquerda da '
    + 'seta" que o encolhimento do `:active` deixava sem alvo');
  checar(padCard === '0px',
    'e o card não tem padding próprio: o recuo é de quem PINTA (a barra e o '
    + 'corpo aberto), senão a faixa em volta da barra volta a ser margem morta',
    'padding-left do card: ' + padCard);
  checar(fechouNaBorda,
    'e com o álbum aberto o mesmo ponto FECHA — a tampa responde na borda dela');
  checar(faixaNaoFecha,
    'mas um toque numa FAIXA não fecha o álbum: a guarda é o `.coll-open`, e sem '
    + 'ela subir o ouvinte para o card teria fechado o álbum debaixo do dedo');
  // ===== E NEM UM TOQUE NO SELETOR DAS OPÇÕES (v5.288, correção) =====
  //
  // Relato do operador logo depois do lote: tocar numa opção de play fechava o
  // álbum inteiro. A guarda perguntava `e.target.closest('.coll-open')` — uma
  // consulta à árvore VIVA —, e o botão é apagado pelo próprio handler que roda
  // antes: trocar a variante chama `renderSongMenu`, que faz `alvo.innerHTML =
  // ''`. Quando o evento chega ao card, o `e.target` está DESANEXADO, `closest`
  // devolve `null`, e o álbum fecha.
  //
  // Desde a v1.13.34 os destinos são botões diretos e não remontam nada; quem
  // ainda remonta é o SELETOR de variante, e é nele que o caso exercita a
  // detachment de verdade.
  await prep(true);
  const marcou = await pg.evaluate(async () => {
    const li = document.querySelector('#hymnResults .coll-songs > .hymn-result');
    li.querySelector('.row').click();
    await new Promise((r) => setTimeout(r, 450));
    const b = [...li.querySelectorAll('.hymn-opcoes .fit-opt')].find((x) => x.textContent === 'Letra');
    if (!b) return null;
    b.scrollIntoView({ block: 'center' });
    const r2 = b.getBoundingClientRect();
    return {
      x: Math.round(r2.left + r2.width / 2), y: Math.round(r2.top + r2.height / 2),
      semMarcas: !li.querySelector('.hymn-opcoes .song-menu-check, .hymn-opcoes .song-menu-go'),
    };
  });
  let opcaoNaoFecha = null; let opcaoMarcou = null;
  if (marcou) {
    await pg.mouse.click(marcou.x, marcou.y);
    await pg.waitForTimeout(400);
    const dep = await pg.evaluate(() => {
      const ativo = document.querySelector('#hymnResults .hymn-opcoes .fit-opt.active');
      return { album: !!ui(window.__cid).expanded, marcado: !!ativo && ativo.textContent === 'Letra' };
    });
    opcaoNaoFecha = dep.album; opcaoMarcou = dep.marcado;
  }
  await pg.evaluate(() => {
    ui(window.__cid).expanded = false; grupoAberto = ''; favAberto = true;
    songMenuFor = null; closeHymnSearch();
  });
  checar(!!marcou && marcou.semMarcas === true,
    'a gaveta da Biblioteca não tem o que marcar nem Confirmar: um toque é uma ação (v1.13.34)',
    JSON.stringify(marcou));
  checar(opcaoNaoFecha === true && opcaoMarcou === true,
    'e um toque no SELETOR das opções não fecha o álbum — a guarda '
    + 'pergunta pelo CAMINHO do evento (fixado no disparo) e não pela árvore de '
    + 'agora, que o próprio handler acabou de desmontar',
    JSON.stringify({ album: opcaoNaoFecha, marcado: opcaoMarcou, ponto: marcou }));
} catch (e) {
  checar(false, 'a medição do alvo do card de álbum terminou sem exceção ('
    + (e && e.message) + ')');
}

// ── A COLUNA DA DIREITA NÃO SE MEXE (v5.242) ─────────────────────────────
// Pedido do operador: a seta de fechar o acordeão vai para a THUMB do álbum,
// "não precisando mover os números referentes ao tamanho do álbum que hoje
// ficam ao lado dessa seta que surge".
//
// A seta dividia a coluna da direita com o botão de baixar, e por isso o peso
// saltava ao abrir um álbum COMPLETO — ali aquele canto está vazio, e a seta o
// preenchia. Num álbum incompleto não saltava, o que é pior: o mesmo gesto
// movia ou não movia a tela conforme o estado do download.
//
// O caso mede a DISTÂNCIA do peso até a borda do card nos quatro estados, que é
// a coisa que o operador viu se mexer — e cobra os dois pares, senão reservar o
// lugar num deles e esquecer o outro passaria.
try {
  const col = await pg.evaluate(() => {
    setAppMode('full');
    const c = allCollections().find((x) => x.kind === 'hymnal');
    const medir = (completo, aberto) => {
      const songs = [];
      for (let i = 1; i <= 4; i++) {
        songs.push({ id_music: 'p' + i, name: 'Hino ' + i, track: i,
          has_instrumental_music: false, duration: '3:47',
          fileIdFull: (completo || i < 3) ? 'f' + i : null });
      }
      collState[c.id] = { indexSyncedAt: Date.now(), songs, isHymnal: true };
      window.__semearSecao();   // o `setAppMode` acima passou pelo reset (v1.1.4)
      grupoAberto = 'Álbuns de exemplo';
      ui(c.id).expanded = aberto; ui(c.id).shown = 100;
      const lista = document.createElement('ul');
      lista.className = 'hymnal-list';
      lista.style.width = '390px';
      document.body.appendChild(lista);
      renderCollectionsList(lista, () => {}, { semTotal: true });
      const card = lista.querySelector('.hymnal-card');
      // O TÍTULO é a régua desde a v5.247: o peso saiu da coluna da direita e
      // virou subtítulo, então quem denuncia um deslocamento daquela coluna é a
      // borda direita do nome — que ocupa a linha inteira e existe sempre.
      const alvo = card && card.querySelector('.coll-bar-name');
      const r = {
        borda: (card && alvo)
          ? Math.round(card.getBoundingClientRect().right - alvo.getBoundingClientRect().right) : -1,
        naThumb: !!(card && card.querySelector('.coll-bar-icon.coll-bar-fechar')),
        naDireita: !!(card && card.querySelector('.coll-bar-dl.coll-bar-cfg')),
        // ── A COLUNA DA DIREITA DEPOIS DA v1.1.16 ───────────────────────
        // Dois botões, cada um respondendo a uma pergunta: BAIXAR a "há o que
        // baixar?" (independente de aberto), REMOVER a "o álbum está aberto?".
        // Medidos separadamente porque as duas regras erram de jeitos
        // diferentes — e a segunda erra CARO: uma lixeira num card fechado é
        // destruição a um toque de distância numa lista inteira de cards.
        temDl: !!(card && card.querySelector('.coll-bar .coll-bar-dl:not(.coll-bar-rm)')),
        temRm: !!(card && card.querySelector('.coll-bar .coll-bar-rm')),
        // VISÍVEL de verdade, não só presente: até a v1.1.15 o botão de baixar
        // continuava no DOM com o card aberto e era escondido por
        // `visibility` (`vago`). Uma asserção de presença aprovaria aquilo.
        dlVisivel: (() => {
          const b = card && card.querySelector('.coll-bar .coll-bar-dl:not(.coll-bar-rm)');
          if (!b) return false;
          const cs = getComputedStyle(b);
          return cs.visibility !== 'hidden' && cs.display !== 'none'
            && b.getBoundingClientRect().width > 0;
        })(),
        // Os dois dividem a coluna: centros que discordam num par colado é a
        // coisa que mais parece defeito numa linha.
        parAlinhado: (() => {
          const d = card && card.querySelector('.coll-bar .coll-bar-dl:not(.coll-bar-rm)');
          const m = card && card.querySelector('.coll-bar .coll-bar-rm');
          if (!d || !m) return null;
          const rd = d.getBoundingClientRect(), rm = m.getBoundingClientRect();
          return Math.abs((rd.top + rd.bottom) / 2 - (rm.top + rm.bottom) / 2) <= 1
            && Math.round(rd.width) === Math.round(rm.width)
            && Math.round(rd.height) === Math.round(rm.height);
        })(),
      };
      lista.remove();
      return r;
    };
    const r = {
      completoFechado: medir(true, false), completoAberto: medir(true, true),
      parcialFechado: medir(false, false), parcialAberto: medir(false, true),
    };
    delete collState[c.id]; grupoAberto = ''; favAberto = true;
    return r;
  });
  checar(col.completoAberto.naThumb && !col.completoAberto.naDireita,
    'a seta de fechar o álbum mora na THUMB, não na coluna da direita');
  // ── A SETA É A THUMBNAIL DAS RAÍZES (v5.244) ───────────────────────────
  // Pedido do operador: a seção ganha a mesma thumb do card, e nas duas ela
  // carrega a seta — "nas raízes mais altas o ideal é a seta, pois ela
  // representa que pode abrir mais listagens"; ícone fica na folha.
  //
  // As metades: a seta está lá nos DOIS estados do álbum (era o glifo da
  // coleção com o card fechado), a seção tem a MESMA caixa, e a direção é
  // legível — fechado ela aponta para baixo, aberto para cima.
  checar(col.completoFechado.naThumb,
    'e ela está lá com o álbum FECHADO também — a thumb é a seta, não o glifo '
    + 'da coleção (que era o mesmo em todos os álbuns)');
  try {
    const raiz = await pg.evaluate(() => {
      setAppMode('full');
      const lista = document.createElement('ul');
      lista.className = 'hymnal-list';
      lista.style.width = '390px';
      document.body.appendChild(lista);
      grupoAberto = '';   // nenhuma coleção aberta: é do estado FECHADO que este caso fala
      renderCollectionsList(lista, () => {}, { semTotal: true });
      const cx = (el) => (el ? getComputedStyle(el) : null);
      // Uma seção FECHADA: desde a v5.276 os Favoritos nascem abertos e são a
      // primeira do documento, então o `:not(.aberto)` é o que faz esta medida
      // continuar falando do estado que ela nomeia.
      const secao = lista.querySelector('.coll-group--drop:not(.aberto) > .coll-group-bar > .coll-group-icon');
      const s = cx(secao);
      const r = {
        temSeta: !!secao,
        // A MESMA CAIXA do card: mesmo tamanho e mesmo tom.
        caixa: s ? [s.width, s.height, s.backgroundColor].join(' ') : '',
        // Fechada, ela aponta para BAIXO (girada meia volta).
        girada: !!(s && /matrix\(-1, 0, 0, -1/.test(s.transform)),
        // TODA seção tem a seta, e todas são botões (v5.262). Até aqui os
        // Favoritos eram um `<span class="vago">` — um lugar reservado, sem
        // seta e sem gesto —, e essa exceção saiu com o `fixo`.
        setas: lista.querySelectorAll('.coll-group--drop > .coll-group-bar > button.coll-group-icon').length,
        secoes: lista.querySelectorAll('.coll-group--drop').length,
      };
      lista.remove();
      return r;
    });
    const cardCaixa = await pg.evaluate(() => {
      const el = document.createElement('div');
      el.className = 'coll-bar-icon';
      document.body.appendChild(el);
      const s = getComputedStyle(el);
      const v = [s.width, s.height, s.backgroundColor].join(' ');
      el.remove();
      return v;
    });
    checar(raiz.temSeta && raiz.caixa === cardCaixa,
      'a SEÇÃO tem a mesma thumb do card do álbum — uma caixa só, um tom só ('
      + raiz.caixa + ')');
    checar(raiz.girada,
      'e fechada ela aponta para BAIXO: a seta diz para onde o toque leva');
    checar(raiz.secoes > 1 && raiz.setas === raiz.secoes,
      'e TODA seção tem a dela, botão e não enfeite — não sobrou nenhuma que '
      + 'reserve o lugar sem oferecer o gesto',
      raiz.setas + ' seta(s) em ' + raiz.secoes + ' seção(ões)');
  } catch (e) {
    checar(false, 'a medição da thumb das raízes terminou sem exceção (' + (e && e.message) + ')');
  }
  // ===== A COLUNA DA DIREITA, DEPOIS DA v1.1.16 =====
  //
  // Pedido do operador: *"coloque o botão de excluir na direita no card do
  // título do álbum, ali onde fica o botão de download… deixe o botão de
  // excluir apenas visível quando abrir o álbum"* — e a verificação, que virou
  // automática, levou junto o painel que repetia o "Baixar" dois centímetros
  // abaixo (era ele que obrigava o da barra a se esconder com o card aberto).
  //
  // Os QUATRO estados, e cada um cobra uma metade diferente. O que erra CARO é
  // a lixeira no card FECHADO: o acervo é uma lista de cards fechados, e ali
  // ela seria destruição a um toque de distância, repetida linha a linha.
  checar(!col.completoFechado.temRm && !col.parcialFechado.temRm,
    'FECHADO, nenhum álbum mostra a lixeira — o acervo é uma lista de cards '
    + 'fechados, e destruição não se oferece em série',
    JSON.stringify([col.completoFechado.temRm, col.parcialFechado.temRm]));
  checar(col.completoAberto.temRm && col.parcialAberto.temRm,
    'ABERTO, os dois mostram — o mesmo gesto que revela o conteúdo revela o '
    + 'botão que o apaga');
  checar(!col.completoFechado.temDl && !col.completoAberto.temDl,
    'um álbum COMPLETO não tem botão de baixar em estado nenhum: não há o que baixar');
  checar(col.parcialFechado.dlVisivel && col.parcialAberto.dlVisivel,
    'e o de um álbum INCOMPLETO fica VISÍVEL nos dois estados — o `vago` saiu com '
    + 'o painel que repetia a ação, e a barra é o que gruda no topo enquanto se '
    + 'percorre a lista',
    JSON.stringify([col.parcialFechado.dlVisivel, col.parcialAberto.dlVisivel]));
  checar(col.parcialAberto.parAlinhado === true,
    'e com os dois na coluna eles têm o mesmo tamanho e o mesmo centro',
    JSON.stringify(col.parcialAberto.parAlinhado));
} catch (e) {
  checar(false, 'a medição da coluna da direita terminou sem exceção (' + (e && e.message) + ')');
}

// ── O PESO É SUBTÍTULO, E O CARD NÃO CRESCE (v5.247) ─────────────────────
// Pedido do operador: o peso vira um subtítulo abaixo do título, "pois
// atualmente ele está apertando o espaço disponível para o título dos álbuns.
// Mas garanta que os cards não fiquem mais altos por causa disso."
//
// São duas metades, e a segunda é a que torna a primeira aceitável — por isso
// as duas são medidas aqui. E nenhuma delas fixa um pixel: a altura é travada
// pela THUMB (é ela que manda, e o texto tem de caber nela), e a largura do
// título é comparada ENTRE CARDS — com e sem subtítulo o nome tem de ter a
// mesma linha, que é literalmente "o metadado não aperta mais o título".
try {
  const peso = await pg.evaluate(() => {
    setAppMode('full');
    // OS DOIS CARDS NA MESMA SEÇÃO (v1.0.1): um COM subtítulo e um SEM. Eles
    // eram um álbum e um hinário, em duas passadas — e o hinário subiu para a
    // RAIZ, que é outro contêiner e outra largura útil (a seção recua .4rem de
    // cada lado). A comparação de largura só significa alguma coisa entre
    // irmãos, e "com e sem subtítulo" nunca precisou de dois TIPOS de coleção.
    // O sem-subtítulo ainda diz o peso: um álbum sem índice desenha
    // "não sincron." na mesma coluna (ver `renderCollectionCard`).
    albumCatalog.categories = [{ name: 'CDs do ano', albums: [
      { id_album: 91, name: 'CD Jovem — Ao Vivo', subtitle: 'Coral e orquestra' },
      { id_album: 92, name: 'CD Louvor da Manhã' },
    ] }];
    albumCatalog.albums = [{ id_album: 91, name: 'CD Jovem — Ao Vivo' },
      { id_album: 92, name: 'CD Louvor da Manhã' }];
    const lista = document.createElement('ul');
    lista.className = 'hymnal-list';
    lista.style.width = '390px';
    document.body.appendChild(lista);
    const ler = (card) => {
      const alt = (sel) => {
        const el = card.querySelector(sel);
        return el ? el.getBoundingClientRect().height : 0;
      };
      return {
        // O peso saiu da BARRA (filho direto) e virou filho da coluna de texto.
        naColuna: !!card.querySelector('.coll-bar-info .coll-bar-sync'),
        naBarra: !!card.querySelector('.coll-bar > .coll-bar-sync'),
        larguraNome: card.querySelector('.coll-bar-name').getBoundingClientRect().width,
        alturaTexto: alt('.coll-bar-info'),
        alturaThumb: alt('.coll-bar-icon'),
        // Metadado numa linha só: o subtítulo e o peso são irmãos, não duas
        // linhas empilhadas.
        metaLinhas: card.querySelectorAll('.coll-bar-meta').length,
        temSub: !!card.querySelector('.coll-bar-sub'),
      };
    };
    // UMA PASSADA, e o escopo é a SEÇÃO ABERTA (v1.0.1): as coleções fixas
    // desenham na raiz em qualquer passada, e um seletor solto entregaria o
    // primeiro card DELAS — que se apoia na folha, não na seção.
    grupoAberto = 'CDs do ano';
    lista.innerHTML = '';
    renderCollectionsList(lista, () => {}, { semTotal: true });
    const r = [...lista.querySelectorAll(
      '.coll-group--drop.aberto:not(.coll-group--fav) .hymnal-card')].map(ler);
    lista.remove();
    // DEVOLVE A SEMENTE, não o vazio: os casos abaixo ainda precisam de uma
    // seção de coleção para medir (ver o bloco `SECAO`, no topo).
    albumCatalog.categories = [{ name: 'Álbuns de exemplo',
      albums: [{ id_album: 77, name: 'Álbum de exemplo' }] }];
    albumCatalog.albums = [{ id_album: 77, name: 'Álbum de exemplo' }];
    grupoAberto = ''; favAberto = true;
    return r;
  });
  const comSub = peso.find((c) => c.temSub);
  const semSub = peso.find((c) => !c.temSub);
  // Nem todo card TEM peso a dizer (um hinário sem índice não tem), e desde a
  // v5.247 ele simplesmente não desenha a linha. A regra é sobre ONDE ele fica
  // quando existe — e sobre nunca voltar a ser filho da barra.
  checar(peso.some((c) => c.naColuna) && !peso.some((c) => c.naBarra),
    'o PESO virou subtítulo: ele é filho da coluna de texto, nunca da barra');
  checar(!!comSub && !!semSub && Math.round(comSub.larguraNome) === Math.round(semSub.larguraNome),
    'e o título ocupa a linha inteira — a mesma largura com e sem subtítulo ('
    + (comSub ? Math.round(comSub.larguraNome) : '?') + 'px), que é o aperto que ele causava');
  checar(peso.every((c) => c.alturaTexto <= c.alturaThumb + 1),
    'e O CARD NÃO CRESCE: as duas linhas cabem na altura da THUMB, que continua '
    + 'sendo quem manda ('
    + (peso[0] ? Math.round(peso[0].alturaTexto) + 'px de texto em '
      + Math.round(peso[0].alturaThumb) + 'px de thumb' : '?') + ')');
  checar(!!comSub && comSub.metaLinhas === 1,
    'com o subtítulo do pivô e o peso na MESMA linha — uma linha por peça faria '
    + 'o card crescer conforme o catálogo');
} catch (e) {
  checar(false, 'a medição do peso como subtítulo terminou sem exceção (' + (e && e.message) + ')');
}

// ── A TROCA DE MODO É UMA SÓ, E MORA EM CONFIGURAÇÕES (v5.247 · v5.250) ──
//
// Dois pedidos do operador, em sequência: tirar a troca de modo do cabeçalho do
// avançado ("já temos nas configurações o botão de acesso ao modo simples"), e
// então criar no Modo Fácil "um botão de configurações, que fica onde é hoje o
// botão de modo avançado".
//
// A ORDEM IMPORTAVA: o botão do Modo Fácil não podia sair antes de existir a
// engrenagem, porque daquele modo não havia como chegar a Configurações — a
// outra engrenagem mora na coluna do mixer, dentro da `.bottombar`, que ele
// esconde por inteiro. Tirar os dois de uma vez teria TRANCADO o operador no
// Modo Fácil, e é isso que a asserção do caminho de saída guarda.
//
// A medição achou um efeito que não estava no pedido: com o botão de troca de
// modo fora do cabeçalho, o título da lista passou a ficar de fato CENTRADO —
// ele nunca esteve, vivia 63px à direita. Desde a v5.309 quem o mantém no eixo
// é a grade de três trilhas da faixa, e não a ausência de vizinhos: ver "O NOME
// DA TELA NÃO SE MEXE", que mede o mesmo eixo com o voltar EM CENA.
try {
  const modo = await pg.evaluate(() => {
    setAppMode('full');
    const t = document.getElementById('listTitle');
    const faixa = t.parentElement.getBoundingClientRect();
    const r = t.getBoundingClientRect();
    const seg = document.getElementById('appModeSeg');
    const eng = document.getElementById('simpleSettingsBtn');
    return {
      cabecalho: !document.getElementById('fullSimpleBtn'),
      desvio: Math.abs((r.left + r.width / 2) - (faixa.left + faixa.width / 2)),
      engrenagemNoFacil: !!eng && !!eng.closest('.simple-head'),
      sobrouTrocaDeModo: !!document.querySelector('.mode-switch'),
      opcoes: seg ? [...seg.querySelectorAll('.fit-opt')].map((b) => b.dataset.mode) : [],
    };
  });
  checar(modo.cabecalho,
    'o cabeçalho da lista NÃO tem mais a troca de modo — ela é a mesma decisão de Configurações');
  checar(modo.desvio <= 2,
    'e o TÍTULO fica centrado na faixa (o botão de troca de modo o empurrava '
    + '63px para a direita) — desvio de ' + Math.round(modo.desvio) + 'px');
  checar(!modo.sobrouTrocaDeModo,
    'e não sobrou nenhum `.mode-switch` no app: a troca de modo é UM controle, em Configurações');
  checar(modo.engrenagemNoFacil,
    'o Modo Fácil ganhou a ENGRENAGEM no cabeçalho, onde estava o botão que saiu');
  checar(modo.opcoes.includes('simple') && modo.opcoes.includes('full'),
    'e Configurações oferece os dois modos — o destino que substitui os dois botões');

  // O CAMINHO DE SAÍDA, exercitado: no Modo Fácil, a engrenagem abre a folha e
  // a folha troca o modo. Sem esta metade, apagar o botão passaria nas de cima
  // e trancaria o operador — que é exatamente o risco desta sequência.
  //
  // E A FOLHA FECHA, DEPOIS DO POLEGAR (v1.12.29, revogando a v1.4.43, que a
  // mantinha aberta): *"feche a janela de configurações … só depois da animação
  // de movimento do botão … para que a tela não pisque de repente"*. São TRÊS
  // asserções, e cada uma reprova uma escrita diferente: a troca IMEDIATA (o
  // modo muda no toque, com o polegar ainda no meio), a folha que FICA, e a
  // folha que fecha ANTES do polegar. O prazo é comparado com o que o próprio
  // CSS declara para o `::before` do trilho — escrito à mão aqui, ele seria a
  // cópia que envelhece no primeiro ajuste do token.
  //
  // A caixa é lida DEPOIS de assentar (duas amostras iguais em quadros
  // seguidos), nunca por prazo fixo: a folha entra por transição, e um
  // `setTimeout` curto mediria o meio dela — prazo lido como veredito.
  const saida = await pg.evaluate(async () => {
    const quadro = () => new Promise((r) => requestAnimationFrame(() => r()));
    const caixa = (el) => { const r = el.getBoundingClientRect();
      return [r.left, r.top, r.width, r.height].map((n) => Math.round(n)).join(','); };
    // ASSENTAR É ESPERAR TODAS AS TRANSIÇÕES TERMINAREM, e as duas formas mais
    // óbvias de fazer isso reprovam um app que está certo:
    //   · duas amostras iguais em quadros seguidos aprovam o PONTO DE PARTIDA —
    //     entre a classe `open` e o primeiro quadro da animação a caixa fica
    //     parada (MEDIDO: `top: -449`, a folha ainda no teto);
    //   · o primeiro `transitionend` é o da propriedade que acabar primeiro, e
    //     não o da que interessa (MEDIDO: `top: -7`, a `transform` a sete pixels
    //     do fim quando a opacidade já tinha chegado).
    // `getAnimations()` responde pelas transições EM CURSO — todas, sem que o
    // oráculo precise saber quais são —, e `finished` é o sinal do navegador, não
    // um prazo nosso. O laço externo cobre a transição que uma outra dispara.
    const assentar = async (el) => {
      for (let volta = 0; volta < 8; volta++) {
        const anims = el.getAnimations ? el.getAnimations() : [];
        if (!anims.length) break;
        await Promise.all(anims.map((a) => a.finished.catch(() => {})));
        await quadro();
      }
      let ant = '', at = caixa(el);
      for (let i = 0; i < 30 && ant !== at; i++) { ant = at; await quadro(); at = caixa(el); }
      return at;
    };
    setAppMode('simple');
    const eng = document.getElementById('simpleSettingsBtn');
    const folha = document.getElementById('fadePopup');
    const caixaDaFolha = folha.querySelector('.popup-sheet');
    // Null-safe pela disciplina do `ota.test.mjs`: num bundle sem a engrenagem
    // isto é um RESULTADO, não um acidente — e um `evaluate` que lança aqui
    // levaria junto as asserções seguintes, escondendo o que elas mediriam.
    if (!eng) { setAppMode('full'); return { visivel: false, abriu: false, saiu: false, meio: null, durCss: 0, tTroca: -1, fechandoNaTroca: false, fechou: false }; }
    // O toque é o do operador: a engrenagem tem de estar VISÍVEL e por cima da
    // tela do Modo Fácil (a folha é z-index 200; o modo, 90).
    const cs = getComputedStyle(eng);
    const visivel = cs.display !== 'none' && cs.visibility !== 'hidden' && eng.offsetParent !== null;
    eng.click();
    await assentar(caixaDaFolha);
    const abriu = folha.classList.contains('open');
    const trilho = document.getElementById('appModeSeg');
    const pseudo = getComputedStyle(trilho, '::before');
    const seg = (v) => String(v).split(',').map((t) => parseFloat(t) * (/ms\s*$/.test(t) ? 1 : 1000));
    const durCss = Math.max(...seg(pseudo.transitionDuration).map((d, k) => d + (seg(pseudo.transitionDelay)[k] || 0)));
    const t0 = performance.now();
    document.querySelector('#appModeSeg .fit-opt[data-mode="full"]').click();
    // NO MEIO DO POLEGAR: ele já está do lado novo, o modo ainda é o antigo e a
    // folha ainda está de pé.
    await quadro();
    const meio = {
      polegar: trilho.dataset.modo,
      modoAntigo: document.body.classList.contains('mode-simple'),
      aberta: folha.classList.contains('open'),
    };
    // O instante em que o modo troca, medido por quadro.
    let tTroca = -1;
    for (let i = 0; i < 120; i++) {
      if (!document.body.classList.contains('mode-simple')) { tTroca = performance.now() - t0; break; }
      await quadro();
    }
    const fechandoNaTroca = !folha.classList.contains('open');
    await assentar(caixaDaFolha);
    const saiu = !document.body.classList.contains('mode-simple');
    const fechou = !folha.classList.contains('open');
    setAppMode('full');
    return { visivel, abriu, meio, durCss, tTroca, fechandoNaTroca, saiu, fechou };
  });
  checar(saida.visivel, 'e ela está à vista no Modo Fácil, não escondida atrás dele');
  checar(saida.abriu, 'o toque nela ABRE Configurações');
  checar(saida.saiu,
    'e de lá o operador SAI do Modo Fácil — o caminho que a engrenagem precisava existir para dar');
  checar(saida.durCss > 0,
    'o polegar do trilho TEM transição declarada no CSS (premissa: sem ela a ordem abaixo não se mede)',
    String(saida.durCss));
  checar(saida.meio && saida.meio.polegar === 'full' && saida.meio.modoAntigo && saida.meio.aberta,
    'no MEIO do polegar o modo ainda é o antigo e a folha ainda está aberta — a troca espera a animação do botão',
    JSON.stringify(saida.meio));
  checar(saida.tTroca >= saida.durCss - 20 && saida.tTroca <= saida.durCss + 400,
    'o modo troca quando a transição do polegar ACABA (o prazo é o do CSS: '
    + Math.round(saida.durCss) + ' ms; trocou em ' + Math.round(saida.tTroca) + ' ms)');
  checar(saida.fechandoNaTroca && saida.fechou,
    'e a folha começa a fechar no MESMO quadro da troca, e termina fechada — a tela muda sob o véu, nunca seca',
    JSON.stringify({ naTroca: saida.fechandoNaTroca, fim: saida.fechou }));
} catch (e) {
  checar(false, 'a medição da troca de modo terminou sem exceção (' + (e && e.message) + ')');
}

// ── OS BOTÕES DA LINHA VIRAM UM SÓ (v5.258) ──────────────────────────────
//
// Relato do operador: *"hoje o título disputa com todos os botões de acesso
// rápido, cortando o título e subtítulo. Então use um botão de 3 pontos para
// indicar a abertura das opções."*
//
// As duas metades: a linha PARADA tem um botão só (e o nome cresce), e o toque
// nele REVELA as ações por cima da linha. Sem a segunda, apagar os botões
// passaria na primeira e deixaria o operador sem como favoritar nada.
try {
  const linha = await pg.evaluate(async () => {
    setAppMode('full');
    await AVDB.addMedia(new Blob(['x'], { type: 'audio/mpeg' }),
      { name: '147. Ó Adorai o Senhor em a Beleza da Sua Santidade', list: 'imports' });
    await load();
    const li = document.querySelector('#library .lib-item');
    if (!li) return null;
    const nome = () => Math.round(li.querySelector('.row-name').getBoundingClientRect().width);
    const caixa = li.querySelector('.row-acoes');
    const mais = li.querySelector('.row-mais');
    const vis = (el) => {
      const cs = getComputedStyle(el);
      return cs.visibility !== 'hidden' && cs.opacity !== '0';
    };
    const r = {
      // A linha PARADA: um botão só, direto na `.row`.
      botoesNaLinha: [...li.querySelectorAll('.row > button')].length,
      temMais: !!mais,
      nome: nome(),
      fechadaInvisivel: !!caixa && !vis(caixa),
      // As ações existem, guardadas: estrela e alça continuam lá.
      dentroDoMenu: !!caixa && caixa.querySelectorAll('button').length >= 2,
    };
    // NULL-SAFE de propósito: num bundle sem o `⋮` isto é um RESULTADO, e um
    // `evaluate` que lança aqui abortaria o arquivo inteiro, escondendo tudo o
    // que vem depois (a lição da v5.213).
    if (mais) mais.click();
    return r;
  });
  // A ABERTURA É ANIMADA (.14s de opacidade), então medir no mesmo turno do
  // clique leria o primeiro quadro — zero por definição. É a lição da v5.226:
  // a espera é, ela própria, a afirmação de que a transição existe.
  await pg.waitForTimeout(320);
  const aberta = await pg.evaluate(async () => {
    const li = document.querySelector('#library .lib-item');
    const caixa = li && li.querySelector('.row-acoes');
    const mais = li && li.querySelector('.row-mais');
    if (!li || !caixa || !mais) return {};
    const vis = (el) => {
      const cs = getComputedStyle(el);
      return cs.visibility !== 'hidden' && cs.opacity !== '0';
    };
    const r = {};
    const cr = caixa.getBoundingClientRect();
    const mr = mais.getBoundingClientRect();
    const nr = li.querySelector('.row-name').getBoundingClientRect();
    r.abriu = vis(caixa);
    // "para a sua esquerda sobre o item, cobrindo o título": a caixa termina
    // antes do `⋮` e COBRE o nome.
    r.aEsquerdaDoMais = cr.right <= mr.left + 1;
    r.cobreONome = cr.left <= nr.left + 1 && cr.right >= nr.right - 1;
    // E ela é OPACA: uma faixa translúcida por cima do título seria as duas
    // coisas ilegíveis em vez de uma.
    const bg = getComputedStyle(caixa).backgroundColor;
    r.opaca = !/rgba\(.*,\s*0(\.\d+)?\)$/.test(bg) && bg !== 'transparent';
    // Um toque em qualquer outro lugar fecha. **A ESPERA É OBRIGATÓRIA desde a
    // v5.270**: a gaveta passou a SAIR animada (o `visibility` entrou na
    // transição, e sem ele o fechamento nunca chegava a ser visto), então medir
    // no mesmo turno lê o quadro zero — a caixa ainda opaca e ainda visível.
    // O caso continua afirmando a mesma coisa; o que mudou é quando ele olha.
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await new Promise((f) => setTimeout(f, 320));
    r.fechouForaDela = !vis(caixa);
    return r;
  });
  checar(!!linha, 'a linha do Cronograma foi desenhada para medir');
  checar(!!linha && linha.botoesNaLinha === 1 && linha.temMais,
    'A LINHA TEM UM BOTÃO SÓ, o `⋮` — o resto saiu de cima do título',
    JSON.stringify(linha));
  checar(!!linha && linha.nome > 250,
    'e o NOME ficou com a largura que os botões ocupavam ('
    + (linha ? linha.nome : 0) + 'px, contra 194 antes)');
  checar(!!linha && linha.fechadaInvisivel && linha.dentroDoMenu,
    'as ações continuam existindo, guardadas e fora do toque enquanto o menu está fechado');
  checar(aberta.abriu && aberta.aEsquerdaDoMais && aberta.cobreONome,
    'o toque no `⋮` ABRE as ações à esquerda dele, cobrindo o título — o pedido, literal',
    JSON.stringify(aberta));
  checar(aberta.opaca,
    'e a faixa é OPACA: título e botões na mesma tinta seriam os dois ilegíveis');
  checar(aberta.fechouForaDela,
    'e um toque em qualquer outro lugar fecha o menu');
} catch (e) {
  checar(false, 'a medição do menu da linha terminou sem exceção (' + (e && e.message) + ')');
}

// ── UM REDESENHO NO LUGAR MANTÉM O LUGAR ─────────────────────────────────
//
// A última linha de `load()` restaurava `scrollPos[scrollKey()]` em TODO
// redesenho — e o único produtor daquele mapa é o `rememberScroll()` da troca
// de aba. Isto é: acrescentar um item, favoritar, o progresso de um download
// ou a chegada de um share jogavam a lista de volta para onde o operador
// estava da última vez que TROCOU DE ABA (quase sempre o topo). Ele rolava
// até o meio do Cronograma, mandava um louvor para lá, e a lista voltava
// para o começo.
//
// As duas metades: o redesenho no lugar PRESERVA, e a navegação continua
// RESTAURANDO — sem a segunda, "nunca restaurar" passaria e a volta para uma
// aba perderia a posição.
try {
  const rol = await pg.evaluate(async () => {
    setAppMode('full');
    activeTab = 'imports';
    for (let i = 0; i < 24; i++) {
      await AVDB.addMedia(new Blob(['r' + i], { type: 'audio/mpeg' }),
        { name: 'Louvor de rolagem ' + i, type: 'audio/mpeg', kind: 'audio', list: 'imports' });
    }
    await load({ restaurarScroll: true });
    await new Promise((f) => setTimeout(f, 150));
    const host = libraryEl;
    host.scrollTop = 300;
    const antes = host.scrollTop;
    if (!antes) return { erro: 'a lista não rolou (fixture curto demais)' };
    await load();                       // um redesenho no LUGAR
    await new Promise((f) => setTimeout(f, 150));
    const r = { antes, depoisDoRedesenho: libraryEl.scrollTop };
    // …E A FOLHA DA BÍBLIA NÃO A MEXE (v1.5.0). Era a navegação ENTRE ABAS que
    // restaurava a posição guardada; com uma tela só, a pergunta mudou: abrir e
    // fechar uma janela por cima da lista não pode mover a lista de baixo. É
    // uma propriedade mais forte que a antiga — ali a posição era restaurada
    // DEPOIS de perdida, aqui ela nunca se perde.
    abrirBiblia();
    await new Promise((f) => setTimeout(f, 400));
    fecharBiblia();
    await new Promise((f) => setTimeout(f, 400));
    r.depoisDaVolta = libraryEl.scrollTop;
    return r;
  });
  checar(!rol.erro && rol.depoisDoRedesenho === rol.antes,
    'um redesenho NO LUGAR mantém a rolagem da lista (antes: ' + rol.antes
    + ' → depois: ' + rol.depoisDoRedesenho + ')', JSON.stringify(rol));
  checar(!rol.erro && rol.depoisDaVolta === rol.antes,
    'e a NAVEGAÇÃO continua restaurando a posição guardada daquela aba',
    JSON.stringify(rol));
} catch (e) {
  checar(false, 'a medição da rolagem terminou sem exceção (' + (e && e.message) + ')');
}

// ── O NOME DA TELA NÃO SE MEXE ───────────────────────────────────────────
//
// Pedido do operador (v5.309): *"ajuste o título da aba Bíblia, que está se
// deslocando durante o processo de escolher o capítulo e versículo"*.
//
// O título era centrado no espaço que SOBRAVA de uma faixa flex, e o voltar
// entrava e saía do fluxo conforme a tela da Bíblia — então o único texto que
// responde "onde eu estou" dava um pulo de ~19px toda vez que o operador
// entrava num livro. Hoje a faixa é uma grade de trilhas fixas nos DOIS eixos.
//
// OS DOIS EIXOS, e é por isso que este bloco mede os dois: a v5.309 reservou só
// as COLUNAS e afirmou só o `x`, então o título parou de andar para o lado e
// continuou descendo 9px — com a lista inteira 19px atrás dele. O eixo que o
// oráculo não mede é o eixo em que o defeito volta, e aqui ele voltou na
// primeira tentativa.
//
// A terceira asserção prende a correção que a primeira convida: reservar as
// trilhas e não centrar deixaria o título parado e FORA DO EIXO em toda a
// interface, trocando um deslocamento por um desalinhamento.
try {
  const eixo = await pg.evaluate(async () => {
    // ESPERAR PELA CONDIÇÃO, NUNCA PELO RELÓGIO: um `setTimeout` calibrado
    // nesta máquina vira reprovação intermitente na do CI, e um oráculo que
    // pisca ensina a ignorar vermelho.
    const ate = async (cond, ms) => {
      const fim = Date.now() + (ms || 5000);
      while (Date.now() < fim) {
        if (cond()) return true;
        await new Promise((f) => setTimeout(f, 30));
      }
      return false;
    };
    setAppMode('full');
    // A LISTA entra na medição junto com o título: a altura da faixa era
    // implícita (a do item mais alto), então o voltar não empurrava só o nome
    // da tela — empurrava tudo que vem depois dele, que é o pulo que se vê.
    const onde = () => {
      const t = document.getElementById('listTitle').getBoundingClientRect();
      const h = document.querySelector('.list-header').getBoundingClientRect();
      const l = document.getElementById('library').getBoundingClientRect();
      // A FAIXA DO ITINERÁRIO (v1.14.34): com a folha aberta ela sai de cena, e é
      // a altura dela que explica a lista subir — sem esta medida a diferença
      // viraria "pulo" e a asserção de baixo reprovaria o desenho de propósito.
      // A PORTA dela (`#itinBarBtn`, Pacote 35) mora na barra, ao lado do título.
      const b = document.getElementById('itinBar');
      const banda = b && b.getClientRects().length ? b.getBoundingClientRect() : null;
      const p = document.getElementById('itinBarBtn');
      return {
        porta: !!p && p.getClientRects().length > 0,
        x: Math.round(t.x), y: Math.round(t.y),
        meio: Math.round(t.x + t.width / 2), eixo: Math.round(h.x + h.width / 2),
        faixaH: Math.round(h.height), listaY: Math.round(l.y),
        bandaH: banda ? Math.round(banda.height) : 0,
      };
    };
    fecharBiblia();
    if (!await ate(() => document.getElementById('listTitle').textContent === 'Cronograma')) {
      return { erro: 'o Cronograma não foi desenhado' };
    }
    // A FAIXA NASCE RECOLHIDA (Pacote 35): sem abri-la pela porta, a `bandaH` seria
    // zero e a conta da lista passaria vácua. Abre-se logo antes de medir (ela se
    // recolhe sozinha após 5 s sem toque).
    const porta = document.getElementById('itinBarBtn');
    if (porta && porta.getAttribute('aria-expanded') !== 'true') porta.click();
    // A FAIXA ABRE DESLIZANDO (Pacote 37): a altura dela vai de 0 ao repouso em
    // `--dur-media`, então "tem retângulo" resolve no PRIMEIRO quadro — com a banda
    // em 0 px e a lista ainda no lugar de antes. Quem espera é o fim do movimento.
    await ate(() => document.getElementById('itinBar').getClientRects().length > 0 && !itinFaixaAnimando, 3000);
    const crono = onde();
    // A BÍBLIA VIROU FOLHA (v1.5.0), e com ela o VOLTAR mudou de casa: o do
    // cabeçalho só servia a ela e hoje nasce sempre oculto; quem sobe
    // leitura→capítulos→livros é o `#bibleBack`, dentro da barra da folha.
    abrirBiblia();
    if (!await ate(() => !!document.querySelector('.bible-grid--books .bible-cell'))) {
      return { erro: 'a grade de livros não foi desenhada' };
    }
    const livros = onde();
    document.querySelector('.bible-grid--books .bible-cell').click();
    if (!await ate(() => !!document.querySelector('.bible-split'))) {
      return { erro: 'a tela de capítulo+versículo não foi desenhada' };
    }
    const capitulos = onde();
    const voltarDaFolha = !document.getElementById('bibleBack').hidden;
    const voltarDoApp = document.getElementById('backBtn').hidden;
    const tituloDaFolha = document.getElementById('bibleTitle').textContent;
    fecharBiblia();
    await ate(() => document.getElementById('listTitle').textContent === 'Cronograma');
    if (porta && porta.getAttribute('aria-expanded') === 'true') porta.click();   // devolve a recolhida
    return { crono, livros, capitulos, voltarDaFolha, voltarDoApp, tituloDaFolha };
  });
  const emX = (a) => a.map((t) => t.x);
  const emY = (a) => a.map((t) => t.y);
  const telas = eixo.erro ? [] : [eixo.crono, eixo.livros, eixo.capitulos];
  const igual = (v) => v.every((n) => n === v[0]);
  checar(!eixo.erro && eixo.voltarDaFolha === true && eixo.voltarDoApp === true,
    'o VOLTAR da Bíblia mora na barra da FOLHA, e o do cabeçalho fica oculto: '
    + 'um voltar na faixa do app apontando para dentro de uma janela é o app '
    + 'dizendo que a janela é ele', JSON.stringify(eixo));
  checar(!eixo.erro && eixo.tituloDaFolha === 'Bíblia',
    'e é a FOLHA que diz o nome dela — o cabeçalho do app diz "Cronograma" '
    + 'sempre, porque é a tela única', eixo.tituloDaFolha);
  checar(!eixo.erro && igual(emX(telas)),
    'o nome da tela não anda PARA O LADO com a folha aberta — a coluna do '
    + 'voltar é reservada mesmo `hidden` (x: ' + emX(telas).join(' · ') + ')',
    JSON.stringify(eixo));
  checar(!eixo.erro && igual(emY(telas)) && igual(telas.map((t) => t.faixaH))
    && eixo.livros.listaY === eixo.capitulos.listaY
    && eixo.crono.bandaH > 0
    && (() => { const d = eixo.crono.listaY - eixo.livros.listaY;
      // A FAIXA VOLTOU AO FLUXO (v1.14.55): aberta, ela empurra a lista pela altura
      // dela MAIS a margem de `--sp-3` com a barra do topo; com a folha aberta (que a
      // esconde) a lista sobe de volta. O `bandaH > 0` acima prova que ela estava
      // DESENHADA na medição do Cronograma.
      return d >= eixo.crono.bandaH && d <= eixo.crono.bandaH + 10; })(),
    'e não DESCE tampouco: a linha da grade é declarada, então a altura da faixa '
    + 'não é mais a do item mais alto — o título fica no mesmo y nas três telas, e '
    + 'a lista desce pela altura da faixa do itinerário (aberta pela porta antes de '
    + 'medir) mais a folga dela com a barra (v1.14.55) (y: ' + emY(telas).join(' · ')
    + ' · faixa: ' + telas.map((t) => t.faixaH).join(' · ')
    + ' · lista: ' + telas.map((t) => t.listaY).join(' · ')
    + ' · banda: ' + telas.map((t) => t.bandaH).join(' · ') + ')', JSON.stringify(eixo));
  checar(!eixo.erro && Math.abs(eixo.capitulos.meio - eixo.capitulos.eixo) <= 1,
    'e ele fica no EIXO da faixa, não deslocado para a direita dela — é o que o '
    + 'vão da trilha 3 existe para pagar', JSON.stringify(eixo));
  // A PORTA DO ITINERÁRIO À VISTA NÃO TIRA O TÍTULO DO EIXO (Pacote 35) — e desde a
  // v1.14.53 ela fica à vista nas TRÊS telas desta medição, a folha aberta inclusive
  // (é a saída da folha para o Cronograma com as opções abertas; o
  // `ferramentas-folha`, bloco 5-C, prova o toque). O eixo do título não muda com ela.
  checar(!eixo.erro && eixo.crono.porta === true && eixo.livros.porta === true
    && Math.abs(eixo.crono.meio - eixo.crono.eixo) <= 1,
    'e com a PORTA do itinerário (`#itinBarBtn`) à vista — inclusive com a folha aberta — o título continua no EIXO da '
    + 'barra (meio ' + (eixo.crono && eixo.crono.meio) + ' · eixo ' + (eixo.crono && eixo.crono.eixo) + ')',
    JSON.stringify(eixo.crono || eixo));
} catch (e) {
  checar(false, 'a medição do eixo do título terminou sem exceção (' + (e && e.message) + ')');
}

// ── A GAVETA DA FILA DA PLAYLIST TAMBÉM ABRE ─────────────────────────────
//
// A faixa de acoes era revelada por `.lib-item.acoes-abertas .row-acoes`, e a
// linha da FILA e `.row-item` — ela nunca recebe `lib-item`. Como a v5.285
// tirou o arrasto e mudou o "Remover da playlist" e o par ↑↓ para DENTRO dessa
// faixa, a fila do culto ficou sem como ser editada: o `⋮` respondia ao toque
// (a classe entrava no `li`) e nada aparecia.
//
// Medido pelo que o DEDO encontra, e não pela caixa do elemento: `visibility`
// e `opacity` sao o que o seletor errado deixava para tras, e um `getBounding`
// devolveria a mesma largura nos dois casos.
const GLIFO_EXCLUIR = await pg.evaluate(() => ICON.del);
try {
  const fila = await pg.evaluate(async () => {
    setAppMode('full');
    const m = await AVDB.addMedia(new Blob(['q'], { type: 'audio/mpeg' }),
      { name: 'Louvor da fila', type: 'audio/mpeg', kind: 'audio', list: 'playlist' });
    plItems = await AVDB.listItems('playlist');
    renderPlaylist();
    if (typeof openPlPopup === 'function') openPlPopup();
    await new Promise((f) => setTimeout(f, 200));
    const li = document.querySelector('#playlist .row-item');
    if (!li) return { erro: 'a linha da fila não foi desenhada' };
    const mais = li.querySelector('.row-mais');
    if (!mais) return { erro: 'a linha da fila não tem o botão ⋮' };
    mais.click();
    await new Promise((f) => setTimeout(f, 320));
    const caixa = li.querySelector('.row-acoes');
    if (!caixa) return { erro: 'a linha da fila não montou a gaveta' };
    const cs = getComputedStyle(caixa);
    const b = caixa.getBoundingClientRect();
    const alvo = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    const r = {
      visivel: cs.visibility === 'visible' && cs.opacity === '1',
      // e ela RECEBE O TOQUE: `visibility: hidden` tira do hit-test, então esta
      // é a metade que prova que os botões de dentro são alcançáveis.
      recebeToque: !!alvo && !!alvo.closest('.row-acoes'),
      temBotao: caixa.querySelectorAll('button').length >= 1,
    };
    // ---- O TIRAR DA FILA VESTE A LIXEIRA DO APP (v5.301) ----
    // Pedido do operador: *"na playlist, ajuste o botão de excluir para que
    // represente o mesmo ícone de excluir que já usamos no resto do sistema"*.
    // Era `playlist_remove`, o único destrutivo do app com símbolo próprio.
    // Medido pelo CODEPOINT contra o do excluir da linha do Cronograma, e não
    // contra um literal escrito aqui: os dois têm de ser o MESMO, seja ele qual
    // for.
    const rm = li.querySelector('.row-excluir');
    const glifoDaFila = rm && rm.querySelector('.msym')
      ? rm.querySelector('.msym').textContent : '';
    r.glifoDaFila = glifoDaFila;
    // E COM O ÍCONE VEM A CONFIRMAÇÃO: um mesmo desenho com dois alcances
    // conforme a tela (aqui apaga no toque, ali pergunta) é a pior forma de
    // oferecer um destrutivo.
    if (rm) {
      rm.click();
      await new Promise((f) => setTimeout(f, 200));
      r.perguntou = !!li.querySelector('.row-acoes.confirmando > .linha-confirma');
      r.aindaNaFila = await AVDB.listHas('playlist', m.id);
      const dlg = document.getElementById('appDialog');
      r.semModal = !dlg || !dlg.classList.contains('open');
      // E O PAR DIVIDE A FAIXA AO MEIO (v5.309). Ele era do tamanho do próprio
      // rótulo e encostado à direita: "Cancelar" e "Excluir" ficavam colados um
      // ao outro na metade direita de uma faixa vazia, com 8px entre dois alvos
      // de um destrutivo. Medido no RENDERIZADO e em duas metades, porque cada
      // uma cai por um motivo diferente — larguras iguais provam que os dois
      // crescem, e a soma contra a faixa prova que eles crescem até ela.
      const cxFila = li.querySelector('.linha-confirma');
      const parFila = [...cxFila.querySelectorAll('.linha-confirma-btn')]
        .map((b) => b.getBoundingClientRect());
      const faixaFila = li.querySelector('.row-acoes').getBoundingClientRect();
      r.parIgual = Math.abs(parFila[0].width - parFila[1].width) <= 1;
      r.parEnche = parFila[0].width + parFila[1].width >= faixaFila.width - 8;
      r.parLarguras = parFila.map((b) => Math.round(b.width)).join(' + ')
        + ' de ' + Math.round(faixaFila.width);
      li.querySelector('.linha-sim').click();
      // O FATO, não o prazo: a saída anima (`aoSair`) ANTES de `aoConfirmar`
      // remover, e sob carga 400 ms medem o runner, não o desfecho (a campanha de
      // determinismo da v5.316). Espera a fila ESVAZIAR, com teto.
      for (let i = 0; i < 40; i++) {
        await new Promise((f) => setTimeout(f, 100));
        if (!(await AVDB.listHas('playlist', m.id))) break;
      }
      r.saiuDaFila = !(await AVDB.listHas('playlist', m.id));
    }
    await AVDB.listRemove('playlist', m.id);
    plItems = await AVDB.listItems('playlist');
    renderPlaylist();
    if (typeof closePlPopup === 'function') closePlPopup();
    await new Promise((f) => setTimeout(f, 120));
    return r;
  });
  checar(!fila.erro && fila.visivel && fila.temBotao,
    'a gaveta `⋮` da FILA DA PLAYLIST fica visível ao toque — o seletor que a '
    + 'revela é a CLASSE, não a lista em que a linha mora', JSON.stringify(fila));
  checar(!fila.erro && fila.recebeToque,
    'e ela recebe o toque: os botões de tirar da fila e de reordenar são '
    + 'alcançáveis (era o único caminho por item que a fila tem)',
    JSON.stringify(fila));
  checar(!fila.erro && !!fila.glifoDaFila && fila.glifoDaFila === GLIFO_EXCLUIR,
    'e o "tirar da fila" veste a MESMA lixeira do excluir das outras listas '
    + '(v5.301) — era `playlist_remove`, o único destrutivo do app com símbolo '
    + 'próprio', JSON.stringify(fila.glifoDaFila));
  checar(!fila.erro && fila.perguntou === true && fila.aindaNaFila === true
    && fila.semModal === true && fila.saiuDaFila === true,
    'e ele PERGUNTA na própria faixa antes de tirar, como o das outras listas — '
    + 'um mesmo desenho com dois alcances conforme a tela é a pior forma de '
    + 'oferecer um destrutivo', JSON.stringify(fila));
  checar(!fila.erro && fila.parIgual === true && fila.parEnche === true,
    'e o par DIVIDE A FAIXA AO MEIO (v5.309): um na metade esquerda, outro na '
    + 'direita — encostados à direita, os dois alvos de um destrutivo ficavam a '
    + '8px um do outro (' + fila.parLarguras + 'px)', JSON.stringify(fila));
} catch (e) {
  checar(false, 'a medição da gaveta da fila terminou sem exceção (' + (e && e.message) + ')');
}

// ── LIMPAR A FILA INTEIRA ────────────────────────────────────────────────
//
// O botão que a v5.309 acrescentou ao rodapé da folha da playlist, a pedido do
// operador. Ele é o destrutivo de maior ALCANCE do app por toque — os outros
// tiram um item, este tira a fila do culto —, e o que o torna aceitável é a
// pergunta na própria caixa. Cada asserção cai por um motivo próprio: a pergunta
// que não abre devolve o toque direto que ninguém pediu; a que não executa deixa
// o botão morto; e a que sobrevive ao fechamento da folha esvaziaria a fila na
// abertura seguinte, sem ninguém ter tocado nela.
//
// A PERGUNTA OCUPA A FAIXA INTEIRA (v1.8.53), e esta asserção MUDOU DE VEREDITO
// junto com o layout. Até a v1.8.52 ela exigia o "Guardar" EM CENA durante a
// pergunta, e a razão era a ALTURA: os dois botões moravam em linhas
// empilhadas, e levar o vizinho junto tirava uma linha inteira do rodapé — a
// folha encolhia sob o dedo que mira um destrutivo. Lado a lado essa razão não
// existe (a faixa carrega a altura), e o que sobra manda o contrário: com o
// pacote de pé o par ficava com METADE da faixa, e MEDIDO a 320px isso é 69,6px
// por botão com "Cancelar" TRUNCADO. Hoje mede-se o que aquela asserção
// protegia de verdade — a altura NÃO muda — mais o que ela não sabia pedir: o
// par não é cortado.
try {
  const limpar = await pg.evaluate(async () => {
    setAppMode('full');
    // Mesma regra do bloco acima: espera-se a CONDIÇÃO, não o relógio.
    const ate = async (cond, ms) => {
      const fim = Date.now() + (ms || 5000);
      while (Date.now() < fim) {
        if (cond()) return true;
        await new Promise((f) => setTimeout(f, 30));
      }
      return false;
    };
    for (const n of ['a', 'b', 'c']) {
      await AVDB.addMedia(new Blob([n], { type: 'audio/mpeg' }),
        { name: 'Faixa ' + n, type: 'audio/mpeg', kind: 'audio', list: 'playlist' });
    }
    await load();
    openPlPopup();
    const faixa = document.getElementById('plClearFaixa');
    const botao = document.getElementById('plClear');
    if (!faixa || !botao) return { erro: 'o rodapé não tem o botão de limpar' };
    if (!await ate(() => faixa.getBoundingClientRect().height > 0)) {
      return { erro: 'a folha da playlist não abriu' };
    }
    const r = { antes: plItems.length, aVista: !faixa.hidden && faixa.getBoundingClientRect().height > 0 };
    const alturaAntes = Math.round(faixa.getBoundingClientRect().height);
    const rodapeAntes = Math.round(document.querySelector('.pl-rodape').getBoundingClientRect().height);
    botao.click();
    if (!await ate(() => !!faixa.querySelector('.linha-confirma'))) {
      return Object.assign(r, { erro: 'a pergunta não abriu' });
    }
    const cx = faixa.querySelector('.linha-confirma');
    const par = [...cx.querySelectorAll('.linha-confirma-btn')];
    const cxs = par.map((b) => b.getBoundingClientRect());
    r.rotulos = par.map((b) => b.textContent).join(' · ');
    r.aoMeio = Math.abs(cxs[0].width - cxs[1].width) <= 1
      && cxs[0].width + cxs[1].width >= faixa.getBoundingClientRect().width - 8;
    // OS DOIS de guardar, desde a v1.8.54 — com o irmão adjacente (`+`) só o
    // primeiro sumia, e a faixa ficava com uma estrela solta ao lado da pergunta.
    r.pacoteSai = ['plPack', 'plPackFav']
      .every((i) => document.getElementById(i).getBoundingClientRect().height === 0);
    r.semPulo = Math.round(faixa.getBoundingClientRect().height) === alturaAntes;
    // O RODAPÉ inteiro, não só a caixa: é ele que a folha empurra.
    r.rodapeSemPulo = Math.round(document.querySelector('.pl-rodape').getBoundingClientRect().height) === rodapeAntes;
    r.parCortou = par.some((b) => b.scrollWidth > b.clientWidth + 1);
    r.filaIntacta = plItems.length === r.antes;
    // FECHAR A FOLHA CANCELA — a mesma regra da gaveta da linha.
    closePlPopup();
    openPlPopup();
    await ate(() => faixa.getBoundingClientRect().height > 0);
    r.fecharCancelou = !faixa.querySelector('.linha-confirma') && plItems.length === r.antes;
    botao.click();
    if (!await ate(() => !!faixa.querySelector('.linha-sim'))) {
      return Object.assign(r, { erro: 'a pergunta não reabriu' });
    }
    faixa.querySelector('.linha-sim').click();
    await ate(() => plItems.length === 0);
    r.depois = plItems.length;
    r.noBanco = (await AVDB.listIds('playlist')).length;
    r.sumiu = faixa.hidden;
    closePlPopup();
    return r;
  });
  // "CONFIRMAR" DESDE A v1.8.54, e o par é literal de propósito: o botão que
  // abre a pergunta JÁ diz "Limpar", e repetir o verbo não acrescenta nada. Onde
  // ele NÃO diz — a lixeira sem rótulo de uma sessão do Histórico — a palavra
  // continua sendo "Limpar", porque lá ela é a única que nomeia o dano.
  checar(!limpar.erro && limpar.aVista === true && limpar.rotulos === 'Cancelar · Confirmar',
    'o rodapé da folha da playlist tem o LIMPAR, e ele pergunta na própria caixa '
    + '(' + limpar.rotulos + ')', JSON.stringify(limpar));
  checar(!limpar.erro && limpar.aoMeio === true && limpar.semPulo === true,
    'o par divide a caixa ao meio e ela NÃO muda de altura ao perguntar — a '
    + 'folha não pode pular sob o dedo que mira um destrutivo', JSON.stringify(limpar));
  checar(!limpar.erro && limpar.pacoteSai === true && limpar.rodapeSemPulo === true
      && limpar.filaIntacta === true,
    'a pergunta OCUPA a faixa — o "Guardar" sai e o rodapé NÃO muda de altura: '
    + 'lado a lado, deixá-lo de pé daria meia caixa ao par de um destrutivo '
    + '(69,6px por botão a 320px, com "Cancelar" truncado)', JSON.stringify(limpar));
  checar(!limpar.erro && limpar.parCortou === false,
    'e o par não é CORTADO: `textContent` não denuncia reticências, então a '
    + 'medida é `scrollWidth` contra `clientWidth` — "Cancela…" num destrutivo é '
    + 'a pior linha que esta faixa saberia desenhar', JSON.stringify(limpar));
  checar(!limpar.erro && limpar.fecharCancelou === true,
    'fechar a folha CANCELA a pergunta — herdar um "sim" pendente esvaziaria a '
    + 'fila na abertura seguinte, sem ninguém ter tocado nela', JSON.stringify(limpar));
  checar(!limpar.erro && limpar.depois === 0 && limpar.noBanco === 0 && limpar.sumiu === true,
    'e o CONFIRMAR esvazia a fila de verdade (memória e banco), e o botão some '
    + 'com ela — não há mais o que limpar', JSON.stringify(limpar));
} catch (e) {
  checar(false, 'a medição do limpar a fila terminou sem exceção (' + (e && e.message) + ')');
}

// ── O TOQUE NA LINHA NÃO ESTOURA, E O LONGO ARRASTA ──────────────────────
//
// **Nenhum teste deste repositório tinha tocado numa linha da lista**, e foi
// por aí que passou o defeito que este caso existe para prender: a v5.287 tirou
// o parâmetro `semSelecao` de `attachRowGestures` e deixou o `if (semSelecao)
// return` no corpo. Num script clássico, LER um identificador não declarado
// lança `ReferenceError` — só a atribuição criaria uma global —, então todo
// `pointerdown` numa linha estourava ANTES de armar o `setTimeout`.
//
// O modo de falhar é o pior que esta base sabe produzir: o `pid` já tinha sido
// escrito na linha acima, então o toque CURTO continuava projetando e nada na
// tela mudava. O que sumia era o gesto inteiro — na v5.287 a seleção múltipla,
// e desde a v1.13.52 é o ARRASTO que tomou o lugar dela.
//
// O que se mede aqui é o CICLO do gesto, e não o efeito de cada metade: curto
// não levanta a linha, longo levanta (com o vão aberto no destino), e cancelar
// devolve tudo ao lugar.
try {
  const sel = await pg.evaluate(async () => {
    setAppMode('full');
    await load();
    const li = document.querySelector('#library .lib-item');
    if (!li) return { erro: 'a linha do Cronograma não foi desenhada' };
    const corpo = li.querySelector('.row') || li;
    const bateu = (tipo, extra) => corpo.dispatchEvent(new PointerEvent(tipo,
      Object.assign({ pointerId: 7, clientX: 40, clientY: 40, bubbles: true, cancelable: true }, extra || {})));
    const r = {};
    // ---- a metade NEGATIVA primeiro: um toque curto não levanta nada ----
    bateu('pointerdown');
    await new Promise((f) => setTimeout(f, 90));
    bateu('pointerup');
    await new Promise((f) => setTimeout(f, 60));
    r.curtoNaoArrasta = !document.querySelector('.lib-item.arrastando');
    r.semSelecao = document.getElementById('selbar') === null
      && typeof enterSelection === 'undefined';
    // ---- e o toque LONGO levanta a linha, e a lista abre o lugar ----
    bateu('pointerdown');
    await new Promise((f) => setTimeout(f, 700));   // além do LONGPRESS
    r.longoArrasta = !!document.querySelector('.lib-item.arrastando');
    // O DESTINO É O VÃO (v1.13.54): algum outro item foi deslocado para abrir
    // espaço, e não existe marca nenhuma além dele.
    r.espaco = [].some.call(document.querySelectorAll('#library > .lib-item:not(.arrastando)'),
      (el) => /translateY\(-?[\d.]+px\)/.test(el.style.transform || ''));
    r.semMarca = !document.querySelector('.drop-line');
    bateu('pointercancel');
    await new Promise((f) => setTimeout(f, 60));
    r.depois = !document.querySelector('.lib-item.arrastando');
    return r;
  });
  checar(!sel.erro && sel.curtoNaoArrasta,
    'um toque CURTO na linha não levanta o item', JSON.stringify(sel));
  checar(!sel.erro && sel.longoArrasta && sel.espaco && sel.semMarca,
    'e o TOQUE LONGO levanta a linha para reordenar, e a lista abre o VÃO do '
    + 'destino — sem nenhuma marca além do próprio espaço (v1.13.54)',
    JSON.stringify(sel));
  checar(!sel.erro && sel.depois && sel.semSelecao,
    'cancelar devolve a linha ao lugar — e a barra de seleção não existe mais',
    JSON.stringify(sel));
} catch (e) {
  checar(false, 'a medição do toque na linha terminou sem exceção (' + (e && e.message) + ')');
}

// ── A LINHA DEPOIS DO RELATO: uma caixa só, o Parar na capa (v5.259) ──────
//
// Quatro coisas do mesmo relato, e as quatro são medidas em pixel porque as
// quatro FORAM VISTAS em pixel: *"ele deve ocupar apenas a barra do título e
// subtítulo, não cortar a thumbnail"*, *"os botões surgem literalmente sobre o
// título, com ele visível no fundo"*, *"verifique o tamanho e a área de toque…
// a thumbnail e os botões devem ter os mesmos tamanhos"* e o encolhimento que
// *"deixa as margens esquerda e direita estranhas quando está no ar"*.
try {
  const geo = await pg.evaluate(async () => {
    setAppMode('full');
    const li = document.querySelector('#library .lib-item');
    if (!li) return null;
    const cx = (el) => el.getBoundingClientRect();
    const thumb = li.querySelector('.thumb');
    const caixa = li.querySelector('.row-acoes');
    const mais = li.querySelector('.row-mais');
    const r = {};
    // 1. A FAIXA COMEÇA DEPOIS DA CAPA. (Ela partia de `--hit`, 34px, onde quem
    //    ocupa o canto é a miniatura, de 40px: comia 6px dela.)
    r.thumbInteira = Math.round(cx(caixa).left) >= Math.round(cx(thumb).right);
    // 2. TODOS OS QUADRADOS DA LINHA MEDEM O MESMO.
    const alvos = [...li.querySelectorAll('.row-btn, .row-handle, .row-mais')];
    const larguras = alvos.map((b) => Math.round(cx(b).width));
    r.caixaDaThumb = Math.round(cx(thumb).width);
    r.mesmaCaixa = larguras.length > 0 && larguras.every((w) => w === r.caixaDaThumb);
    r.alvo = r.caixaDaThumb;
    r.maisMede = Math.round(cx(mais).width);
    // 3. O PARAR MORA DENTRO DA CAPA e a cobre inteira.
    li.classList.add('no-ar');
    const stop = li.querySelector('.row-stop');
    r.stopNaThumb = !!stop && stop.parentElement === thumb;
    const sr = stop && cx(stop);
    r.stopCobreACapa = !!sr && Math.round(sr.width) === r.caixaDaThumb
      && Math.round(sr.height) === r.caixaDaThumb;
    r.stopVisivel = !!stop && getComputedStyle(stop).display !== 'none';
    // 4. E A FAIXA CONTINUA OPACA COM A LINHA NO AR — era aqui que o título
    //    aparecia atrás dos botões, porque `--live-soft` tem alfa .22.
    const bg = getComputedStyle(caixa).backgroundColor;
    const m = bg.match(/rgba?\(([^)]+)\)/);
    const partes = m ? m[1].split(',').map((x) => parseFloat(x)) : [];
    r.alfaNoAr = partes.length === 4 ? partes[3] : 1;
    r.bgNoAr = bg;
    li.classList.remove('no-ar');
    // 5. E A ESTRELA É UM BOTÃO COMO OS OUTROS (v5.288). Pedido do operador:
    //    *"verifique o design do favoritar no cronograma, para que seja um
    //    botão quadrado igual as outras opções"*. Ela era `background:
    //    transparent` — a única peça da fileira sem caixa —, com um argumento
    //    que valia quando ela morava NA LINHA e expirou quando ela desceu para
    //    a gaveta do `⋮` (v5.258). A régua é a dos VIZINHOS, e não um valor
    //    escrito: um token novo do dia seguinte não pode reprovar isto.
    //
    //    E DESDE A v1.4.25 A MEDIDA SEPARA APAGADO DE LIGADO. Relato do
    //    operador: *"ao invés de modificar o ícone do botão e seus efeitos, foi
    //    simplesmente ofuscado o botão inteiro, o que dá a impressão de que não
    //    está disponível a opção"*. A resposta foi a linguagem de estado que
    //    `tokens.css` já escreve — LIGADO é `--btn-accent`, apagado é o
    //    `.row-btn` de sempre —, e com ela "todos os fundos iguais" deixou de
    //    ser a régua certa: ela reprovaria justamente o desenho pedido.
    //
    //    O que continua sendo régua são DUAS coisas, e as duas caem por motivos
    //    diferentes: nenhum botão da fileira é TRANSPARENTE (o defeito original,
    //    a estrela sem caixa), e os APAGADOS vestem todos a MESMA caixa — um
    //    alternador apagado com tinta própria é o "ofuscado" voltando por outra
    //    porta.
    const daFaixa = [...caixa.querySelectorAll('.row-btn')];
    // O "LIGADO" É DO FIXTURE, e não herdado de outro bloco (v1.13.53). Até
    // aqui ele vinha do estado que o bloco anterior tinha deixado, e qualquer
    // coisa que remontasse a lista no meio deixava a fileira toda APAGADA — a
    // régua abaixo media o ambiente, não o desenho. A estrela repinta NO LUGAR
    // a partir de `favSet` (`marcarFavoritos`), sem tocar no banco e sem
    // redesenhar a lista: o nó medido é o mesmo que o app acabou de pintar.
    const idDaLinha = li.dataset.id;
    const jaEraFavorito = favSet.has(idDaLinha);
    favSet.add(idDaLinha);
    marcarFavoritos();
    // E a fileira precisa das DUAS metades ao mesmo tempo: a régua do traço
    // abaixo procura um alternador APAGADO, e o `fav-btn` acabou de acender.
    // Quem cede é o "à playlist", apagado só NA MEMÓRIA (`plItems`), sem tocar
    // no banco — e devolvido no fim.
    const foraDaFila = plItems.filter((m) => m.id === idDaLinha);
    plItems = plItems.filter((m) => m.id !== idDaLinha);
    marcarNaPlaylist();
    r.fundosDaFaixa = daFaixa.map((b) => getComputedStyle(b).backgroundColor);
    r.fundosApagados = daFaixa.filter((b) => !b.classList.contains('on'))
      .map((b) => getComputedStyle(b).backgroundColor);
    r.fundosLigados = daFaixa.filter((b) => b.classList.contains('on'))
      .map((b) => getComputedStyle(b).backgroundColor);
    // E A COR DO TRAÇO de um alternador APAGADO é a dos vizinhos, não a de um
    // botão morto: era `--line` (a cor de LINHA, que neste app só o ↑↓ INERTE
    // veste) contra o `--text` de toda a fileira.
    const apagado = daFaixa.find((b) => /fav-btn|row-playlist|row-crono/.test(b.className)
      && !b.classList.contains('on'));
    const vizinho = daFaixa.find((b) => !/fav-btn|row-playlist|row-crono/.test(b.className));
    r.tracoApagado = apagado ? getComputedStyle(apagado).color : null;
    r.tracoVizinho = vizinho ? getComputedStyle(vizinho).color : null;
    r.temEstrela = !!caixa.querySelector('.fav-btn');
    // E O FIXTURE DESFAZ O QUE ELE MESMO LIGOU — o resto do arquivo lê o estado
    // real dos favoritos e da fila, e uma marca plantada aqui apareceria lá.
    if (!jaEraFavorito) { favSet.delete(idDaLinha); marcarFavoritos(); }
    if (foraDaFila.length) { plItems = plItems.concat(foraDaFila); marcarNaPlaylist(); }
    return r;
  });
// ── A GAVETA DA LINHA: o que fecha e o que não fecha (v5.288) ────────────
//
// Dois pedidos do operador: *"no cronograma, favoritar um item faz a gaveta de
// opções fechar, mantenha ela aberta"* e *"coloque o botão de excluir mais à
// esquerda na lista de opções, já que excluir deve ficar o mais longe de um
// acidente de clique de fechar opções"*.
//
// A ESTRELA fechava por DOIS caminhos independentes, e consertar um só teria
// deixado o defeito de pé: o ouvinte de captura da caixa (que fecha em qualquer
// botão) e o `renderLibrary` que `toggleFav` agenda depois do pulso — este
// último reconstrói a linha inteira. Daí a medição ser em dois tempos.
try {
  const gav = await pg.evaluate(async () => {
    setAppMode('full');
    activeTab = 'imports';
    const m = await AVDB.addMedia(new Blob([new Uint8Array(8)], { type: 'audio/mpeg' }),
      { name: 'Item da gaveta', type: 'audio/mpeg', kind: 'audio', list: 'imports' });
    await load();
    const li = document.querySelector('#library .lib-item[data-id="' + m.id + '"]');
    if (!li) return { erro: 'a linha não foi desenhada' };
    li.querySelector('.row-mais').click();
    await new Promise((r) => setTimeout(r, 200));
    const caixa = li.querySelector('.row-acoes');
    // ---- A ORDEM: o excluir é o PRIMEIRO da faixa ----
    const botoes = [...caixa.querySelectorAll('.row-btn')];
    const ordem = botoes.map((b) => b.className.replace('row-btn ', ''));
    const excluiPrimeiro = botoes.length > 1 && botoes[0].classList.contains('row-excluir');
    // E ele é o mais LONGE do `⋮`, que é o alvo que se toca repetidamente.
    const mais = li.querySelector('.row-mais').getBoundingClientRect();
    const dExcluir = Math.abs(mais.left - botoes[0].getBoundingClientRect().right);
    const dUltimo = Math.abs(mais.left
      - botoes[botoes.length - 1].getBoundingClientRect().right);
    // ---- A ESTRELA NÃO FECHA: no ato, e depois do redesenho ----
    const estrela = caixa.querySelector('.fav-btn');
    estrela.click();
    await new Promise((r) => setTimeout(r, 120));
    const logoDepois = !!document.querySelector('#library .lib-item.acoes-abertas');
    // O `renderLibrary` de `toggleFav` é agendado em PULSO_MS (1100ms): é ele
    // que apaga o `li`, e é a segunda metade do defeito.
    await new Promise((r) => setTimeout(r, 1500));
    const alvo2 = document.querySelector('#library .lib-item[data-id="' + m.id + '"]');
    const r = {
      ordem, excluiPrimeiro, dExcluir: Math.round(dExcluir), dUltimo: Math.round(dUltimo),
      logoDepois,
      depoisDoRedesenho: !!(alvo2 && alvo2.classList.contains('acoes-abertas')),
      // E a marca de fato pegou — sem isto, "a gaveta continua aberta" poderia
      // significar apenas que o toque não fez nada.
      favoritou: !!(alvo2 && alvo2.querySelector('.fav-btn.on')),
      // A METADE NEGATIVA — ver abaixo. Sem ela, calar o ouvinte inteiro
      // passaria.
      vazioFecha: null,
      renomearAbreNaFaixa: null,
    };
    const li2 = document.querySelector('#library .lib-item[data-id="' + m.id + '"]');
    if (li2 && !li2.classList.contains('acoes-abertas')) li2.querySelector('.row-mais').click();
    await new Promise((res) => setTimeout(res, 150));
    // ===== O RENOMEAR DEIXOU DE FECHAR (v1.4.25) =====
    // Ele era a metade negativa deste bloco: o botão que TERMINA a conversa,
    // provando que o ouvinte da caixa não tinha sido calado inteiro. Desde a
    // v1.4.25 ele não termina nada — abre o CAMPO dentro da própria faixa, como
    // o excluir abre a pergunta —, e continuar cobrando o fecho seria cobrar o
    // popup que o operador pediu para tirar.
    const lapis = document.querySelector('#library .lib-item.acoes-abertas .row-acoes .row-renomear');
    if (lapis) {
      lapis.click();
      await new Promise((res) => setTimeout(res, 150));
      const abertaAinda = document.querySelector('#library .lib-item.acoes-abertas');
      r.renomearAbreNaFaixa = !!abertaAinda
        && !!abertaAinda.querySelector(
          '.row-acoes.confirmando > .linha-renome > .linha-renome-campo');
      // Esc devolve a fileira — e é ele que devolve a faixa ao estado em que o
      // resto deste bloco a mede.
      const campo = abertaAinda && abertaAinda.querySelector('.linha-renome-campo');
      if (campo) campo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise((res) => setTimeout(res, 120));
    }
    // A METADE NEGATIVA, no que sobrou dela: o VAZIO da caixa fecha. Toda AÇÃO
    // da fileira do Cronograma é hoje uma exceção (as três alternam, as duas
    // que sobram abrem algo dentro da própria faixa), então é ele — o `alvo ===
    // caixa` do mesmo ouvinte — que prova que o ouvinte continua vivo.
    const abertaPraVazio = document.querySelector('#library .lib-item.acoes-abertas');
    if (abertaPraVazio) {
      const cxa = abertaPraVazio.querySelector('.row-acoes');
      cxa.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await new Promise((res) => setTimeout(res, 150));
      r.vazioFecha = !document.querySelector('#library .lib-item.acoes-abertas');
    }
    await AVDB.listRemove('favs', m.id);
    await AVDB.listRemove('imports', m.id);
    await load();
    return r;
  });
  checar(!gav.erro && gav.excluiPrimeiro,
    'O EXCLUIR É O PRIMEIRO da faixa de ações (v5.288) — o mais longe do `⋮`, '
    + 'que é o alvo tocado repetidamente e cujo erro caía no destrutivo',
    JSON.stringify(gav.ordem));
  checar(!gav.erro && gav.dExcluir > gav.dUltimo,
    'e a distância confirma: ele é o mais afastado do `⋮` da fileira ('
    + gav.dExcluir + 'px contra ' + gav.dUltimo + 'px do último)');
  checar(!gav.erro && gav.logoDepois && gav.depoisDoRedesenho && gav.favoritou,
    'FAVORITAR NÃO FECHA A GAVETA (v5.288), nem no ato nem depois do redesenho '
    + 'que `toggleFav` agenda — e a estrela de fato acendeu',
    JSON.stringify([gav.logoDepois, gav.depoisDoRedesenho, gav.favoritou]));
  checar(!gav.erro && gav.renomearAbreNaFaixa === true,
    'e o RENOMEAR abre o campo DENTRO da faixa (v1.4.25), em vez de fechar a '
    + 'gaveta e subir um popup de tela cheia — a mesma correção que o excluir '
    + 'recebeu na v5.301', 'campo na faixa: ' + gav.renomearAbreNaFaixa);
  checar(!gav.erro && gav.vazioFecha === true,
    'mas o VAZIO da caixa continua fechando — com toda AÇÃO da fileira virada '
    + 'exceção, é ele que prova que o ouvinte não foi calado inteiro',
    'vazio fechou: ' + gav.vazioFecha);
} catch (e) {
  checar(false, 'a medição da gaveta da linha terminou sem exceção ('
    + (e && e.message) + ')');
}

// ── O `⋮` CEDE A COLUNA AO PROCESSO, E A CAPA SAI JUNTO (v1.4.27) ────────
//
// Pedido do operador: durante o renomear e a confirmação de exclusão o `⋮`
// *"contradiz o fluxo dos botões, pois o processo de exclusão e o de renomear
// já devem ter métodos de retorno/cancelamento"*; a capa sai junto *"para ter
// mais espaço"*; e a coluna do `⋮` vira o *"botão indicativo"* do processo.
//
// TRÊS METADES, e cada uma cai por um motivo próprio:
//  1. as duas colunas SOMEM (um `⋮` aceso ao lado de "Cancelar/Excluir" é uma
//     terceira saída para uma pergunta que já tem duas);
//  2. a faixa de fato GANHA a largura (sem isto o item 1 seria só uma remoção:
//     o operador pediu o espaço, não o sumiço);
//  3. a coluna continua OCUPADA, pelo símbolo do processo — sem ele a linha
//     encolheria e a faixa dançaria de largura no meio de um destrutivo.
//
// Medido no RENDERIZADO (`getClientRects`), e não pela classe: as duas colunas
// somem por uma regra de CSS (`:has(> .row-acoes.confirmando)`), e um teste de
// classe passaria com a regra ausente e a capa desenhada na tela.
try {
  const slot = await pg.evaluate(async () => {
    setAppMode('full');
    activeTab = 'imports';
    const m = await AVDB.addMedia(new Blob([new Uint8Array(8)], { type: 'audio/mpeg' }),
      { name: 'Item do slot', type: 'audio/mpeg', kind: 'audio', list: 'imports' });
    await load();
    const li = document.querySelector('#library .lib-item[data-id="' + m.id + '"]');
    if (!li) return { erro: 'a linha não foi desenhada' };
    li.scrollIntoView({ block: 'center' });
    li.querySelector('.row-mais').click();
    await new Promise((f) => setTimeout(f, 320));
    const vis = (sel) => {
      const el = li.querySelector(sel);
      return !!el && el.getClientRects().length > 0;
    };
    const larguraDaFaixa = () => {
      const c = li.querySelector('.row-acoes');
      return c ? Math.round(c.getBoundingClientRect().width) : 0;
    };
    const r = {
      // O ESTADO DE PARTIDA: com a gaveta comum aberta, as duas colunas ESTÃO
      // na tela. Sem esta metade, um seletor errado nas asserções de baixo
      // passaria por "sumiu".
      capaAntes: vis(':scope > .row > .thumb'),
      maisAntes: vis(':scope > .row > .row-mais'),
      faixaAntes: larguraDaFaixa(),
      // A ALTURA DOS QUADRADOS DA LINHA, medida com a gaveta comum aberta: é
      // contra ela que o par e o campo têm de bater (v1.4.29).
      alturaDoBotao: Math.round(
        li.querySelector('.row-acoes .row-btn').getBoundingClientRect().height),
    };
    // A CAIXA DO `⋮` MEDIDA AGORA, enquanto ele ainda está na tela: durante o
    // processo ele é `display: none` e o `getBoundingClientRect` dele é todo
    // zero — comparar contra um nó escondido aprovaria qualquer coisa.
    const caixaDoMais = li.querySelector(':scope > .row > .row-mais')
      .getBoundingClientRect();
    const mesmaCaixa = (el) => {
      if (!el) return false;
      const b = el.getBoundingClientRect();
      return Math.abs(b.right - caixaDoMais.right) <= 1
        && Math.abs(b.width - caixaDoMais.width) <= 1
        && Math.abs(b.height - caixaDoMais.height) <= 1;
    };
    // ---- a confirmação de exclusão ----
    li.querySelector('.row-excluir').click();
    await new Promise((f) => setTimeout(f, 260));
    r.delCapa = vis(':scope > .row > .thumb');
    r.delMais = vis(':scope > .row > .row-mais');
    r.delSimbolo = vis(':scope > .row > .row-slot--del');
    r.delFaixa = larguraDaFaixa();
    r.alturaPar = [...li.querySelectorAll('.linha-confirma-btn')]
      .map((b) => Math.round(b.getBoundingClientRect().height));
    // E O SÍMBOLO OCUPA A CAIXA QUE ERA DO `⋮`, não um lugar qualquer: a prova
    // é GEOMÉTRICA, porque "existe no DOM" não diz onde ele foi desenhado.
    r.delNaColuna = mesmaCaixa(li.querySelector(':scope > .row > .row-slot--del'));
    // ===== E UM TOQUE NELA NÃO PROJETA =====
    // A coluna fica FORA da faixa, e o que existe por baixo é a `.row`, cujo
    // toque põe o item NO AR. Tirar o símbolo do hit-test não resolveria: o
    // toque cairia na linha do mesmo jeito. Este é o pior desfecho que o
    // desenho da v1.4.27 sabe produzir — projetar a mídia que se está
    // perguntando se apaga —, e ele não deixa rastro nenhum na faixa.
    //
    // O TOQUE É DE PONTEIRO, e não um `click`: quem projeta uma linha do
    // Cronograma é o par `pointerdown`/`pointerup` do `attachRowGestures` (é
    // ele que também hospeda o toque longo), e um `MouseEvent('click')` não o
    // alcança — MEDIDO ao escrever esta asserção, que passava com a guarda
    // REMOVIDA. Um oráculo que não toca no caminho que mede aprova os dois
    // lados da mudança.
    const antesDoAr = currentId;
    const alvoLixo = li.querySelector(':scope > .row > .row-slot--del');
    const caixaLixo = alvoLixo.getBoundingClientRect();
    const ponto = {
      clientX: Math.round(caixaLixo.left + caixaLixo.width / 2),
      clientY: Math.round(caixaLixo.top + caixaLixo.height / 2),
      pointerId: 1, bubbles: true,
    };
    alvoLixo.dispatchEvent(new PointerEvent('pointerdown', ponto));
    await new Promise((f) => setTimeout(f, 60));
    alvoLixo.dispatchEvent(new PointerEvent('pointerup', ponto));
    alvoLixo.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await new Promise((f) => setTimeout(f, 260));
    r.slotNaoProjeta = currentId === antesDoAr;
    r.perguntaFicou = !!li.querySelector('.row-acoes.confirmando > .linha-confirma');
    fecharConfirmacaoNaLinha();
    await new Promise((f) => setTimeout(f, 120));
    // ---- o renomear ----
    li.querySelector('.row-renomear').click();
    await new Promise((f) => setTimeout(f, 260));
    r.renCapa = vis(':scope > .row > .thumb');
    r.renMais = vis(':scope > .row > .row-mais');
    r.renOk = vis(':scope > .row > .row-slot--ok');
    r.renNaColuna = mesmaCaixa(li.querySelector(':scope > .row > .row-slot--ok'));
    r.renFaixa = larguraDaFaixa();
    r.alturaCampo = Math.round(
      li.querySelector('.linha-renome-campo').getBoundingClientRect().height);
    // O CAMPO É O ÚNICO FILHO DA FAIXA — o ✓ saiu dela para a coluna.
    const caixa = li.querySelector('.row-acoes .linha-renome');
    r.renSoCampo = !!caixa && caixa.children.length === 1
      && caixa.children[0].classList.contains('linha-renome-campo');
    // E O ✓ CONTINUA GRAVANDO de onde está: um botão que muda de casa e perde o
    // ouvinte é o defeito exato que esta mudança pode produzir.
    const campo = li.querySelector('.linha-renome-campo');
    campo.value = 'Nome pelo slot';
    // O ✓ é procurado NA COLUNA, e a ausência dele é um veredito e não uma
    // exceção: com o símbolo fora da coluna (o defeito que a asserção de
    // baixo pega) o `click` de um `null` derrubaria o bloco inteiro, e a
    // reprovação sairia como "terminou com exceção" em vez de dizer o que era.
    const okEl = li.querySelector(':scope > .row > .row-slot--ok');
    if (okEl) okEl.click();
    // ===== ESPERAR O FATO, E NÃO O RELÓGIO =====
    // O `click` do ✓ dispara uma continuação ASSÍNCRONA que este bloco não
    // espera: `renameMedia` e, depois dela, o `load()` do `aoGravar`. Com um
    // prazo fixo essa continuação ATRAVESSA a saída do bloco sob carga — e o
    // `load()` dela refaz o `innerHTML` da lista no meio do bloco SEGUINTE,
    // que fica medindo um `li` já destacado do documento: todos os retângulos
    // saem ZERO e a reprovação aparece no oráculo errado.
    //
    // MEDIDO: com o prazo fixo, 1 reprovação em 3 rodadas a 2× de carga, no
    // bloco dos 360px — que não tem nada a ver com esta mudança. É a classe "o
    // oráculo correndo contra o app" do `CLAUDE.md`, e a correção é a de lá:
    // esperar pela INGESTÃO (o nome no banco E na tela), nunca por um relógio.
    const ate = async (cond, ms) => {
      const fim = Date.now() + (ms || 5000);
      while (Date.now() < fim) {
        if (await cond()) return true;
        await new Promise((f) => setTimeout(f, 30));
      }
      return false;
    };
    const linhaNova = () => document
      .querySelector('#library .lib-item[data-id="' + m.id + '"] .row-name');
    r.renGravou = await ate(async () => {
      const rec = await AVDB.getMedia(m.id);
      const linha = linhaNova();
      return !!rec && rec.name === 'Nome pelo slot'
        && !!linha && linha.textContent === 'Nome pelo slot';
    });
    await AVDB.listRemove('imports', m.id);
    await load();
    return r;
  });
  checar(!slot.erro && slot.capaAntes === true && slot.maisAntes === true
    && slot.delMais === false && slot.renMais === false,
    'O `⋮` SAI DE CENA durante os dois processos (v1.4.27) — ele é uma terceira '
    + 'saída para uma pergunta que já tem duas. Com a gaveta COMUM aberta ele '
    + 'continua lá', JSON.stringify(slot));
  // ===== E A CAPA SÓ SAI NA RENOMEAÇÃO (v1.7.4) =====
  //
  // Pedido do operador: *"pode deixar visivel a thumbnail do item durante essa
  // confirmação. Ela tinha sido tirada desse momento do layout, mas julguei
  // melhor ter ela ali."*
  //
  // A v1.4.27 tirou a capa dos DOIS processos com um argumento que valia só
  // enquanto ela VIRAVA UMA LIXEIRA: um desenho igual em toda linha não
  // identifica nada. Com o símbolo morando na coluna do `⋮`, a capa volta a ser
  // a capa — e é a única parte da linha que a faixa não cobre, isto é, a única
  // que responde *"de qual item é esta pergunta?"*.
  //
  // O PAR é o que diz a regra: no RENOMEAR ela continua saindo, porque ali o
  // campo quer a faixa inteira. Sem essa metade, "mostrar sempre" passaria.
  checar(!slot.erro && slot.delCapa === true && slot.renCapa === false,
    'e A CAPA FICA na pergunta da exclusão e SAI na renomeação (v1.7.4) — o par '
    + 'é a regra: ali ela identifica o item, aqui ela é a largura de que o campo '
    + 'precisa', JSON.stringify(slot));
  checar(!slot.erro && slot.delFaixa === slot.faixaAntes && slot.renFaixa > slot.faixaAntes,
    'e a faixa ganha a largura das DUAS colunas no renomear (' + slot.faixaAntes
    + 'px → ' + slot.renFaixa + 'px) e mantém a de sempre na exclusão ('
    + slot.delFaixa + 'px): o par de rótulos cabe onde a fileira de botões cabia, '
    + 'e é isso que devolve a coluna da capa sem apertar nada',
    JSON.stringify(slot));
  checar(!slot.erro && slot.delSimbolo === true && slot.renOk === true
    && slot.delNaColuna === true && slot.renNaColuna === true,
    'e a COLUNA continua ocupada pelo símbolo do processo, na caixa exata do '
    + '`⋮` que ele substituiu — sem ocupante a linha encolheria e a faixa '
    + 'dançaria de largura no meio de um destrutivo', JSON.stringify(slot));
  checar(!slot.erro && slot.slotNaoProjeta === true && slot.perguntaFicou === true,
    'e um toque na LIXEIRA da coluna não projeta nada (v1.4.27): ela fica fora '
    + 'da faixa, e por baixo está a `.row`, cujo toque põe o item NO AR — pôr '
    + 'no ar a mídia que se está perguntando se apaga é o pior desfecho deste '
    + 'desenho, e ele não deixa rastro na faixa', JSON.stringify(slot));
  // ===== E A ALTURA DELES É A DOS QUADRADOS DA LINHA (v1.4.29) =====
  // Relato do operador: *"a altura dos botões de cancelar ou confirmar
  // exclusão, como também a altura da caixa de renomear, estão desalinhadas com
  // as alturas dos botões padrões de tudo dentro da gaveta, como o próprio
  // botão de confirmar renomeação"*. MEDIDO: 34px (`--hit`, o piso de toque do
  // app) contra os 40px (`--thumb`) de todo quadrado da linha — e o ✓ do
  // renomear era a régua que denunciava, porque ele é um `.row-slot` e já media
  // 40. Medido como IGUALDADE contra o botão da própria fileira, nunca contra
  // um número escrito aqui: a FILA usa `--hit` nos dois lados e está certa; um
  // piso em pixel reprovaria a lista certa e aprovaria a errada.
  checar(!slot.erro && (slot.alturaPar || []).length === 2
    && slot.alturaPar.every((h) => h === slot.alturaDoBotao)
    && slot.alturaCampo === slot.alturaDoBotao,
    'e o par e o campo têm a ALTURA dos quadrados da linha (v1.4.29): '
    + slot.alturaDoBotao + 'px, a mesma do botão da fileira e do símbolo da '
    + 'coluna — eram 34 contra 40, e o ✓ ao lado denunciava os 6px',
    JSON.stringify([slot.alturaDoBotao, slot.alturaPar, slot.alturaCampo]));
  checar(!slot.erro && slot.renSoCampo === true && slot.renGravou === true,
    'e o campo fica SOZINHO na faixa, com o ✓ gravando da coluna — um botão '
    + 'que muda de casa e perde o ouvinte é o defeito que esta mudança sabe '
    + 'produzir', JSON.stringify(slot));
} catch (e) {
  checar(false, 'a medição do slot do `⋮` terminou sem exceção ('
    + (e && e.message) + ')');
}

// ── O CARTÃO NÃO BALANÇA POR UM TOQUE NA GAVETA (v1.4.25) ────────────────
//
// Relato do operador: *"há um bug de deslocamento, um pequeno movimento
// vertical do card da lista no cronograma ao selecionar a opção de excluir…
// essa movimentação não faz sentido, já que essas opções surgem deslizando
// dentro do próprio card"*.
//
// `:active` casa nos ANCESTRAIS: o `.lib-item` já era poupado por um toque no
// `⋮`, na `.hymn-gaveta` e numa `.lib-item` aninhada — e a `.row-acoes`, que é
// justamente a faixa em que o operador toca, não estava na lista. A gaveta dos
// FAVORITOS mora numa `.hymn-gaveta` e por isso já estava coberta: era só isso
// que fazia o defeito aparecer numa lista e não na outra.
//
// A ASSERÇÃO MEDE O RENDERIZADO, e nas DUAS partes do feedback (v1.3.14):
// suprimir só a geometria deixaria o cartão inteiro ACENDENDO por um toque de
// 40px — o mesmo relato, por outra propriedade. E ela tem a metade que impede
// a correção de virar "o feedback sumiu": o BOTÃO tocado continua respondendo.
try {
  const balanco = await (async () => {
    const pos = await pg.evaluate(async () => {
      setAppMode('full');
      activeTab = 'imports';
      const m = await AVDB.addMedia(new Blob([new Uint8Array(8)], { type: 'audio/mpeg' }),
        { name: 'Item que não balança', type: 'audio/mpeg', kind: 'audio', list: 'imports' });
      await load();
      const li = document.querySelector('#library .lib-item[data-id="' + m.id + '"]');
      if (!li) return { erro: 'a linha não foi desenhada' };
      li.querySelector('.row-mais').click();
      await new Promise((f) => setTimeout(f, 320));
      const b = li.querySelector('.row-acoes .row-excluir');
      if (!b) return { erro: 'a faixa não tem o excluir' };
      window.__balanco = { id: m.id, li };
      // A LINHA PRECISA ESTAR À VISTA: a lista tem o rodapé FIXO do "Importar
      // arquivos" por cima do fim dela, e um `mouse.down` sobre a coordenada de
      // um botão coberto pousa no rodapé — o `:active` nunca chega ao botão e a
      // medição reprova um app que está certo (ver "um oráculo não pode medir o
      // runner"). Confirmado pelo `elementFromPoint`, que é o que separa "o
      // toque não respondeu" de "o toque foi para outro lugar".
      li.scrollIntoView({ block: 'center' });
      await new Promise((f) => setTimeout(f, 120));
      const r = b.getBoundingClientRect();
      const x = Math.round(r.left + r.width / 2);
      const y = Math.round(r.top + r.height / 2);
      const topo = document.elementFromPoint(x, y);
      if (!topo || !topo.closest('.row-excluir')) {
        return { erro: 'o botão está coberto por ' + (topo ? topo.className : 'nada') };
      }
      return { x, y };
    });
    if (pos.erro) return pos;
    await pg.mouse.move(pos.x, pos.y);
    await pg.mouse.down();
    const durante = await pg.evaluate(() => {
      const li = window.__balanco.li;
      const b = li.querySelector('.row-acoes .row-excluir');
      return {
        cartaoMoveu: getComputedStyle(li).transform,
        cartaoAcendeu: getComputedStyle(li).filter,
        botaoMoveu: getComputedStyle(b).transform,
        botaoAcendeu: getComputedStyle(b).filter,
      };
    });
    await pg.mouse.up();
    await pg.evaluate(async () => {
      // O `mouseup` acabou de abrir a pergunta: desfaz e limpa o fixture.
      fecharAcoesDaLinha();
      await AVDB.listRemove('imports', window.__balanco.id);
      delete window.__balanco;
      await load();
    });
    return durante;
  })();
  checar(!balanco.erro && balanco.cartaoMoveu === 'none'
    && balanco.cartaoAcendeu === 'none',
    'O CARTÃO NÃO SE MEXE nem ACENDE por um toque na faixa de ações (v1.4.25): '
    + 'a resposta ali é a faixa trocando de conteúdo, e mover o cartão junto é '
    + 'uma segunda resposta ao mesmo dedo, no quadro em que a primeira entra',
    JSON.stringify(balanco));
  // A METADE QUE IMPEDE A CORREÇÃO DE VIRAR "o feedback sumiu". Ela cobra a LUZ
  // e não a geometria, e isso é MEDIDO, não preferência: dentro da gaveta quem
  // manda no `transform` dos filhos é a animação de entrada da própria faixa
  // (`.acoes-abertas .row-acoes > * { transform: none }`, 0,3,0), que vence o
  // `:active` da lista de controles (0,2,0). Ali o recuo nunca existiu — a
  // resposta do botão sempre foi a luz, como na `.coll-bar` e nos outros
  // BLOCOS. Cobrar `transform` aqui seria reprovar o app que está no ar.
  checar(!balanco.erro && balanco.botaoAcendeu !== 'none',
    'e o BOTÃO tocado continua respondendo (pela LUZ, que é a resposta de quem '
    + 'vive dentro da faixa) — sem esta metade, apagar o feedback inteiro '
    + 'passaria pela asserção de cima', JSON.stringify(balanco));
} catch (e) {
  checar(false, 'a medição do balanço do cartão terminou sem exceção ('
    + (e && e.message) + ')');
}

// ── A FILA GANHOU OS DOIS DESTINOS (v1.4.25) ─────────────────────────────
//
// Pedido do operador: *"na lista da playlist, pode adicionar opções como:
// adicionar aos favoritos e adicionar ao cronograma"*. Ela era a única das três
// listas sem caminho para as outras duas — e é o pior lugar para esse buraco: a
// fila é onde o bloco de louvores é montado.
//
// TRÊS metades, e cada uma cai por um motivo próprio:
//  1. os dois botões EXISTEM na faixa da fila;
//  2. eles ALTERNAM de verdade (o id entra e sai da lista no banco) — sem isso
//     seriam dois desenhos;
//  3. eles NASCEM com o estado certo, que é o que o pedido pede e o que falha
//     calado: um botão que só acende no toque não responde "está lá?" para o
//     item que já estava.
try {
  const dest = await pg.evaluate(async () => {
    setAppMode('full');
    const ate = async (cond, ms) => {
      const fim = Date.now() + (ms || 4000);
      while (Date.now() < fim) {
        if (cond()) return true;
        await new Promise((f) => setTimeout(f, 30));
      }
      return false;
    };
    const m = await AVDB.addMedia(new Blob([new Uint8Array(8)], { type: 'audio/mpeg' }),
      { name: 'Faixa da fila', type: 'audio/mpeg', kind: 'audio', list: 'playlist' });
    await load();
    openPlPopup();
    await new Promise((f) => setTimeout(f, 220));
    const li = document.querySelector('#playlist .row-item[data-id="' + m.id + '"]');
    if (!li) return { erro: 'a linha da fila não foi desenhada' };
    li.querySelector('.row-mais').click();
    await new Promise((f) => setTimeout(f, 320));
    const estrela = li.querySelector('.row-acoes .fav-btn');
    const crono = li.querySelector('.row-acoes .row-crono');
    const r = { temEstrela: !!estrela, temCrono: !!crono };
    if (!estrela || !crono) return r;
    // A ORDEM é a do Cronograma, sem os que não existem nesta lista.
    r.ordem = [...li.querySelectorAll('.row-acoes .row-btn')]
      .map((b) => (b.className.match(/row-(excluir|crono|ordem)|fav-btn/) || [''])[0]);
    // ---- 2. eles ALTERNAM ----
    r.cronoAntes = crono.classList.contains('on');
    crono.click();
    await ate(() => crono.classList.contains('on'));
    r.cronoDepois = crono.classList.contains('on');
    r.noBancoCrono = await AVDB.listHas('imports', m.id);
    estrela.click();
    await ate(() => estrela.classList.contains('on'));
    r.favDepois = estrela.classList.contains('on');
    r.noBancoFav = await AVDB.listHas('favs', m.id);
    // ---- 3. e o estado SOBREVIVE ao redesenho da fila ----
    renderPlaylist();
    await new Promise((f) => setTimeout(f, 120));
    const li2 = document.querySelector('#playlist .row-item[data-id="' + m.id + '"]');
    if (li2 && !li2.classList.contains('acoes-abertas')) li2.querySelector('.row-mais').click();
    await new Promise((f) => setTimeout(f, 320));
    r.nasceLigado = !!li2 && !!li2.querySelector('.row-crono.on')
      && !!li2.querySelector('.fav-btn.on');
    // ---- e o segundo toque DESFAZ (é isso que o torna um estado) ----
    li2.querySelector('.row-crono').click();
    await ate(async () => !(await AVDB.listHas('imports', m.id)));
    r.cronoSaiu = !(await AVDB.listHas('imports', m.id));
    closePlPopup();
    for (const l of ['playlist', 'imports', 'favs']) await AVDB.listRemove(l, m.id);
    await load();
    return r;
  });
  checar(!dest.erro && dest.temEstrela === true && dest.temCrono === true
    && JSON.stringify(dest.ordem.slice(0, 3))
      === JSON.stringify(['row-excluir', 'row-crono', 'fav-btn'])
    && dest.ordem.slice(3).every((c) => c === 'row-ordem'),
    'A FILA DA PLAYLIST GANHOU OS DOIS DESTINOS (v1.4.25), na ORDEM CANÔNICA dos '
    + 'destinos sem os que não existem nela: tirar da fila · ao Cronograma · '
    + 'favoritar. (A dupla INVERTEU na v1.8.56 — *"a esquerda o cronograma, no '
    + 'meio a playlist e por fim o favoritos"* —, e a playlist não entra porque '
    + 'esta LINHA é a playlist.)', JSON.stringify(dest.ordem));
  checar(!dest.erro && dest.cronoAntes === false && dest.cronoDepois === true
    && dest.noBancoCrono === true && dest.favDepois === true && dest.noBancoFav === true,
    'e eles ALTERNAM de verdade — o id entra nas listas do BANCO, não só o '
    + 'desenho acende', JSON.stringify(dest));
  checar(!dest.erro && dest.nasceLigado === true && dest.cronoSaiu === true,
    'e o estado NASCE com a linha e o segundo toque DESFAZ: a pergunta que o '
    + 'operador faz montando o culto é "está lá?", não "eu mandei?" — um botão '
    + 'que só acende nunca se apaga', JSON.stringify(dest));
} catch (e) {
  checar(false, 'a medição dos destinos da fila terminou sem exceção ('
    + (e && e.message) + ')');
}

// ── A FILEIRA CABE NA CAIXA, E ISSO SE MEDE NUM APARELHO ESTREITO (v5.301) ─
//
// Os quatro oráculos de Chromium deste projeto medem a 430px, que é o iPhone
// grande. A tela do operador é um Android de **360px**, e a conta é outra: com
// `--thumb` de 40px reservado de cada lado, a caixa do `⋮` mede 222px — e cinco
// botões de 40px com `gap: .35rem` ocupam **222,4px**. Ela estava CHEIA desde a
// v5.288, com zero de folga e nada que dissesse isso.
//
// O "Adicionar à playlist" desta versão é o SEXTO botão. Sem a caixa passar a
// abraçar o conteúdo (ver `controle.css`), o excedente é desenhado POR CIMA DA
// MINIATURA — `.row-btn` é `flex-shrink: 0`, então nada encolhe e nada avisa.
// Este é o defeito que publica VERDE: nenhum teste abria a gaveta num aparelho
// estreito, e o oráculo da geometria mede a 430px, onde cabia.
//
// A asserção é a soma dos botões contra a largura da caixa, e não um número de
// pixel escrito aqui: ela continua valendo no dia em que um botão a mais entrar
// na fileira, que é exatamente quando ela precisa valer.
try {
  await pg.setViewportSize({ width: 360, height: 900 });
  await new Promise((f) => setTimeout(f, 150));
  const estreita = await pg.evaluate(async () => {
    setAppMode('full');
    activeTab = 'imports';
    const ids = [];
    // TRÊS linhas: com uma só, `botoesDeOrdem` devolve [] (total <= 1) e a
    // fileira sai com dois botões a menos que a de um culto de verdade.
    for (let i = 0; i < 3; i++) {
      const m = await AVDB.addMedia(new Blob([new Uint8Array(8)], { type: 'audio/mpeg' }),
        { name: 'Linha estreita ' + i, type: 'audio/mpeg', kind: 'audio', list: 'imports' });
      ids.push(m.id);
    }
    await load();
    const li = document.querySelector('#library .lib-item[data-id="' + ids[1] + '"]');
    if (!li) return { erro: 'a linha não foi desenhada' };
    li.querySelector('.row-mais').click();
    // ESPERA PELO FATO, não por 260 ms de relógio. REPRODUZIDO sob carga 2×
    // (uma reprovação em doze): o `evaluate` media a faixa ANTES de a gaveta
    // abrir e devolvia `caixa: 0` e `menorAlvo: 0` — a asserção então falava do
    // PISO DE TOQUE quando o que estourou foi o relógio.
    //
    // São DOIS fatos em sequência, e é pular o primeiro que fazia o prazo
    // parecer suficiente: a gaveta ABRE por um ouvinte ASSÍNCRONO (há um
    // `await` do IndexedDB entre o toque e a classe `acoes-abertas`), e só
    // então a faixa REVELA os botões por `transform` — logo depois do clique não
    // há sequer o que animar. O sinal do primeiro é a CLASSE; o do segundo é
    // `getAnimations()`, o mesmo do helper `gaveta()` lá em cima.
    //
    // A enquete é por `setTimeout` e NÃO por `requestAnimationFrame`: MEDIDO,
    // um laço de rAF aqui gira as voltas todas sem que a gaveta chegue a abrir —
    // ele não cede a vez às tarefas do ouvinte, e o oráculo passa a reprovar um
    // app que está certo nas DUAS cargas. `setTimeout` é macrotarefa e deixa a
    // fila do documento andar.
    // E A LINHA É REPROCURADA A CADA VOLTA. MEDIDO: uma espera longa aqui
    // atravessa um redesenho da lista, o `li` da mão vira órfão e tudo que se
    // meça nele devolve zero — o mesmo zero de "a gaveta não abriu", com a
    // asserção culpando o piso de toque nos dois casos. Foi o que o prazo de
    // 260 ms nunca alcançou: ele era curto demais para o redesenho e longo
    // demais para a máquina carregada.
    const respirar = () => new Promise((f) => setTimeout(f, 16));
    const linha = () => document.querySelector('#library .lib-item[data-id="' + ids[1] + '"]');
    const faixaDe = (el) => (el ? el.querySelector('.row-acoes') : null);
    const assentada = () => {
      const cx = faixaDe(linha());
      return !!cx && cx.getBoundingClientRect().width > 0
        && cx.getAnimations({ subtree: true }).every((a) => a.playState !== 'running');
    };
    for (let i = 0; i < 200 && !assentada(); i++) await respirar();
    const li2 = linha() || li;
    const caixa = faixaDe(li2);
    const botoes = [...caixa.querySelectorAll('.row-btn')];
    const gap = parseFloat(getComputedStyle(caixa).gap) || 0;
    const soma = botoes.reduce((t, b) => t + b.getBoundingClientRect().width, 0)
      + Math.max(0, botoes.length - 1) * gap;
    const cb = caixa.getBoundingClientRect();
    const mais = li2.querySelector('.row-mais').getBoundingClientRect();
    const r = {
      n: botoes.length,
      classes: botoes.map((b) => b.className.replace('row-btn ', '')),
      soma: Math.round(soma), caixa: Math.round(cb.width),
      cabe: Math.round(soma) <= Math.round(cb.width),
      // E ela NÃO INVADE a coluna do `⋮`: o excluir é o primeiro justamente
      // para ficar longe dele, e uma caixa que passasse por baixo desfaria isso.
      naoInvadeOMais: Math.round(cb.right) <= Math.round(mais.left),
      // Cada quadrado continua no PISO de toque do app.
      menorAlvo: Math.round(Math.min(...botoes.map((b) => b.getBoundingClientRect().width))),
    };
    for (const id of ids) await AVDB.listRemove('imports', id);
    await load();
    return r;
  });
  await pg.setViewportSize({ width: 430, height: 900 });
  await new Promise((f) => setTimeout(f, 150));
  checar(!estreita.erro && estreita.cabe,
    'A FILEIRA DA GAVETA CABE NA CAIXA num aparelho de 360px (' + (estreita.soma || '?')
    + 'px de botões em ' + (estreita.caixa || '?') + 'px) — com `flex-shrink: 0` o '
    + 'excedente era desenhado por cima da miniatura, sem erro em lugar nenhum',
    JSON.stringify(estreita));
  checar(!estreita.erro && estreita.naoInvadeOMais,
    'e ela não passa por baixo do `⋮`, que é o alvo tocado repetidamente',
    JSON.stringify(estreita));
  checar(!estreita.erro && estreita.menorAlvo >= 34,
    'com todos os quadrados no PISO de toque do app (' + (estreita.menorAlvo || 0)
    + 'px) — encolher para caber é trocar um defeito por outro',
    JSON.stringify(estreita));
} catch (e) {
  checar(false, 'a medição da fileira estreita terminou sem exceção ('
    + (e && e.message) + ')');
  try { await pg.setViewportSize({ width: 430, height: 900 }); } catch (_) {}
}

// ── "ADICIONAR À PLAYLIST" NA GAVETA DO CRONOGRAMA (v5.301) ──────────────
//
// Pedido do operador: *"nas opções dos itens do cronograma, especificamente na
// gaveta de opções, adicione o botão de 'Adicionar a playlist'"*.
//
// Duas metades, e a segunda é a que erra em silêncio: ele ACRESCENTA à fila (o
// toque no corpo da linha SUBSTITUI, e são ações opostas), e a caixa NÃO FECHA
// — a resposta dele é o ✓ de `responder()` no próprio botão, e `pulsar` pinta um
// nó que a caixa fechada (`visibility: hidden`) já tirou da tela.
try {
  const pl = await pg.evaluate(async () => {
    setAppMode('full');
    activeTab = 'imports';
    const a = await AVDB.addMedia(new Blob(['p1'], { type: 'audio/mpeg' }),
      { name: 'Primeiro da fila', type: 'audio/mpeg', kind: 'audio', list: 'playlist' });
    const m = await AVDB.addMedia(new Blob(['p2'], { type: 'audio/mpeg' }),
      { name: 'Louvor do culto', type: 'audio/mpeg', kind: 'audio', list: 'imports' });
    // Uma CENA DE ROTEIRO não recebe o botão: a fila é de reprodução, e o
    // `onTap` já desvia um cue para longe dela (*"um versículo não é uma fila
    // de reprodução"*).
    const cue = await criarCue('message', { msgId: 'zz1', text: 'Aviso' },
      'Aviso do culto', 'imports', null);
    await load();
    const li = document.querySelector('#library .lib-item[data-id="' + m.id + '"]');
    const lic = cue ? document.querySelector('#library .lib-item[data-id="' + cue.id + '"]') : null;
    if (!li) return { erro: 'a linha não foi desenhada' };
    li.querySelector('.row-mais').click();
    await new Promise((f) => setTimeout(f, 240));
    const r = {
      temBotao: !!li.querySelector('.row-acoes .row-playlist'),
      cueSemBotao: lic ? !lic.querySelector('.row-playlist') : null,
      antes: (await AVDB.listIds('playlist')).length,
    };
    li.querySelector('.row-playlist').click();
    await new Promise((f) => setTimeout(f, 400));
    const depois = await AVDB.listIds('playlist');
    r.entrou = depois.includes(m.id);
    // ACRESCENTA: o primeiro da fila continua lá. Um `replacePlaylistWith` aqui
    // apagaria o bloco de louvores que o operador acabou de montar.
    r.naoSubstituiu = depois.includes(a.id) && depois.length === r.antes + 1;
    r.caixaSegueAberta = !!document.querySelector(
      '#library .lib-item[data-id="' + m.id + '"].acoes-abertas');
    // ---- O BOTÃO DIZ O ESTADO, e o segundo toque TIRA (v5.302) ----
    // A parte que erra em silêncio é a última: um alternador que só acende
    // nunca se apaga, e a única forma de desfazer seria abrir a fila e procurar
    // a linha lá dentro.
    const pb = document.querySelector(
      '#library .lib-item[data-id="' + m.id + '"] .row-playlist');
    r.acendeu = !!pb && pb.classList.contains('on');
    r.viroucheck = !!pb && /polyline/.test(pb.innerHTML);
    r.tituloAceso = pb ? pb.title : '';
    // A METADE ACESSÍVEL do "ele diz o estado": cor e símbolo não chegam a quem
    // usa leitor de tela, e `aria-pressed` é o que nomeia um alternador.
    r.pressedAceso = pb ? pb.getAttribute('aria-pressed') : null;
    pb.click();
    await new Promise((f) => setTimeout(f, 400));
    r.saiu = !(await AVDB.listHas('playlist', m.id));
    const pb2 = document.querySelector(
      '#library .lib-item[data-id="' + m.id + '"] .row-playlist');
    r.apagou = !!pb2 && !pb2.classList.contains('on');
    r.voltouAoMais = !!pb2 && !/polyline/.test(pb2.innerHTML);
    r.pressedApagado = pb2 ? pb2.getAttribute('aria-pressed') : null;
    // ---- E O REPINTOR: a fila muda por OUTRA porta e a linha acompanha ----
    // `replacePlaylistWith` é o toque no corpo de uma linha, e ele SUBSTITUI a
    // fila. Sem `marcarNaPlaylist` o botão de toda outra linha ficaria dizendo
    // o que era verdade antes — pior que não dizer nada, porque promete estado.
    await AVDB.listAdd('playlist', m.id);
    plItems = await AVDB.listItems('playlist');
    renderPlaylist();
    await new Promise((f) => setTimeout(f, 120));
    r.repintouPorFora = document.querySelector(
      '#library .lib-item[data-id="' + m.id + '"] .row-playlist').classList.contains('on');
    await replacePlaylistWith({ id: a.id, name: 'Primeiro da fila' });
    await new Promise((f) => setTimeout(f, 120));
    r.substituirApagou = !document.querySelector(
      '#library .lib-item[data-id="' + m.id + '"] .row-playlist').classList.contains('on');
    for (const id of await AVDB.listIds('playlist')) await AVDB.listRemove('playlist', id);
    await AVDB.listRemove('imports', m.id);
    if (cue) await AVDB.listRemove('imports', cue.id);
    plItems = await AVDB.listItems('playlist');
    renderPlaylist();
    await load();
    return r;
  });
  checar(!pl.erro && pl.temBotao && pl.entrou && pl.naoSubstituiu,
    'A GAVETA DO CRONOGRAMA GANHOU "Adicionar à playlist" (v5.301), e ele '
    + 'ACRESCENTA à fila em vez de substituí-la — quem substitui é o toque no '
    + 'corpo da linha', JSON.stringify(pl));
  checar(!pl.erro && pl.cueSemBotao === true,
    'e uma CENA DE ROTEIRO não o recebe: a fila é de reprodução, e o `onTap` já '
    + 'desvia um cue para longe dela', JSON.stringify(pl));
  checar(!pl.erro && pl.caixaSegueAberta === true,
    'a caixa NÃO fecha nele: a resposta é o ✓ no próprio botão, e `pulsar` '
    + 'pintaria um nó que a caixa fechada já tirou da tela', JSON.stringify(pl));
  // O VERBO É "REMOVER" DESDE A v1.8.50, a pedido do operador: *"verifique o
  // nome do botão de confirmar exclusão do item da playlist, pois ele está
  // 'tirar', use 'remover'"*. "Tirar" era a única palavra própria desta fila, e
  // um verbo por lista faz reler o botão antes de tocar num alvo que apaga
  // bytes. A asserção casa o VERBO, e não a frase inteira, porque o que ela
  // guarda é o rótulo NOMEAR a saída — o vestido do botão é do `vestirPlBtn`.
  checar(!pl.erro && pl.acendeu && pl.viroucheck && /Remover/.test(pl.tituloAceso)
      && pl.pressedAceso === 'true' && pl.pressedApagado === 'false',
    'e ELE DIZ O ESTADO (v5.302): aceso, com `+` virando `✓`, o rótulo virando '
    + '"Remover da playlist" e o `aria-pressed` acompanhando — a pergunta de quem '
    + 'monta o culto é "está lá?", não "eu mandei?", e cor e símbolo não chegam '
    + 'a quem usa leitor de tela', JSON.stringify(pl));
  checar(!pl.erro && pl.saiu && pl.apagou && pl.voltouAoMais,
    'e o SEGUNDO toque tira da fila: um alternador que só acende nunca se apaga',
    JSON.stringify(pl));
  checar(!pl.erro && pl.repintouPorFora && pl.substituirApagou,
    'e o estado acompanha a fila mudada por OUTRA porta — inclusive o toque no '
    + 'corpo de uma linha, que a SUBSTITUI (`marcarNaPlaylist`)',
    JSON.stringify(pl));

  // ── A ORDEM DA FILEIRA É A QUE O OPERADOR DITOU (v5.302) ──────────────────
  //
  // *"Excluir, renomear, favoritar, adicionar à playlist, subir e descer."*
  // Ela agrupa por natureza — o que mexe no ITEM, o que mexe em ONDE ele está,
  // o que mexe na POSIÇÃO —, e é a mesma nos Favoritos, sem os que não existem
  // naquela lista. Afirmada como SEQUÊNCIA e não por posições soltas: o defeito
  // aqui é um botão que troca de vizinho, e só a lista inteira o pega.
  const ordem = await pg.evaluate(async () => {
    setAppMode('full');
    activeTab = 'imports';
    const ids = [];
    for (let i = 0; i < 3; i++) {
      const m = await AVDB.addMedia(new Blob([new Uint8Array(8)], { type: 'audio/mpeg' }),
        { name: 'Ordem ' + i, type: 'audio/mpeg', kind: 'audio', list: 'imports' });
      ids.push(m.id);
    }
    await load();
    const li = document.querySelector('#library .lib-item[data-id="' + ids[1] + '"]');
    if (!li) return { erro: 'a linha não foi desenhada' };
    li.querySelector('.row-mais').click();
    await new Promise((f) => setTimeout(f, 240));
    const nomes = (raiz) => [...raiz.querySelectorAll('.row-btn')]
      .map((b) => (b.className.match(/row-(excluir|renomear|playlist|ordem)|fav-btn/) || [''])[0]);
    const r = { cronograma: nomes(li.querySelector('.row-acoes')) };
    for (const id of ids) await AVDB.listRemove('imports', id);
    await load();
    return r;
  });
  checar(!ordem.erro && JSON.stringify(ordem.cronograma)
      === JSON.stringify(['row-excluir', 'row-renomear', 'row-playlist', 'fav-btn']),
    'A ORDEM DA FILEIRA DO CRONOGRAMA agrupa por NATUREZA (v5.302): o que mexe '
    + 'no ITEM (excluir, renomear) e o que mexe em ONDE ele está (playlist, '
    + 'favoritar). O PAR DO MEIO inverteu na v1.8.56, pela ordem canônica dos '
    + 'destinos — aqui o Cronograma não aparece porque o item já está nele. E '
    + 'NÃO HÁ PAR ↑↓: a POSIÇÃO saiu desta fileira na v1.13.52, quando o item '
    + 'passou a se arrastar (é a lista que arrasta, não as outras)', JSON.stringify(ordem.cronograma));
} catch (e) {
  checar(false, 'a medição do "à playlist" terminou sem exceção ('
    + (e && e.message) + ')');
}

  checar(!!geo && geo.thumbInteira,
    'a faixa de ações começa DEPOIS da miniatura — ela não corta a capa',
    JSON.stringify(geo));
  checar(!!geo && geo.temEstrela && geo.fundosApagados.length > 1
    && new Set(geo.fundosApagados).size === 1
    && !geo.fundosDaFaixa.some((c) => /rgba\([^)]*,\s*0\)/.test(c)),
    'e a ESTRELA é um botão preenchido como os vizinhos dela (v5.288) — chapada '
    + 'ela era a única peça da fileira sem caixa. Os APAGADOS vestem TODOS a '
    + 'mesma caixa (v1.4.25): um alternador apagado com tinta própria é o '
    + '"botão ofuscado" voltando por outra porta',
    JSON.stringify(geo && geo.fundosDaFaixa));
  checar(!!geo && !!geo.tracoApagado && geo.tracoApagado === geo.tracoVizinho,
    'e o TRAÇO de um alternador apagado é o dos vizinhos (v1.4.25) — era '
    + '`--line`, que neste app só o ↑↓ INERTE veste, e o operador lia o botão '
    + 'como indisponível',
    JSON.stringify(geo && [geo.tracoApagado, geo.tracoVizinho]));
  checar(!!geo && geo.fundosLigados.length > 0
    && !geo.fundosApagados.includes(geo.fundosLigados[0]),
    'e um alternador LIGADO tem superfície PRÓPRIA — a linguagem de estado de '
    + '`tokens.css` (`--btn-accent` + `--accent`), que é o que substituiu o '
    + 'botão ofuscado', JSON.stringify(geo && [geo.fundosLigados, geo.fundosApagados[0]]));
  checar(!!geo && geo.mesmaCaixa && geo.alvo >= 40,
    'e a miniatura e TODOS os botões da linha medem o mesmo (' + (geo ? geo.alvo : 0)
    + 'px) — o alvo cresceu junto', JSON.stringify(geo));
  checar(!!geo && geo.stopNaThumb && geo.stopCobreACapa && geo.stopVisivel,
    'o "Tirar do ar" mora DENTRO da miniatura e a cobre inteira — o alvo é a capa',
    JSON.stringify(geo));
  checar(!!geo && geo.alfaNoAr === 1,
    'e com a linha NO AR a faixa continua opaca (era o título aparecendo atrás dos botões)',
    JSON.stringify(geo));
} catch (e) {
  checar(false, 'a medição da linha terminou sem exceção (' + (e && e.message) + ')');
}

// ── O TOQUE ENCOLHE O CARTÃO, NÃO O MIOLO DELE (v5.259) ──────────────────
//
// `:active` não se simula por API, então a asserção é sobre a REGRA: o alvo do
// `transform` tem de ser a peça que carrega a BORDA. Enquanto ela era
// transparente os dois davam no mesmo; com ela visível (no ar, atual,
// selecionada) o miolo se afastava de uma moldura parada e abria uma fresta dos
// dois lados — o relato, literal.
try {
  const press = await pg.evaluate(() => {
    const alvos = [];
    for (const folha of [...document.styleSheets]) {
      let regras = [];
      try { regras = [...folha.cssRules]; } catch { continue; }
      for (const re of regras) {
        if (!re.selectorText || !/:active/.test(re.selectorText)) continue;
        if (!/transform/.test(re.style.cssText || '')) continue;
        alvos.push(re.selectorText);
      }
    }
    const txt = alvos.join(' | ');
    return {
      temCartao: /\.lib-item(?![\w-])(?!\s+\.row)/.test(txt),
      temMiolo: /\.lib-item\s+\.row(?![\w-])/.test(txt),
    };
  });
  checar(press.temCartao && !press.temMiolo,
    'o feedback de toque de uma linha encolhe o CARTÃO (com a borda), não o miolo dentro dela',
    JSON.stringify(press));
} catch (e) {
  checar(false, 'a medição do feedback de toque terminou sem exceção (' + (e && e.message) + ')');
}

// ── O SUBTÍTULO DIZ DE ONDE O ITEM VEIO (v5.258) ─────────────────────────
try {
  const sub = await pg.evaluate(() => ({
    audio: subtituloItem({ kind: 'audio', seconds: 225, hymnAlbum: 'Hinário Adventista 2022' }),
    video: subtituloItem({ kind: 'video', height: 1080, hymnAlbum: 'Provai e Vede 2026' }),
    semAlbum: subtituloItem({ kind: 'audio', seconds: 225 }),
  }));
  checar(/Áudio · Hinário Adventista 2022/.test(sub.audio),
    'o subtítulo de uma música traz o ÁLBUM, logo depois do tipo', sub.audio);
  checar(sub.audio.indexOf('Hinário') < sub.audio.indexOf('3:45'),
    'e ANTES da duração: numa linha que corta, o que sobrevive tem de identificar');
  checar(/Provai e Vede/.test(sub.video),
    'vale para vídeo também — um episódio de série vem de uma coleção do mesmo jeito', sub.video);
  checar(sub.semAlbum === 'Áudio · 3:45',
    'e um item sem coleção nenhuma continua exatamente como era', sub.semAlbum);
} catch (e) {
  checar(false, 'a medição do subtítulo terminou sem exceção (' + (e && e.message) + ')');
}

// ── A BIBLIOTECA: sem "baixar tudo", com a busca no TOPO (v5.258 → v5.275) ──
try {
  const bib = await pg.evaluate(() => {
    const sheet = document.querySelector('#hymnSearchPopup .popup-sheet');
    const barra = document.querySelector('.lib-bar');
    const lista = sheet.querySelector('#hymnResults');
    return {
      semTotal: !document.getElementById('hymnSearchTotal'),
      semBotaoNoCabecalho: !sheet.querySelector('.popup-header .coll-group-btn'),
      // A JANELA É UMA COLUNA `[barra][miolo]` (v1.5.1), e nada mais: a barra é
      // a CABEÇA dela — é isso que a faz subir junto e parar no topo. O miolo é UM
      // por vez: a lista, ou o sorteio no lugar dela.
      colunaDeDois: sheet.children.length === 3
        && sheet.firstElementChild === barra && lista.previousElementSibling === barra
        && sheet.lastElementChild.id === 'sorteioPopup'
        && getComputedStyle(sheet.lastElementChild).display === 'none' && getComputedStyle(lista).display !== 'none',
      // UMA barra só no app inteiro: duas seriam duas verdades sobre o mesmo
      // campo, e a de fora sumiria atrás da de dentro no instante em que a
      // Biblioteca abrisse.
      quantasBarras: document.querySelectorAll('.lib-bar, .hymn-search-bar').length,
      campoNaBarra: !!barra && !!barra.querySelector('#hymnSearchInput'),
      alternadorNaBarra: !!barra && !!barra.querySelector('#hymnSearchToggle'),
      sorteioNaBarra: !!barra && !!barra.querySelector('#sorteioBtn'),
      ordem: barra ? [...barra.children].map((e) => e.id || e.className) : [],
      // ELA É UMA FAIXA, NÃO UM CARTÃO (v1.5.1). Pedido do operador: *"deve ser
      // uma barra de lado a lado da tela, sem estar dentro de um card de bordas
      // arredondadas … toda essa faixa azul/cinza deve ser sólida de lado a
      // lado"*. Medido no RENDERIZADO e nas duas metades que fazem um cartão:
      // as bordas encostam nas da tela, e não há raio nenhum.
      faixa: (() => {
        const r = barra.getBoundingClientRect();
        const cs = getComputedStyle(barra);
        const caixa = document.querySelector('.bottombar');
        const rc = caixa.getBoundingClientRect();
        const cc = getComputedStyle(caixa);
        return { esq: Math.round(r.left), dir: Math.round(window.innerWidth - r.right),
          raio: cs.borderTopLeftRadius + ' ' + cs.borderTopRightRadius,
          margem: cs.marginLeft + ' ' + cs.marginRight,
          // O RECUO DO CONTEÚDO bate com o da caixa de controles: ela é um
          // overlay de largura inteira, e o que precisa alinhar com os botões
          // de baixo é o que ela põe DENTRO.
          recuo: cs.paddingLeft, recuoDaCaixa: cc.paddingLeft,
          // O LUGAR: a borda de cima da caixa de controles, que é o que o
          // `padding-top` dela reserva.
          topoDaBarra: Math.round(r.top), topoDaCaixa: Math.round(rc.top),
          reserva: cc.paddingTop, altura: Math.round(r.height) };
      })(),
    };
  });
  checar(bib.semTotal && bib.semBotaoNoCabecalho,
    'o "Baixar toda a biblioteca" e o peso total SAÍRAM do cabeçalho', JSON.stringify(bib));
  checar(bib.colunaDeDois,
    'a janela da Biblioteca é uma coluna `[barra][miolo]` e nada mais (v1.5.1) — '
    + 'a barra é a CABEÇA dela, e é por isso que ela sobe junto');
  checar(bib.quantasBarras === 1 && bib.campoNaBarra
    && bib.alternadorNaBarra && bib.sorteioNaBarra,
    'e ela é UMA só no app inteiro, com as três peças na ordem de sempre — duas '
    + 'barras seriam duas verdades sobre o mesmo campo', JSON.stringify(bib.ordem));
  checar(bib.faixa.esq === 0 && bib.faixa.dir === 0
    && /^0px 0px$/.test(bib.faixa.raio) && /^0px 0px$/.test(bib.faixa.margem),
    'e ela é uma FAIXA de lado a lado, não um cartão: sem raio e sem margem '
    + '(v1.5.1)', JSON.stringify(bib.faixa));
  // ===== E ELA REPOUSA NO TOPO DA CAIXA DE CONTROLES (v1.5.2) =====
  // Pedido do operador: *"vamos mover essa barra de volta para o topo da seção
  // de controles, onde estava, acima do nome da mídia em exibição"*.
  //
  // DUAS metades, e a segunda é a queixa das margens: *"tome cuidado com os
  // espaçamentos de margens verticais dessa barra, estavam errados nesse último
  // update"*. A barra é um OVERLAY (ela vive na janela, para subir com ela), e
  // o lugar dela na caixa é um `padding-top` — dois números que precisam
  // concordar, e que não concordam sozinhos: reservar de menos deixa a barra por
  // cima da primeira linha de controles, reservar de mais abre uma faixa de
  // caixa vazia por baixo dela.
  checar(bib.faixa.topoDaBarra === bib.faixa.topoDaCaixa,
    'e ela REPOUSA no topo da caixa de controles, acima do nome da mídia em '
    + 'exibição (v1.5.2)',
    bib.faixa.topoDaBarra + ' contra ' + bib.faixa.topoDaCaixa);
  checar(parseFloat(bib.faixa.reserva) >= bib.faixa.altura
    && parseFloat(bib.faixa.reserva) <= bib.faixa.altura + 8,
    'e a caixa RESERVA exatamente a altura dela, com o respiro até a primeira '
    + 'linha de controles e nada mais',
    'reserva ' + bib.faixa.reserva + ' para uma barra de ' + bib.faixa.altura + 'px');
  checar(bib.faixa.recuo === bib.faixa.recuoDaCaixa,
    'e o conteúdo dela alinha com o da caixa: o mesmo recuo lateral dos botões '
    + 'que ficam embaixo', bib.faixa.recuo + ' contra ' + bib.faixa.recuoDaCaixa);
  // ===== E ELA SEGUE A CAIXA QUANDO A CAIXA MUDA DE ALTURA (v1.5.2) =====
  // O lugar da barra é o TOPO da caixa de controles, e a barra é um OVERLAY: as
  // duas coisas só continuam juntas porque alguém remede. A caixa muda de altura
  // por caminhos que não passam pela medida — a proporção da preview, o nome da
  // mídia em duas linhas, a seleção múltipla, o modo do app —, e enumerá-los
  // seria uma lista para envelhecer; quem responde é um `ResizeObserver`.
  //
  // O MODO DE FALHAR É MUDO: a barra fica flutuando fora do lugar, com uma faixa
  // de caixa aparecendo por baixo dela ou por cima da primeira linha de
  // controles, sem erro em lugar nenhum. Aqui a caixa é empurrada pela PREVIEW,
  // que é o caminho real (`applyPreviewAspect`).
  try {
    const seguiu = await pg.evaluate(async () => {
      const bar = () => document.querySelector('.lib-bar').getBoundingClientRect().top;
      const caixa = () => document.querySelector('.bottombar');
      const deck = document.querySelector('.deck') || caixa().firstElementChild;
      const antes = { barra: Math.round(bar()), caixa: Math.round(caixa().getBoundingClientRect().top) };
      const aspecto = deck.style.aspectRatio;
      // ESPERA PELO FATO, nunca por um prazo: o que se afirma é que a barra
      // ACOMPANHA a caixa, e um `setTimeout` aqui mediria o agendador do runner.
      // O laço desiste depois de 60 quadros e devolve o que viu — a asserção
      // reprova com os números à vista, em vez de falar do desenho quando o que
      // estourou foi o relógio.
      const assentar = async (alvo) => {
        for (let i = 0; i < 60; i++) {
          if (Math.round(caixa().getBoundingClientRect().top) !== alvo
            && Math.round(bar()) === Math.round(caixa().getBoundingClientRect().top)) break;
          await new Promise((r) => requestAnimationFrame(r));
        }
      };
      deck.style.aspectRatio = '1 / 1';
      await assentar(antes.caixa);
      const depois = { barra: Math.round(bar()), caixa: Math.round(caixa().getBoundingClientRect().top) };
      deck.style.aspectRatio = aspecto;
      await assentar(depois.caixa);
      return { antes, depois };
    });
    checar(seguiu.depois.caixa !== seguiu.antes.caixa
      && seguiu.depois.barra === seguiu.depois.caixa,
      'e ela SEGUE a caixa quando a caixa muda de altura — a barra é um overlay, '
      + 'e sem o `ResizeObserver` ela ficaria flutuando fora do lugar sem erro '
      + 'em lugar nenhum (v1.5.2)', JSON.stringify(seguiu));
  } catch (e) {
    checar(false, 'a medição do lugar da barra terminou sem exceção ('
      + (e && e.message) + ')');
  }
} catch (e) {
  checar(false, 'a medição da Biblioteca terminou sem exceção (' + (e && e.message) + ')');
}

// ---------- A BIBLIOTECA SOBE DA BASE, LEVANTANDO A BARRA (v1.5.1) ---------
//
// **Isto REVOGA a v5.263** (*"faça apenas um fade in e out … e faça dela uma
// tela inteira e não um tipo de pop up"*) e AJUSTA a v1.5.0, que a fez subir até
// uma folga do topo com a barra parada na caixa de controles.
//
// *"ela é um popup de tela inteira, ela surge da base da tela e vai levantando a
// barra de buscas, de modo que a barra de buscas acabe no topo da biblioteca.
// (isso resolve o problema que temos atualmente da caixa de texto ficar
// escondida pelo teclado)"*
//
// QUATRO metades, e a última é a razão de ser do desenho:
//
//  1. FECHADA, só a barra aparece — no LUGAR dela, o topo da caixa de controles
//     (v1.5.2; era a base da tela na v1.5.1). E nada da janela existe abaixo
//     disso: quem apaga é o recorte da camada.
//  2. ABERTA, a janela vai do topo à LINHA DA BARRA, e não mais até a base
//     (v1.5.4, pedido do operador: *"ajuste para que ela use a área … até o
//     topo … mantendo sempre os controles visíveis"*). O que ela deixa de fora
//     é a caixa de controles, que continua VISÍVEL e alcançável — pausar o
//     louvor enquanto se procura o próximo deixou de exigir fechar a janela.
//  3. E A BARRA SUBIU COM ELA, parando no TOPO — é o mesmo nó, não uma segunda
//     barra: um transporte entre dois pais no meio de um `transform` é o que
//     este desenho existe para não precisar.
//  4. **O CAMPO FICA ACIMA DA METADE DE CIMA DA TELA.** É a asserção que carrega
//     o pedido: o teclado sobe da base, e quatro lotes da era da barra-na-base
//     (v5.261, v5.264, v5.266, v5.270) tentaram consertar por fora o campo que
//     ele cobria. Medir "está no topo da janela" não bastaria — a janela poderia
//     estar em qualquer lugar; o que importa é onde o campo está NA TELA.
try {
  const tela = await pg.evaluate(async () => {
    const camada = document.getElementById('hymnSearchPopup');
    const folha = camada && camada.querySelector('.popup-sheet');
    const barra = document.querySelector('.lib-bar');
    const campo = document.getElementById('hymnSearchInput');
    if (!folha || !barra) return null;
    const cx = (el) => { const r = el.getBoundingClientRect();
      return { t: Math.round(r.top), b: Math.round(r.bottom) }; };
    // ELE ESPERA A JANELA POUSAR, e espera pelo FATO: a translação leva
    // `--pop-anim` (0,28 s) e medida no meio ela responde o ponto de partida.
    // `getAnimations()` + `finished` é o sinal do navegador — um prazo nosso
    // aqui mediria o agendador do runner, não o desenho.
    const pousar = () => Promise.all(folha.getAnimations().map((a) => a.finished))
      .catch(() => {});
    setAppMode('full');
    closeHymnSearch();
    await pousar();
    const caixa = document.querySelector('.bottombar');
    const fechada = { barra: cx(barra), folha: cx(folha), caixa: cx(caixa),
      // O QUE O DEDO ENCONTRA logo abaixo da barra: tem de ser o app, e não a
      // janela. A folha é de tela cheia e recebe toque também fechada; sem o
      // recorte da camada, o transporte inteiro ficava atrás dela — sem nada na
      // tela dizendo por quê, porque fechada ela também não pinta.
      dedoAbaixo: (() => {
        const e = document.elementFromPoint(window.innerWidth / 2,
          barra.getBoundingClientRect().bottom + 12);
        return e && folha.contains(e) ? 'a janela' : 'o app';
      })() };
    openHymnSearch(false);
    await pousar();
    const aberta = { barra: cx(barra), folha: cx(folha), campo: cx(campo),
      camada: cx(camada),
      // O QUE O DEDO ENCONTRA no meio da caixa de controles, com a janela
      // ABERTA: tem de ser o app. É a metade que prova que a janela não cobre
      // mais os controles — e ela é sobre o TOQUE, não sobre o pixel.
      controles: (() => {
        const r = caixa.getBoundingClientRect();
        const e = document.elementFromPoint(window.innerWidth / 2, r.top + r.height / 2);
        return e && camada.contains(e) ? 'a janela' : 'o app';
      })() };
    closeHymnSearch();
    return { fechada, aberta, altura: Math.round(window.innerHeight) };
  });
  checar(!!tela && tela.fechada.barra.t === tela.fechada.caixa.t,
    'FECHADA, a barra repousa no topo da caixa de controles (v1.5.2)',
    tela ? JSON.stringify(tela.fechada) : 'sem folha');
  checar(!!tela && tela.fechada.dedoAbaixo === 'o app',
    'e nada da janela existe abaixo dela: o recorte da camada apaga o pixel E o '
    + 'toque, senão a folha de tela cheia ficaria por cima do transporte',
    tela ? tela.fechada.dedoAbaixo : '?');
  checar(!!tela && tela.aberta.camada.t <= 1
    && Math.abs(tela.aberta.camada.b - (tela.fechada.barra.b)) <= 2,
    'ABERTA, ela vai do topo até a LINHA DA BARRA — e não mais até a base '
    + '(v1.5.4)', tela ? JSON.stringify(tela.aberta) : '?');
  checar(!!tela && tela.aberta.controles === 'o app',
    'e os CONTROLES continuam visíveis E alcançáveis por baixo dela: fora do '
    + 'recorte não há camada nenhuma — nem pixel, nem scrim, nem toque',
    tela ? tela.aberta.controles : '?');
  checar(!!tela && tela.aberta.barra.t <= 1,
    'e a BARRA subiu com ela, parando no topo — é o mesmo nó, não uma segunda '
    + 'barra', tela ? JSON.stringify([tela.fechada.barra, tela.aberta.barra]) : '?');
  checar(!!tela && tela.aberta.campo.b < tela.altura / 2,
    'com o CAMPO na metade de cima da tela: o teclado sobe da base, e é isso que '
    + 'resolve o que quatro lotes tentaram consertar por fora',
    tela ? tela.aberta.campo.b + 'px de ' + tela.altura : '?');
} catch (e) {
  checar(false, 'a medição da abertura da Biblioteca terminou sem exceção (' + (e && e.message) + ')');
}

// ---- NO MODO FÁCIL SEM TELA A BARRA NÃO FICA À VISTA (v1.5.1, v1.11.11) ----
//
// Aquele modo esconde a caixa de controles inteira (`body.mode-simple
// .bottombar`) porque ele não tem cromo de operação na base. Enquanto a barra
// morava DENTRO da caixa (v1.5.0) ela sumia de carona; com ela dentro da janela,
// sumir virou uma regra que alguém precisa escrever — e a falha é visível mas
// MUDA: uma faixa de busca na base do modo que existe para não ter faixa nenhuma.
//
// SEM TELA é o estado em que este navegador de teste está (não há `Presentation`
// nem janela do Display), e é nele que a Biblioteca fica FECHADA e a barra fora
// da tela. A metade COM tela — a Biblioteca ENCAIXADA como tela principal,
// aberta sem foco e sem seta — é do `modo-simples-corpo.test.mjs` (v1.11.11);
// a "lupa" que a abria saiu junto com o botão "Buscar música".
try {
  const facil = await pg.evaluate(async () => {
    const camada = document.getElementById('hymnSearchPopup');
    const folha = camada.querySelector('.popup-sheet');
    const barra = document.querySelector('.lib-bar');
    const pousar = () => Promise.all(folha.getAnimations().map((a) => a.finished))
      .catch(() => {});
    const modoAntes = appMode;
    closeHymnSearch();
    setAppMode('simple');
    // O GATE BLOQUEADO é o estado que se mede aqui, e desde a v1.11.19 a ida do
    // avançado com mídia no ar (que este arquivo deixa tocando de cenários
    // anteriores) liga o "tocar neste celular" e o destrava. O caminho que
    // devolve o bloqueio é o mesmo que o operador tem: desligar a escolha.
    setTocarNoCelular(false);
    await pousar();
    const fechada = Math.round(barra.getBoundingClientRect().top);
    setAppMode(modoAntes);
    await pousar();
    return { fechada, altura: window.innerHeight };
  });
  checar(facil.fechada >= facil.altura - 1,
    'no MODO FÁCIL SEM TELA a barra de busca sai INTEIRA da tela com a Biblioteca '
    + 'fechada: aquele modo não tem cromo de operação na base',
    facil.fechada + 'px de ' + facil.altura);
} catch (e) {
  checar(false, 'a medição da Biblioteca no Modo Fácil terminou sem exceção ('
    + (e && e.message) + ')');
}

// ---- A JANELA NÃO SE MEXE NA ABERTURA DO APP (v1.5.1) ----
//
// A translação que fecha a Biblioteca TRANSICIONA, e a altura da barra é MEDIDA
// em runtime. Enquanto o que se media era o deslocamento INTEIRO (60px de
// palpite no CSS contra 847px medidos), a primeira escrita do JS disparava essa
// transição: **a Biblioteca varria a tela de cima a baixo na abertura do app**,
// por 0,28 s, com tudo por baixo dela intocável no caminho — ela é de tela cheia
// e recebe toque também fechada, porque a barra é dela.
//
// *Uma medida que anima é uma medida que precisa nascer quase certa.* Escrita
// como `100% - var(--lib-bar-h)`, a porcentagem é da própria caixa e o palpite
// erra por pixels.
//
// ELE MEDE A AUSÊNCIA, e por isso precisa de uma PÁGINA NOVA e de um ouvinte
// instalado ANTES dela: o defeito acontece nos primeiros quadros e não deixa
// rastro nenhum depois — medir o estado final aprova as duas versões. O sinal é
// o `transitionrun` do próprio navegador (ele dispara mesmo com atraso, e mesmo
// que ninguém desenhe quadro), capturado no `document` porque o nó ainda não
// existe quando o ouvinte é posto.
try {
  const pg2 = await ctx.newPage();
  // O modo vale pela SESSÃO (`sessionStorage`, por aba): esta página é uma aba
  // nova e nasceria no Modo Fácil. Este bloco mede a janela do avançado, então
  // DECLARA de que modo parte — antes ele o herdava, calado, do `localStorage`
  // que o `setAppMode` dos blocos anteriores deixava no contexto.
  await comModoAvancado(pg2);
  await pg2.addInitScript(() => {
    window.__libTransicoes = 0;
    document.addEventListener('transitionrun', (e) => {
      if (e.propertyName === 'transform' && e.target instanceof Element
        && e.target.classList.contains('popup-sheet--lib')) window.__libTransicoes++;
    }, true);
  });
  await pg2.goto(base + '/controle/', { waitUntil: 'domcontentloaded' });
  // A CORTINA cobre a tela por 1,8 s (v1.7.2) e ela é o topo da pilha: sem esta
  // espera, todo hit-test e toda captura deste arquivo medem o `#splash`.
  await esperarCortina(pg2);
  // Mesmo sinal do topo do arquivo, e pelo mesmo motivo — ver lá.
  await pg2.waitForFunction(
    () => window.AVDB && typeof window.__avBack === 'function'
      && (!!document.querySelector('#playlist li') || document.getElementById('plBtn').disabled),
    null, { timeout: 30000 },
  );
  const arranque = await pg2.evaluate(() => {
    const barra = document.querySelector('.lib-bar');
    const caixa = document.querySelector('.bottombar');
    return { transicoes: window.__libTransicoes,
      // E ela nasce NO LUGAR: no topo da caixa de controles, sem ter andado até
      // lá. O `--lib-desce` é MEDIDO, e uma medida que chega depois do primeiro
      // layout é uma medida que anima se ninguém a segurar.
      barra: Math.round(barra.getBoundingClientRect().top),
      caixa: Math.round(caixa.getBoundingClientRect().top) };
  });
  await pg2.close();
  checar(arranque.transicoes === 0,
    'a janela da Biblioteca NÃO SE MEXE na abertura do app: a medida da barra '
    + 'entra sem disparar a transição — uma medida que anima precisa nascer '
    + 'quase certa (v1.5.1)', arranque.transicoes + ' transição(ões)');
  checar(arranque.barra === arranque.caixa,
    'e ela nasce NO LUGAR: no primeiro quadro a barra já está no topo da caixa '
    + 'de controles', JSON.stringify(arranque));
} catch (e) {
  checar(false, 'a medição do arranque da Biblioteca terminou sem exceção ('
    + (e && e.message) + ')');
}

// ---------- A TELA VEM NUM TEMPO, O TECLADO NO SEGUINTE (v5.264) ----------
// Pedido do operador: *"coloque um pequeno delay na abertura da biblioteca, em
// um tempo a tela aparece e no segundo tempo o teclado. isso vai fazer a tela
// piscar menos."*
//
// **O que este caso NÃO prova, e é preciso dizer:** que o teclado sobe. Num
// Chromium de mesa não existe teclado virtual, então nenhum teste daqui alcança
// isso — o que se mede é o FOCO, que é o gatilho dele. E a terceira asserção é
// a que mais importa: fechar dentro da janela do adiamento não pode deixar um
// `focus()` órfão, senão o teclado subiria sobre o app com a Biblioteca já fora
// de cena.
try {
  const foco = await pg.evaluate(async () => {
    const campo = document.getElementById('hymnSearchInput');
    setAppMode('full');
    closeHymnSearch();
    await new Promise((r) => setTimeout(r, 60));
    // `blur()` no campo, e não um `focus()` no `<body>`: o body não é focável
    // sem `tabindex`, então aquilo era um no-op e o `activeElement` continuava
    // sendo o campo de um caso anterior — a medição aprovaria os dois desenhos.
    campo.blur();
    openHymnSearch(true);
    // MESMO TURNO: se o `focus()` tivesse ficado síncrono, ele já teria
    // acontecido aqui — é esta leitura que distingue os dois desenhos.
    const naHora = document.activeElement === campo;
    await new Promise((r) => setTimeout(r, 500));
    const depois = document.activeElement === campo;
    closeHymnSearch();
    // E o cancelamento: abrir e fechar dentro da janela não pode focar nada.
    campo.blur();
    openHymnSearch(true);
    closeHymnSearch();
    await new Promise((r) => setTimeout(r, 500));
    const orfao = document.activeElement === campo;
    // ===== A OUTRA PORTA NÃO FOCA (v1.5.0) =====
    // *"no caso de abrir pelo foco, já abre o teclado junto, se abrir pelo botão
    // de abrir, ela abre sem o foco de digitação."* São duas intenções — "procurar
    // o hino 37" e "ver o que eu tenho" —, e a segunda não quer metade da tela
    // ocupada por um teclado que ninguém pediu.
    await new Promise((r) => setTimeout(r, 400));
    campo.blur();
    openHymnSearch(false);
    await new Promise((r) => setTimeout(r, 500));
    const pelaSeta = document.activeElement === campo;
    closeHymnSearch();
    await new Promise((r) => setTimeout(r, 400));
    // E O TOQUE NO CAMPO ABRE, que é a porta do teclado: `focus`, e não `click`
    // — o campo é alcançável por teclado físico e pelo `Tab`, e ali a intenção
    // é a mesma.
    campo.focus();
    await new Promise((r) => setTimeout(r, 100));
    const focoAbre = document.getElementById('hymnSearchPopup').classList.contains('open');
    closeHymnSearch();
    // E FECHAR TIRA O FOCO: sem isto o teclado fica de pé sobre o app com a
    // janela já fora de cena — a mesma classe do foco órfão, pelo outro caminho.
    await new Promise((r) => setTimeout(r, 200));
    const focoDepoisDeFechar = document.activeElement === campo;
    return { naHora, depois, orfao, pelaSeta, focoAbre, focoDepoisDeFechar };
  });
  checar(!foco.naHora,
    'a Biblioteca abre SEM tomar o campo no mesmo tempo — a tela vem primeiro');
  checar(foco.depois,
    'e o campo é tomado no tempo seguinte, que é o que faz o teclado subir depois'
    + ' de a tela estar parada');
  checar(!foco.orfao,
    'fechar dentro da janela CANCELA o foco adiado — senão o teclado subiria '
    + 'sobre o app com a Biblioteca já fora de cena');
  checar(foco.focoAbre,
    'o FOCO no campo ABRE a Biblioteca — é a porta de quem já sabe o que procura');
  checar(!foco.pelaSeta,
    'e a porta da SETA abre SEM foco: são duas intenções diferentes, e a segunda '
    + 'não quer metade da tela ocupada por um teclado que ninguém pediu');
  checar(!foco.focoDepoisDeFechar,
    'e fechar TIRA o foco do campo — senão o teclado fica de pé sobre o app com a '
    + 'janela já fora de cena');
} catch (e) {
  checar(false, 'a medição do foco adiado terminou sem exceção (' + (e && e.message) + ')');
}

// ---------- A LUPA DENTRO DO CAMPO DE BUSCA (v5.264) ----------
// Pedido do operador: *"adicione um ícone de lupa na barra de pesquisa da
// biblioteca, isso vai indicar melhor o objetivo da barra."*
//
// Duas metades: ela está DENTRO do campo (não é mais um item da linha flex
// disputando largura com o ✕), e o toque nela cai no campo — um ícone que
// engole o toque no canto de um campo de texto é um ponto morto onde o dedo
// mira.
try {
  const lupa = await pg.evaluate(async () => {
    setAppMode('full');
    openHymnSearch(false);
    await new Promise((r) => setTimeout(r, 500));
    const campo = document.getElementById('hymnSearchInput');
    const ico = document.querySelector('.lib-bar .lib-search-lupa');
    if (!ico) { closeHymnSearch(); return null; }
    const ri = ico.getBoundingClientRect();
    const rc = campo.getBoundingClientRect();
    const r = {
      // Dentro da caixa do campo, e antes do texto.
      dentro: ri.left >= rc.left - 1 && ri.right <= rc.right + 1
        && ri.top >= rc.top - 1 && ri.bottom <= rc.bottom + 1,
      // O recuo do texto abre lugar para ela: o padding esquerdo passa da
      // borda direita do ícone.
      recuo: parseFloat(getComputedStyle(campo).paddingLeft) >= (ri.right - rc.left) - 1,
      // O TOQUE atravessa: quem responde no centro da lupa é o campo.
      alvo: document.elementFromPoint((ri.left + ri.right) / 2, (ri.top + ri.bottom) / 2) === campo,
      // UM desenho só: ela referencia o mesmo símbolo do botão do YouTube.
      simbolo: (ico.querySelector('use') || {}).getAttribute
        ? ico.querySelector('use').getAttribute('href') : '',
    };
    closeHymnSearch();
    return r;
  });
  checar(!!lupa && lupa.dentro && lupa.recuo,
    'a LUPA fica dentro do campo de busca, com o texto recuado para dar lugar a ela');
  checar(!!lupa && lupa.alvo,
    'e o toque nela cai no CAMPO — decoração não pode virar ponto morto');
  checar(!!lupa && lupa.simbolo === '#icoLupa',
    'ela é o MESMO desenho do botão de pesquisar no YouTube, não uma segunda '
    + 'cópia dele', lupa ? lupa.simbolo : 'sem lupa');
} catch (e) {
  checar(false, 'a medição da lupa terminou sem exceção (' + (e && e.message) + ')');
}

// ---------- A BARRA NÃO PINTA; AS PEÇAS DELA VESTEM O TOM DO CONTROLE (v1.5.2) ----------
// Pedido do operador: *"vamos remover esse zoneamento de tom cinza/azul que tem
// atrás da barra de buscas. vamos usar apenas os botões e a caixa de texto do
// mesmo tom que os botões do controle"*.
//
// **Isto REVOGA a v5.266 e a v5.270**, que pediam o contrário — *"crie um
// contraste melhor entre a barra de buscas e o corpo"* e *"faça com que o fundo
// atrás da caixa de texto fique mais escuro no tema claro"*. As duas valiam
// enquanto a barra flutuava DENTRO da Biblioteca, sobre uma lista que rolava por
// baixo, com um campo BRANCO em cima. Na caixa de controles ela é uma linha
// entre outras, e o campo deixou de ser branco: sem branco não há
// branco-sobre-branco a resolver, e o que sobrava da faixa era uma caixa em
// volta de peças que já se separam sozinhas.
//
// A RÉGUA É O `.t-btn`, não um número: o pedido nomeia uma peça do app (*"os
// botões do controle"*), e é a superfície COMPUTADA dela que este caso compara.
// Um literal aqui envelheceria na primeira troca de paleta — e envelheceria
// parecendo certo.
//
// NOS DOIS TEMAS, porque é no claro que o atalho falha: lá `--bar` é branco
// puro, e foi por isso que a faixa existiu.
for (const tema of ['escuro', 'claro']) {
  try {
    const c = await pg.evaluate(async (tema) => {
      document.documentElement.setAttribute('data-tema', tema);
      setAppMode('full');
      closeHymnSearch();
      await new Promise((r) => setTimeout(r, 400));
      const cs = (s2) => getComputedStyle(document.querySelector(s2));
      const campo = document.getElementById('hymnSearchInput');
      return {
        // FECHADA, que é o estado em que ela vive na caixa de controles — o
        // estado do relato. (Aberta ela é a cabeça da janela e o fundo é o
        // `--bg` da folha, que outro caso mede.)
        barra: cs('.lib-bar').backgroundColor,
        sombraBarra: cs('.lib-bar').boxShadow,
        folha: cs('.popup-sheet--lib').backgroundColor,
        caixa: cs('.bottombar').backgroundColor,
        // A RÉGUA: o botão de transporte, a peça que o pedido nomeia.
        transporte: cs('.t-btn').backgroundColor,
        campo: getComputedStyle(campo).backgroundColor,
        sombraCampo: getComputedStyle(campo).boxShadow,
        sorteio: cs('#sorteioBtn').backgroundColor,
        texto: getComputedStyle(campo).color,
        ph: getComputedStyle(campo, '::placeholder').color,
        lupa: cs('.lib-bar .lib-search-lupa').color,
        hCampo: campo.getBoundingClientRect().height,
        hBtn: document.getElementById('hymnSearchToggle').getBoundingClientRect().height,
        glifo: cs('#hymnSearchToggle').color,
        fundoAlternador: cs('#hymnSearchToggle').backgroundColor,
        // O TRAÇO dos três, que é a metade do relato que o fundo não cobre.
        corTransporte: cs('.t-btn').color,
        corSorteio: cs('#sorteioBtn').color,
        // A BORDA do campo — a exceção pedida, medida onde ela é a única
        // separação que existe (o tema claro).
        borda: getComputedStyle(campo).borderTopColor,
        clipe: getComputedStyle(campo).backgroundClip,
        bordaLargura: getComputedStyle(campo).borderTopWidth,
        bordaEstilo: getComputedStyle(campo).borderTopStyle,
      };
    }, tema);
    // Aceita string do `getComputedStyle` OU uma cor já composta (as
    // composições encadeiam: um glifo sobre um botão sobre a caixa).
    const rgb = (v) => (Array.isArray(v) ? v : (v.match(/[\d.]+/g) || []).map(Number));
    const sobre = (frente, base) => {
      const f = rgb(frente); const b = rgb(base);
      const a = f.length > 3 ? f[3] : 1;
      return [0, 1, 2].map((i) => f[i] * a + b[i] * (1 - a));
    };
    const lum = (v) => {
      const l = v.map((x) => { const y = x / 255; return y <= 0.04045 ? y / 12.92 : ((y + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
    };
    const razao = (a, b) => {
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
      return (x + 0.05) / (y + 0.05);
    };
    const transparente = (v) => /rgba\(0, 0, 0, 0\)/.test(v) || v === 'transparent';
    // ── 1 · A BARRA NÃO PINTA, E A FOLHA TAMBÉM NÃO ──────────────────────
    // As duas metades, porque o "zoneamento" volta por qualquer uma delas: um
    // fundo na barra é a faixa de novo, e um fundo na FOLHA é o mesmo retângulo
    // por trás dela — a folha é de tela cheia e o recorte deixa à vista
    // exatamente a faixa da barra.
    checar(transparente(c.barra) && transparente(c.folha),
      '[' + tema + '] FECHADA, a barra não pinta NADA — nem ela, nem a folha '
      + 'atrás dela: o "zoneamento" de tom saiu (v1.5.2)',
      'barra ' + c.barra + ' · folha ' + c.folha);
    checar(!c.sombraBarra || c.sombraBarra === 'none',
      '[' + tema + '] e sem sombra: ela dizia de que lado o conteúdo passava, e '
      + 'não passa nada atrás dela', c.sombraBarra);
    // ── 2 · OS DOIS QUADRADOS SÃO BOTÕES DO CONTROLE (v1.5.5) ────────────
    // Relato do operador: *"o botão de playlist automática está com botão cinza
    // e ícone azulado, mas os botões dessa seção de controles são cinzas com
    // preto … o mesmo para o botão de abrir biblioteca, que está um botão
    // azul"*. A régua é o `.t-btn` COMPUTADO, e são as DUAS metades — fundo e
    // GLIFO —, porque o relato nomeia as duas e um acerto só some calado: o
    // fundo certo com o traço azul é exatamente o estado de que ele reclamou.
    checar(c.sorteio === c.transporte && c.fundoAlternador === c.transporte,
      '[' + tema + '] os dois quadrados vestem o MESMO fundo dos botões do '
      + 'transporte — a régua é o `.t-btn` computado, não um número escrito aqui',
      'dado ' + c.sorteio + ' · alternador ' + c.fundoAlternador
      + ' · t-btn ' + c.transporte);
    checar(c.corSorteio === c.corTransporte && c.glifo === c.corTransporte,
      '[' + tema + '] e o MESMO traço: nenhum dos dois fica azul numa fileira em '
      + 'que aceso quer dizer LIGADO',
      'dado ' + c.corSorteio + ' · alternador ' + c.glifo
      + ' · t-btn ' + c.corTransporte);
    // ── 3 · O CAMPO É BRANCO, E QUEM O SEPARA É A BORDA (v1.5.5) ─────────
    // Pedido do operador: *"a caixa de texto da busca … branca com a borda em
    // cinza"*. **A borda não é enfeite, é a única coisa que separa a caixa de
    // texto da barra no tema CLARO** — lá `--bar` é branco puro e o campo é
    // branco, isto é 1,00:1. Daí a asserção ser a razão da BORDA contra as duas
    // superfícies que ela divide, nos dois temas, e com o piso de 3:1 de
    // componente: é ele que o `--line` cru não passa (2,51:1 sobre branco), e é
    // por isso que a exceção tem token próprio em vez de citar a cor de linha.
    const campo = sobre(c.campo, c.caixa);
    checar(razao(rgb(c.campo), [255, 255, 255]) < 1.05,
      '[' + tema + '] o campo é BRANCO nos dois temas — superfície SEM tema, '
      + 'como o palco', c.campo);
    // ===== E A BORDA É O CINZA DOS BOTÕES, MEDIDO COMPOSTO (v1.5.8) =====
    //
    // **Isto REVOGA o piso de 3:1 da v1.5.5**, e a revogação é do operador:
    // *"ajuste a cor da borda da caixa de texto de buscas, ele deve ser o mesmo
    // cinza dos botões a sua volta"*. Aquele piso vinha de um valor CALCULADO
    // (`--field-borda`, o `--line` do tema claro escurecido até passar 3:1), que
    // existia porque a borda não tinha como ler o tom dos botões. Hoje ela lê:
    // `var(--surface)`, o MESMO token, composto sobre a MESMA base por um
    // `background-clip: padding-box`.
    //
    // **O que se afirma passou a ser uma IGUALDADE, e ela é mais forte que o
    // piso:** um número aqui envelheceria na primeira troca de paleta; a
    // igualdade não tem como envelhecer, porque os dois lados saem do mesmo
    // token resolvido no mesmo lugar. Ela também pega o defeito que este caso
    // existiria para pegar — sem o `padding-box` a borda compõe sobre o BRANCO
    // do campo e, no tema escuro (onde `--surface` é branco a 12%), some.
    //
    // **O PREÇO ESTÁ DITO:** no tema claro esse cinza dá ~1,38:1 contra o campo
    // branco, abaixo dos 3:1 que a v1.5.5 pedia. É o MESMO degrau em que os
    // botões ao lado vivem contra a mesma barra — a borda não ficou menos
    // visível que eles, ficou igual a eles, que é o pedido.
    const bordaComposta = sobre(c.borda, rgb(c.caixa));
    const botaoComposto = sobre(c.fundoAlternador, rgb(c.caixa));
    const igual = (a, b) => a.every((x, i) => Math.abs(x - b[i]) <= 1);
    checar(igual(bordaComposta, botaoComposto),
      '[' + tema + '] a BORDA é o mesmo cinza dos botões ao lado — o mesmo token, '
      + 'composto sobre a mesma base, e não um valor copiado',
      bordaComposta.map(Math.round).join(',') + ' contra '
      + botaoComposto.map(Math.round).join(','));
    // O MECANISMO TEM ASSERÇÃO PRÓPRIA, e ele não é dedutível da igualdade
    // acima: aquela COMPÕE a tinta contra a caixa por conta própria, então ela
    // diz o que a borda DEVERIA ser e continuaria dizendo com o `background-clip`
    // apagado — provado por reversão. Quem decide sobre o que a tinta compõe de
    // verdade é esta linha, e é ela que faz a borda existir no tema escuro.
    checar(c.clipe === 'padding-box',
      '[' + tema + '] e o fundo do campo PARA na borda: é o `padding-box` que faz '
      + 'a tinta compor sobre a barra (como o botão) em vez de sobre o próprio '
      + 'campo branco, onde ela sumiria no tema escuro', c.clipe);
    checar(c.bordaEstilo === 'solid' && parseFloat(c.bordaLargura) > 0,
      '[' + tema + '] e ela é DESENHADA: a exceção pedida é uma borda de verdade, '
      + 'nomeada no `tokens.test.mjs`',
      c.bordaLargura + ' ' + c.bordaEstilo);
    // ── 4 · O QUE MORA DENTRO DO CAMPO CONTINUA LEGÍVEL ──────────────────
    // A metade que reprovaria calada: **uma superfície sem tema arrasta o que
    // vive DENTRO dela**, e o meio-conserto é trocar só o fundo. No escuro
    // `--text` sobre branco dá 1,17:1 e `--muted`, 1,74:1 — o campo ficaria
    // branco e o que se digita, apagado. As três voltam para os `--field-*`
    // junto com o fundo, que é a regra do palco num lugar pequeno.
    for (const [nome, cor] of [['texto', c.texto], ['placeholder', c.ph], ['lupa', c.lupa]]) {
      const r = razao(sobre(cor, campo), campo);
      checar(r >= 4.5,
        '[' + tema + '] e o ' + nome + ' é legível sobre ele (' + r.toFixed(2) + ':1)');
    }
    // ── 5 · E O GLIFO DELES CONTINUA LEGÍVEL ─────────────────────────────
    // A conta que o bloco 2 não faz: ele compara com o `.t-btn` e passaria com
    // os três igualmente ilegíveis. (O alternador foi a AÇÃO da linha da v1.5.2
    // à v1.5.4 — `--btn-accent` sob `--accent`. Saiu a pedido: ele mora colado
    // numa fileira em que aceso quer dizer LIGADO.)
    const alternador = sobre(c.fundoAlternador, c.caixa);
    const rGlifo = razao(sobre(c.glifo, alternador), alternador);
    checar(rGlifo >= 4.5,
      '[' + tema + '] e o glifo do alternador é legível sobre ele ('
      + rGlifo.toFixed(2) + ':1)');
    checar(Math.abs(c.hBtn - c.hCampo) <= 1,
      '[' + tema + '] os quadrados têm a MESMA altura do campo ('
      + Math.round(c.hBtn) + 'px contra ' + Math.round(c.hCampo) + 'px)');
  } catch (e) {
    checar(false, '[' + tema + '] a medição do tom da barra terminou sem exceção ('
      + (e && e.message) + ')');
  }
}
await pg.evaluate(() => document.documentElement.setAttribute('data-tema', 'escuro'));

// ---------- O VERDE SAI DOS INDICADORES (v5.263) ----------
// Pedido do operador: *"remova a cor verde dos indicadores de tamanho das
// coleções e também dos itens sobre a conclusão das atualizações completas."*
//
// Medido por ELEMENTO DE PROVA, e não pelo desenho: os três estados só existem
// com uma coleção inteira no aparelho, e um fixture sem isso devolveria a cor
// herdada do `<body>` nos três — uma desigualdade que passa sem medir nada (a
// lição da v5.208).
try {
  const verde = await pg.evaluate(() => {
    const cor = (cls, estilo) => {
      const e = document.createElement('span');
      if (cls) e.className = cls;
      if (estilo) e.style.color = estilo;
      document.body.appendChild(e);
      const c = getComputedStyle(e).color;
      const p = getComputedStyle(e).fontWeight;
      e.remove();
      return { c, p };
    };
    const ok = cor(null, 'var(--ok)').c;
    return {
      ok,
      secao: cor('coll-bar-sync coll-group-count').c,
      item: cor('item-detalhe-estado done'),
    };
  });
  checar(verde.secao !== verde.ok && verde.item.c !== verde.ok,
    'nenhum indicador de conclusão da Biblioteca é pintado de VERDE — a fração '
    + 'já diz que está completo, e a cor dizia a mesma coisa outra vez');
  checar(verde.item.p === '600',
    'mas a ÊNFASE fica: "Já no aparelho" continua em negrito, que distingue o '
    + 'estado resolvido do neutro sem gastar a cor', verde.item.p);
} catch (e) {
  checar(false, 'a medição do verde terminou sem exceção (' + (e && e.message) + ')');
}

// ---------- A BUSCA DA BIBLIOTECA E O TECLADO (v5.261, refeito na v5.275) ----------
// Relato do operador na v5.261: a barra não fica "flutuante/fixa na base, logo
// acima do teclado", e a listagem é "deslocada erroneamente na abertura do
// teclado", ficando "oculta por sair no topo da tela". A barra voltou ao TOPO
// na v5.275 e a segunda metade do relato é o que continua valendo aqui: a folha
// tem de ser a faixa visível, senão o cabeçalho e a barra saem pelo topo.
//
// Medido antes de mexer, com o teclado de mentira acima: `body` encolhia de 900
// para 520 px (o `--kb` já existia) e a folha da Biblioteca continuava em 900 —
// ela é `position: fixed`, isto é, está FORA do fluxo do body e nunca viu essa
// conta. 380 px de resultados terminavam atrás do teclado.
//
// As três asserções são a regra, nunca o pixel: um número escrito aqui
// reprovaria numa mudança legítima de fonte ou de área segura, e a queixa nunca
// foi sobre um número.
try {
  const geo = await pg.evaluate(async () => {
    const caixa = (s) => { const e = document.querySelector(s); return e ? e.getBoundingClientRect() : null; };
    const ler = () => ({
      folha: caixa('#hymnSearchPopup .popup-sheet'),
      barra: caixa('.lib-bar'),
      lista: caixa('#hymnResults'),
    });
    setAppMode('full');
    openHymnSearch(false);
    await new Promise((r) => setTimeout(r, 600));
    const sem = ler();
    // O teclado do aparelho, com a viewport de layout INALTERADA — e rolada,
    // que é o mecanismo pelo qual o que é fixo sai pelo topo da tela.
    const ALTURA = 380, ROLAGEM = 140;
    window.__teclado(ALTURA, ROLAGEM);
    await new Promise((r) => setTimeout(r, 120));
    const com = ler();
    const visivelTopo = ROLAGEM;
    const visivelBase = window.innerHeight - (ALTURA - ROLAGEM);
    window.__teclado(0);
    await new Promise((r) => setTimeout(r, 60));
    closeHymnSearch();
    return { sem, com, visivelTopo, visivelBase };
  });
  const perto = (a, b) => Math.abs(a - b) <= 1;
  // A BARRA DESCEU PARA A CAIXA DE CONTROLES (v1.5.0), e a ORDEM inverteu: a
  // janela termina onde a barra começa, e é de lá que ela sobe. Sem estas duas,
  // uma barra que voltasse para dentro da folha passaria pelo resto do caso sem
  // reprovar nada.
  checar(!!geo.sem.barra && !!geo.sem.folha && perto(geo.sem.barra.top, geo.sem.folha.top),
    'sem teclado, a BARRA é o topo da janela — ela subiu com ela');
  checar(!!geo.sem.lista && perto(geo.sem.lista.top, geo.sem.barra.bottom)
    && perto(geo.sem.lista.bottom, geo.sem.folha.bottom),
    'e a lista começa onde a barra termina e vai até a base — a rolagem passa por '
    + 'BAIXO dela');
  // O TECLADO SOBREPÕE E A CAMADA NÃO PERSEGUE NADA (v5.280). A v5.278 fazia a
  // folha descer junto com a viewport visual para a barra não sair pelo topo; o
  // operador recusou o mecanismo e nomeou o certo — quem rola é a LISTA, e a
  // barra está fora dela, então não há scroll de tela a compensar. As duas
  // metades: a folha não se mexe e não encolhe.
  checar(!!geo.com.folha && perto(geo.com.folha.top, geo.sem.folha.top),
    'com o teclado aberto a folha NÃO SE MEXE: ele sobrepõe a tela');
  checar(!!geo.com.folha && perto(geo.com.folha.height, geo.sem.folha.height),
    'e ela NÃO ENCOLHE: o teclado não reflui a lista ('
    + Math.round(geo.sem.folha.height) + 'px → ' + Math.round(geo.com.folha.height) + 'px)');
  checar(!!geo.com.barra && !!geo.com.lista
    && perto(geo.com.barra.top, geo.com.folha.top)
    && perto(geo.com.lista.top, geo.com.barra.bottom),
    'e a ordem de cima continua colada: janela → barra → lista');
} catch (e) {
  checar(false, 'a medição da busca com teclado terminou sem exceção (' + (e && e.message) + ')');
}

// ── O TECLADO SOBREPÕE O RENOMEAR DA LINHA, TAMBÉM (v1.4.29) ─────────────
//
// Relato do operador: *"o teclado está arrastando e encolhendo a tela com o
// controle ao invés de sobrepor o controle/tela como já faz na biblioteca"*.
//
// É a mesma régua do bloco acima, e ela já estava escrita no CSS do
// `.popup-backdrop`: *"O TECLADO SOBREPÕE, NÃO DESLOCA… quem rola é a LISTA"*.
// O campo do renomear vive DENTRO da lista, que rola sozinha — e o que o app
// encolhe para revelá-lo é justamente a PREVIEW e o TRANSPORTE, isto é, a
// projeção e os controles do culto.
//
// O MUNDO MEDIDO É O DO APARELHO DO OPERADOR: o hint
// `interactive-widget=resizes-content` IGNORADO, a viewport de layout intacta e
// só a visual encolhendo — que é o que o `__teclado` deste arquivo simula. Onde
// o hint é honrado quem encolhe é o navegador, e não há daqui como impedir.
//
// DUAS METADES, e a segunda é a que impede a correção de virar um defeito
// maior. Desde a v1.13.7 sobrepor é o PADRÃO do app (ver `keyboardShift`): o
// renomear e o `appPrompt` (que DESLOCAVA até ali, e por isso a barra da
// Biblioteca subia ao renomear um cronograma) não encolhem o app — e a EXCEÇÃO
// nomeada, o campo da Biblioteca (`data-teclado="desloca"`), continua
// encolhendo. Sem esta metade, desligar o mecanismo inteiro passaria. O
// percurso de TODO campo do app mora no `teclado-das-folhas.test.mjs`.
try {
  const tec = await pg.evaluate(async () => {
    const alturaDoBody = () => Math.round(document.body.getBoundingClientRect().height);
    const kb = () => getComputedStyle(document.documentElement)
      .getPropertyValue('--kb').trim();
    setAppMode('full');
    activeTab = 'imports';
    const m = await AVDB.addMedia(new Blob([new Uint8Array(8)], { type: 'audio/mpeg' }),
      { name: 'Teclado', type: 'audio/mpeg', kind: 'audio', list: 'imports' });
    await load();
    const li = document.querySelector('#library .lib-item[data-id="' + m.id + '"]');
    if (!li) return { erro: 'a linha não foi desenhada' };
    li.scrollIntoView({ block: 'center' });
    li.querySelector('.row-mais').click();
    await new Promise((f) => setTimeout(f, 320));
    li.querySelector('.row-renomear').click();
    await new Promise((f) => setTimeout(f, 300));
    const r = { semTeclado: alturaDoBody() };
    // O campo do renomear está em foco (`pedirRenomearNaLinha` o foca).
    r.focado = document.activeElement === li.querySelector('.linha-renome-campo');
    window.__teclado(380, 0);
    await new Promise((f) => setTimeout(f, 150));
    r.comTeclado = alturaDoBody();
    r.kbNoRenomear = kb();
    window.__teclado(0);
    fecharConfirmacaoNaLinha();
    fecharAcoesDaLinha();
    await new Promise((f) => setTimeout(f, 200));
    // ---- O `appPrompt` também SOBREPÕE (v1.13.7) ----
    appPrompt({ title: 'Medição', message: 'campo sem marca nenhuma' });
    await new Promise((f) => setTimeout(f, 280));
    document.getElementById('appDialogInput').focus();
    window.__teclado(380, 0);
    await new Promise((f) => setTimeout(f, 150));
    r.comTecladoNoPrompt = alturaDoBody();
    r.kbNoPrompt = kb();
    document.getElementById('appDialogCancel').click();
    window.__teclado(0);
    await new Promise((f) => setTimeout(f, 200));
    // ---- A METADE DE CONTRASTE: a EXCEÇÃO, o campo da Biblioteca, DESLOCA ----
    openHymnSearch(false);
    await new Promise((f) => setTimeout(f, 400));
    hymnSearchInputEl.focus();
    window.__teclado(380, 0);
    await new Promise((f) => setTimeout(f, 150));
    r.comTecladoNaBusca = alturaDoBody();
    r.kbNaBusca = kb();
    hymnSearchInputEl.blur();
    window.__teclado(0);
    closeHymnSearch();
    await new Promise((f) => setTimeout(f, 400));
    await AVDB.listRemove('imports', m.id);
    await load();
    return r;
  });
  checar(!tec.erro && tec.focado === true && tec.comTeclado === tec.semTeclado
    && tec.kbNoRenomear === '0px',
    'O TECLADO SOBREPÕE no renomear da linha (v1.4.29): o app NÃO encolhe ('
    + tec.semTeclado + 'px → ' + tec.comTeclado + 'px) — encolher comprime a '
    + 'preview e o transporte para revelar um campo que já está à vista, dentro '
    + 'de uma lista que rola sozinha', JSON.stringify(tec));
  checar(!tec.erro && tec.comTecladoNoPrompt === tec.semTeclado
    && tec.kbNoPrompt === '0px',
    'e o `appPrompt` SOBREPÕE também (v1.13.7): um campo SEM marca nenhuma não encolhe '
    + 'o app — o cartão centra acima do teclado por `--kb-folha`', JSON.stringify(tec));
  checar(!tec.erro && tec.comTecladoNaBusca < tec.semTeclado
    && tec.kbNaBusca !== '0px',
    'mas a EXCEÇÃO nomeada continua DESLOCANDO — o campo da Biblioteca '
    + '(`data-teclado="desloca"`), cuja lista termina onde o teclado começa ('
    + tec.semTeclado + 'px → ' + tec.comTecladoNaBusca + 'px). Sem esta '
    + 'metade, desligar o mecanismo inteiro passaria', JSON.stringify(tec));
} catch (e) {
  checar(false, 'a medição do teclado no renomear terminou sem exceção ('
    + (e && e.message) + ')');
}

checar(erros.length === 0, 'nenhum erro de console' + (erros.length ? ':\n        ' + erros.join('\n        ') : ''));

await navegador.close();
servidor.close();
console.log(falhas.length ? '\n' + falhas.length + ' FALHA(S)' : '\nTodos passaram.');
process.exit(falhas.length ? 1 : 0);
