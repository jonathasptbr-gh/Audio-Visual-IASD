// A NAVEGAÇÃO DO APP: UMA TELA E DUAS FOLHAS (v1.3.10 → v1.5.0).
//
// Este arquivo nasceu para as FERRAMENTAS virando folha e cresceu no lote em
// que a faixa de abas saiu inteira: o Cronograma é a tela ÚNICA, a Bíblia é a
// folha irmã desta, e a porta da Biblioteca é a barra que ocupa o lugar da
// faixa. As três coisas se medem juntas porque elas são UMA decisão — quem
// mexer numa mexe no que sobrou das outras.
//
// Mensagens, Tempo e Sorteio eram uma ABA, ao lado do Cronograma e da Bíblia.
// (O microfone ao vivo era a quarta peça dela, e saiu na v1.8.89.) A faixa passou a ter só os dois LUGARES do culto — o
// roteiro e a Bíblia — mais a porta da Biblioteca, e as ferramentas viraram uma
// folha que sobe de dentro do Cronograma.
//
// A mudança não é de navegação, é de PARENTESCO: toda ferramenta daqui produz
// uma CENA que entra no roteiro (a mensagem vira cue, o cronômetro e o sorteio
// são projetados no meio da ordem do culto). A aba escondia essa relação atrás
// de um passo lateral.
//
// ## O que falha calado aqui
//
//  - **a folha cobrindo a tela toda.** É o pedido literal ("não na tela toda"),
//    e não é gosto: quem projeta um cronômetro precisa do TRANSPORTE e da
//    PREVIEW na frente enquanto o ajusta. Uma folha de corpo inteiro continua
//    funcionando, continua bonita, e cobra do operador um fechar-e-abrir por
//    ajuste. Por isso a asserção é GEOMÉTRICA: a folha não pode invadir o
//    cabeçalho nem a caixa de controles.
//  - **O operador SAIR do Cronograma.** Se a folha trocasse a tela, o rodapé
//    do Cronograma (onde mora a porta dela) deixaria de ser desenhado, o
//    carrossel perderia o destino e o voltar não teria para onde voltar. Nada
//    disso dá erro: dá uma tela que responde estranho.
//  - **as duas folhas se empilharem.** Elas são as portas do MESMO rodapé, e
//    uma sobre a outra teria dois títulos e dois ✕ na mesma caixa.
//  - **o alternador da Biblioteca mostrar os DOIS desenhos.** Seta quando
//    fechada, ✕ quando aberta — e a folha do documento não atravessa a
//    árvore-sombra de um `<use>`, então um `<symbol>` com os dois dentro
//    desenha os dois, empilhados, para sempre. É a armadilha que o
//    `controles-layout.test.mjs` já pagou uma vez.
//  - **o voltar do Android pulá-la.** Sem o degrau, o gesto que todo mundo usa
//    para "fechar isto" minimiza o app no meio do culto.
//  - **o DESENHO das portas** (v1.5.19, bloco 9; duas desde a v1.13.5). Elas são a navegação
//    inteira do app e vivem sobre a página o culto todo: a faixa voltar a ter um
//    destaque, a discrição virar desaparecimento, e a altura delas deixar de
//    seguir o `--hit-foot` — nada disso dá erro, e o rodapé é a navegação
//    inteira do app.
//
//   node tools/ferramentas-folha.test.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { semRedeExterna } from './sem-rede.mjs';
import { servirEstatico, abrirNavegador, checar, falhas, esperar, porque } from './arnes.mjs';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app', 'src', 'main', 'assets', 'web');
const servidor = servirEstatico(RAIZ);

await new Promise((r) => servidor.listen(0, r));
const navegador = await abrirNavegador();
const ctx = await navegador.newContext({ viewport: { width: 412, height: 892 } });
await semRedeExterna(ctx);
const pg = await ctx.newPage();
const erros = [];
pg.on('pageerror', (e) => erros.push(e.message));

try {
  await pg.goto('http://localhost:' + servidor.address().port + '/controle/', { waitUntil: 'load' });
  await pg.waitForFunction(
    () => window.AVDB && typeof window.__avBack === 'function' && (!!document.querySelector('#playlist li') || document.getElementById('plBtn').disabled),
    null, { timeout: 25000 },
  );
  await pg.evaluate(() => setAppMode('full'));
  await pg.waitForTimeout(200);

  // ── 1. A FAIXA DE ABAS SAIU INTEIRA (v1.5.0) ────────────────────────────
  //
  // Ela teve três formas nesta linha do tempo: quatro abas, depois duas mais a
  // busca (v1.3.10, quando as Ferramentas viraram esta folha) e agora nenhuma —
  // o Cronograma é a tela ÚNICA, a Bíblia virou uma folha irmã desta, e o que
  // ocupa o lugar da faixa é a barra da Biblioteca.
  const faixa = await pg.evaluate(() => ({
    abas: document.querySelectorAll('.tabs .tab, .tab').length,
    faixaAntiga: !!document.querySelector('.tabs'),
    // A máquina inteira foi junto: sem ela, um resto do carrossel roubaria o
    // eixo horizontal da lista sem nada na tela dizendo por quê.
    ordem: typeof TAB_ORDER !== 'undefined',
    deslize: typeof SWIPE_TABS !== 'undefined',
    troca: typeof switchTab !== 'undefined',
    // E o que ocupa o lugar dela.
    barra: !!document.querySelector('.lib-bar'),
    campo: !!document.querySelector('.lib-bar #hymnSearchInput'),
    alternador: !!document.querySelector('.lib-bar #hymnSearchToggle'),
    // As DUAS portas do rodapé (v1.13.5; eram três, com "Importar" no meio).
    portas: [...document.querySelectorAll('.portas-row > *')].map((e) => e.id || e.className),
  }));
  checar(faixa.abas === 0 && !faixa.faixaAntiga,
    'a faixa de abas não existe mais: o app tem UM lugar e duas folhas', faixa);
  checar(!faixa.ordem && !faixa.deslize && !faixa.troca,
    'e a máquina dela foi junto — nem `TAB_ORDER`, nem `SWIPE_TABS`, nem '
    + '`switchTab`', faixa);
  checar(faixa.barra && faixa.campo && faixa.alternador,
    'o que ocupa o lugar dela é a barra da Biblioteca, com o campo e o alternador',
    faixa);
  checar(faixa.portas.length === 2 && faixa.portas[0] === 'bibleBtn'
    && faixa.portas[1] === 'toolsBtn',
    'e o rodapé do Cronograma tem as DUAS portas, na ordem do pedido: Bíblia · '
    + 'Ferramentas (o Importar foi para a barra do topo, v1.13.5)', JSON.stringify(faixa.portas));

  // ── 2. A PORTA É NO CRONOGRAMA, À DIREITA DA BÍBLIA ─────────────────────
  // E O ÍCONE FICA À ESQUERDA DO RÓTULO (v1.13.5), pedido do operador: *"na
  // base, agora dividida apenas entre bíblia e ferramentas, ajuste para que o
  // icone fique a esquerda dos titulos dos dois botões"*. Os dois, como UM grupo
  // centrado na porta — medido por geometria, nunca pelo `flex-direction`.
  const porta = await pg.evaluate(() => {
    const b = document.getElementById('toolsBtn');
    const bib = document.getElementById('bibleBtn');
    if (!b || !bib) return { faltando: !b ? 'toolsBtn' : 'bibleBtn' };
    const rb = b.getBoundingClientRect();
    const ri = bib.getBoundingClientRect();
    const deitado = (el) => {
      const r = el.getBoundingClientRect();
      const i = el.querySelector('svg').getBoundingClientRect();
      const t = el.querySelector('span').getBoundingClientRect();
      return {
        esquerda: i.right <= t.left,
        mesmaLinha: Math.abs((i.top + i.height / 2) - (t.top + t.height / 2)) < 2,
        centrado: Math.abs((i.left - r.left) - (r.right - t.right)) < 2,
        cortado: el.querySelector('span').scrollWidth > el.querySelector('span').clientWidth,
      };
    };
    return {
      naMesmaLinha: b.parentElement === bib.parentElement,
      aDireita: rb.left >= ri.right - 1,
      // A altura é a da LINHA: um botão mais baixo que o irmão lê como um
      // acessório dele, e não como a segunda porta da mesma faixa.
      mesmaAltura: Math.abs(rb.height - ri.height) < 2,
      mesmaLargura: Math.abs(rb.width - ri.width) < 1,
      ferramentas: deitado(b),
      biblia: deitado(bib),
    };
  });
  checar(porta.naMesmaLinha && porta.aDireita,
    'a porta das Ferramentas está NA LINHA da Bíblia, à DIREITA dela', porta);
  checar(porta.mesmaAltura && porta.mesmaLargura, 'e com a mesma caixa da irmã (metade da faixa)', porta);
  checar(['ferramentas', 'biblia'].every((k) => porta[k] && porta[k].esquerda && porta[k].mesmaLinha
    && porta[k].centrado && !porta[k].cortado),
    'e nas duas o ÍCONE fica À ESQUERDA do rótulo, na mesma linha, os dois como UM grupo '
    + 'centrado na porta, sem reticências (v1.13.5)', JSON.stringify(porta));

  // ASSENTAR É `getAnimations()` + `finished`, NUNCA UM PRAZO. As duas folhas
  // entram animadas (`tools-sobe`), e os dois blocos abaixo medem a CAIXA delas:
  // uma leitura no meio do deslize devolve um retângulo que ainda não chegou, e
  // a asserção reprova falando do app. MEDIDO: com o `waitForTimeout(400)` que
  // estava aqui, 1 reprovação em 4 rodadas da suíte em PARALELO — e ZERO em 14
  // execuções isoladas a 4× de carga, porque a janela é a do AGENDADOR e não a
  // da CPU. É a primeira classe da tabela do CLAUDE.md: prazo lido como
  // veredito.
  const assentar = (pg2, sel) => pg2.evaluate(async (s2) => {
    const el = document.querySelector(s2);
    if (!el) return false;
    await Promise.all(el.getAnimations().map((a) => a.finished.catch(() => {})));
    return true;
  }, sel);

  // ── 3. A FOLHA SOBE DENTRO DO CRONOGRAMA, NÃO SOBRE A TELA ──────────────
  // A PREMISSA DA RÉGUA DE CIMA, medida com a folha FECHADA, nos DOIS estados da faixa do Itinerário
  // (`#itinBar`, Pacote 35; NO FLUXO desde a v1.14.55): ela nasce RECOLHIDA — sem retângulo, com o `#library`
  // colado no `.list-header` — e abre pela porta `#itinBarBtn`, `--sp-3` abaixo do cabeçalho, EMPURRANDO o topo do
  // `#library` para a borda de baixo dela. A folha é aberta com a faixa ABERTA: sem isso o `faixaOculta` lá embaixo
  // passaria vácuo.
  const medirFaixa = () => pg.evaluate(() => {
    const b = document.getElementById('itinBar');
    const p = document.getElementById('itinBarBtn');
    if (!b || !p) return { ok: false, erro: 'sem #itinBar ou #itinBarBtn' };
    const rc = document.querySelector('.list-header').getBoundingClientRect();
    const rl = document.getElementById('library').getBoundingClientRect();
    const tem = b.getClientRects().length > 0, rb = b.getBoundingClientRect();
    const raiz = getComputedStyle(document.documentElement);
    const sp3 = parseFloat(raiz.getPropertyValue('--sp-3')) * parseFloat(raiz.fontSize);
    return { tem, porta: p.getClientRects().length > 0, aberta: p.getAttribute('aria-expanded'),
      // RECOLHIDA, o `#library` encosta na barra do topo; ABERTA, ele começa na
      // BORDA DE BAIXO da faixa (v1.14.55: a faixa está no fluxo, ela desloca a
      // lista), e a faixa nasce `--sp-3` abaixo do cabeçalho.
      // (v1.14.81: aberta, entre as duas há a MARGEM DE BAIXO da faixa.)
      colada: tem ? Math.abs(rl.top - (rb.bottom + parseFloat(getComputedStyle(b).marginBottom))) <= 1.5
        && parseFloat(getComputedStyle(b).marginBottom) >= 4 : Math.abs(rl.top - rc.bottom) <= 1.5,
      deslocou: tem ? Math.abs(rb.top - (rc.bottom + sp3)) <= 1.5 && rb.height > 0 : false,
      faixa: tem ? [+rb.top.toFixed(2), +rb.bottom.toFixed(2)] : null,
      cabecalhoBase: +rc.bottom.toFixed(2), listaTopo: +rl.top.toFixed(2) };
  });
  const faixaRec = await medirFaixa();
  checar(faixaRec.porta && faixaRec.aberta === 'false' && !faixaRec.tem && faixaRec.colada,
    'a faixa do Itinerário nasce RECOLHIDA: a porta (`#itinBarBtn`) à vista, a faixa sem retângulo e o `#library` '
    + 'colado no `.list-header` (Pacote 35)', faixaRec);
  await pg.click('#itinBarBtn');
  // A faixa ABRE DESLIZANDO desde o Pacote 37: a altura E a margem de cima animam, e
  // medir a margem de 6..10 px no meio do movimento daria um número que não é o de
  // repouso. O prazo fixo saiu; quem responde é o estado do movimento.
  await esperar(pg, () => !itinFaixaAnimando);
  const faixaIt = await medirFaixa();
  checar(faixaIt.aberta === 'true' && faixaIt.tem && faixaIt.colada && faixaIt.deslocou,
    'aberta pela porta, a faixa do Itinerário (`#itinBar`) fica `--sp-3` abaixo do cabeçalho e DESLOCA a lista: o topo '
    + 'do `#library` passa a ser a borda de baixo dela mais a margem de baixo (v1.14.55; a margem, v1.14.81)', faixaIt);
  await pg.click('#toolsBtn');
  await assentar(pg, '#toolsSheet');
  const dentro = await pg.evaluate(() => {
    const f = document.getElementById('toolsSheet');
    // A BARRA DO TOPO TERMINA NA FAIXA DO ITINERÁRIO (v1.14.32), MAS A FAIXA CEDE A FOLHA (v1.14.34): com a
    // folha aberta o `#itinBar` sai de cena com a porta (`main:has(…) :is(#itinBar, #itinBarBtn)`, no `controle.css`) para não comer a altura
    // das linhas das Ferramentas nem cortar a Bíblia; fechada, ela é a última peça do cabeçalho e é a borda dela
    // que o topo do `#library` herda (a premissa é medida com a folha FECHADA, logo acima). O fallback para o
    // `.list-header` continua sendo o desenho de hoje — e é ele que a régua "não cobre o cabeçalho" mede.
    const faixaEl = document.getElementById('itinBar');
    const cabEl = faixaEl && faixaEl.getBoundingClientRect().height > 0 ? faixaEl : document.querySelector('.list-header');
    const cab = cabEl.getBoundingClientRect();
    const barra = document.querySelector('.bottombar').getBoundingClientRect();
    const r = f.getBoundingClientRect();
    return {
      aberta: !f.hidden,
      // NADA de `elementFromPoint` no cabeçalho: o que se mede é a CAIXA, que
      // é o que o desenho promete.
      invadeCabecalho: r.top < cab.bottom - 1,
      invadeControles: r.bottom > barra.top + 1,
      // E ela ocupa a lista de fato — uma folha de 20px de altura passaria nas
      // duas de cima sem servir para nada.
      // O ALVO É O CONTENT BOX DA LISTA, não a caixa dela (v1.8.61). Desde que o
      // cabeçalho virou barra, o `#library` carrega o vão até ela como
      // `padding-top` PRÓPRIO — 9,6px de recuo por onde a primeira linha desliza
      // e onde não há conteúdo nenhum. A folha continua começando no mesmo pixel
      // absoluto de sempre (53,19) e continua cobrindo TODA linha; o que ela
      // deixou de cobrir foi o recuo, e cobri-lo custaria encostá-la na barra —
      // medido, a fronteira de cima dela cai de 1,410 para 1,192 no escuro.
      cobreALista: (() => {
        const el = document.getElementById('library');
        const l = el.getBoundingClientRect();
        const topo = l.top + parseFloat(getComputedStyle(el).paddingTop);
        // A BASE É A DO `.list-body` (v1.13.5): com a folha ESTREITA a lista
        // continua à vista ao lado dela e mantém a margem que a leva até a
        // barra — a regra que a recolhe é só da folha larga.
        const corpo = el.parentElement.getBoundingClientRect();
        return r.top <= topo + 1 && r.bottom >= corpo.bottom - 1;
      })(),
      // NA LISTA, A LARGURA É A DA PORTA (v1.13.5): as duas bordas da folha são as
      // da porta de Ferramentas, ±1px — pedido do operador: *"a largura da janela
      // de ferramentas durante a listagem, pode ser a mesma largura do botão que
      // abre a janela de ferramentas"*.
      bordas: (() => {
        const p = document.getElementById('toolsBtn').getBoundingClientRect();
        return { esq: +(r.left - p.left).toFixed(2), dir: +(r.right - p.right).toFixed(2) };
      })(),
      biblia: bibliaAberta(),
      // A FAIXA sai de cena com a folha; a PORTA dela NÃO (v1.14.53) — ver o bloco 5-C.
      faixaOculta: !document.getElementById('itinBar').getClientRects().length,
      portaDaFaixa: (() => {
        const p = document.getElementById('itinBarBtn');
        return !!p && p.getClientRects().length > 0 && p.getAttribute('aria-expanded') === 'true';
      })(),
      // A GRADE (v1.13.3): a folha abre nos seis tiles, nunca numa ferramenta.
      ferramentas: document.querySelectorAll('#ferrGrade .ferr-tile').length === 6,
    };
  });
  checar(dentro.aberta && dentro.ferramentas,
    'o toque na porta abre a folha com a GRADE das ferramentas dentro', dentro);
  checar(!dentro.invadeCabecalho && !dentro.invadeControles,
    'ela NÃO cobre a barra do topo (a faixa do Itinerário inclusive) nem a caixa de controles — quem projeta um '
    + 'cronômetro precisa do transporte e da preview na frente', dentro);
  checar(dentro.faixaOculta === true,
    'e a FAIXA do Itinerário (aberta antes) se esconde enquanto a folha está aberta (v1.14.34; Pacote 35): é a '
    + 'altura dela que a lista das Ferramentas e a Bíblia precisam para caber no piso', dentro);
  checar(dentro.portaDaFaixa === true,
    'mas a PORTA dela (`#itinBarBtn`) fica À VISTA com a folha aberta (v1.14.53): é a saída para o Cronograma com as '
    + 'opções abertas — o bloco 5-C prova o toque', dentro);
  checar(dentro.cobreALista, 'e cobre a lista de cima a baixo, que é o território dela', dentro);
  checar(Math.abs(dentro.bordas.esq) <= 1 && Math.abs(dentro.bordas.dir) <= 1,
    'e NA LISTA ela tem a largura da PORTA de Ferramentas: as duas bordas ±1px (v1.13.5)',
    JSON.stringify(dentro.bordas));
  checar(dentro.biblia === false,
    'o operador continua NO CRONOGRAMA: a folha é uma camada dele, não outra tela', dentro);

  // ── 4. O VOLTAR DO ANDROID A FECHA ──────────────────────────────────────
  const voltou = await pg.evaluate(() => {
    const consumiu = window.__avBack();
    // O `.saindo` é o que separa "fechou" de "não fez nada": a folha leva os
    // 220 ms da animação para deixar a árvore, e ler o `hidden` no ato mediria
    // a animação, não o degrau.
    return {
      consumiu,
      saindo: document.getElementById('toolsSheet').classList.contains('saindo'),
      biblia: bibliaAberta(),
    };
  });
  checar(voltou.consumiu === true && voltou.saindo,
    'o voltar do aparelho FECHA a folha e consome o toque — sem o degrau ele '
    + 'minimizaria o app no meio do culto', voltou);
  checar(voltou.biblia === false, 'e deixa o operador onde ele estava', voltou);
  await pg.waitForFunction(
    () => document.getElementById('toolsSheet').hidden, null, { timeout: 4000 },
  ).catch(() => {});

  // ── 5. AS DUAS FOLHAS NÃO SE EMPILHAM (v1.5.0) ──────────────────────────
  // Era "trocar de aba fecha a folha"; com a Bíblia virando folha, a regra é a
  // mesma por outro caminho — elas são as duas portas do MESMO rodapé, e uma
  // sobre a outra teria duas barras de título na mesma caixa e dois ✕ dizendo
  // coisas diferentes.
  await pg.click('#toolsBtn');
  await pg.waitForTimeout(200);
  const trocou = await pg.evaluate(() => {
    abrirBiblia();
    // MEDIDO NO ATO: a folha COMEÇA a sair no mesmo turno. Ela leva os 220 ms da
    // animação para deixar a árvore (ver `msDaToolsAnim`), e afirmar só o fim
    // não separaria "fechou" de "nunca fechou" — os dois acabam iguais depois
    // de um prazo generoso.
    return {
      saindo: document.getElementById('toolsSheet').classList.contains('saindo'),
      biblia: bibliaAberta(),
    };
  });
  checar(trocou.saindo && trocou.biblia,
    'abrir a Bíblia fecha as Ferramentas — as duas são portas do MESMO rodapé, e '
    + 'uma sobre a outra teria dois títulos e dois ✕ na mesma caixa', trocou);

  // E ELA DE FATO SAI DA ÁRVORE. O `hidden` é o estado; a animação é só o
  // caminho até ele. Uma folha "fora" por estar transladada continuaria
  // capturando toque sobre a lista.
  const saiu = await pg.waitForFunction(
    () => document.getElementById('toolsSheet').hidden, null, { timeout: 4000 },
  ).then(() => true).catch(() => false);
  const depoisDeSair = await pg.evaluate(() => ({
    hidden: document.getElementById('toolsSheet').hidden,
    saindo: document.getElementById('toolsSheet').classList.contains('saindo'),
    // O corpo é esvaziado junto: os laços dos painéis (cronômetro, sorteio)
    // morrem com ele, e nós órfãos sendo reescritos a 5 Hz é o vazamento
    // clássico desta família.
    corpoVazio: document.getElementById('toolsBody').children.length === 0,
  }));
  checar(saiu && !depoisDeSair.saindo,
    'e ela sai da árvore no fim da animação, sem deixar a classe da saída para trás',
    depoisDeSair);
  checar(depoisDeSair.corpoVazio,
    'e o corpo dela é esvaziado, para os laços dos painéis não sobrarem', depoisDeSair);

  // ── 5-A. A FOLHA DA BÍBLIA É O MESMO MOLDE (v1.5.0) ─────────────────────
  //
  // (O bloco do FANTASMA do carrossel saiu com o carrossel. O que ele guardava —
  //  que o deslize ficava sobre a LISTA e não sobre o cabeçalho — deixou de ter
  //  sujeito: não há mais deslize entre telas.)
  //
  // Pedido do operador: *"a bíblia vai ser uma janela igual o que é hoje a seção
  // de ferramentas, no mesmo molde"*. "Mesmo molde" é medível: a mesma caixa
  // (não cobre o cabeçalho nem a caixa de controles, e cobre a lista inteira) e
  // a mesma mecânica de saída. O que ela tem A MAIS é o VOLTAR, porque a Bíblia
  // tem navegação dentro dela.
  await pg.waitForFunction(
    () => !!document.querySelector('.bible-grid--books .bible-cell'), null, { timeout: 8000 },
  ).catch(() => {});
  // A grade de livros pode aparecer ANTES de a folha terminar de subir — o
  // conteúdo e a animação são duas coisas —, e o que se mede aqui é a CAIXA.
  await assentar(pg, '#bibleSheet');
  const bib = await pg.evaluate(() => {
    const f = document.getElementById('bibleSheet');
    if (!f || f.hidden) return { erro: 'a folha da Bíblia não abriu' };
    const r = f.getBoundingClientRect();
    // A BARRA DO TOPO TERMINA NA FAIXA DO ITINERÁRIO (v1.14.32): a mesma régua do bloco de Ferramentas acima.
    const faixaEl = document.getElementById('itinBar');
    const cab = (faixaEl && faixaEl.getBoundingClientRect().height > 0 ? faixaEl : document.querySelector('.list-header')).getBoundingClientRect();
    const barra = document.querySelector('.bottombar').getBoundingClientRect();
    const lEl = document.getElementById('library');
    const l = lEl.getBoundingClientRect();
    // O CONTENT BOX, pela mesma razão do bloco de Ferramentas acima (v1.8.61):
    // desde que o cabeçalho virou barra, o `#library` carrega o vão até ela como
    // `padding-top` próprio, e ali não há conteúdo a cobrir.
    const lTopo = l.top + parseFloat(getComputedStyle(lEl).paddingTop);
    return {
      invadeCabecalho: r.top < cab.bottom - 1,
      invadeControles: r.bottom > barra.top + 1,
      cobreALista: r.top <= lTopo + 1 && r.bottom >= l.bottom - 1,
      // O host é PRÓPRIO: a Bíblia desenhava dentro do `#library`, o mesmo
      // `<ul>` do Cronograma, e é por isso que `renderLibrary` tinha um desvio
      // por aba no topo.
      hostProprio: !!document.querySelector('#bibleBody .bible-wrap')
        && !document.querySelector('#library .bible-wrap'),
      // E o Cronograma continua desenhado POR BAIXO: a folha cobre, não
      // substitui.
      cronogramaAtras: document.querySelectorAll('#library li').length > 0
        || !!document.querySelector('#library .empty'),
      voltarNaFolha: !!document.getElementById('bibleBack'),
      voltarDoApp: document.getElementById('backBtn').hidden,
      titulo: (document.getElementById('bibleTitle') || {}).textContent,
      tituloDoApp: document.getElementById('listTitle').textContent,
    };
  });
  checar(!bib.erro && !bib.invadeCabecalho && !bib.invadeControles && bib.cobreALista,
    'a folha da Bíblia é o MESMO molde da de Ferramentas: cobre a lista inteira '
    + 'e nada além dela', bib);
  checar(!bib.erro && bib.hostProprio && bib.cronogramaAtras,
    'e ela tem host PRÓPRIO — a Bíblia deixou de disputar o `<ul>` do Cronograma, '
    + 'que continua desenhado por baixo', bib);
  checar(!bib.erro && bib.voltarNaFolha && bib.voltarDoApp
    && bib.titulo === 'Bíblia' && bib.tituloDoApp === 'Cronograma',
    'o nome e o voltar DELA moram na barra da folha, e o cabeçalho do app '
    + 'continua dizendo "Cronograma"', bib);
  await pg.evaluate(() => fecharBiblia());
  await pg.waitForTimeout(400);

  // ── 5-B. A SAÍDA TEM PAR (v1.3.13) ──────────────────────────────────────
  //
  // Pedido do operador: *"verifique o fechamento da seção de ferramentas, para
  // fechar com animação igual é feito na abertura"*. Ela subia deslizando e
  // sumia no talo — duas coisas diferentes para o olho, e a segunda lendo como
  // um erro justamente porque a primeira já ensinou a esperar o contrário.
  //
  // O que se afirma é o PAR e a MESMA duração, não a curva desenhada: quem
  // desenha é o CSS, e medir pixels de uma animação seria medir o compositor.
  await pg.waitForSelector('#toolsBtn', { timeout: 8000 });
  const par = await pg.evaluate(async () => {
    const f = document.getElementById('toolsSheet');
    document.getElementById('toolsBtn').click();
    const entrando = getComputedStyle(f).animationName;
    const dEntra = getComputedStyle(f).animationDuration;
    fecharFerramentas();
    const saindo = getComputedStyle(f).animationName;
    const dSai = getComputedStyle(f).animationDuration;
    await new Promise((r) => setTimeout(r, 400));
    return { entrando, saindo, dEntra, dSai };
  });
  checar(par.entrando === 'tools-sobe' && par.saindo === 'tools-desce',
    'a folha DESCE por onde subiu — a saída tem par, e não é o mesmo desenho', par);
  checar(par.dEntra === par.dSai,
    'e com a mesma duração: dois tempos divergiriam no primeiro ajuste', par);

  // ── 5-C. A PORTA DO ITINERÁRIO É A SAÍDA DA FOLHA (v1.14.53) ────────────
  //
  // Pedido do operador: *"Quando abre ferramentas, ou a Bíblia, o botão de abrir
  // opções de itinerário desaparece. Pode deixar ele visível, e se tocar nele, ele
  // fecha a ferramenta atual e volta para a tela do cronograma, com as opções do
  // itinerário abertas."*
  //
  // A folha fecha pelo CAMINHO DELA — `fecharFerramentas`/`fecharBiblia`, os mesmos
  // do ✕ —, e o que se mede é o estado final: a folha fora, o Cronograma de fundo e
  // a faixa aberta. O `__avBack` depois do gesto é a metade que impede um degrau
  // fantasma: com a folha já fora, ele não tem o que fechar (devolve `false`, e o
  // toque seguinte minimiza).
  const portaComFolha = await pg.evaluate(async () => {
    const ate = async (cond) => { const fim = Date.now() + 4000; while (Date.now() < fim) { if (cond()) return true; await new Promise((f) => setTimeout(f, 30)); } return false; };
    const foto = () => ({
      folha: ferramentasAbertas(), biblia: bibliaAberta(),
      porta: document.getElementById('itinBarBtn').getClientRects().length > 0,
      faixaNaTela: document.getElementById('itinBar').getClientRects().length > 0,
      faixaAberta: itinFaixaAberta,
      titulo: document.getElementById('listTitle').textContent,
    });
    abrirFerramentas();
    const comGrade = foto();
    document.getElementById('itinBarBtn').click();
    const saiuGrade = await ate(() => !ferramentasAbertas());
    const depoisDaGrade = Object.assign(foto(), { saiuGrade, voltar: window.__avBack() });
    abrirBiblia();
    const comBiblia = foto();
    document.getElementById('itinBarBtn').click();
    const saiuBiblia = await ate(() => !bibliaAberta());
    const depoisDaBiblia = Object.assign(foto(), { saiuBiblia, voltar: window.__avBack() });
    return { comGrade, depoisDaGrade, comBiblia, depoisDaBiblia };
  });
  checar(portaComFolha.comGrade.folha && portaComFolha.comGrade.porta && !portaComFolha.comGrade.faixaNaTela,
    '5-C · com a lista de Ferramentas aberta a PORTA do itinerário continua à vista (a faixa, não) — era ela que sumia',
    JSON.stringify(portaComFolha.comGrade));
  checar(portaComFolha.depoisDaGrade.saiuGrade && !portaComFolha.depoisDaGrade.folha
    && portaComFolha.depoisDaGrade.faixaAberta && portaComFolha.depoisDaGrade.faixaNaTela
    && portaComFolha.depoisDaGrade.titulo === 'Cronograma' && portaComFolha.depoisDaGrade.voltar === false,
    '5-C · tocar a porta com Ferramentas aberta FECHA a ferramenta e devolve o Cronograma com as opções do itinerário '
    + 'abertas — e o voltar do aparelho não fica devendo degrau nenhum', JSON.stringify(portaComFolha.depoisDaGrade));
  checar(portaComFolha.comBiblia.biblia && portaComFolha.comBiblia.porta
    && portaComFolha.depoisDaBiblia.saiuBiblia && !portaComFolha.depoisDaBiblia.biblia
    && portaComFolha.depoisDaBiblia.faixaAberta && portaComFolha.depoisDaBiblia.faixaNaTela
    && portaComFolha.depoisDaBiblia.voltar === false,
    '5-C · e com a BÍBLIA aberta também: ela fecha pelo caminho dela, o Cronograma volta a ser o fundo e a faixa fica '
    + 'aberta', JSON.stringify(portaComFolha.depoisDaBiblia));

  // ── 5-D. O TOQUE FORA FECHA A LISTA — E SÓ A LISTA (v1.14.53) ───────────
  //
  // Pedido do operador: *"Nas ferramentas, se eu estiver vendo a lista delas, mas
  // tocar fora, como no cronograma ou em outro lugar, feche a lista de ferramentas.
  // (Isso não vale para uma ferramenta aberta ou para a Bíblia, apenas para a lista
  // de ferramentas.)"*
  //
  // O TOQUE NÃO VAZA: o toque curto de uma linha do Cronograma PROJETA a mídia, e
  // ele mora no `pointerup` (ver `attachRowGestures`), não no `click` — fechar e
  // deixar passar acenderia a mídia que o operador só queria dispensar. `currentId`
  // é a testemunha: ele muda quando a linha vai ao telão.
  {
    const alvo = await pg.evaluate(async () => {
      const b = new Blob([new Uint8Array(1200)], { type: 'audio/wav' });
      const rec = await AVDB.addMedia(b, { name: 'Toque fora', kind: 'audio', list: 'imports', seconds: 2 });
      await load();
      await new Promise((r) => setTimeout(r, 300));
      const antes = typeof currentId === 'undefined' ? null : currentId;
      abrirFerramentas();
      await new Promise((r) => setTimeout(r, 350));
      const row = document.querySelector('#library li.lib-item .row');
      const r = row.getBoundingClientRect();
      return { id: rec.id, antes, aberta: ferramentasAbertas(), grade: ferrNaGrade, x: r.left + 24, y: r.top + r.height / 2 };
    });
    await pg.mouse.click(alvo.x, alvo.y);
    // A folha leva os `--tools-anim` da descida para deixar a árvore: o que se espera
    // é o FIM do movimento, não um prazo de relógio (o estado `saindo` já prova o ato).
    const saiuFora = await esperar(pg, () => !ferramentasAbertas(), null, 4000);
    const foraGrade = await pg.evaluate(() => ({
      aberta: ferramentasAbertas(), grade: ferrNaGrade,
      noAr: typeof currentId === 'undefined' ? null : currentId,
    }));
    checar(saiuFora === true && alvo.aberta && alvo.grade && !foraGrade.aberta && foraGrade.noAr === alvo.antes,
      '5-D · na LISTA de Ferramentas, o toque FORA a fecha — e o toque que fecha NÃO vaza: a linha do Cronograma '
      + 'por baixo não vai ao telão', JSON.stringify({ alvo, foraGrade }));
    // COM UMA FERRAMENTA ABERTA, o toque fora NÃO fecha: ela é a tela de trabalho.
    await pg.evaluate(() => { abrirFerramentas(); abrirFerramenta('msg'); });
    await pg.waitForTimeout(400);
    await pg.mouse.click(5, 420);
    const foraFerramenta = await pg.evaluate(() => ({ aberta: ferramentasAbertas(), grade: ferrNaGrade }));
    checar(foraFerramenta.aberta && foraFerramenta.grade === false,
      '5-D · com uma FERRAMENTA aberta o toque fora NÃO fecha a folha (a regra é só da lista)', JSON.stringify(foraFerramenta));
    // E A BÍBLIA É OUTRA FOLHA: idem.
    await pg.evaluate(() => abrirBiblia());
    await pg.waitForTimeout(450);
    await pg.mouse.click(5, 420);
    const foraBiblia = await pg.evaluate(() => ({ biblia: bibliaAberta() }));
    checar(foraBiblia.biblia === true,
      '5-D · e com a BÍBLIA aberta o toque fora também NÃO a fecha — a regra nova não alcança a folha dela',
      JSON.stringify(foraBiblia));
    // A MÍDIA DA SONDA SAI: ela não é do app, é desta asserção.
    await pg.evaluate(async (id) => { await AVDB.listRemove('imports', id); await load(); }, alvo.id);
    await pg.evaluate(() => fecharBiblia());
    await pg.waitForTimeout(350);
  }

  // ── 6. A PORTA EXISTE SEMPRE (v1.5.0) ───────────────────────────────────
  //
  // Ela sumia fora do Cronograma, e isso era certo enquanto havia um "fora":
  // ela é o rodapé DELE, não um controle global. Com o Cronograma virando a
  // tela única a regra continua valendo e a consequência inverteu — o rodapé
  // está sempre desenhado, inclusive com uma folha por cima, porque a folha
  // COBRE a lista e não a substitui.
  const sempre = await pg.evaluate(() => {
    abrirBiblia();
    const comFolha = !!document.getElementById('toolsBtn')
      && !!document.getElementById('bibleBtn');
    fecharBiblia();
    return comFolha;
  });
  checar(sempre,
    'e as portas do rodapé continuam desenhadas com uma folha por cima: ela cobre '
    + 'a lista, não a substitui');
  await pg.waitForTimeout(400);

  // ── 7. O ALTERNADOR DA BIBLIOTECA TROCA DE DESENHO (v1.5.0) ─────────────
  //
  // Um botão, dois estados: SETA quando a Biblioteca está fechada (ele abre) e
  // ✕ quando está aberta (ele fecha). Dois botões no mesmo canto, um por estado,
  // seriam duas caixas para uma alternância.
  //
  // A ASSERÇÃO É QUAL DESENHO ESTÁ NO AR, medida no RENDERIZADO — não a
  // contagem de nós, que é a armadilha do `<use>`: a folha do documento não
  // atravessa a árvore-sombra, então um `<symbol>` com os dois desenhos dentro
  // carrega, não erra e desenha OS DOIS, empilhados, para sempre.
  const alternador = await pg.evaluate(async () => {
    const b = document.getElementById('hymnSearchToggle');
    if (!b) return { erro: 'o alternador não existe' };
    const vis = (sel) => {
      const e = b.querySelector(sel);
      return !!e && getComputedStyle(e).display !== 'none';
    };
    const sonda = () => ({ seta: vis('.ico-base'), x: vis('.ico-alt'), titulo: b.title });
    closeHymnSearch();
    await new Promise((r) => setTimeout(r, 500));
    const fechada = sonda();
    b.click();
    await new Promise((r) => setTimeout(r, 600));
    const aberta = sonda();
    const abriu = document.getElementById('hymnSearchPopup').classList.contains('open');
    b.click();
    await new Promise((r) => setTimeout(r, 600));
    const fechou = !document.getElementById('hymnSearchPopup').classList.contains('open');
    return { fechada, aberta, abriu, fechou };
  });
  checar(!alternador.erro && alternador.fechada.seta && !alternador.fechada.x
    && !alternador.aberta.seta && alternador.aberta.x,
    'o botão da Biblioteca troca de DESENHO: seta quando fechada, ✕ quando aberta '
    + '— e um só de cada vez, que é o que a árvore-sombra de um `<use>` não '
    + 'entregaria', JSON.stringify(alternador));
  checar(!alternador.erro && alternador.abriu && alternador.fechou,
    'e o MESMO botão abre e fecha — é um alternador, não dois botões no mesmo canto');
  checar(!alternador.erro && /Abrir/.test(alternador.fechada.titulo)
    && /Fechar/.test(alternador.aberta.titulo),
    'com o `title` dizendo a AÇÃO de cada estado — o desenho mostra o estado, a '
    + 'frase diz o que o toque faz',
    alternador.fechada.titulo + ' / ' + alternador.aberta.titulo);

  // ── 8. O VOLTAR SOBE DENTRO DA BÍBLIA ANTES DE FECHÁ-LA (v1.5.0) ────────
  //
  // Ela tem navegação DENTRO (livros → capítulos → leitura), e o voltar do
  // Android percorre essa hierarquia antes de fechar a folha — era o que o
  // `#backBtn` do cabeçalho carregava enquanto a Bíblia era uma aba. O botão
  // mudou de casa; a regra não. Sem este degrau, um toque no voltar com um
  // capítulo aberto fecharia a Bíblia inteira.
  const subida = await pg.evaluate(async () => {
    abrirBiblia();
    for (let i = 0; i < 60; i++) {
      if (document.querySelector('.bible-grid--books .bible-cell')) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    const cel = document.querySelector('.bible-grid--books .bible-cell');
    if (!cel) return { erro: 'a grade de livros não foi desenhada' };
    const naRaiz = document.getElementById('bibleBack').hidden;
    cel.click();
    await new Promise((r) => setTimeout(r, 300));
    const dentro = {
      voltarAceso: !document.getElementById('bibleBack').hidden,
      tela: bibleScreen,
    };
    const consumiu1 = window.__avBack();
    await new Promise((r) => setTimeout(r, 300));
    const depoisDoVoltar = { tela: bibleScreen, aberta: bibliaAberta() };
    const consumiu2 = window.__avBack();
    await new Promise((r) => setTimeout(r, 400));
    const depoisDoSegundo = bibliaAberta();
    return { naRaiz, dentro, consumiu1, depoisDoVoltar, consumiu2, depoisDoSegundo };
  });
  checar(!subida.erro && subida.naRaiz === true && subida.dentro.voltarAceso === true,
    'o VOLTAR da folha só existe fora da raiz: na tela de livros não há para onde '
    + 'voltar que não seja fechar, e fechar é o ✕ ao lado', JSON.stringify(subida));
  checar(!subida.erro && subida.consumiu1 === true
    && subida.depoisDoVoltar.tela === 'books' && subida.depoisDoVoltar.aberta === true,
    'e o voltar do aparelho SOBE dentro dela primeiro — sem este degrau um toque '
    + 'com um capítulo aberto fecharia a Bíblia inteira', JSON.stringify(subida));
  checar(!subida.erro && subida.consumiu2 === true && subida.depoisDoSegundo === false,
    'na raiz, o toque seguinte FECHA a folha — e continua consumindo o gesto, que '
    + 'é o que impede o app de minimizar no meio do culto', JSON.stringify(subida));

  // ── 9. AS PORTAS DO RODAPÉ SÃO IGUAIS ENTRE SI (v1.5.19) ────────────────
  //
  // ERAM TRÊS ATÉ A v1.13.4 (Bíblia · Importar · Ferramentas); o Importar foi
  // para a barra do topo, e as asserções valem para as DUAS que ficaram.
  //
  // Pedido do operador que criou o bloco: *"padronize os botões de biblia,
  // importar e ferramentas da aba de cronograma, para que tenham uma cor mais
  // proxima a cor de fundo, para que não se destaquem … preciso que sejam
  // opções discretas, mescladas ao fundo."*
  //
  // **A METADE "DISCRETAS" FOI REVOGADA PELO OPERADOR na v1.8.62**, e a nova
  // vale por extenso: *"quero eles em azul, o mesmo azul de ativado dos botões
  // das configurações … mas aqui devem ser sólidos"*. Uma porta em denim cheio é
  // o OPOSTO de mesclada ao fundo, e o bloco 9-B mudou de sinal para dizer isso
  // (ver lá). O que sobrevive intacto é a metade "padronize" — as três pintam a
  // MESMA cor —, que é o 9-A e continua sendo o que morde.
  //
  // Este arquivo é o dono das PORTAS (o bloco 1 trava quantas são e a ordem
  // delas), e é por isso que o desenho delas se mede aqui: uma
  // segunda casa para a mesma faixa divergiria desta no primeiro ajuste.
  //
  // ## O que falha calado aqui, e é tudo
  //
  //  - **a faixa voltar a ter um destaque.** O `--btn-accent` da do meio não
  //    era um resíduo: ele nasceu de um argumento escrito (*"quem ENTRA com
  //    conteúdo é a do meio, e ela é a única ação desta faixa"*) que caiu
  //    sozinho quando as três ganharam rótulo. Um lote futuro que reabra esse
  //    argumento não erra alto — ele devolve UMA cor a UM botão, e a palavra do
  //    pedido ("padronize") morre sem nada na tela dizendo por quê.
  //  - **a altura da faixa deixar de seguir o `--hit-foot`.** MEDIDO antes da
  //    v1.5.19, o termo que mandava era o `padding` e o token ficava INERTE:
  //    varrê-lo de 48 a 36px não movia um pixel. É o I2 que cobra.
  //  - **o ícone das três divergir.** Hoje eles coincidem por ACIDENTE (o
  //    atributo `width="20"` que o `botaoDoRodape` escreve vale exatamente
  //    `--icon-sm`), e a divergência é MUDA duas vezes: a `.portas-row` é
  //    `align-items: stretch`, então a altura nunca denuncia.
  //  - **a fonte das portas**: elas são `<button>`, e a folha do agente de
  //    usuário entrega a família do botão — que o `font-size` sobrescreve e a
  //    `font-family` não.
  //
  // ## As réguas
  //
  // COR é medida por CANVAS e nunca por regex: a superfície nova COMPUTA como
  // `color(srgb 1 1 1 / 0.085098)` (medido), e uma regex de números sobre essa
  // string devolve (1, 1, 1) — o oráculo passaria a medir preto quase puro e
  // reprovaria com um número plausível.
  //
  // E a cor é a COMPOSTA, não a declarada: `--surface` é branco com ALFA, e
  // `backgroundColor` devolve o alfa, não o que se vê.
  const lin = (v) => { const n = v / 255; return n <= 0.04045 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4); };
  const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const razao = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  // ΔE00 (CIEDE2000) — e ele existe porque a LUMINÂNCIA não responde a pergunta
  // deste lote. MEDIDO no tema CLARO, o `--btn-accent` mede 1,07:1 contra o
  // fundo e as laterais mediam 1,20:1: em luminância a do meio já era a mais
  // mesclada das três. O que a fazia saltar era o CROMA, que é o que a paleta
  // assinou em "a superfície de uma ação é opaca" — e é por isso que uma
  // correção só de luminância não resolveria o relato.
  const lab = ([R, G, B]) => {
    const [r, g, b] = [lin(R), lin(G), lin(B)];
    const X = r * 0.4124564 + g * 0.3575761 + b * 0.1804375;
    const Y = r * 0.2126729 + g * 0.7151522 + b * 0.0721750;
    const Z = r * 0.0193339 + g * 0.1191920 + b * 0.9503041;
    const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (841 / 108) * t + 4 / 29);
    const fx = f(X / 0.95047); const fy = f(Y); const fz = f(Z / 1.08883);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  };
  const RAD = Math.PI / 180;
  const dE00 = (c1, c2) => {
    const [L1, a1, b1] = lab(c1); const [L2, a2, b2] = lab(c2);
    const C1 = Math.hypot(a1, b1); const C2 = Math.hypot(a2, b2); const Cb = (C1 + C2) / 2;
    const G = 0.5 * (1 - Math.sqrt(Math.pow(Cb, 7) / (Math.pow(Cb, 7) + Math.pow(25, 7))));
    const A1 = (1 + G) * a1; const A2 = (1 + G) * a2;
    const P1 = Math.hypot(A1, b1); const P2 = Math.hypot(A2, b2);
    const ang = (y, x) => { if (y === 0 && x === 0) return 0; const h = Math.atan2(y, x) / RAD; return h < 0 ? h + 360 : h; };
    const h1 = ang(b1, A1); const h2 = ang(b2, A2);
    const dL = L2 - L1; const dC = P2 - P1;
    let dh = 0;
    if (P1 * P2 !== 0) { dh = h2 - h1; if (dh > 180) dh -= 360; else if (dh < -180) dh += 360; }
    const dH = 2 * Math.sqrt(P1 * P2) * Math.sin((dh * RAD) / 2);
    const Lb = (L1 + L2) / 2; const Cbp = (P1 + P2) / 2;
    let hb;
    if (P1 * P2 === 0) hb = h1 + h2;
    else if (Math.abs(h1 - h2) <= 180) hb = (h1 + h2) / 2;
    else hb = h1 + h2 < 360 ? (h1 + h2 + 360) / 2 : (h1 + h2 - 360) / 2;
    const T = 1 - 0.17 * Math.cos((hb - 30) * RAD) + 0.24 * Math.cos(2 * hb * RAD)
      + 0.32 * Math.cos((3 * hb + 6) * RAD) - 0.20 * Math.cos((4 * hb - 63) * RAD);
    const dTh = 30 * Math.exp(-Math.pow((hb - 275) / 25, 2));
    const RC = 2 * Math.sqrt(Math.pow(Cbp, 7) / (Math.pow(Cbp, 7) + Math.pow(25, 7)));
    const SL = 1 + (0.015 * Math.pow(Lb - 50, 2)) / Math.sqrt(20 + Math.pow(Lb - 50, 2));
    const SC = 1 + 0.045 * Cbp; const SH = 1 + 0.015 * Cbp * T;
    const RT = -Math.sin(2 * dTh * RAD) * RC;
    return Math.sqrt(Math.pow(dL / SL, 2) + Math.pow(dC / SC, 2) + Math.pow(dH / SH, 2)
      + RT * (dC / SC) * (dH / SH));
  };
  const n2 = (x) => Math.round(x * 100) / 100;

  // A SONDA DE COR mora NA PÁGINA e a matemática mora aqui: o que atravessa a
  // ponte é `[r, g, b]` composto, que é o único formato que não depende de qual
  // sintaxe o Chromium escolheu para computar a declaração.
  await pg.evaluate(() => {
    const cv = document.createElement('canvas'); cv.width = 1; cv.height = 1;
    const g = cv.getContext('2d', { willReadFrequently: true });
    const rgba = (c) => {
      g.globalCompositeOperation = 'copy'; g.fillStyle = c; g.fillRect(0, 0, 1, 1);
      const d = g.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], d[3] / 255];
    };
    const pilhar = (el, comVeu) => {
      const p = []; let e = el; let veu = 1;
      while (e) {
        const cs = getComputedStyle(e);
        if (comVeu && e === el) veu = parseFloat(cs.opacity) || 1;
        const v = rgba(cs.backgroundColor);
        if (v[3] > 0) p.push(v);
        if (v[3] === 1) break;
        e = e.parentElement;
      }
      let o = p.pop() || [255, 255, 255, 1];
      while (p.length) {
        const t = p.pop();
        o = [0, 1, 2].map((i) => t[3] * t[i] + (1 - t[3]) * o[i]).concat([1]);
      }
      return [o, veu];
    };
    // O VÉU DO PRÓPRIO ELEMENTO entra na conta: um `:disabled` deste app é
    // `opacity: var(--op-inativo)`, e o que ele PINTA é a superfície dele
    // composta contra o pai. Sem isto o botão apagado do par do E mediria a
    // superfície CHEIA — a cor que ele não tem na tela.
    window.__efetivo = (el) => {
      if (!el) return null;
      const [o, veu] = pilhar(el, true);
      let cor = o;
      if (veu < 1 && el.parentElement) {
        const pai = pilhar(el.parentElement, false)[0];
        cor = [0, 1, 2].map((i) => o[i] * veu + pai[i] * (1 - veu));
      }
      return cor.slice(0, 3);
    };
    // O TRAÇO, pelo mesmo canvas: `color` computado é sempre `rgb()`/`rgba()`,
    // mas parseá-lo por regex é a armadilha que o comentário do `rgba` acima
    // descreve — o motor escolhe a sintaxe, e uma delas não é uma lista de
    // números. Aqui ele passa pelo MESMO decodificador do fundo.
    window.__texto = (el) => (el ? rgba(getComputedStyle(el).color).slice(0, 3) : null);
  });

  // UM ITEM DE VERDADE NO CRONOGRAMA: a faixa do rodapé convive com a lista, e
  // medir o rodapé sobre uma tela vazia não é medir a tela do culto.
  // `fileAdd` + `listAdd` é a MESMA forma que o download de coleção grava —
  // `addMedia` é a porta do IMPORT.
  const itens = await pg.evaluate(new Function(`return (async () => {
    const sr = 8000, n = sr * 5;
    const buf = new ArrayBuffer(44 + n * 2), dv = new DataView(buf);
    const wr = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
    wr(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); wr(8, 'WAVEfmt ');
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, sr, true); dv.setUint32(28, sr * 2, true);
    dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
    wr(36, 'data'); dv.setUint32(40, n * 2, true);
    // DOIS itens: a lista do culto tem mais de um, e é sobre ela que a fatia
    // do rodapé é medida.
    for (const n of [1, 2]) {
      const caminho = 'folders/rodape/porta-' + n + '.wav';
      await AVDB.opfsWriteFile(caminho, new Blob([buf], { type: 'audio/wav' }));
      await AVDB.fileAdd({ id: 'porta-' + n, folder: 'rodape', opfsPath: caminho,
        srcName: 'porta-' + n, name: 'Item ' + n + ' do rodapé', type: 'audio/wav',
        kind: 'audio', size: 1, mtime: Date.now(), thumb: null, lyrics: null,
        blob: null, url: null, addedAt: Date.now() });
      await AVDB.listAdd('imports', 'porta-' + n);
    }
    await load();
    return document.querySelectorAll('#library li').length;
  })()`));
  checar(itens >= 2,
    'ponto de partida: há dois itens no Cronograma — a fatia do rodapé é medida '
    + 'sobre a tela real, com lista', itens);

  const temaOriginal = await pg.evaluate(() => document.documentElement.getAttribute('data-tema'));

  for (const tema of ['escuro', 'claro']) {
    const m = await pg.evaluate(async (t) => {
      const z = (ms) => new Promise((f) => setTimeout(f, ms));
      document.documentElement.setAttribute('data-tema', t);
      // O PAINEL PRECISA ESTAR ABERTO para o tile ser lido RENDERIZADO — com
      // ele fechado a cor computada sai certa sobre nada na tela, e a largura
      // sai ZERO. Aberto e fechado dentro desta mesma passada: o resto do bloco
      // 9 mede a faixa do rodapé, e uma folha aberta por cima mudaria o que ele
      // vê.
      openFadePopup();
      await z(320);
      const bib = document.getElementById('bibleBtn');
      const fer = document.getElementById('toolsBtn');
      const cs = (e) => getComputedStyle(e);
      const tres = [bib, fer];   // as portas da faixa (eram três até a v1.13.4)
      return {
        cores: tres.map((e) => window.__efetivo(e).map((v) => Math.round(v * 100) / 100)),
        // A MESMA COR, SEM ARREDONDAR: `cores` é arredondado para a comparação
        // de igualdade do 9-A (e para caber no log), e a aritmética de ΔE do
        // 9-B não pode usá-lo — um centésimo de diferença entre as duas
        // réguas transformava um EMPATE
        // (que é o que a reversão do 9-B produz) num "passou" por acidente.
        base: window.__efetivo(bib),
        cru: tres.map((e) => cs(e).backgroundColor),
        alturas: tres.map((e) => Math.round(e.getBoundingClientRect().height * 100) / 100),
        raios: tres.map((e) => cs(e).borderRadius),
        fontes: tres.map((e) => cs(e).fontFamily),
        icones: tres.map((e) => cs(e.querySelector('svg')).width),
        hit: parseFloat(cs(document.documentElement).getPropertyValue('--hit')),
        // O TILE ACESO DAS CONFIGURAÇÕES, RENDERIZADO — a régua do 9-B desde a
        // v1.8.63. Ele é lido da PÁGINA e nunca escrito aqui: o operador nomeou
        // *"os cards de tema, rotação, exportar"*, e um hexadecimal digitado
        // seria a cor num segundo lugar. `#temaTile` e não um dos três do
        // pacote — MEDIDO, aqueles saem com largura ZERO no navegador.
        tile: (() => {
          const e = document.getElementById('temaTile');
          if (!e || !e.classList.contains('qs-on')) return null;
          return { bg: window.__efetivo(e), cru: cs(e).backgroundColor,
            traco: window.__texto(e),
            largura: Math.round(e.getBoundingClientRect().width * 100) / 100 };
        })(),
        tracoPorta: window.__texto(bib),
        _fecha: (() => { closeFadePopup(); return 1; })(),
      };
    }, tema);

    // ── 9-A · AS PORTAS SÃO IGUAIS ──────────────────────────────────────
    //
    // É a palavra do pedido ("padronize"), e ela é medível em cinco eixos. Em
    // COR ela é o que morde: as outras quatro já eram verdade antes do lote.
    // REVERSÃO: dar `background: var(--btn-accent)` a uma delas — ela volta a
    // saltar sobre a irmã.
    const iguais = (v) => v.every((x) => JSON.stringify(x) === JSON.stringify(v[0]));
    checar(iguais(m.cores),
      '[' + tema + '] A · as portas pintam a MESMA cor COMPOSTA — a palavra '
      + 'do pedido é "padronize"', m.cores);
    // A altura é quase tautológica (`.portas-row` é `align-items: stretch`, e
    // as duas esticam para a mais alta) e está aqui para o dia em que alguém
    // der `align-self` a uma delas: um botão mais baixo que o irmão lê como
    // acessório dele, não como a outra porta da mesma faixa.
    checar(iguais(m.alturas) && iguais(m.raios) && iguais(m.icones),
      '[' + tema + '] A · e a mesma altura, o mesmo raio e o mesmo ícone',
      JSON.stringify([m.alturas, m.raios, m.icones]));
    // As duas são `<button>`, e a família vem do `font-family: inherit` (ver o 9-I).
    checar(iguais(m.fontes),
      '[' + tema + '] A · e a mesma família de fonte', m.fontes);

    // ── 9-B · ELAS VESTEM O AZUL DE "ATIVADO", LIDO DO TILE (v1.8.63) ───
    //
    // ESTE BLOCO TROCOU DE RÉGUA DUAS VEZES, e a terceira é a que tem DENTE. A
    // v1.5.19 cobrava DISCRIÇÃO; a v1.8.62 inverteu o sinal e cobrou DESTAQUE,
    // em luminância e em ΔE00 contra o `--bg`. As duas primeiras reprovavam o
    // app certo de hoje — e a segunda era pior que isso: MEDIDO, uma régua de
    // ΔE00 contra o fundo passa em SEIS de seis cores, inclusive no denim que o
    // operador ACABOU de recusar, em mostarda, verde e roxo. Ela respondia
    // *"isso está coberto?"* com um sim que não existia.
    //
    // A RÉGUA É A IDENTIDADE, e ela é o pedido escrito como código: *"o mesmo
    // nos cards de tema, rotação, exportar"*. O alvo é lido da PÁGINA — um
    // `#dcebfe` digitado aqui seria a cor num segundo lugar, que é o defeito
    // que o `--surface-porta` existe para não ter.
    //
    // A RÉGUA É UMA PORTA SÓ: o 9-A já provou que as duas pintam igual.
    // REVERSÕES MEDIDAS, uma por metade do lote — e nenhuma reprova tudo, que é
    // o que prova que as asserções não são uma só:
    //   · `--surface-porta: #2f557f` nos dois blocos (o estado da v1.8.62):
    //     reprova a identidade nos DOIS temas.
    //   · trocar SÓ o bloco escuro e deixar o claro em `#2f557f`: o escuro passa
    //     inteiro e só o CLARO reprova — traço e fundo no mesmo denim, 1,00:1.
    //   · `color: var(--on-accent)`: reprova a do traço, com 1,21:1 no claro.
    checar(!!m.tile && m.tile.largura > 0,
      '[' + tema + '] B · ponto de partida: há um `.qs-tile.qs-on` RENDERIZADO '
      + 'no documento — a régua desta asserção é o tile, não o token digitado '
      + 'aqui, e com o painel fechado ele mede largura ZERO',
      JSON.stringify(m.tile));
    checar(!!m.tile && m.cru[0] === m.tile.cru,
      '[' + tema + '] B · a porta veste EXATAMENTE o azul de "ativado" das '
      + 'Configurações — foi o pedido do operador, palavra por palavra',
      m.cru[0] + ' vs ' + (m.tile && m.tile.cru));
    checar(!!m.tile && dE00(m.base, m.tile.bg) < 0.5,
      '[' + tema + '] B · e a mesma cor COMPOSTA, não só a mesma declaração — a '
      + 'porta pousa sobre `--bg` e o tile dentro de uma folha; um alfa que '
      + 'entrasse num dos dois caminhos separaria as duas sem mudar uma linha '
      + 'do valor', 'ΔE00 ' + n2(m.tile ? dE00(m.base, m.tile.bg) : -1));
    checar(!!m.tile && dE00(m.tracoPorta, m.tile.traco) < 0.5
      && razao(m.tracoPorta, m.base) >= 4.5,
      '[' + tema + '] B · e o TRAÇO é o mesmo do tile (`--accent`, o par '
      + 'declarado do `--btn-accent`) — o `--on-accent` que morou aqui é o par '
      + 'do DENIM e mede 1,21:1 sobre o azul claro',
      n2(razao(m.tracoPorta, m.base)) + ':1 · ΔE00 '
        + n2(m.tile ? dE00(m.tracoPorta, m.tile.traco) : -1));

    // ── 9-G · O ALVO NÃO DESCEU DO PISO ─────────────────────────────────
    //
    // Baixar a faixa foi metade do pedido, e o `--hit` é o chão que ela não
    // pode furar. A conta é contra o TOKEN resolvido, nunca contra 34 digitado
    // aqui — um literal envelhece parecendo correto.
    // REVERSÃO: `--hit: 34px` → `44px` em `controle.css` — a porta sobe com o
    // token, e é ele que o G mede.
    checar(Math.min(...m.alturas) >= m.hit,
      '[' + tema + '] G · as portas continuam com pelo menos `--hit` de altura — a '
      + 'faixa ficou mais baixa, não menor que o piso de alvo do app',
      JSON.stringify(m.alturas) + ' vs --hit ' + m.hit);
  }
  await pg.evaluate((t) => {
    if (t === null) document.documentElement.removeAttribute('data-tema');
    else document.documentElement.setAttribute('data-tema', t);
  }, temaOriginal);

  // ── 9-H · NENHUM RÓTULO SAI COM RETICÊNCIAS ────────────────────────────
  //
  // A pergunta é `scrollWidth <= clientWidth` do `<span>`, e NÃO a largura
  // absoluta do texto: quem responde por quantos pixels "Ferramentas" ocupa é a
  // fonte instalada na máquina. O que se afirma é a RELAÇÃO entre duas medidas
  // do mesmo desenho, e é a mesma pergunta que o `text-overflow: ellipsis` faz.
  //
  // DEITADO (v1.13.5), o `<span>` É CLAMPADO: ele divide o eixo principal com o
  // ícone, e é por isso que esta asserção agora tem dente — na pilha de antes
  // (v1.5.0 a v1.13.4) ela era quase tautologia, porque um item de `flex column`
  // centrado nunca é clampado. O que cabe é a METADE da faixa, e MEDIDO ela
  // sobra: a 320px a porta mede 143px para o ícone de 20 e "Ferramentas".
  // REVERSÃO: `gap: var(--sp-4)` → `gap: 5rem` na regra das portas — o rótulo
  // passa a sair com reticências.
  for (const largura of [430, 393, 360, 320]) {
    await pg.setViewportSize({ width: largura, height: 892 });
    const corte = await pg.evaluate(() => {
      const q = (sel) => {
        const e = document.querySelector(sel);
        const sp = e.querySelector('span');
        return { texto: sp.textContent, sobra: Math.round((sp.clientWidth - sp.scrollWidth) * 100) / 100 };
      };
      const row = document.querySelector('.portas-row');
      return { portas: [q('#bibleBtn'), q('#toolsBtn')],
        faixa: { scroll: row.scrollWidth, client: row.clientWidth } };
    });
    checar(corte.portas.every((c) => c.sobra >= 0),
      'H · a ' + largura + 'px nenhum rótulo das portas sai com reticências — elas '
      + 'são piores que a palavra curta, porque não dizem qual palavra foi cortada',
      JSON.stringify(corte.portas));
    checar(corte.faixa.scroll <= corte.faixa.client,
      'H · e a ' + largura + 'px a FAIXA não transborda a caixa dela',
      JSON.stringify(corte.faixa));
  }
  await pg.setViewportSize({ width: 412, height: 892 });

  // ── 9-I · A FONTE DAS PORTAS ───────────────────────────────────────────
  //
  // As duas são `<button>`, e a folha do agente de usuário entrega a família do
  // botão — que o `font-size` sobrescreve e a `font-family` não. MEDIDO: `Arial`
  // contra `system-ui`, 14% de diferença na largura do MESMO rótulo. (Achado na
  // v1.5.19 na porta do Importar, que no navegador era `<label>` e no app
  // `<button>`.)
  // REVERSÃO: tirar `font-family: inherit` da regra `.tools-btn, .lib-foot-btn`
  // — as portas passam a computar a família do agente de usuário.
  const fonte = await pg.evaluate(() => ({
    tags: [...document.querySelectorAll('.portas-row > *')].map((e) => e.tagName),
    portas: [...document.querySelectorAll('.portas-row > *')].map((e) => getComputedStyle(e).fontFamily),
    corpo: getComputedStyle(document.body).fontFamily,
  }));
  checar(fonte.tags.every((t) => t === 'BUTTON') && fonte.portas.every((f) => f === fonte.corpo),
    'I · as portas são `<button>` e herdam a MESMA família do corpo — sem '
    + '`font-family: inherit` a folha do agente de usuário entrega outra, e o '
    + 'MESMO rótulo muda de largura', fonte);

  // ── 9-I2 · A FATIA SEGUE O TOKEN, E ISSO É OUTRA PERGUNTA ──────────────
  //
  // A régua do G diz que a porta cabe no piso; ela não tem TETO, e por isso o
  // bloco inteiro ficava VERDE com a faixa de volta ao tamanho que a v1.5.19
  // existiu para derrubar. O que responde por isso é
  // O que falta é a afirmação sobre o TOKEN, e ela é a razão escrita da
  // correção: *"o recuo VERTICAL saiu porque era ele, e não o `--hit-foot`, o
  // termo que mandava na altura — varrê-lo de 48 a 36px não mudava um pixel"*.
  // A régua é a do 9-J: FORÇAR o token e exigir que as quatro peças o sigam.
  // Os valores da sonda ficam ACIMA do piso de `min-content` (37,39px com o
  // ícone em 20 e o rótulo em `--fs-md`), senão a sonda mede o piso e não o
  // token — que é justamente o que acontecia antes do lote.
  // REVERSÃO: `padding: .45rem .3rem` de volta nas duas regras das portas. Com
  // ela o conteúdo volta a mandar e as portas ficam em 51,77 nas duas sondas,
  // enquanto o token segue sem mandar — que é o defeito, dito por inteiro.
  const fatia = await pg.evaluate(async () => {
    const de = document.documentElement;
    const alturas = () => ['#bibleBtn', '#toolsBtn']
      .map((sel) => Math.round(document.querySelector(sel).getBoundingClientRect().height * 100) / 100);
    const sondar = (v) => {
      de.style.setProperty('--hit-foot', v);
      return { token: v, portas: alturas() };
    };
    const p42 = sondar('42px');
    const p56 = sondar('56px');
    de.style.removeProperty('--hit-foot');
    return { p42, p56, depois: alturas() };
  });
  checar(fatia.p42.portas.every((h) => Math.abs(h - 42) <= 0.5)
    && fatia.p56.portas.every((h) => Math.abs(h - 56) <= 0.5),
    'I2 · as portas SEGUEM o `--hit-foot`: forçado o token, elas o medem — '
    + 'antes deste lote o termo que mandava era o `padding`, e varrer o token de '
    + '48 a 36px não movia um pixel', JSON.stringify(fatia));
  checar(fatia.depois.every((h) => Math.abs(h - 42) <= 0.5),
    'I2 · e a folha volta ao valor dela depois da sonda, para o resto do arquivo '
    + 'não medir uma tela adulterada', JSON.stringify(fatia));

  // ── 9-J · O ÍCONE DAS PORTAS SAI DO MESMO LUGAR ────────────────────────
  //
  // Hoje os dois medem 20px, e até a v1.5.19 isso era ACIDENTE: as portas viviam
  // do atributo `width="20"` que o `botaoDoRodape` escreve — que vale
  // exatamente `--icon-sm`. A divergência é MUDA: nada na tela muda enquanto o
  // token for 20.
  // A régua é FORÇAR o token: é a única pergunta que separa "sai do token" de
  // "coincide com ele".
  // REVERSÃO: tirar `.tools-btn, .lib-foot-btn` da lista `:is()` do `svg` — com
  // `--icon-sm: 26px` as duas ficam em 20.
  const icone = await pg.evaluate(() => {
    const de = document.documentElement;
    const ler = () => ['#bibleBtn', '#toolsBtn']
      .map((s) => getComputedStyle(document.querySelector(s).querySelector('svg')).width);
    const padrao = ler();
    de.style.setProperty('--icon-sm', '26px');
    const forcado = ler();
    de.style.removeProperty('--icon-sm');
    return { padrao, forcado, depois: ler() };
  });
  checar(icone.forcado.every((w) => w === '26px'),
    'J · o ícone das portas sai de `--icon-sm`: forçado o token, os `svg` '
    + 'acompanham — sem a regra eles viveriam do atributo `width="20"` e '
    + 'coincidiriam por acidente', JSON.stringify(icone));
  checar(icone.depois.join() === icone.padrao.join(),
    'J · e o token volta ao valor da folha depois da sonda, para o resto do '
    + 'arquivo não medir uma tela adulterada', JSON.stringify(icone));

  // ── K. AS TRÊS ROLETAS DO TEMPO (v1.8.94) ───────────────────────────────
  //
  // Pedido do operador, nesta rodada: *"ajuste as dimensões do relógio e do
  // cronômetro para o sistema de aproveitamento máximo da janela, e usando o
  // mesmo design compartilhado. Ajuste também o timer para ir de 0 a 59, e
  // voltar para o zero, sendo a roleta infinita. O mesmo para o minuto e
  // adicione a coluna das horas… O ciclo das horas é apenas 24. E aproveite
  // para tirar os botões de iniciar e resetar… para pôr eles à esquerda do
  // botão de projetar no telão. O mesmo vale para os seletores de segundos e
  // 12 h… ache uma abreviação para o termo 'Segundos'."*
  //
  // E na rodada seguinte (v1.8.95): *"mantenha o timer em 000000, como padrão
  // inicial… faça com que os números cresçam para cima, pois atualmente eles
  // crescem para baixo… [a exibição inicial] só apresenta a roleta em uma das
  // direções se iniciada na posição 0… o relógio e o cronômetro não precisam ter
  // a roleta acima e abaixo visíveis, apenas ter a posição da numeração
  // principal, na mesma posição da numeração principal do timer… ajuste os itens
  // opcionais do relógio… para que sejam botões quadrados, padronizados com os
  // botões de play e reset."*
  //
  // Cada metade falha de um jeito próprio, e três delas falham CALADAS: o
  // sentido invertido dá um mostrador que responde certo e desenha ao contrário;
  // a pista aberta no topo esconde metade da lista sem erro nenhum; e a célula
  // que muda de tamanho entre abas move o número que o operador lê de relance.
  {
    const abrir = async (modo, opts) => pg.evaluate(async (a) => {
      document.getElementById('toolsBtn').click();
      await new Promise((f) => setTimeout(f, 250));
      abrirFerramenta(chrono.mode);
      await new Promise((f) => setTimeout(f, 150));
      if (a.o) Object.assign(chrono, a.o);
      abrirFerramenta(a.m);
      if (a.m === 'timer') chronoSetDuration(((1 * 60) + 4) * 60000 + 30000);   // 1:04:30
      renderChronoEControles();
      await new Promise((f) => setTimeout(f, 200));
    }, { m: modo, o: opts });

    const forma = () => pg.evaluate(() => {
      const cx = document.getElementById('chronoRoletas');
      const cols = [...cx.querySelectorAll('.roleta')];
      let precisa = 0;
      for (const f of cx.children) precisa += f.getBoundingClientRect().width;
      const body = document.getElementById('toolsBody');
      const painel = document.querySelector('.misc-panel');
      return {
        campos: cols.map((c) => c.id.replace('roleta_', '')),
        ciclos: cols.map((c) => Number(c.dataset.ciclo)),
        // A PISTA é a base repetida; o VALOR é o resto do ciclo. Confundi-los é
        // o defeito da lista infinita, e a contagem de células o denuncia.
        celulas: cols.map((c) => c.children.length),
        lido: cols.map((c) => roletaValorDe(c)),
        item: Math.round(parseFloat(getComputedStyle(cx).getPropertyValue('--roleta-item'))),
        // CABE DE LADO: a soma dos filhos, e não `scrollWidth` — a linha é
        // centrada, e o excesso sai metade para cada lado.
        cabe: Math.round(precisa) <= Math.round(cx.clientWidth),
        // …e a janela não rola.
        rolaB: body.scrollHeight - body.clientHeight,
        rolaP: painel.scrollHeight - painel.clientHeight,
        editavel: getComputedStyle(cols[0]).overflowY,
        // A PISTA À VISTA, e o CENTRO do número. As duas juntas são o pedido:
        // esconder as vizinhas SEM mover o que se lê.
        vizinha: (() => {
          const v = cols[0].querySelector('.roleta-item:not(.roleta-item--sel)');
          return v ? Number(getComputedStyle(v).opacity) : null;
        })(),
        centro: (() => {
          const a = cols[0].querySelector('.roleta-item--sel');
          if (!a) return null;
          const b = a.getBoundingClientRect();
          return Math.round(b.top + b.height / 2);
        })(),
        // A JANELA continua sendo TRÊS células — é ela, e não o centro, que
        // reprova quem "esconder" as vizinhas encolhendo a caixa: o centro é
        // dado pelo flex e não se move de qualquer jeito (MEDIDO por reversão).
        janela: Math.round(cols[0].getBoundingClientRect().height),
        rodape: [...document.querySelectorAll('#toolsFoot button')]
          .map((b) => b.id || b.textContent.trim()),
        noCorpo: document.querySelectorAll('.misc-panel .chrono-btn, .misc-panel .chrono-opt').length,
      };
    });

    // O PADRÃO É 00:00:00, e ele se lê ANTES do primeiro `chronoSetDuration`
    // deste bloco — depois dele o número é do teste, não do app.
    const padrao = await pg.evaluate(() => {
      document.getElementById('toolsBtn').click();
      return { dur: chrono.durationMs };
    });
    await pg.waitForTimeout(250);
    checar(padrao.dur === 0,
      'K · o Timer NASCE em 00:00:00, a pedido do operador ("por questão de '
      + 'ordem"). Um alvo de cinco minutos que ninguém escolheu é a mesma classe '
      + 'de defeito que um botão aceso sem função: parece decisão de alguém',
      JSON.stringify(padrao));
    const zerado = await pg.evaluate(async () => {
      abrirFerramenta(chrono.mode);
      await new Promise((f) => setTimeout(f, 150));
      abrirFerramenta('timer');
      chrono.durationMs = 0;
      renderChronoEControles();
      await new Promise((f) => setTimeout(f, 200));
      const b = document.getElementById('chronoRun');
      return { off: b.disabled, opac: getComputedStyle(b).opacity, titulo: b.title };
    });
    checar(zerado.off && Number(zerado.opac) < 0.5 && /tempo/i.test(zerado.titulo),
      'K · e em zero o ▶ é APAGADO, não inerte (a regra da v1.8.50): com o padrão '
      + 'em zero este virou o PRIMEIRO estado que o operador vê, e um primário azul '
      + 'que não responde é indistinguível de um quebrado', JSON.stringify(zerado));

    // O 0:00 APAGA TAMBÉM O PROJETAR E OS DOIS DE GUARDAR (v1.14.31, Pacote 30.1),
    // pela mesma régua do ▶ (`chronoSemTempo`). O caso que só esta célula pega é
    // a ROLETA: `chronoSetDuration` chega ao rodapé SEM `renderFoot`, e os três
    // nasceriam certos e ficariam como nasceram. Por isso a duração muda DUAS
    // vezes sobre o rodapé já montado, e os nós são lidos de novo a cada medida.
    const semTempo = await pg.evaluate(async () => {
      const esp = (ms) => new Promise((f) => setTimeout(f, ms));
      const ler = () => {
        const p = document.getElementById('miscProjectBtn');
        const g = [...document.querySelectorAll('#toolsFoot .cue-save-btn')];
        return { proj: p ? p.disabled : 'ausente', projTitulo: p ? p.title : '',
          texto: p ? p.textContent.trim() : '', guardar: g.map((b) => b.disabled),
          titulos: g.map((b) => b.title) };
      };
      const zero = ler();
      chronoSetDuration(60000); await esp(60);
      const escolhido = ler();
      chronoSetDuration(0); await esp(60);
      const zerouDeNovo = ler();
      // NO AR o botão é "Tirar do telão" e fica aceso mesmo em zero: apagá-lo
      // prenderia um cartão zerado na frente da congregação.
      projectChrono(); await esp(150);
      const noAr = ler();
      hideChrono(); clearChronoSession(); await esp(100);
      // O Cronômetro não tem piso: o 0:00 do Timer guardado não o apaga.
      abrirFerramenta('stopwatch'); await esp(150);
      const crono = ler();
      abrirFerramenta('timer'); chrono.durationMs = 0; renderChronoEControles(); await esp(200);
      return { zero, escolhido, zerouDeNovo, noAr, crono };
    });
    const dois = (e) => e.guardar.length === 2;
    checar(dois(semTempo.zero) && semTempo.zero.proj === true && semTempo.zero.guardar.every(Boolean)
      && /tempo/i.test(semTempo.zero.projTitulo) && semTempo.zero.titulos.every((x) => /tempo/i.test(x)),
      'K · com o Timer em 0:00 o "Projetar no telão" e os DOIS de guardar (Cronograma e favoritos) '
      + 'ficam APAGADOS, cada um com o porquê no `title` — dava para projetar um cartão zerado e '
      + 'guardar um "Timer 0 min"', JSON.stringify(semTempo.zero));
    checar(dois(semTempo.escolhido) && semTempo.escolhido.proj === false
      && semTempo.escolhido.guardar.every((d) => d === false) && semTempo.escolhido.projTitulo === ''
      && semTempo.escolhido.titulos.join() === 'Adicionar ao Cronograma,Favoritar',
      'K · escolher um tempo na ROLETA acende os três SEM redesenhar o rodapé, e devolve o '
      + '`title` de cada um (o aviso não pode ficar preso num botão aceso)',
      JSON.stringify(semTempo.escolhido));
    checar(dois(semTempo.zerouDeNovo) && semTempo.zerouDeNovo.proj === true
      && semTempo.zerouDeNovo.guardar.every(Boolean),
      'K · e voltar ao 0:00 pela roleta os APAGA de novo', JSON.stringify(semTempo.zerouDeNovo));
    checar(semTempo.noAr.proj === false && semTempo.noAr.texto === 'Tirar do telão',
      'K · com o cartão NO AR o "Tirar do telão" continua aceso mesmo em 0:00', JSON.stringify(semTempo.noAr));
    checar(dois(semTempo.crono) && semTempo.crono.proj === false
      && semTempo.crono.guardar.every((d) => d === false),
      'K · o Cronômetro não tem piso: o Timer em 0:00 não apaga o projetar nem o guardar dele',
      JSON.stringify(semTempo.crono));

    await abrir('timer');
    const t = await forma();
    checar(t.campos.join() === 'hora,min,seg' && t.ciclos.join() === '24,60,60',
      'K · TRÊS colunas, e os ciclos são 24 · 60 · 60 — o das horas é 24 porque o '
      + 'operador pediu o ciclo, e 0..24 daria 25 posições com o zero aparecendo '
      + 'duas vezes seguidas na volta', JSON.stringify(t));
    checar(t.celulas.every((n, i) => n > t.ciclos[i] * 2 && n % t.ciclos[i] === 0),
      'K · e a lista é INFINITA por repetição: a pista tem várias voltas inteiras da '
      + 'base, que é o que dá folga para nunca se alcançar a ponta',
      JSON.stringify({ celulas: t.celulas, ciclos: t.ciclos }));
    checar(t.lido.join() === '1,4,30',
      'K · a posição de cada coluna É o valor: 1:04:30 abre nas três casas certas',
      JSON.stringify(t.lido));

    // A VOLTA AO ZERO, que é o pedido literal. Medida ATRAVESSANDO a fronteira:
    // parar no 59 e ler 59 não prova nada.
    const volta = await pg.evaluate(async () => {
      chronoSetDuration(59 * 1000);
      await new Promise((f) => setTimeout(f, 200));
      const rs = document.getElementById('roleta_seg');
      const item = parseFloat(getComputedStyle(
        document.getElementById('chronoRoletas')).getPropertyValue('--roleta-item'));
      const antes = roletaValorDe(rs);
      rs.scrollTop += item;                       // 59 → 0, PARA BAIXO (o valor cresce com o índice)
      await new Promise((f) => setTimeout(f, 400));
      const depois = roletaValorDe(rs);
      // E A PISTA VOLTOU PARA A BANDA DO MEIO — é isso que impede a ponta de ser
      // alcançada depois de muitas voltas.
      const banda = Math.round(rs.scrollTop / item) - Number(rs.dataset.base);
      return { antes, depois, banda, dur: chrono.durationMs };
    });
    checar(volta.antes === 59 && volta.depois === 0 && volta.dur === 0,
      'K · a roleta é INFINITA: do 59 ela passa ao 0 em UM passo, e a duração '
      + 'acompanha — sem isso a lista bate na ponta e o operador não fecha a volta. '
      + 'E o passo é para BAIXO: o índice é o `scrollTop`, ele cresce para baixo e o '
      + 'VALOR cresce com ele (16/11; o para-cima da v1.8.95 foi revogado)', JSON.stringify(volta));
    checar(volta.banda === 0,
      'K · e a pista se RECENTRA parada: a banda do meio é a posição de repouso, e é '
      + 'ela que garante folga para as voltas seguintes. Recentrar durante a rolagem '
      + 'CANCELARIA o arremesso no Chromium', JSON.stringify(volta));

    // O SENTIDO, E A PISTA ABERTA DOS DOIS LADOS. As duas metades são o mesmo
    // pedido lido de dois jeitos, e cada uma reprova sozinha: sem a inversão o
    // vizinho de cima é 01; sem a banda do meio o repouso é `scrollTop` 0, e ali
    // não existe vizinho de cima nenhum — foi o relato do operador.
    // A CÉLULA É A PINTURA NOVA COM O VALOR JÁ EM ZERO, e não um
    // `chronoSetDuration(0)` sobre a roleta que já estava na tela: aquele
    // caminho MOVE a lista, o movimento dispara um `scroll`, e a recentragem de
    // 140 ms conserta a posição — a asserção passaria com e sem o conserto.
    // MEDIDO por reversão: o defeito só existe onde não há rolagem NENHUMA, que
    // é exatamente a abertura do operador com o padrão em zero.
    await abrir('timer');
    await pg.evaluate(async () => {
      chrono.durationMs = 0;
      renderChronoEControles();
      await new Promise((f) => setTimeout(f, 350));
    });
    const sentido = await pg.evaluate(() => {
      const el = document.getElementById('roleta_min');
      const item = parseFloat(getComputedStyle(
        document.getElementById('chronoRoletas')).getPropertyValue('--roleta-item'));
      const repouso = Math.round(el.scrollTop / item);
      const emCasa = repouso === Number(el.dataset.base);
      const aqui = roletaValorDe(el);
      el.scrollTop -= item; const acima = roletaValorDe(el);
      el.scrollTop += 2 * item; const abaixo = roletaValorDe(el);
      el.scrollTop = repouso * item;
      return { aqui, acima, abaixo, emCasa, repouso, base: Number(el.dataset.base) };
    });
    checar(sentido.aqui === 0 && sentido.acima === 59 && sentido.abaixo === 1,
      'K · OS NÚMEROS CRESCEM PARA BAIXO (16/11: *"para que eles cresçam para baixo"*, revogando o '
      + 'para-cima da v1.8.95): acima do 00 está o 59 e abaixo dele o 01. '
      + 'Invertido, o mostrador responde o número certo e desenha a lista ao '
      + 'contrário — nada erra, e o dedo vai sempre para o lado errado',
      JSON.stringify(sentido));
    checar(sentido.emCasa,
      'K · e o REPOUSO é a banda do meio, inclusive na primeira pintura. Sem isto a '
      + 'lista abre onde nasceu (`scrollTop` 0, o topo da pista) e no zero não há '
      + 'célula ACIMA: a roleta aparece de um lado só, e não há `scroll` depois '
      + 'para consertá-la', JSON.stringify(sentido));

    // O MESMO DESENHO NAS TRÊS FERRAMENTAS, e a diferença é só quem pode tocar.
    await abrir('stopwatch');
    const c = await forma();
    await abrir('clock', { h12: false, secs: true });
    const r = await forma();
    checar(c.campos.join() === 'hora,min,seg' && r.campos.join() === 'hora,min,seg',
      'K · o Cronômetro e o Relógio usam a MESMA roleta — é o "design compartilhado" '
      + 'do pedido, e é o que lhes dá o aproveitamento da janela de graça',
      JSON.stringify({ crono: c.campos, relogio: r.campos }));
    checar(t.editavel === 'auto' && c.editavel === 'hidden' && r.editavel === 'hidden',
      'K · mas só o Timer PARADO aceita o dedo: no Cronômetro e no Relógio o '
      + 'mostrador é leitura, e a trava é `overflow`, nunca um `return` no ouvinte',
      JSON.stringify({ timer: t.editavel, crono: c.editavel, relogio: r.editavel }));
    checar(c.item === t.item,
      'K · e a CÉLULA é a mesma no Cronômetro e no Timer: as duas têm três colunas, '
      + 'e o pedido é que trocar de aba só ACRESCENTE elementos. O sinal do estouro '
      + 'é desenhado nas três (escondido) justamente para entrar na conta da '
      + 'largura — sem isso o Cronômetro abria com o dígito 29% maior',
      JSON.stringify({ crono: c.item, timer: t.item }));
    checar([t, c, r].every((x) => x.cabe && x.rolaB === 0 && x.rolaP === 0),
      'K · e nas três a linha CABE de lado e a janela não rola — o mostrador é medido '
      + 'contra o que sobra, nos dois eixos',
      JSON.stringify([t, c, r].map((x) => ({ cabe: x.cabe, b: x.rolaB, p: x.rolaP }))));

    // O RELÓGIO DE 12 h: a lista das horas muda, e o marcador AM/PM aparece.
    await abrir('clock', { h12: true, secs: true });
    const doze = await pg.evaluate(() => {
      const h = document.getElementById('roleta_hora');
      const agora = new Date();
      return {
        ciclo: Number(h.dataset.ciclo), inicio: Number(h.dataset.inicio),
        primeira: h.firstElementChild.textContent,
        // O VALOR e a CÉLULA ACESA têm de concordar: é aqui que um índice lido
        // como valor aparece — MEDIDO, às 19 h o mostrador dizia 08.
        valor: roletaValorDe(h),
        aceso: (h.querySelector('.roleta-item--sel') || {}).textContent,
        esperado: String(agora.getHours() % 12 || 12).padStart(2, '0'),
        meri: (document.getElementById('roletaMeridiem') || {}).textContent,
        meriEsperado: agora.getHours() >= 12 ? 'PM' : 'AM',
      };
    });
    checar(doze.ciclo === 12 && doze.inicio === 1 && doze.primeira === '01',
      'K · em 12 h a coluna das horas vale 1..12: uma lista 0..23 poria o "13" logo '
      + 'abaixo do "12", vizinha errada num mostrador lido de relance',
      JSON.stringify(doze));
    checar(doze.aceso === doze.esperado && doze.meri === doze.meriEsperado
      && String(doze.valor).padStart(2, '0') === doze.esperado,
      'K · e a célula ACESA é a hora certa, LIDA e ESCRITA — o `inicio` da lista '
      + 'separa ÍNDICE de VALOR, e ele entra nos DOIS sentidos: sem ele no '
      + 'posicionamento o relógio adianta uma hora, e sem ele na leitura quem '
      + 'adianta é quem pergunta o valor. Uma asserção só cobre um dos dois',
      JSON.stringify(doze));
    checar(t.vizinha > 0 && c.vizinha === 0 && r.vizinha === 0,
      'K · SÓ O TIMER MOSTRA A PISTA: no Relógio e no Cronômetro as vizinhas somem, '
      + 'porque ali não há o que escolher. Elas somem por OPACIDADE, e é isso que '
      + 'as próximas duas asserções cobram',
      JSON.stringify({ timer: t.vizinha, crono: c.vizinha, relogio: r.vizinha }));
    checar(t.centro === c.centro && c.centro === r.centro
      && [t, c, r].every((x) => x.janela === x.item * 3),
      'K · e o número fica NO MESMO PIXEL nas três — *"apenas ter a posição da '
      + 'numeração principal, na mesma posição da numeração principal do timer"*. '
      + 'A régua que decide é a JANELA, não o centro: as vizinhas somem por '
      + 'OPACIDADE e a caixa continua de três células. Encolhê-la para uma passa '
      + 'na prova do centro (o flex recentra sozinho) e muda tudo o mais — foi '
      + 'MEDIDO por reversão',
      JSON.stringify([t, c, r].map((x) => ({ c: x.centro, j: x.janela, i: x.item }))));
    const semSeg = await abrir('clock', { h12: false, secs: false }).then(forma);
    checar(semSeg.campos.join() === 'hora,min',
      'K · e "sem segundos" TIRA a coluna em vez de escondê-la: escondida, ela '
      + 'reservaria a largura de uma coluna que não existe e tiraria as outras duas '
      + 'do centro', JSON.stringify(semSeg.campos));

    // O QUE SE ACIONA MORA NO RODAPÉ, à esquerda do primário.
    await abrir('timer');
    const rodT = await forma();
    await abrir('clock', { h12: false, secs: true });
    const rodR = await forma();
    checar(rodT.rodape[0] === 'chronoRun' && rodT.rodape[1] === 'chronoZero'
      && rodT.rodape[2] === 'miscProjectBtn',
      'K · o transporte do tempo saiu do corpo da janela e ficou à ESQUERDA do '
      + '"Projetar no telão" — o corpo é do mostrador, que é o que cresce',
      JSON.stringify(rodT.rodape));
    checar(rodR.rodape[0] === 'Seg' && rodR.rodape[1] === '12h'
      && rodR.rodape[2] === 'miscProjectBtn',
      'K · e no Relógio o mesmo canto leva os dois seletores, com "Segundos" '
      + 'ABREVIADO: escrito por extenso o rótulo empurra o primário para as '
      + 'reticências (e o "12 h" perdeu o espaço na v1.8.95, quando o botão virou '
      + 'quadrado)', JSON.stringify(rodR.rodape));

    // OS SELETORES SÃO A MESMA PEÇA QUE O ▶ E O ↺ — pedido literal: *"botões
    // quadrados, padronizados com os botões de play e reset das outras abas
    // irmãs"*. As DUAS dimensões e o RAIO: sem zerar o `min-width` da pílula o
    // quadrado sai retangular, e com o raio da pílula ele sai redondo.
    const quadr = await pg.evaluate(() => {
      const cx = (s) => { const e = document.querySelector(s); if (!e) return null;
        const b = e.getBoundingClientRect(); const g = getComputedStyle(e);
        return { w: Math.round(b.width), h: Math.round(b.height), r: g.borderRadius }; };
      return { opts: [...document.querySelectorAll('.misc-foot-esq .chrono-opt')].map((e) => {
        const b = e.getBoundingClientRect(); const g = getComputedStyle(e);
        return { w: Math.round(b.width), h: Math.round(b.height), r: g.borderRadius }; }),
        ref: cx('#miscProjectBtn') };
    });
    const botao = await pg.evaluate(async () => {
      abrirFerramenta('timer'); renderChronoEControles();
      await new Promise((f) => setTimeout(f, 200));
      const e = document.getElementById('chronoRun');
      const b = e.getBoundingClientRect(); const g = getComputedStyle(e);
      return { w: Math.round(b.width), h: Math.round(b.height), r: g.borderRadius };
    });
    checar(quadr.opts.length === 2
      && quadr.opts.every((o) => o.w === o.h && o.w === botao.w && o.r === botao.r),
      'K · e os dois seletores do Relógio são QUADRADOS, na caixa e no raio do ▶ das '
      + 'abas irmãs: mesma faixa, mesma peça', JSON.stringify({ quadr: quadr.opts, play: botao }));
    checar(rodT.noCorpo === 0 && rodR.noCorpo === 0,
      'K · e nada disso sobrou no corpo: um controle em dois lugares é o par que '
      + 'diverge no primeiro ajuste',
      JSON.stringify({ timer: rodT.noCorpo, relogio: rodR.noCorpo }));

    // A CONTAGEM ROLA, E SÓ ELA (v1.8.96). Pedido do operador: *"faça uma
    // animação de movimento da rolagem de verdade na contagem regressiva dos
    // números"* — o mostrador TROCAVA o dígito no lugar, e o que se via era ele
    // piscando. A RÉGUA é a quantidade de posições DISTINTAS por onde a pista
    // passa entre dois tiques: um salto seco produz DUAS (a de antes e a de
    // depois), uma rolagem produz uma dezena. Amostrada por quadro, com o
    // relógio de parede — é animação do compositor, não um `setInterval` nosso.
    const rolagem = await pg.evaluate(async () => {
      const amostrar = async (modo) => {
        abrirFerramenta(modo);
        if (modo === 'timer') chronoSetDuration(20000);
        renderChronoEControles();
        await new Promise((f) => setTimeout(f, 250));
        chronoStart();
        // O RENDER DO `chronoStart` TROCA O NÓ: ler a coluna antes dele é ler um
        // elemento fora do documento, cujo `scrollTop` nunca sai de zero.
        await new Promise((f) => setTimeout(f, 150));
        const el = document.getElementById('roleta_seg');
        const vistos = new Set();
        const quadro = () => {
          vistos.add(Math.round(el.scrollTop));
          if (vistos.size < 400) requestAnimationFrame(quadro);
        };
        requestAnimationFrame(quadro);
        await new Promise((f) => setTimeout(f, 2200));
        chronoPause();
        chronoReset();
        return vistos.size;
      };
      const timer = await amostrar('timer');
      const crono = await amostrar('stopwatch');
      return { timer, crono };
    });
    checar(rolagem.timer > 6,
      'K · A CONTAGEM DO TIMER ROLA: em dois segundos a pista passa por muitas '
      + 'posições, e não pelas duas de um salto seco. É a animação que o operador '
      + 'pediu no lugar do dígito piscando', JSON.stringify(rolagem));
    checar(rolagem.crono <= 4,
      'K · e o CRONÔMETRO não rola, porque nele as vizinhas são invisíveis '
      + '(v1.8.95): animar ali não mostra pista nenhuma, mostra o número apagando '
      + 'de um lado e acendendo do outro — um piscar pior que o que a animação '
      + 'veio consertar', JSON.stringify(rolagem));

    // O TECLADO SOBREPÕE, NÃO ENCOLHE — relato do operador. Desde a v1.13.7 é o
    // PADRÃO do app (ver `keyboardShift`), e o que se cobra aqui é a AUSÊNCIA da
    // exceção `desloca`: o percurso inteiro de cada campo mora no
    // `teclado-das-folhas.test.mjs`.
    const teclado = await pg.evaluate(() => {
      const q = (sel) => { const e = document.querySelector(sel); return e ? (e.dataset.teclado || '') : null; };
      return { legenda: q('.misc-panel .misc-text') };
    });
    checar(teclado.legenda !== null && teclado.legenda !== 'desloca',
      'K · o campo de legenda pede o teclado POR CIMA: encolher o app para revelar '
      + 'um campo que já está à vista comprime a preview, o transporte e a própria '
      + 'roleta — que se mede pelo que sobra', JSON.stringify(teclado));
  }


  // ── L. MENSAGENS: A LINHA É UMA LINHA DE LISTA (v1.9.3) ─────────────────
  //
  // Pedido do operador: *"ajuste a gaveta de opções das mensagens, para que ela
  // funcione igual a gaveta de opções do cronograma, que fica escondido em um
  // botão de 3 pontos"* e *"coloque uma thumbnail nos itens dessa lista, e da
  // mesma forma que no cronograma, o stop vai ficar na thumbnail"*.
  //
  // A LINHA DEIXOU DE SER UM COMPONENTE PRÓPRIO — o `.msg-item` com os cinco
  // botões à vista, o `.msg-text`, o grupo `.msg-acoes`, o `.msg-parar` e o
  // envelope `.msg-row` saíram inteiros — e virou a MESMA `.lib-item > .row` do
  // Cronograma. **O que isso apaga não é estilo, é a segunda implementação de um
  // gesto que o operador já sabe**, e é por isso que a maior parte deste bloco
  // mede ANATOMIA e GEOMETRIA: as duas metades que fazem a linha ser a mesma
  // peça, e não uma cópia parecida dela.
  //
  // O que falha calado aqui, e por isso cada metade tem asserção:
  //
  //  - **a faixa nascer ABERTA.** É o `⋮` que a revela; desenhada de saída, a
  //    lista volta a ser a fileira que o pedido veio tirar, agora por cima do
  //    nome.
  //  - **a MINIATURA faltar.** Ela não é enfeite: a `.row-acoes` é posicionada
  //    CONTRA ela (`right: calc(--thumb + 1rem)`, `min-width: 100% − 2×--thumb −
  //    2rem`, v1.8.55), e numa linha sem capa a faixa abre por cima do texto
  //    deixando uma FATIA dele exposta à esquerda. Nada erra: a gaveta funciona,
  //    e o que se vê é meio nome saindo por baixo dela.
  //  - **o PARAR sair por `retirarDoAr`.** O terceiro parâmetro do `porParar` é
  //    o que o lote acrescentou, e ele existe porque uma mensagem não é registro
  //    do acervo: `hideMessage` PRESERVA a sessão (`msgSession` de pé com
  //    `projecting: false`), e é ela que faz a linha seguir selecionada. Sem o
  //    parâmetro o toque cai no `retirarDoAr(null)`, que para a MÍDIA e deixa o
  //    aviso projetado na frente da congregação.
  //  - **a guarda do toque no corpo.** Os botões da faixa já chamam
  //    `stopPropagation`, então a guarda parece redundante — e não é: a LIXEIRA
  //    da confirmação (`.row-slot--del`, irmã do `⋮` dentro da `.row`, não da
  //    faixa) não é botão e não para nada. Sem a guarda, tocá-la PROJETA a
  //    mensagem que se está prestes a apagar.
  //  - **o EXCLUIR apagar no toque.** Ele era o único destrutivo do app sem
  //    pergunta.
  //  - **o botão de ESTILO deixar a faixa aberta.** A faixa cobre o nome e a
  //    gaveta nasce logo abaixo dela: as duas juntas escondem a linha inteira.
  //    **E ESTE DESFECHO É PROTEGIDO DUAS VEZES — o oráculo só reprova quando as
  //    DUAS somem**, o que está dito aqui porque quem tirar uma vai ver o teste
  //    passar e concluir que ela não servia. MEDIDO em três reversões: inscrever
  //    o `msg-estilo-btn` em `ACOES_QUE_NAO_FECHAM` não muda um pixel (o
  //    `fecharAcoesDaLinha()` do topo do `renderMsg` fecha a faixa no redesenho,
  //    e nada a marca para reabrir); chamar `manterAcoesAbertas()` no botão
  //    também não (o ouvinte de CAPTURA da `.row-acoes` já rodou, e
  //    `linhaAcoesAberta` chega ao `click` em `null`); só o PAR reabre. O
  //    comentário do app creditava a LISTA sozinha, e foi corrigido no mesmo
  //    lote. O caminho realista de perder o desfecho é copiar a ESTRELA por
  //    inteiro, que é o que a reversão desta asserção faz.
  //  - **o clamp de duas linhas virar regra do APP.** No Cronograma o
  //    `.row-name` é o TÍTULO de uma mídia e uma linha basta; aqui ele é o TEXTO
  //    do aviso. A régua tem de reprovar nos DOIS sentidos, senão mover a regra
  //    para `.row-name` passa igual.
  {
    const irPara = (nome) => pg.evaluate(async (n) => {
      abrirFerramentas();
      await new Promise((f) => setTimeout(f, 120));
      // A GRADE (v1.13.3): a ferramenta se abre pelo tile — o Tempo no modo em que está.
      abrirFerramenta({ Tempo: chrono.mode, Mensagens: 'msg', Sorteio: 'draw' }[n]);
      await new Promise((f) => setTimeout(f, 150));
    }, nome);

    const plantar = (lista) => pg.evaluate(async (ms) => {
      // DUAS mensagens: com uma só, "uma gaveta por vez" não tem como reprovar.
      if (msgProjecting()) hideMessage();
      clearMsgSession();
      messages.length = 0;
      for (const m of ms) messages.push(m);
      await saveMessages();
      refreshDiversos();
      await new Promise((f) => setTimeout(f, 120));
    }, lista);

    await plantar([
      { id: 'ml1', text: 'Bem-vindos ao culto!' },
      { id: 'ml2', text: 'A reunião de pais fica para sábado.' },
    ]);
    await irPara('Mensagens');

    // ---- L1 · A MESMA PEÇA DAS OUTRAS LISTAS ----
    //
    // A ordem do DOM é medida por PAPEL e não por `className`: um `.row-mais`
    // é `class="row-btn row-mais"`, e comparar a string inteira reprovaria uma
    // classe acrescentada de boa-fé no lote seguinte.
    const anatomia = await pg.evaluate(() => {
      const papel = (e) => (e.matches('.thumb') ? 'miniatura'
        : e.matches('.row-name') ? 'nome'
          : e.matches('.row-acoes') ? 'faixa'
            : e.matches('.row-mais') ? 'mais' : e.className);
      const lis = [...document.querySelectorAll('.msg-list > .lib-item')];
      const row = lis[0] && lis[0].querySelector(':scope > .row');
      const caixa = row && row.querySelector('.row-acoes');
      return {
        lis: lis.length,
        ul: (document.querySelector('.msg-list') || {}).tagName,
        li: (lis[0] || {}).tagName,
        papeis: row ? [...row.children].map(papel) : [],
        // A ORDEM DOS DESTINOS é a da tabela `DESTINOS` (Cronograma, favoritos),
        // com o estilo e o lápis de editar à frente e o excluir fechando a
        // fileira (o lápis entrou no Pacote 21, v1.14.24).
        botoes: caixa ? [...caixa.children].map((b) => (b.matches('.msg-estilo-btn') ? 'estilo'
          : b.matches('.msg-editar-btn') ? 'editar'
            : b.matches('.row-crono') ? 'cronograma'
              : b.matches('.fav-btn') ? 'favorito'
                : b.matches('.row-excluir') ? 'excluir' : b.className)) : [],
        // A FAIXA NASCE ESCONDIDA — `visibility`, que já tira o toque, o foco e
        // o leitor de tela (a marca que a revela é `acoes-abertas`, no `li`).
        abertas: document.querySelectorAll('.msg-list .acoes-abertas').length,
        visivel: caixa ? getComputedStyle(caixa).visibility : null,
        // NADA DO COMPONENTE ANTIGO SOBREVIVEU: um `.msg-item` de pé ao lado da
        // linha nova seria a fileira do pedido continuando a existir.
        velhos: ['.msg-item', '.msg-text', '.msg-acoes', '.msg-parar', '.msg-row']
          .map((s) => document.querySelectorAll(s).length)
          .reduce((a, b) => a + b, 0),
      };
    });
    checar(anatomia.lis === 2 && anatomia.ul === 'UL' && anatomia.li === 'LI'
      && JSON.stringify(anatomia.papeis) === JSON.stringify(['miniatura', 'nome', 'faixa', 'mais']),
      'L1 · a linha de mensagem É a `.lib-item > .row` das outras listas: miniatura, '
      + 'nome, a faixa de ações e o `⋮`, nesta ordem. A faixa vem ANTES do botão que '
      + 'a abre porque ela é absoluta (a ordem do DOM não é a do layout) e porque é '
      + 'essa a ordem de leitura de quem usa leitor de tela',
      JSON.stringify(anatomia));
    checar(JSON.stringify(anatomia.botoes)
      === JSON.stringify(['estilo', 'editar', 'cronograma', 'favorito', 'excluir']),
      'L1 · e os CINCO botões estão atrás do `⋮` — estilo e lápis de editar à frente, '
      + 'depois a ordem da tabela `DESTINOS` (Cronograma, favoritos), com o excluir '
      + 'fechando a fileira',
      JSON.stringify(anatomia.botoes));
    checar(anatomia.abertas === 0 && anatomia.visivel === 'hidden',
      'L1 · e a faixa NASCE escondida — é o `⋮` que a revela. Desenhada de saída, a '
      + 'lista volta a ser a fileira que o pedido veio tirar, agora por cima do nome',
      JSON.stringify(anatomia));
    checar(anatomia.velhos === 0,
      'L1 · e nada do componente antigo sobrou (`.msg-item`, `.msg-text`, '
      + '`.msg-acoes`, `.msg-parar`, `.msg-row`): dois desenhos para a mesma linha '
      + 'divergem no primeiro ajuste', JSON.stringify(anatomia.velhos));

    // ---- L2 · A FAIXA É POSICIONADA CONTRA A MINIATURA ----
    //
    // Este é o argumento da v1.8.55 medido: a `.row-acoes` cobre do fim da capa
    // ao começo do `⋮`, e é a MINIATURA que lhe dá a fronteira esquerda. Sem
    // capa a faixa continua começando em `--thumb + 1rem` — e o nome, que passa
    // a começar na borda, sai por baixo dela.
    const abrirMais = (i) => pg.evaluate(async (k) => {
      const lis = [...document.querySelectorAll('.msg-list > .lib-item')];
      lis[k].querySelector('.row-mais').click();
      await new Promise((f) => setTimeout(f, 260));
    }, i);

    await abrirMais(0);
    const geo = await pg.evaluate(() => {
      const li = document.querySelector('.msg-list > .lib-item');
      // À PROVA DE PEÇA AUSENTE, e isso é método: a reversão que esta asserção
      // existe para pegar é justamente a MINIATURA saindo da linha. Uma sonda
      // que estoure ali aborta o arquivo inteiro — os blocos M em diante deixam
      // de rodar — e o veredito chega como exceção, não como reprovação.
      const cx = (s) => { const e = li.querySelector(s); if (!e) return null;
        const r = e.getBoundingClientRect(); return { e: Math.round(r.left), d: Math.round(r.right) }; };
      const caixa = li.querySelector('.row-acoes');
      return {
        aberta: li.classList.contains('acoes-abertas')
          && getComputedStyle(caixa).visibility === 'visible',
        thumb: cx('.thumb'), nome: cx('.row-name'), faixa: cx('.row-acoes'), mais: cx('.row-mais'),
      };
    });
    checar(!!(geo.aberta && geo.thumb && geo.mais
      && geo.faixa.e >= geo.thumb.d - 1 && geo.faixa.d <= geo.mais.e + 1),
      'L2 · aberta, a faixa NÃO cobre a miniatura nem o `⋮` — as duas colunas das '
      + 'pontas ficam de fora, que é o que permite parar a mídia e fechar o menu com '
      + 'ele aberto', JSON.stringify(geo));
    checar(!!(geo.nome && geo.faixa.e <= geo.nome.e + 1 && geo.faixa.d >= geo.nome.d - 1),
      'L2 · e ela cobre o NOME inteiro: é isto que a miniatura compra. Sem capa o '
      + 'nome começa na borda e a faixa continua começando em `--thumb + 1rem` — uma '
      + 'fatia do texto fica exposta por baixo da gaveta, e nada erra',
      JSON.stringify(geo));

    // ---- L3 · O PARAR MORA NA MINIATURA ----
    const olharParar = () => pg.evaluate(() => {
      const lis = [...document.querySelectorAll('.msg-list > .lib-item')];
      return {
        linhas: lis.length,
        // UM POR LINHA, e DENTRO da miniatura: fora dela ele é mais um botão de
        // fileira, que é justamente o desenho que o pedido veio tirar.
        naCapa: lis.every((l) => !!l.querySelector(':scope > .row > .thumb > .row-stop')),
        mostrados: lis.map((l) => { const b = l.querySelector('.row-stop');
          return b ? getComputedStyle(b).display : 'ausente'; }),
        // COM O PARAR À VISTA, O ÍCONE DA CAPA SOME — senão os dois se
        // sobrepõem no mesmo quadrado.
        // CONTADA, e não só `every()`: sobre uma lista vazia o `every` devolve
        // `true`, e um `cueThumb` que deixasse de desenhar o glifo aprovaria
        // esta metade sem haver capa nenhuma para esconder.
        capas: lis.map((l) => { const c = [...l.querySelectorAll('.thumb > :not(.row-stop)')];
          return c.length > 0 && c.every((e) => getComputedStyle(e).display === 'none'); }),
        noAr: lis.map((l) => l.classList.contains('no-ar')),
        projetando: msgProjecting(),
        sessao: msgSession ? msgSession.idx : null,
      };
    });

    const antesDoAr = await olharParar();
    checar(antesDoAr.linhas === 2 && antesDoAr.naCapa
      && JSON.stringify(antesDoAr.mostrados) === JSON.stringify(['none', 'none'])
      && JSON.stringify(antesDoAr.noAr) === JSON.stringify([false, false]),
      'L3 · o PARAR é desenhado na MINIATURA de toda linha e fica ESCONDIDO fora do '
      + 'ar — é o `.no-ar` do `li` que o mostra, em CSS. Desenhá-lo só na linha ativa '
      + 'faria a capa aparecer e sumir sob o dedo no instante em que o operador '
      + 'projeta', JSON.stringify(antesDoAr));

    // O TOQUE É NO CORPO DA LINHA, e a MINIATURA faz parte dele: ela hospeda o
    // PARAR, mas fora do ar quem responde ali é a linha — como no Cronograma.
    await pg.evaluate(() => {
      const t = document.querySelector('.msg-list > .lib-item .thumb');
      if (t) t.click();
    });
    const projetou = await esperar(pg, () => msgProjecting()
      && !!document.querySelector('.msg-list > .lib-item.no-ar'), null, 4000);
    const noAr = await olharParar();
    checar(projetou === true && JSON.stringify(noAr.noAr) === JSON.stringify([true, false])
      && noAr.mostrados[0] === 'flex' && noAr.mostrados[1] === 'none' && noAr.capas[0] === true,
      'L3 · o toque no CORPO projeta (a capa é corpo, fora do ar), a linha fica no ar '
      + 'e ali o PARAR aparece com o ícone da capa escondido — só nela',
      porque(projetou) || JSON.stringify(noAr));

    await pg.evaluate(() => {
      const b = document.querySelector('.msg-list > .lib-item.no-ar .row-stop');
      // SEM SAÍDA DE EMERGÊNCIA: um `hideMessage()` aqui tiraria a mensagem do ar
      // por outro caminho, e a asserção de baixo passaria com o PARAR ausente —
      // a tautologia exata que a reversão veio pegar.
      if (b) b.click();
    });
    const saiu = await esperar(pg, () => !msgProjecting()
      && !document.querySelector('.msg-list > .lib-item.no-ar'), null, 4000);
    const depois = await olharParar();
    checar(saiu === true && JSON.stringify(depois.noAr) === JSON.stringify([false, false])
      && JSON.stringify(depois.mostrados) === JSON.stringify(['none', 'none']),
      'L3 · e tocá-lo TIRA DO AR: a linha perde o `no-ar` e o PARAR volta a se '
      + 'esconder. Sem o terceiro parâmetro do `porParar` o toque cai no '
      + '`retirarDoAr(null)`, que para a MÍDIA e deixa o aviso projetado',
      porque(saiu) || JSON.stringify(depois));
    checar(depois.projetando === false && depois.sessao === 0,
      'L3 · **e a SESSÃO SOBREVIVE** — é o que separa `hideMessage` de '
      + '`retirarDoAr`: `msgSession` fica de pé com `projecting: false`, a linha '
      + 'segue selecionada, e é dela que o ⏮/⏭ e o reenvio de cena dependem. '
      + 'Zerá-la faz a linha deixar de estar escolhida só por ter saído do telão',
      JSON.stringify(depois));
    // E UM NOVO TOQUE A DEVOLVE AO TELÃO — o alternador dos dois sentidos, que é
    // o gesto que a sessão viva promete.
    await pg.evaluate(() => document.querySelector('.msg-list > .lib-item > .row').click());
    const voltou = await esperar(pg, () => msgProjecting()
      && !!document.querySelector('.msg-list > .lib-item.no-ar'), null, 4000);
    checar(voltou === true,
      'L3 · e um novo toque a DEVOLVE ao telão, sem passar por lugar nenhum',
      porque(voltou));
    await pg.evaluate(() => { hideMessage(); });
    await pg.waitForTimeout(150);

    // ---- L4 · O QUE NASCE NA FAIXA NÃO PROJETA ----
    //
    // Os quatro botões chamam `stopPropagation`, então eles fechariam o caminho
    // sozinhos — a guarda existe pelo que NÃO é botão. A LIXEIRA da confirmação
    // (`.row-slot--del`) é um `<span>` irmão do `⋮` DENTRO da `.row`, fora da
    // faixa e fora de qualquer ouvinte: sem `closest('…,.row-slot,…')` o toque
    // nela PROJETA a mensagem que o operador está prestes a apagar. É essa
    // célula que a asserção mede — as outras passam com e sem a guarda.
    await abrirMais(0);
    const naFaixa = await pg.evaluate(async () => {
      const li = document.querySelector('.msg-list > .lib-item');
      li.querySelector('.row-crono').click();
      await new Promise((f) => setTimeout(f, 260));
      const aposDestino = msgProjecting();
      const li2 = document.querySelector('.msg-list > .lib-item');
      li2.querySelector('.row-excluir').click();
      await new Promise((f) => setTimeout(f, 200));
      const slot = document.querySelector('.msg-list > .lib-item .row-slot--del');
      if (slot) slot.click();
      await new Promise((f) => setTimeout(f, 260));
      return { aposDestino, temSlot: !!slot, aposSlot: msgProjecting() };
    });
    checar(naFaixa.temSlot && naFaixa.aposSlot === false && naFaixa.aposDestino === false,
      'L4 · um toque que nasce na FAIXA — inclusive na LIXEIRA da confirmação, que '
      + 'não é botão e não para propagação nenhuma — não projeta. Sem a guarda '
      + '`closest(\'.row-btn,.row-acoes,.row-slot,.row-stop\')` o operador põe no ar '
      + 'o aviso que ele foi apagar', JSON.stringify(naFaixa));

    // ---- L5 · O EXCLUIR PERGUNTA ----
    //
    // Ele apagava no toque, e era o único destrutivo do app sem pergunta. A
    // pergunta é a MESMA das outras listas (`pedirConfirmacaoNaLinha`): a faixa
    // troca de conteúdo, a linha é marcada, e a capa vira lixeira.
    const perguntou = await pg.evaluate(() => {
      const li = document.querySelector('.msg-list > .lib-item');
      const cx = li.querySelector('.linha-confirma');
      return {
        quantas: messages.length,
        confirma: !!cx,
        rotulos: cx ? [...cx.querySelectorAll('.linha-confirma-btn')].map((b) => b.textContent) : [],
        marcada: li.classList.contains('excluindo'),
        lixeiraNaCapa: !!li.querySelector('.row-slot--del'),
      };
    });
    checar(perguntou.quantas === 2 && perguntou.confirma && perguntou.marcada
      && perguntou.lixeiraNaCapa
      && JSON.stringify(perguntou.rotulos) === JSON.stringify(['Cancelar', 'Excluir']),
      'L5 · o EXCLUIR PERGUNTA: o primeiro toque não apaga nada — a faixa troca de '
      + 'conteúdo pelo par Cancelar/Excluir, a linha é marcada e a lixeira entra ao '
      + 'lado do `⋮`', JSON.stringify(perguntou));

    const cancelou = await pg.evaluate(async () => {
      document.querySelector('.msg-list > .lib-item .linha-nao').click();
      await new Promise((f) => setTimeout(f, 250));
      return {
        quantas: messages.length,
        confirma: !!document.querySelector('.msg-list .linha-confirma'),
      };
    });
    checar(cancelou.quantas === 2 && cancelou.confirma === false,
      'L5 · e "Cancelar" desfaz a pergunta sem apagar — a saída barata de quem '
      + 'tocou na lixeira sem querer', JSON.stringify(cancelou));

    const excluiu = await pg.evaluate(async () => {
      const li = document.querySelector('.msg-list > .lib-item');
      li.querySelector('.row-mais').click();
      await new Promise((f) => setTimeout(f, 260));
      li.querySelector('.row-excluir').click();
      await new Promise((f) => setTimeout(f, 200));
      document.querySelector('.msg-list > .lib-item .linha-sim').click();
      await new Promise((f) => setTimeout(f, 700));
      return {
        quantas: messages.length,
        gravado: (await AVDB.getState('messages')).length,
        nomes: [...document.querySelectorAll('.msg-list .row-name')].map((n) => n.textContent),
      };
    });
    checar(excluiu.quantas === 1 && excluiu.gravado === 1
      && JSON.stringify(excluiu.nomes) === JSON.stringify(['A reunião de pais fica para sábado.']),
      'L5 · e só o "Excluir" apaga de fato — na memória, no IndexedDB e na lista',
      JSON.stringify(excluiu));

    // ---- L6 · O ESTILO ABRE A GAVETA E FECHA A FAIXA ----
    await plantar([
      { id: 'ml1', text: 'Bem-vindos ao culto!' },
      { id: 'ml2', text: 'A reunião de pais fica para sábado.' },
    ]);
    await abrirMais(0);
    const g1 = await pg.evaluate(async () => {
      document.querySelector('.msg-list > .lib-item .msg-estilo-btn').click();
      await new Promise((f) => setTimeout(f, 260));
      const lis = [...document.querySelectorAll('.msg-list > .lib-item')];
      const caixa = lis[0].querySelector('.row-acoes');
      return {
        quantas: document.querySelectorAll('.msg-estilo').length,
        // A gaveta é filha do `li`, IRMÃ da `.row`: é o `.lib-item` que recorta
        // os cantos dela (`overflow: hidden`), e por isso ela não declara raio.
        naPrimeira: !!lis[0].querySelector(':scope > .msg-estilo'),
        expandido: lis[0].querySelector('.msg-estilo-btn').getAttribute('aria-expanded'),
        // E A FAIXA FECHOU: as duas juntas — a faixa cobrindo o nome e a gaveta
        // logo abaixo — escondem a linha inteira.
        faixaAberta: lis[0].classList.contains('acoes-abertas')
          || getComputedStyle(caixa).visibility === 'visible',
        eixos: [...document.querySelectorAll('.msg-estilo-linha')]
          .map((l) => l.querySelector('.misc-row-label').textContent),
      };
    });
    checar(g1.quantas === 1 && g1.naPrimeira && g1.expandido === 'true',
      'L6 · o botão de estilo abre UMA gaveta, filha da própria linha', JSON.stringify(g1));
    checar(g1.faixaAberta === false,
      'L6 · e ele FECHA a faixa de ações: a faixa cobre o nome e a gaveta nasce logo '
      + 'abaixo dela — as duas juntas escondem a linha inteira. Quem fecha é o '
      + '`fecharAcoesDaLinha()` do topo do `renderMsg`, e o jeito de perder isso é '
      + 'chamar `manterAcoesAbertas()` aqui por simetria com a estrela',
      JSON.stringify(g1));
    checar(JSON.stringify(g1.eixos) === JSON.stringify(['Tamanho', 'Fonte', 'Alinhamento']),
      'L6 · e ela tem os TRÊS eixos, nesta ordem', JSON.stringify(g1.eixos));

    await abrirMais(1);
    const g2 = await pg.evaluate(async () => {
      document.querySelectorAll('.msg-list > .lib-item')[1].querySelector('.msg-estilo-btn').click();
      await new Promise((f) => setTimeout(f, 260));
      const lis = [...document.querySelectorAll('.msg-list > .lib-item')];
      return {
        quantas: document.querySelectorAll('.msg-estilo').length,
        naSegunda: !!lis[1].querySelector(':scope > .msg-estilo'),
        naPrimeira: !!lis[0].querySelector(':scope > .msg-estilo'),
      };
    });
    checar(g2.quantas === 1 && g2.naSegunda && !g2.naPrimeira,
      'L6 · e abrir a da SEGUNDA mensagem FECHA a da primeira — uma por vez, senão o '
      + 'operador ajusta a linha errada', JSON.stringify(g2));

    // ---- OS CHIPS SAEM DA TABELA DO PALCO, e a prova é MEXER NELA ----
    //
    // Comparar os rótulos do painel com `createStage.CARTAO_ESTILO` seria
    // TAUTOLOGIA quando o painel já lê aquela tabela — e continuaria passando se
    // alguém escrevesse uma cópia igual aqui. O que separa os dois casos é
    // ACRESCENTAR uma opção à tabela em runtime e exigir que o painel a desenhe.
    const espelha = await pg.evaluate(async () => {
      const antes = [...document.querySelectorAll('.msg-estilo-linha')]
        .find((l) => l.textContent.trim().startsWith('Fonte'))
        .querySelectorAll('.misc-chip').length;
      createStage.CARTAO_ESTILO.fonte.push({ id: 'oraculo', nome: 'Oráculo', v: 'cursive' });
      renderMsg();
      await new Promise((f) => setTimeout(f, 60));
      const linha = [...document.querySelectorAll('.msg-estilo-linha')]
        .find((l) => l.textContent.trim().startsWith('Fonte'));
      const r = {
        antes,
        depois: linha.querySelectorAll('.misc-chip').length,
        temONovo: [...linha.querySelectorAll('.misc-chip')].some((b) => b.textContent === 'Oráculo'),
      };
      createStage.CARTAO_ESTILO.fonte.pop();
      renderMsg();
      return r;
    });
    checar(espelha.antes >= 3 && espelha.depois === espelha.antes + 1 && espelha.temONovo,
      'L7 · e os chips SÃO a tabela do palco, não uma cópia dela: uma opção '
      + 'acrescentada a `createStage.CARTAO_ESTILO` em runtime aparece no painel. '
      + 'Comparar os rótulos com a tabela passaria com uma cópia idêntica ao lado — '
      + 'mexer nela é a única régua que separa os dois casos', JSON.stringify(espelha));

    // ---- ESCOLHER GRAVA, E SOBREVIVE AO REDESENHO ----
    const gravou = await pg.evaluate(async () => {
      // GARANTE ABERTA, sem TOGGLE: o botão é um alternador, e um clique sobre a
      // gaveta que já está aberta a FECHA — foi assim que a primeira escrita
      // deste bloco morreu num `undefined`. O `⋮` vem antes porque o botão mora
      // dentro da faixa desde a v1.9.3.
      const li = () => document.querySelectorAll('.msg-list > .lib-item')[1];
      if (msgEstiloAberto !== messages[1].id) {
        li().querySelector('.row-mais').click();
        await new Promise((f) => setTimeout(f, 260));
        li().querySelector('.msg-estilo-btn').click();
      }
      await new Promise((f) => setTimeout(f, 200));
      const linha = [...document.querySelectorAll('.msg-estilo-linha')]
        .find((l) => l.textContent.trim().startsWith('Tamanho'));
      [...linha.querySelectorAll('.misc-chip')].find((b) => b.textContent === 'Grande').click();
      await new Promise((f) => setTimeout(f, 220));
      // O REDESENHO DO PAINEL INTEIRO — o que `projectMessage` faz a cada
      // reprojeção, e o que qualquer outra ferramenta faz ao mudar de estado.
      refreshDiversos();
      await new Promise((f) => setTimeout(f, 150));
      const lis = [...document.querySelectorAll('.msg-list > .lib-item')];
      const linha2 = [...document.querySelectorAll('.msg-estilo-linha')]
        .find((l) => l.textContent.trim().startsWith('Tamanho'));
      return {
        memoria: messages[1].estilo,
        gravado: (await AVDB.getState('messages'))[1].estilo,
        // A gaveta CONTINUA na mesma linha depois do redesenho…
        aindaAberta: !!lis[1].querySelector(':scope > .msg-estilo'),
        quantas: document.querySelectorAll('.msg-estilo').length,
        // …e o chip escolhido continua aceso, porque quem o acende é o registro.
        aceso: linha2 ? [...linha2.querySelectorAll('.misc-chip')]
          .filter((b) => b.classList.contains('active')).map((b) => b.textContent) : [],
        // A outra mensagem NÃO foi tocada: o estilo é DE UMA mensagem.
        aOutra: messages[0].estilo || null,
      };
    });
    checar(gravou.memoria && gravou.memoria.tamanho === 'grande'
      && gravou.gravado && gravou.gravado.tamanho === 'grande',
      'L7 · escolher GRAVA o eixo em `messages` E no IndexedDB — sem a segunda '
      + 'metade o estilo morre ao fechar o app, e o operador reajusta todo sábado',
      JSON.stringify([gravou.memoria, gravou.gravado]));
    checar(gravou.aindaAberta && gravou.quantas === 1
      && JSON.stringify(gravou.aceso) === JSON.stringify(['Grande']),
      'L7 · e SOBREVIVE ao redesenho do painel, com o chip escolhido aceso: quem '
      + 'guarda a gaveta aberta é `msgEstiloAberto` (módulo), não uma marca no DOM — '
      + 'no DOM ela fecharia a cada reprojeção, e o operador teria de reabri-la para '
      + 'escolher o segundo eixo', JSON.stringify(gravou));
    checar(gravou.aOutra === null,
      'L7 · e o estilo é DE UMA MENSAGEM: a vizinha continua sem `estilo` nenhum',
      JSON.stringify(gravou.aOutra));

    // ---- L8 · O NOME CABE EM DUAS LINHAS AQUI, E UMA NO CRONOGRAMA ----
    //
    // A régua é a RAZÃO entre a altura do nome LONGO e a do CURTO na mesma
    // lista, e não um número de pixel: afirmar "40px" seria medir a fonte da
    // máquina. Ela é cobrada nos DOIS sentidos de propósito — a metade do
    // Cronograma é o que reprova mover a regra para `.row-name`, que passaria
    // pela metade de cima com o app inteiro em duas linhas.
    const LONGA = 'Culto de sábado às 9h no salão principal. Traga a Bíblia, o '
      + 'hinário e um agasalho, porque o ar-condicionado costuma ficar frio.';
    await plantar([
      { id: 'ml1', text: 'Aviso curto' },
      { id: 'ml2', text: LONGA },
    ]);
    const clamp = await pg.evaluate(async (t) => {
      const alt = (e) => Math.round(e.getBoundingClientRect().height);
      const nomes = [...document.querySelectorAll('.msg-list .row-name')];
      const msg = { curto: alt(nomes[0]), longo: alt(nomes[1]),
        // CORTADO, e não "cabe em duas": o clamp é o que faz a lista ter uma
        // altura de linha só — sem o corte, o nome longo empurraria a vizinha.
        cortado: nomes[1].scrollHeight > nomes[1].clientHeight + 1 };
      // O MESMO `.row-name`, na LISTA DO CRONOGRAMA. As duas cenas entram pela
      // porta de sempre (`AVDB.addCue`), e o `load()` redesenha o `#library`.
      const a = await AVDB.addCue('message', { text: 'Aviso curto' },
        { name: 'Aviso curto', list: 'imports' });
      const b = await AVDB.addCue('message', { text: t }, { name: t, list: 'imports' });
      if (!a || !b) return { msg, crono: { n: -1 } };
      await load();
      await new Promise((f) => setTimeout(f, 300));
      const cr = [...document.querySelectorAll('#library .lib-item .row-name')];
      return { msg,
        crono: cr.length >= 2
          ? { curto: alt(cr[cr.length - 2]), longo: alt(cr[cr.length - 1]), n: cr.length }
          : { n: cr.length } };
    }, LONGA);
    checar(clamp.msg.curto > 0 && Math.round(clamp.msg.longo / clamp.msg.curto) === 2
      && clamp.msg.cortado === true,
      'L8 · na lista de MENSAGENS o nome cabe em DUAS linhas e é CORTADO ali: ele não '
      + 'é o título de uma mídia, é o TEXTO do aviso — numa linha só, dois avisos que '
      + 'começam igual viram duas linhas idênticas na tela', JSON.stringify(clamp.msg));
    checar(clamp.crono.n >= 2 && clamp.crono.curto > 0
      && clamp.crono.longo === clamp.crono.curto,
      'L8 · e no CRONOGRAMA continua UMA — é esta metade que prova que o clamp é '
      + 'desta lista e não do app inteiro: escrito em `.row-name`, ele dobraria a '
      + 'altura de toda linha de todas as listas', JSON.stringify(clamp.crono));

    await pg.evaluate(async () => {
      // A LISTA VOLTA COMO ESTAVA: os blocos seguintes medem o Cronograma.
      // TODA cena de mensagem, e não só as duas do L8: o `.row-crono` do bloco
      // L4 também criou uma, e os blocos seguintes medem esta lista.
      for (const r of (await AVDB.listItems('imports')) || []) {
        if (r && r.cue === 'message') await AVDB.listRemove('imports', r.id);
      }
      await load();
    });
    await pg.waitForTimeout(200);
  }

  // ── M. SORTEIO: OS DOIS QUADRADOS, E AS DUAS COLUNAS (v1.9.1) ───────────
  //
  // Pedido do operador: *"coloque o botão de sortear a esquerda do botão de
  // projetar, juntamente com o botão de reiniciar, ambos usarão apenas icones e
  // serão quadrados, seguindo o padrão das abas de ferramentas"* e *"deixe o
  // texto sorteado no topo e abaixo faça duas colunas… na direita deixe a caixa
  // de texto dos itens a serem sorteados"*.
  //
  // As quatro coisas que falham calado:
  //
  //  - **a caixa divergir da do ▶ do Tempo.** Eles são a MESMA peça na MESMA
  //    célula da faixa, e "seguindo o padrão das abas de ferramentas" é o pedido
  //    literal. A régua é o `#chronoRun` medido na outra aba, nunca um número.
  //  - **o reiniciar voltar a APARECER E SUMIR.** Ele era um chip que só existia
  //    com histórico, e uma peça que nasce e morre é um motor que desloca o
  //    primário sob o dedo (a regra da v1.8.61). Desenhado sempre e apagado, a
  //    faixa tem uma geometria só em todos os estados alcançáveis.
  //  - **as peças velhas sobreviverem no CORPO.** O `.draw-go` de largura
  //    inteira e o chip "Reiniciar" viraram DUAS portas para a mesma ação, e a
  //    de baixo é a que o operador vê primeiro.
  //  - **a ROLAGEM HORIZONTAL.** Um `<textarea>` mede ~200px de largura
  //    intrínseca e um item flex nasce com `min-width: auto`: sem a linha que o
  //    zera, a 360px as duas colunas somam mais que a tela e a aba ganha um eixo
  //    que ela não deveria ter.
  {
    const irPara = (nome) => pg.evaluate(async (n) => {
      abrirFerramentas();
      await new Promise((f) => setTimeout(f, 120));
      // A GRADE (v1.13.3): a ferramenta se abre pelo tile — o Tempo no modo em que está.
      abrirFerramenta({ Tempo: chrono.mode, Mensagens: 'msg', Sorteio: 'draw' }[n]);
      await new Promise((f) => setTimeout(f, 150));
    }, nome);

    // A RÉGUA VEM DA OUTRA ABA: o ▶ do Tempo, no mesmo rodapé.
    await irPara('Tempo');
    const refRun = await pg.evaluate(async () => {
      abrirFerramenta('stopwatch');
      renderChronoEControles();
      await new Promise((f) => setTimeout(f, 150));
      const b = document.getElementById('chronoRun');
      const r = b.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height) };
    });
    checar(refRun.w > 0 && refRun.w === refRun.h,
      'M · a régua existe e é QUADRADA: o ▶ do Tempo (`#chronoRun`) na mesma faixa',
      JSON.stringify(refRun));

    await irPara('Sorteio');
    // A LISTA VAZIA é o primeiro estado: é ela que apaga o sortear, e o `title`
    // é o que diz por quê.
    const vazio = await pg.evaluate(async () => {
      draw.kind = 'text'; draw.pool = []; draw.used = []; draw.value = null;
      await saveDrawPrefs();
      renderDiversos();
      await new Promise((f) => setTimeout(f, 150));
      const go = document.getElementById('drawGoBtn');
      const rst = document.getElementById('drawResetBtn');
      const esq = document.querySelector('.misc-foot-esq');
      const painel = document.querySelector('.misc-panel');
      // FALTANDO É UM VEREDITO, NÃO UMA EXCEÇÃO. Sem esta saída, o reiniciar que
      // volte a só existir com histórico (a peça que aparece e some) derruba o
      // `evaluate` num `TypeError` — o arquivo inteiro morre e o log não diz qual
      // asserção estava em jogo. MEDIDO por reversão: era assim que ela reprovava.
      if (!go || !rst || !esq) return { faltando: [!go && 'drawGoBtn', !rst && 'drawResetBtn', !esq && 'misc-foot-esq'].filter(Boolean) };
      const cx = (b) => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; };
      return {
        temGo: !!go, temRst: !!rst,
        // OS DOIS NA CÉLULA DA ESQUERDA, o sortear ANTES do reiniciar.
        naEsquerda: !!(esq && esq.contains(go) && esq.contains(rst)),
        ordem: esq ? [...esq.children].map((e) => e.id) : [],
        // E À ESQUERDA DO PRIMÁRIO, que é o pedido literal.
        antesDoPrimario: (() => {
          const p = document.getElementById('miscProjectBtn');
          return !!p && esq.getBoundingClientRect().right <= p.getBoundingClientRect().left + 1;
        })(),
        caixaGo: cx(go), caixaRst: cx(rst),
        // SÓ ÍCONE: nenhum texto, e um `<use>` do sprite dentro.
        soIconeGo: !go.textContent.trim() && !!go.querySelector('svg use'),
        soIconeRst: !rst.textContent.trim() && !!rst.querySelector('svg use'),
        rotuloGo: go.getAttribute('aria-label') || '',
        rotuloRst: rst.getAttribute('aria-label') || '',
        goApagado: go.disabled, rstApagado: rst.disabled,
        goTitulo: go.title, rstTitulo: rst.title,
        // AS PEÇAS VELHAS: a barra de largura inteira e o chip.
        barraVelha: !!document.querySelector('.draw-go'),
        chipVelho: [...painel.querySelectorAll('.misc-chip')]
          .some((b) => b.textContent.trim() === 'Reiniciar'),
        noCorpo: painel.querySelectorAll('.chrono-btn').length,
      };
    });
    checar(vazio.temGo && vazio.temRst && vazio.naEsquerda
      && JSON.stringify(vazio.ordem) === JSON.stringify(['drawGoBtn', 'drawResetBtn'])
      && vazio.antesDoPrimario,
      'M · os DOIS quadrados moram na célula da esquerda, o sortear antes do '
      + 'reiniciar e os dois à esquerda do primário — o pedido literal',
      JSON.stringify(vazio));
    checar(JSON.stringify(vazio.caixaGo) === JSON.stringify([refRun.w, refRun.h])
      && JSON.stringify(vazio.caixaRst) === JSON.stringify([refRun.w, refRun.h]),
      'M · e a caixa dos dois é EXATAMENTE a do ▶ do Tempo — medida contra a outra '
      + 'aba, nunca contra um número de pixel (fonte e densidade são da máquina)',
      JSON.stringify([refRun, vazio.caixaGo, vazio.caixaRst]));
    checar(vazio.soIconeGo && vazio.soIconeRst
      && vazio.rotuloGo && vazio.rotuloRst,
      'M · só ÍCONE, com `aria-label`: um botão sem rótulo e sem nome acessível é um '
      + 'quadrado mudo para quem depende do leitor de tela', JSON.stringify(vazio));
    checar(vazio.goApagado === true && /Escreva as opções/.test(vazio.goTitulo),
      'M · sem lista, o SORTEAR é apagado e o `title` diz por quê (a regra da '
      + 'v1.8.50: um quadrado aceso que não faz nada é indistinguível de um '
      + 'quebrado)', JSON.stringify([vazio.goApagado, vazio.goTitulo]));
    checar(vazio.rstApagado === true && /Nada sorteado/.test(vazio.rstTitulo),
      'M · e o REINICIAR é DESENHADO mesmo sem histórico, apagado: ele era um chip '
      + 'que aparecia e sumia, e uma peça que nasce e morre desloca o primário sob o '
      + 'dedo (a regra da v1.8.61)', JSON.stringify([vazio.rstApagado, vazio.rstTitulo]));
    checar(vazio.barraVelha === false && vazio.chipVelho === false,
      'M · e as peças velhas saíram do CORPO: nem o `.draw-go` de largura inteira, '
      + 'nem o chip "Reiniciar" — duas portas para a mesma ação, e a de baixo é a que '
      + 'o operador vê primeiro', JSON.stringify(vazio));

    // ---- COM LISTA E COM HISTÓRICO: os dois acendem, e o reiniciar depois ----
    const comLista = await pg.evaluate(async () => {
      draw.pool = ['Maria', 'João', 'Ana']; draw.used = []; draw.value = null;
      await saveDrawPrefs();
      renderDiversos();
      await new Promise((f) => setTimeout(f, 150));
      const a = {
        go: document.getElementById('drawGoBtn').disabled,
        rst: document.getElementById('drawResetBtn').disabled,
      };
      document.getElementById('drawGoBtn').click();
      await new Promise((f) => setTimeout(f, 200));
      return {
        antes: a,
        depois: {
          go: document.getElementById('drawGoBtn').disabled,
          rst: document.getElementById('drawResetBtn').disabled,
          sorteado: draw.value,
        },
      };
    });
    checar(comLista.antes.go === false && comLista.antes.rst === true,
      'M · com lista e sem histórico: o sortear acende e o reiniciar continua apagado',
      JSON.stringify(comLista));
    checar(comLista.depois.rst === false && comLista.depois.sorteado,
      'M · e SORTEADO uma vez o reiniciar acende — é `renderFoot` dentro do `doDraw` '
      + 'que o redesenha: `renderDraw` desenha só o painel, e sem essa linha o botão '
      + 'ficaria apagado sobre um histórico que existe', JSON.stringify(comLista));

    // ---- DUAS COLUNAS, E SÓ NO MODO TEXTO ----
    const cols = await pg.evaluate(() => {
      const c = document.querySelector('.draw-cols');
      const read = document.getElementById('drawRead');
      const ta = document.querySelector('textarea.draw-pool');
      if (!c || !read || !ta) return { faltando: [!c && 'draw-cols', !read && 'drawRead', !ta && 'draw-pool'].filter(Boolean) };
      const rc = c.getBoundingClientRect();
      const rr = read.getBoundingClientRect();
      const esq = c.querySelector('.draw-col--esq');
      const dir = c.querySelector('.draw-col--dir');
      return {
        duas: c.children.length === 2 && !!esq && !!dir,
        // A CAIXA DE OPÇÕES NA DIREITA — o pedido literal.
        naDireita: dir.contains(ta) && !esq.contains(ta),
        // E O SORTEADO ACIMA DAS DUAS, no fluxo e na geometria.
        acima: read.compareDocumentPosition(c) === Node.DOCUMENT_POSITION_FOLLOWING
          && rr.bottom <= rc.top + 1,
        // A LEGENDA SAIU DAS COLUNAS (v1.9.2): ela é o último filho do PAINEL, e
        // é isso — não uma âncora — que a cola na base. Dentro da coluna da
        // esquerda ela subia junto com o conteúdo dela.
        legendaNasColunas: !!c.querySelector('.misc-row--legenda'),
        // A da direita ESTICA: é ela que ocupa o que sobra.
        esticou: Math.round(ta.getBoundingClientRect().height)
          >= Math.round(dir.getBoundingClientRect().height) - 2,
      };
    });
    checar(cols.duas && cols.naDireita,
      'M · no modo TEXTO o corpo é de DUAS colunas, com o `<textarea>` das opções na '
      + 'DIREITA', JSON.stringify(cols));
    checar(cols.acima && cols.legendaNasColunas === false,
      'M · e o SORTEADO fica ACIMA das duas (no fluxo e na geometria), com a legenda '
      + 'FORA delas — desde a v1.9.2 ela é o último filho do painel, e é por isso que '
      + 'ela encosta na base em vez de subir com o conteúdo da coluna',
      JSON.stringify(cols));
    checar(cols.esticou,
      'M · e a caixa de opções é quem ESTICA: ela cresce com a lista que se digita, '
      + 'e o painel não rola — quem cede é o resto', JSON.stringify(cols));

    // UM SORTEIO SÓ (v1.13.3): o toggle "Números" troca a FONTE, na coluna da
    // direita, e o desenho das duas colunas é o mesmo nos dois.
    const numero = await pg.evaluate(async () => {
      document.getElementById('drawNumerosBtn').click();
      await new Promise((f) => setTimeout(f, 200));
      return {
        cols: !!document.querySelector('.draw-cols'),
        faixaNaDireita: !!document.querySelector('.draw-col--dir > .draw-range'),
        lista: !!document.querySelector('textarea.draw-pool'),
      };
    });
    checar(numero.cols === true && numero.faixaNaDireita === true && numero.lista === false,
      'M · e com "Números" ligado o corpo é o MESMO de duas colunas: a faixa De/Até '
      + 'entra na coluna da DIREITA, no lugar da lista', JSON.stringify(numero));

    // ---- O CORPO OCUPA A ALTURA, A LEGENDA ENCOSTA NA BASE (v1.9.2) ----
    //
    // Relato do operador: *"parece ter uma margem ou zona que está segurando
    // todos os elementos de ocuparem a altura correta"* e *"faça a caixa de
    // texto da legenda ficar colada na base, logo acima dos botões de projetar
    // no telão"*. Não era margem: o painel MEDIA o conteúdo em vez de reparti-lo,
    // e sobrava um vão morto embaixo com a caixa de opções pequena no meio de
    // uma janela vazia.
    //
    // A RÉGUA É A DISTÂNCIA DA BASE DA LEGENDA À BASE DO PAINEL, e ela tem de
    // ser o `padding` do painel e mais nada. O recuo é LIDO do layout, nunca
    // transcrito — um número escrito aqui é a medida da fonte da máquina, e
    // erra calado no dia em que o token mudar.
    //
    // A CÉLULA TEM DE TER SOBRA, E ELA FOI ESCOLHIDA POR MEDIÇÃO. A promessa é
    // *"o corpo ocupa a SOBRA"*, e ela só diz alguma coisa onde há sobra: numa
    // janela em que o conteúdo natural já passa da altura do painel, os filhos
    // ENCOLHEM (o padrão de um item flex é `flex-shrink: 1`) e a legenda pousa
    // na base sozinha — a asserção passa com e sem o conserto. MEDIDO com o
    // layout da v1.9.1 no lugar, o vão em modo NÚMERO:
    //
    //   | tela      | vão pré-lote |
    //   |-----------|--------------|
    //   | 360×740   |  **6,4** (= o recuo: TAUTOLOGIA, o conteúdo já enchia) |
    //   | 412×892   |  127,4       |
    //   | 360×900   |  163,4       |
    //   | 412×1200  |  447,9       |
    //
    // Daí ela ficar nos 412×892 do arquivo, que é onde o vão morto de 127px
    // aparece. O `scrollHeight === clientHeight` entra como PREMISSA junto:
    // sobre um painel TRANSBORDADO a régua devolve número negativo numa tela
    // certa, e foi assim que a primeira escrita deste bloco reprovou o app.
    //
    // E NOS DOIS MODOS, porque eles falham DIFERENTE: no Número a legenda já
    // era o último filho do painel e o que muda é o vão; no Texto ela morava
    // DENTRO da coluna da esquerda, e ali a premissa é que reprova. Medir só um
    // deles deixa de fora exatamente a metade que o outro nomeia.
    const medirBase = (modo) => pg.evaluate(async (m) => {
      const z = (ms) => new Promise((f) => setTimeout(f, ms));
      draw.pool = ['Maria', 'João', 'Ana']; draw.used = ['Maria']; draw.value = 'Maria';
      draw.kind = m === 'Texto' ? 'text' : 'number';
      // `refreshDiversos` E NÃO `renderDiversos`: o segundo APENSA um painel ao
      // corpo em vez de trocá-lo, e dois painéis dividindo a mesma caixa ficam
      // com metade da altura cada um — a régua passaria a medir o empilhamento
      // do oráculo, não o layout do app. MEDIDO: 238px de painel contra 94.
      refreshDiversos(); await z(300);
      const painel = document.querySelector('.misc-panel--draw');
      const corpo = painel && painel.querySelector('.draw-corpo');
      const leg = painel && painel.querySelector(':scope > .misc-row--legenda');
      if (!painel || !corpo || !leg) {
        return { faltando: [!painel && 'misc-panel--draw', !corpo && 'draw-corpo', !leg && 'legenda'].filter(Boolean) };
      }
      const pb = painel.getBoundingClientRect();
      const cs = getComputedStyle(painel);
      return {
        paineis: document.querySelectorAll('.misc-panel--draw').length,
        rola: painel.scrollHeight - painel.clientHeight,
        ultimo: painel.lastElementChild === leg,
        vao: +(pb.bottom - leg.getBoundingClientRect().bottom).toFixed(1),
        recuo: +parseFloat(cs.paddingBottom).toFixed(1),
        altura: Math.round(pb.height),
        corpo: Math.round(corpo.getBoundingClientRect().height),
      };
    }, modo);

    for (const modo of ['Número', 'Texto']) {
      const b = await medirBase(modo);
      checar(b.paineis === 1 && b.rola === 0 && b.ultimo === true
        && b.altura > b.corpo && b.corpo > 0,
        'M · a premissa do modo ' + modo + ': UM painel, ele CABE (rolagem zero) e a '
        + 'legenda é o último filho dele, com um corpo de altura real acima. Sobre um '
        + 'painel transbordado a régua abaixo devolve número negativo numa tela certa',
        JSON.stringify(b));
      checar(Math.abs(b.vao - b.recuo) <= 0.5,
        'M · e a base da legenda fica a EXATAMENTE o `padding` do painel (' + b.vao
        + 'px contra ' + b.recuo + ') no modo ' + modo + ': é o `.draw-corpo` que ocupa '
        + 'a sobra, e sem ele o painel MEDE o conteúdo e deixa um vão morto embaixo. O '
        + 'recuo é lido do layout, não transcrito', JSON.stringify(b));
    }

    // ---- AS DUAS CAIXAS ROLAM POR DENTRO (v1.9.2) ----
    //
    // Pedido do operador: *"faça ela ter um scroll só nela, e não na tela
    // toda"* e *"o mesmo para a seção de itens já sorteados, se ficou grande
    // demais, ele deve ficar dentro de um scroll individual"*.
    //
    // A TERCEIRA METADE É A QUE DÁ SENTIDO ÀS DUAS: **o painel NÃO ganha
    // rolagem**. Duas caixas que rolam por dentro de uma janela que também rola
    // é o gesto que não se sabe para quem vai — e a tela medida é a mesma em
    // que o painel cabe, senão a asserção mediria a janela punitiva em vez do
    // conserto.
    const dentro = await pg.evaluate(async () => {
      const z = (ms) => new Promise((f) => setTimeout(f, ms));
      draw.kind = 'text';
      draw.pool = Array.from({ length: 60 }, (_, i) => 'Opção ' + (i + 1));
      draw.used = Array.from({ length: 40 }, (_, i) => 'Nome ' + (i + 1));
      draw.value = 'Nome 40';
      refreshDiversos(); await z(300);
      const painel = document.querySelector('.misc-panel--draw');
      const pool = document.querySelector('textarea.draw-pool');
      const hist = document.querySelector('.draw-hist');
      if (!painel || !pool || !hist) {
        return { faltando: [!painel && 'painel', !pool && 'draw-pool', !hist && 'draw-hist'].filter(Boolean) };
      }
      const sobra = (el) => el.scrollHeight - el.clientHeight;
      return {
        pool: sobra(pool), hist: sobra(hist), painel: sobra(painel),
        histRola: /auto|scroll/.test(getComputedStyle(hist).overflowY),
        poolRola: /auto|scroll/.test(getComputedStyle(pool).overflowY),
        // O HISTÓRICO QUEBRA EM LINHAS: era uma fileira que rolava de lado, e
        // numa coluna de ~160px uma rifa de vinte nomes virava um trilho.
        histLinhas: getComputedStyle(hist).flexWrap,
        histDeLado: hist.scrollWidth - hist.clientWidth,
      };
    });
    checar(dentro.pool > 2 && dentro.hist > 2 && dentro.poolRola && dentro.histRola,
      'M · com conteúdo demais as DUAS caixas rolam POR DENTRO — a lista de opções e '
      + 'os já sorteados, cada uma no próprio scroll', JSON.stringify(dentro));
    checar(dentro.painel <= 2,
      'M · e o PAINEL não ganha rolagem nenhuma nessa tela: um scroller dentro de '
      + 'outro é o gesto que não se sabe para quem vai', JSON.stringify(dentro));
    checar(dentro.histLinhas === 'wrap' && dentro.histDeLado <= 2,
      'M · e os já sorteados QUEBRAM em linhas em vez de rolar de lado: na coluna da '
      + 'esquerda, de ~160px, uma rifa de vinte nomes virava um trilho que se percorre '
      + 'de dedo', JSON.stringify(dentro));

    // ---- E NA JANELA QUE NÃO CABE ELE ROLA, NUNCA RECORTA ----
    //
    // É a metade que impede alguém de "consertar" as asserções acima com um
    // `overflow: hidden` no painel: com o piso das duas caixas somando mais que
    // a janela, quem cede é o painel — e ceder quer dizer ROLAR. A escolha é a
    // mesma, escrita e medida, do `.misc-panel--chrono` na v1.8.92: *"rolar é o
    // desfecho honesto de uma janela que não cabe; recortar é a versão calada
    // do mesmo problema"*. Recortado, o que some é o campo de legenda —
    // inalcançável, e sem nada dizendo por quê.
    //
    // A CÉLULA É 360×700 COM A RAIZ EM 1,25×, e ela foi MEDIDA: nos 412×892 dos
    // blocos acima o painel não rola um pixel nessa mesma escala (0 contra 74),
    // e afirmar "não recorta" ali passaria com e sem `hidden`. (Era 360×740 até a
    // v1.13.3: o segmentado Número · Texto saiu do topo do painel e devolveu a
    // altura dele — ali o painel passou a CABER, MEDIDO 0px de sobra, e a asserção
    // virou tautologia. A 360×700 sobram 52px.)
    await pg.setViewportSize({ width: 360, height: 700 });
    await pg.waitForTimeout(200);
    const punitiva = await pg.evaluate(async (e) => {
      const z = (ms) => new Promise((f) => setTimeout(f, ms));
      document.documentElement.style.fontSize = (16 * e) + 'px';
      refreshDiversos(); await z(300);
      const painel = document.querySelector('.misc-panel--draw');
      const cs = getComputedStyle(painel);
      return {
        rola: painel.scrollHeight - painel.clientHeight,
        oy: cs.overflowY,
        altura: Math.round(painel.getBoundingClientRect().height),
      };
    }, 1.25);
    checar(punitiva.rola > 2 && punitiva.oy !== 'hidden' && punitiva.oy !== 'clip',
      'M · e a 360px com a raiz em 1,25× o painel do Sorteio ROLA em vez de RECORTAR ('
      + punitiva.rola + 'px de sobra, `overflow-y: ' + punitiva.oy + '`) — a mesma '
      + 'escolha do painel do Tempo na v1.8.92. Com `hidden` o que some é o campo de '
      + 'legenda, inalcançável e sem nada dizendo por quê', JSON.stringify(punitiva));
    await pg.evaluate(async () => {
      document.documentElement.style.fontSize = '';
      draw.pool = ['Maria', 'João', 'Ana']; draw.used = []; draw.value = null;
      refreshDiversos();
      await new Promise((f) => setTimeout(f, 250));
    });
    await pg.setViewportSize({ width: 412, height: 892 });
    await pg.waitForTimeout(200);

    // ---- AS DUAS COLUNAS NÃO GANHAM UM EIXO HORIZONTAL ----
    //
    // A CÉLULA É MEDIDA, E NÃO ESCOLHIDA POR BOM SENSO. `min-width: 0` nas duas
    // colunas parece "o vazamento clássico de flexbox" e a primeira escrita
    // deste bloco o afirmou a 360px × 1×, onde ele passa COM e SEM a linha —
    // tautologia. MEDIDO, o transbordo do painel sem a linha:
    //
    //   | largura | ×1 | ×1,25 | ×1,5 | ×2  |
    //   |---------|----|-------|------|-----|
    //   | 320px   |  0 |    21 |   89 | 232 |
    //   | 360px   |  0 |     0 |   49 | 192 |
    //   | 390px   |  0 |     0 |   19 | 162 |
    //   | 412px   |  0 |     0 |    0 | 140 |
    //
    // E o que ESTOURA não é o `<textarea>`: ele tem `width: 100%` e é o
    // ESMAGADO. Quem cresce é a coluna da ESQUERDA, cuja largura mínima
    // intrínseca é a do `<input>` da legenda — 198px a ×1, 247 a ×1,25, 296 a
    // ×1,5 — e ela empurra a de opções para 43px a 360×1,25, SEM rolagem
    // nenhuma que denuncie. Daí as DUAS asserções: a que mede a rolagem na
    // célula em que ela existe, e a que mede a IGUALDADE das colunas na célula
    // em que a quebra é muda.
    const trocarParaTexto = () => pg.evaluate(async () => {
      const b = document.getElementById('drawNumerosBtn');
      if (b && b.getAttribute('aria-pressed') === 'true') b.click();
      await new Promise((f) => setTimeout(f, 250));
    });
    const medirLargo = (escala) => pg.evaluate(async (e) => {
      document.documentElement.style.fontSize = (16 * e) + 'px';
      await new Promise((f) => setTimeout(f, 200));
      const painel = document.querySelector('.misc-panel');
      const corpo = document.getElementById('toolsBody');
      const cols = document.querySelector('.draw-cols');
      const col = [...document.querySelectorAll('.draw-col')];
      return {
        painel: painel.scrollWidth - painel.clientWidth,
        corpo: corpo.scrollWidth - corpo.clientWidth,
        cols: cols ? cols.scrollWidth - cols.clientWidth : -1,
        // A PROVA DE QUE O CENÁRIO É O CERTO: as duas colunas estão na tela.
        duas: col.length,
        larguras: col.map((c) => Math.round(c.getBoundingClientRect().width)),
      };
    }, escala);

    await pg.setViewportSize({ width: 360, height: 780 });
    await trocarParaTexto();
    const largo = await medirLargo(1.5);
    checar(largo.duas === 2 && largo.painel <= 0 && largo.corpo <= 0 && largo.cols <= 0,
      'M · a 360px com a raiz em 1,5× NADA ROLA DE LADO: um item flex nasce com '
      + '`min-width: auto`, e a coluna da esquerda leva um `<input>` de ~296px de '
      + 'largura mínima nessa escala — sem zerar o mínimo nas duas, elas somam mais '
      + 'que a tela (49px MEDIDOS) e a aba ganha um eixo que ela não tem',
      JSON.stringify(largo));
    const meio = await medirLargo(1.25);
    checar(meio.larguras.length === 2 && Math.abs(meio.larguras[0] - meio.larguras[1]) <= 1,
      'M · e a 360px × 1,25× as duas colunas continuam IGUAIS (`flex: 1` sobre um '
      + 'mínimo zerado): nessa célula não há rolagem que denuncie nada, e sem a linha '
      + 'a caixa de opções — que é a coluna que deveria ESTICAR — cai para 43px contra '
      + '247px da vizinha', JSON.stringify(meio));
    await pg.evaluate(() => { document.documentElement.style.fontSize = ''; });
    await pg.setViewportSize({ width: 412, height: 892 });
    await pg.waitForTimeout(150);
  }

  // ── N. AS DUAS LEGENDAS SE IDENTIFICAM POR DENTRO (v1.9.1) ──────────────
  //
  // Pedido do operador: *"caixa essa que a identificação e explicação ficara
  // dentro da caixa, não precisa do título legenda fora da caixa, aplique para
  // as outras caixas de legenda"*.
  //
  // Duas coisas falham calado. A primeira é a METADE: aplicar num provedor e
  // esquecer o outro deixa o app com duas linhas de legenda desenhadas
  // diferente — e era exatamente essa duplicação (a mesma linha escrita duas
  // vezes) que o `campoDeLegenda` veio fechar. A segunda é o NOME ACESSÍVEL:
  // tirar o `<span>` tira junto o rótulo do campo, e um `<input>` sem nome é
  // anunciado como "caixa de edição" e mais nada.
  //
  // E O MARCADOR É SÓ "Legenda (opcional)" DESDE A v1.9.2, nos dois provedores:
  // o exemplo de cada ferramenta ("ex: Início do culto", "ex: Sorteio dos
  // visitantes") era a metade que o campo estreito cortava de qualquer jeito —
  // escrevê-lo custava a leitura de todo mundo para servir ninguém. A asserção
  // é de IGUALDADE EXATA, e nos dois: um `startsWith` aprovaria o exemplo de
  // volta, que é justamente o que saiu.
  {
    const irPara = (nome) => pg.evaluate(async (n) => {
      abrirFerramentas();
      await new Promise((f) => setTimeout(f, 120));
      // A GRADE (v1.13.3): a ferramenta se abre pelo tile — o Tempo no modo em que está.
      abrirFerramenta({ Tempo: chrono.mode, Mensagens: 'msg', Sorteio: 'draw' }[n]);
      await new Promise((f) => setTimeout(f, 150));
    }, nome);
    const ler = () => pg.evaluate(() => {
      const inp = document.querySelector('.misc-panel .misc-row--legenda .misc-text');
      if (!inp) return { faltando: true, linhas: document.querySelectorAll('.misc-panel .misc-row').length };
      const row = inp.closest('.misc-row');
      return {
        // NENHUM rótulo fora da caixa — e a régua é a LINHA dela, não o painel:
        // o Sorteio tem outros `.misc-row-label` (os chips, os eixos), e varrer
        // o painel inteiro aprovaria a legenda com rótulo desde que alguém
        // tirasse um rótulo qualquer de outro lugar.
        rotuloFora: row.querySelectorAll('.misc-row-label').length,
        filhos: row.children.length,
        marcador: inp.placeholder,
        nome: inp.getAttribute('aria-label') || '',
        teclado: inp.dataset.teclado || '',
      };
    });

    await irPara('Tempo');
    const lt = await ler();
    await irPara('Sorteio');
    const ls = await ler();
    for (const [onde, r] of [['Tempo', lt], ['Sorteio', ls]]) {
      checar(r.rotuloFora === 0 && r.filhos === 1,
        'N · a legenda do ' + onde + ' não tem rótulo FORA da caixa — a linha tem um '
        + 'filho só', JSON.stringify(r));
      checar(r.marcador === 'Legenda (opcional)',
        'N · e o marcador é EXATAMENTE "Legenda (opcional)" (' + onde + '), sem o '
        + 'exemplo: ele era o fim da frase, que é o que o campo estreito corta — '
        + 'leitura cobrada de todo mundo para servir ninguém. A igualdade é exata '
        + 'porque um `startsWith` aprovaria o exemplo de volta',
        JSON.stringify(r.marcador));
      checar(!!r.nome && r.teclado !== 'desloca',
        'N · e o `aria-label` devolve o nome que o `<span>` dava, com o teclado '
        + 'SOBREPONDO como antes (' + onde + ')', JSON.stringify(r));
    }
    checar(lt.marcador === ls.marcador,
      'N · e os DOIS provedores dizem a MESMA coisa: o campo é UM (`campoDeLegenda`) e '
      + 'desde a v1.9.2 ele não recebe mais o exemplo de cada ferramenta — o parâmetro '
      + 'saiu, então não há a metade que se conserta num provedor e se esquece no '
      + 'outro', JSON.stringify([lt.marcador, ls.marcador]));
  }

  // ── O. O RÓTULO DO PRIMÁRIO NÃO TRANSBORDA A CAIXA (v1.9.1) ─────────────
  //
  // `.misc-project` tinha um degrau FIXO (`--fs-xl`), e a faixa passou a ter
  // CINCO filhos: dois quadrados à esquerda, o primário e os dois destinos. O
  // primário fica com o que SOBRA da largura, enquanto "Projetar no telão"
  // cresce com a raiz do sistema — e a caixa dele tem altura fixa
  // (`--quad-faixa`) e NENHUM `overflow: hidden` que denuncie o estouro. O que
  // sai por baixo do botão é a terceira linha do rótulo, à vista e sem clipe.
  //
  // O defeito é ANTERIOR ao lote (o Tempo ganhou os dois quadrados na v1.8.94) e
  // entra aqui porque a v1.9.1 dá ao Sorteio a MESMA faixa — de uma ferramenta
  // afetada para duas.
  //
  // A CÉLULA É ESCOLHIDA, NÃO ARBITRÁRIA: a 360×1× e a 430×1× o rótulo já cabia,
  // então essas duas passam com e sem o conserto — medi-las seria tautologia. A
  // que decide é **360px com a raiz em 1,25×**, e ali o transbordo medido antes
  // do conserto era de 26px sobre uma caixa de 48.
  //
  // E A ALTURA ÚNICA VAI NA MESMA CÉLULA (a regra da v1.8.61): é ela que o
  // estouro estava prestes a quebrar, e afirmá-la só na largura confortável
  // deixaria de fora exatamente o estado em que ela corre risco.
  {
    const irPara = (nome) => pg.evaluate(async (n) => {
      abrirFerramentas();
      await new Promise((f) => setTimeout(f, 120));
      // A GRADE (v1.13.3): a ferramenta se abre pelo tile — o Tempo no modo em que está.
      abrirFerramenta({ Tempo: chrono.mode, Mensagens: 'msg', Sorteio: 'draw' }[n]);
      await new Promise((f) => setTimeout(f, 150));
    }, nome);

    await pg.setViewportSize({ width: 360, height: 780 });
    // A ESCALA DO SISTEMA, no idioma dos outros oráculos daqui: a raiz em px.
    await pg.evaluate((e) => { document.documentElement.style.fontSize = (16 * e) + 'px'; }, 1.25);
    await pg.waitForTimeout(250);

    for (const onde of ['Tempo', 'Sorteio']) {
      await irPara(onde);
      const m = await pg.evaluate(async () => {
        // O Tempo precisa estar no CRONÔMETRO: no Relógio a célula da esquerda
        // leva os dois seletores, e é o par de quadrados que faz o primário
        // ficar com o resto.
        if (miscTool === 'chrono') { abrirFerramenta('stopwatch'); renderChronoEControles(); }
        if (miscTool === 'draw') { draw.kind = 'text'; draw.pool = ['Maria', 'João']; renderDiversos(); }
        await new Promise((f) => setTimeout(f, 200));
        const p = document.getElementById('miscProjectBtn');
        const faixa = document.querySelector('.misc-foot');
        if (!p || !faixa) return { faltando: !p ? 'miscProjectBtn' : 'misc-foot' };
        const cx = p.getBoundingClientRect();
        return {
          // O TRANSBORDO: o conteúdo pede mais altura do que a caixa tem. Sem
          // `overflow: hidden` ele não é recortado — ele SAI, e ninguém vê erro.
          transbordo: Math.round(p.scrollHeight - cx.height),
          alturaBotao: Math.round(cx.height),
          rotulo: p.textContent.trim(),
          // QUATRO CÉLULAS e CINCO BOTÕES: a da esquerda é um contêiner com os
          // dois quadrados dentro, e é a célula que a regra da altura conta.
          filhos: faixa.children.length,
          quadrados: faixa.querySelector('.misc-foot-esq').children.length,
          alturas: [...faixa.children].map((e) => Math.round(e.getBoundingClientRect().height)),
        };
      });
      checar(m.rotulo === 'Projetar no telão' && m.filhos === 4 && m.quadrados === 2,
        'O · o cenário é o que estoura: a faixa de ' + onde + ' tem CINCO botões em '
        + 'quatro células (os dois quadrados, o primário, os dois destinos) e o primário '
        + 'leva o rótulo inteiro — sem esta metade, uma faixa que perdesse um botão '
        + 'passaria pelo motivo errado', JSON.stringify(m));
      checar(m.transbordo <= 0,
        'O · e a 360px com a raiz em 1,25× o rótulo do primário NÃO TRANSBORDA a caixa '
        + '(' + onde + '): a altura é fixa e não há `overflow: hidden` que recorte — o '
        + 'que passa disso é a terceira linha saindo por baixo do botão, à vista',
        JSON.stringify(m));
      checar(m.alturas.length === 4 && new Set(m.alturas).size === 1,
        'O · e a faixa de ' + onde + ' continua com UMA ALTURA SÓ nessa mesma célula (a '
        + 'regra da v1.8.61) — é ela que o estouro estava prestes a quebrar, e afirmá-la '
        + 'só na largura confortável deixaria de fora o estado em que ela corre risco',
        JSON.stringify(m.alturas));
    }
  }

  // ── G. A GRADE DAS FERRAMENTAS (v1.13.3) ────────────────────────────────
  //
  // Pedido do operador: *"ao invés de usar tabs e sub tabs, use uma grade inicial
  // com todas as ferramentas prontas no primeiro toque … não separa por tempo,
  // sorteio e mensagens, mas já põe direto as subdivisões"*. O que se erra calado
  // aqui: a folha reabrir na última ferramenta (a regra é a de Configurações — toda
  // abertura começa na grade); o voltar do Android fechar a folha de dentro de uma
  // ferramenta em vez de devolver a grade; o tile de um modo do Tempo abrir o painel
  // no modo errado; e as leituras vivas (o ponto de "no ar", o número contando)
  // mentirem sobre o que está no ar.
  await pg.setViewportSize({ width: 412, height: 892 });
  await pg.evaluate(() => { document.documentElement.style.fontSize = ''; fecharFerramentas(); });
  await esperar(pg, () => toolsSheetEl.hidden);
  await pg.click('#toolsBtn');
  {
    const g = await pg.evaluate(() => {
      const tiles = [...document.querySelectorAll('#ferrGrade .ferr-tile')];
      const caixas = tiles.map((t) => t.getBoundingClientRect());
      const cfg = document.querySelector('.qs-grade .qs-tile.qs-on');
      return {
        ids: tiles.map((t) => t.dataset.ferr).join(','),
        nomes: tiles.map((t) => t.querySelector('.qs-titulo').textContent).join(','),
        // NA LISTA NÃO HÁ CABEÇALHO (v1.13.6): quem fecha é a seta na casa da porta.
        cabecalho: getComputedStyle(document.querySelector('#toolsSheet > .tools-head')).display,
        seta: getComputedStyle(document.getElementById('toolsFechar')).display,
        // A SETA DE VOLTAR À LISTA existe no DOM (v1.14.26), mas só aparece dentro
        // de uma ferramenta ABERTA PELA LISTA — aqui ela está escondida.
        voltar: (() => { const b = document.getElementById('toolsVoltar'); return !!b && !b.hidden; })(),
        pe: document.getElementById('toolsFoot').childElementCount,
        painel: !!document.querySelector('#toolsBody .misc-panel'),
        // UMA COLUNA, SEIS FILEIRAS, UMA ALTURA (a lista vertical da v1.13.4).
        fileiras: [...new Set(caixas.map((c) => Math.round(c.top)))].length,
        colunas: [...new Set(caixas.map((c) => Math.round(c.left)))].length,
        alturas: [...new Set(caixas.map((c) => Math.round(c.height)))].length,
        empilhadas: caixas.every((c, i) => !i || c.top >= caixas[i - 1].bottom - 0.5),
        // O TILE É O DE CONFIGURAÇÕES: a mesma tinta, o mesmo raio.
        bg: !!tiles.length && getComputedStyle(tiles[0]).backgroundColor === getComputedStyle(cfg).backgroundColor,
        raio: !!tiles.length && getComputedStyle(tiles[0]).borderRadius === getComputedStyle(cfg).borderRadius,
        // NA LISTA, A FOLHA TEM A LARGURA DA PORTA (v1.13.5).
        estreita: toolsSheetEl.classList.contains('estreita'),
      };
    });
    checar(g.ids === 'clock,stopwatch,timer,msg,draw,edicao'
      && g.nomes === 'Relógio,Cronômetro,Timer,Mensagens,Sorteio,Editar mídia',
      'G · a folha abre na GRADE: seis tiles, um por ferramenta (o editor de mídia é o último, v1.14.7; o Itinerário não é ferramenta, é opção do Cronograma), o tempo em cima e o texto embaixo', g);
    checar(g.cabecalho === 'none' && g.seta !== 'none' && g.voltar === false && g.pe === 0 && g.painel === false,
      'G · na lista NÃO HÁ CABEÇALHO (nem título, nem ✕), a seta de fechar está à vista, a seta de voltar está '
      + 'escondida (só existe dentro de uma ferramenta aberta pela lista) e nenhum painel está montado (v1.13.6)', g);
    checar(g.fileiras === 6 && g.colunas === 1 && g.alturas === 1 && g.empilhadas,
      'G · uma LISTA VERTICAL (v1.13.4): seis linhas empilhadas, uma coluna e uma altura só', g);
    checar(g.bg && g.raio, 'G · e o tile é o de Configurações: a mesma tinta e o mesmo raio', g);

    // O TOQUE NUM TILE: a ferramenta monta no ato, e a troca ANIMA (camada que sai).
    const t = await pg.evaluate(() => {
      document.getElementById('ferrTile_timer').click();
      const saindo = document.querySelector('#toolsSheet > .ferr-saindo');
      return {
        // E A FOLHA SE ALARGA ANIMANDO (v1.13.5): as bordas andam da porta até a
        // largura de sempre.
        alarga: toolsSheetEl.getAnimations().some((a) => a.effect && a.effect.getKeyframes()
          .some((k) => 'left' in k)),
        saindo: !!saindo,
        semIds: saindo ? saindo.querySelectorAll('[id]').length : -1,
        anima: document.getElementById('toolsBody').getAnimations().length > 0,
        painel: !!document.getElementById('chronoWrap'),
        modo: chrono.mode, tool: miscTool,
      };
    });
    checar(t.saindo && t.semIds === 0 && t.anima,
      'G · o toque ANIMA a troca: a grade sai numa camada por cima (sem ids) e o painel entra', t);
    checar(g.estreita && t.alarga,
      'G · e a folha, ESTREITA na lista, se ALARGA animando quando a ferramenta abre (v1.13.5)',
      { estreita: g.estreita, alarga: t.alarga });
    checar(t.painel && t.modo === 'timer' && t.tool === 'chrono',
      'G · e o tile do Timer abre o Tempo NO TIMER, no mesmo toque', t);
    const r = await esperar(pg, () => !document.querySelector('#toolsSheet > .ferr-saindo'), null, 3000);
    const d = await pg.evaluate(() => ({
      titulo: document.getElementById('toolsTitle').textContent,
      cabecalho: getComputedStyle(document.querySelector('#toolsSheet > .tools-head')).display,
      fechar: (() => { const x = document.getElementById('toolsClose').getBoundingClientRect(); return x.width > 0 && x.height > 0; })(),
      seta: getComputedStyle(document.getElementById('toolsFechar')).display,
      // A SETA VOLTA À LISTA (v1.14.26): a ferramenta veio do toque na linha, e a
      // saída do cabeçalho é ela — o ✕ dá lugar a ela e não aparece junto.
      voltar: (() => { const x = document.getElementById('toolsVoltar').getBoundingClientRect(); return x.width > 0 && x.height > 0; })(),
      // O ✕ DA ESQUERDA: a borda dele é a da barra, e ele não divide lugar com a seta.
      sair: (() => {
        const x = document.getElementById('toolsSair').getBoundingClientRect();
        const h = document.querySelector('#toolsSheet > .tools-head').getBoundingClientRect();
        return { visivel: x.width > 0 && x.height > 0, naEsquerda: Math.abs(x.left - h.left) <= 1,
          mesmaLinha: Math.abs((x.top + x.bottom) / 2 - (h.top + h.bottom) / 2) <= 2 };
      })(),
      // NO MESMO CANTO DO ✕ (v1.14.29): a borda DIREITA dela é a do ✕ do caminho
      // direto (comparada abaixo), e o glifo de voltar vai ESPELHADO — voltar
      // aqui é ir para a direita, o lado em que a folha encolhe.
      voltarD: Math.round(document.getElementById('toolsVoltar').getBoundingClientRect().right),
      voltarT: getComputedStyle(document.querySelector('#toolsVoltar .msym')).transform,
      fantasmas: document.querySelectorAll('#toolsSheet > .ferr-fantasma').length,
      run: !!document.getElementById('chronoRun'),
      grade: !!document.getElementById('ferrGrade'),
      segs: document.querySelectorAll('#toolsBody .misc-seg, #toolsBody .misc-tab').length,
      tituloCx: (() => { const q = document.getElementById('toolsTitle').getBoundingClientRect(); return Math.round(q.left + q.width / 2); })(),
      folhaCx: (() => { const q = toolsSheetEl.getBoundingClientRect(); return Math.round(q.left + q.width / 2); })(),
      // LARGA: as bordas da folha são as do `.list-body`, como sempre foram.
      larga: (() => {
        const q = toolsSheetEl.getBoundingClientRect(); const c = toolsSheetEl.parentElement.getBoundingClientRect();
        return !toolsSheetEl.classList.contains('estreita') && Math.abs(q.left - c.left) <= 1 && Math.abs(q.right - c.right) <= 1;
      })(),
    }));
    checar(r === true, 'G · e a camada que sai some no fim da animação', porque(r));
    checar(d.titulo === 'Timer' && d.cabecalho !== 'none' && !d.fechar && d.voltar && d.run && !d.grade && d.segs === 0,
      'G · dentro dela HÁ o cabeçalho, com o NOME da ferramenta e a SETA de voltar à lista (a ferramenta veio da '
      + 'lista), sem o ✕ da direita; a seta da lista some, o rodapé é o dela, e não há abas nem segmentos', d);
    checar(d.sair.visivel && d.sair.naEsquerda && d.sair.mesmaLinha,
      'G · e o ✕ de fechar tudo está à ESQUERDA do cabeçalho, na mesma linha', d.sair);
    checar(d.fantasmas === 0,
      'G · e os fantasmas da troca sumiram com ela', d);
    checar(d.voltarT === 'matrix(-1, 0, 0, 1, 0, 0)',
      'G · e o glifo da seta vai ESPELHADO — ela aponta para a direita, o lado em que a folha encolhe', d.voltarT);
    // O TÍTULO FICA NO CENTRO DA FOLHA LARGA (a seta divide a trilha da direita
    // com o ✕). Na lista ele encosta à esquerda da folha ESTREITA (v1.13.5),
    // então "parado entre as duas vistas" deixou de ser a pergunta — a folha muda
    // de largura.
    checar(Math.abs(d.tituloCx - d.folhaCx) <= 1 && d.larga,
      'G · dentro da ferramenta a folha é LARGA de novo (as bordas do `.list-body`) e o título fica no CENTRO dela',
      { d: d.tituloCx, folha: d.folhaCx, larga: d.larga });

    // DE VOLTA À LISTA: a SETA do cabeçalho devolve a grade (o mesmo destino do
    // voltar do Android, que usa o mesmo caminho).
    await pg.evaluate(() => document.getElementById('toolsVoltar').click());
    const rv = await esperar(pg, () => !!document.getElementById('ferrGrade') && !document.querySelector('.ferr-saindo')
      && !document.querySelector('#toolsSheet > .ferr-fantasma'), null, 3000);
    const vd = await pg.evaluate(() => ({
      cabecalho: getComputedStyle(document.querySelector('#toolsSheet > .tools-head')).display,
      seta: getComputedStyle(document.getElementById('toolsFechar')).display,
    }));
    checar(rv === true && vd.cabecalho === 'none' && vd.seta !== 'none',
      'G · a SETA do cabeçalho devolve a GRADE, sem cabeçalho e com a seta de fechar (e os fantasmas da troca somem)', { r: porque(rv), vd });

    // O VOLTAR DO ANDROID, ABERTA PELA LISTA: de dentro da ferramenta devolve a
    // grade (a folha continua aberta); da grade, fecha a folha.
    const b = await pg.evaluate(() => {
      abrirFerramenta('msg');
      const c1 = window.__avBack();
      const naGrade = !!document.getElementById('ferrGrade') && ferramentasAbertas()
        && !toolsSheetEl.classList.contains('saindo');
      const c2 = window.__avBack();
      return { c1, naGrade, c2, saindo: toolsSheetEl.classList.contains('saindo') };
    });
    checar(b.c1 === true && b.naGrade, 'G · o voltar do Android, na ferramenta aberta PELA LISTA, DEVOLVE A GRADE e não fecha a folha', b);
    checar(b.c2 === true && b.saindo, 'G · e da grade, o voltar fecha a folha', b);
    await esperar(pg, () => toolsSheetEl.hidden);

    // ABERTA DIRETO (a engrenagem, o tour): a saída é o ✕, e o voltar do Android
    // faz o mesmo — não há degrau de volta à lista, porque a lista nunca esteve lá.
    await pg.evaluate(() => abrirFerramenta('msg'));   // folha fechada → abre direto
    const dir = await pg.evaluate(() => {
      const v = document.getElementById('toolsVoltar').getBoundingClientRect();
      const x = document.getElementById('toolsClose').getBoundingClientRect();
      return { lista: ferrNaGrade, seta: v.width > 0, fechar: x.width > 0,
        sair: document.getElementById('toolsSair').getBoundingClientRect().width > 0,
        fecharD: Math.round(x.right),
        barraD: Math.round(document.querySelector('#toolsSheet .tools-head').getBoundingClientRect().right) };
    });
    checar(!dir.lista && !dir.seta && !dir.sair && dir.fechar,
      'G · aberta DIRETO (fora da lista), o cabeçalho mostra o ✕ e não a seta — os dois nunca aparecem juntos', dir);
    checar(Math.abs(d.voltarD - dir.fecharD) <= 1 && Math.abs(d.voltarD - dir.barraD) <= 1,
      'G · e a SETA e o ✕ disputam o MESMO canto: a borda direita é a mesma nos dois caminhos, encostada na da barra',
      { seta: d.voltarD, fechar: dir.fecharD, barra: dir.barraD });
    const dvol = await pg.evaluate(() => {
      const c = window.__avBack();
      return { c, saindo: toolsSheetEl.classList.contains('saindo') };
    });
    checar(dvol.c === true && dvol.saindo,
      'G · e o voltar do Android, na mesma porta, FECHA a folha como o ✕', dvol);
    await esperar(pg, () => toolsSheetEl.hidden);

    // O ✕ DA ESQUERDA, num toque: da ferramenta aberta pela lista, fecha a folha
    // sem passar pela lista.
    const sair = await pg.evaluate(() => {
      abrirFerramentas(); abrirFerramenta('msg');
      document.getElementById('toolsSair').click();
      return { saindo: toolsSheetEl.classList.contains('saindo'), lista: !!document.getElementById('ferrGrade') };
    });
    checar(sair.saindo && !sair.lista, 'G · o ✕ da esquerda fecha a folha direto, sem voltar à lista', sair);
    await esperar(pg, () => toolsSheetEl.hidden);

    // A FOLHA NÃO LEMBRA A ÚLTIMA FERRAMENTA: fechada de dentro do Sorteio, ela
    // reabre na grade (a regra de Configurações).
    await pg.evaluate(() => { abrirFerramenta('draw'); fecharFerramentas(); });
    await esperar(pg, () => toolsSheetEl.hidden);
    await pg.click('#toolsBtn');
    const m = await pg.evaluate(() => ({ grade: !!document.getElementById('ferrGrade'), draw: !!document.getElementById('drawWrap') }));
    checar(m.grade && !m.draw, 'G · fechada de dentro de uma ferramenta, a folha REABRE na grade', m);

    // REABRIR NO MEIO DA DESCIDA não é engolido (o toque antes voltava sem fazer nada).
    const re = await pg.evaluate(() => {
      fecharFerramentas(); abrirFerramentas();
      return { saindo: toolsSheetEl.classList.contains('saindo'), grade: !!document.getElementById('ferrGrade') };
    });
    await pg.waitForTimeout(400);
    const reDepois = await pg.evaluate(() => ferramentasAbertas());
    checar(!re.saindo && re.grade && reDepois, 'G · reabrir a folha enquanto ela desce a REABRE (o toque não é engolido)', { re, reDepois });

    // AS LEITURAS VIVAS. O ponto de "no ar" no tile de quem projeta — só nele.
    const ar = await pg.evaluate(() => {
      draw.kind = 'text'; draw.pool = ['Ana', 'Bia']; draw.used = []; draw.value = null;
      projectDraw();
      const vis = (id) => getComputedStyle(document.querySelector('#ferrTile_' + id + ' .ferr-no-ar')).display !== 'none';
      const out = { draw: vis('draw'), msg: vis('msg'), timer: vis('timer'),
        estado: document.getElementById('ferrTile_draw').dataset.estado,
        aria: document.getElementById('ferrTile_draw').getAttribute('aria-label') };
      hideDraw();
      out.depois = vis('draw');
      return out;
    });
    checar(ar.draw && !ar.msg && !ar.timer && ar.estado === 'no-ar' && /no telão/.test(ar.aria),
      'G · com o sorteio no ar, o tile do Sorteio (e só ele) leva o PONTO de "no ar", e o nome acessível diz', ar);
    checar(ar.depois === false, 'G · e tirado do ar, o ponto some', ar);

    // O TIMER CONTANDO MOSTRA O NÚMERO NO LUGAR DO NOME (v1.13.5; até a v1.13.4 ia
    // à direita dele — na largura da porta os dois não cabem): o ícone fica, e o
    // número ANDA com a lista à vista.
    const c1 = await pg.evaluate(() => {
      abrirFerramenta('timer'); chronoSetDuration(300000); chronoStart();
      voltarAGradeDeFerramentas();
      const t = document.getElementById('ferrTile_timer');
      const l = t.querySelector('.ferr-leitura').getBoundingClientRect();
      const n = t.querySelector('.qs-titulo').getBoundingClientRect();
      const sp = t.querySelector('.ferr-leitura');
      return { contando: t.classList.contains('contando'), leitura: sp.textContent,
        svg: getComputedStyle(t.querySelector('svg')).display,
        noLugar: l.width > 0 && n.width === 0 && sp.scrollWidth <= sp.clientWidth,
        outro: document.getElementById('ferrTile_stopwatch').classList.contains('contando') };
    });
    await pg.waitForTimeout(1300);
    const c2 = await pg.evaluate(() => document.querySelector('#ferrTile_timer .ferr-leitura').textContent);
    checar(c1.contando && /^0[45]:\d\d$/.test(c1.leitura) && c1.svg !== 'none' && c1.noLugar && !c1.outro,
      'G · com o Timer contando, a linha do Timer mostra o NÚMERO no lugar do nome, inteiro, e o ícone fica (e só ela conta)', c1);
    checar(c2 !== c1.leitura, 'G · e o número ANDA com a grade à vista', { antes: c1.leitura, depois: c2 });
    // ABRIR OUTRA FERRAMENTA NÃO PARA A CONTAGEM (a regra do segmento de antes, que valia para o Tempo inteiro): o
    // Timer segue contando por baixo do painel de Mensagens — quem para a contagem é o painel dele, não a troca.
    const it = await pg.evaluate(() => {
      document.getElementById('ferrTile_msg').click();
      return { tool: miscTool, correndo: chrono.running, modo: chrono.mode, painel: !!document.getElementById('msgWrap') };
    });
    checar(it.tool === 'msg' && it.painel && it.correndo && it.modo === 'timer',
      'G · o tile de Mensagens abre o painel e NÃO para o Timer que estava contando', it);
    const p = await pg.evaluate(() => {
      voltarAGradeDeFerramentas(); chronoPause();
      return document.getElementById('ferrTile_timer').classList.contains('contando');
    });
    checar(p === false, 'G · pausado, o tile volta ao nome (o número congelado é o painel que diz)', p);
    // DEPOIS DE OUTRA FERRAMENTA, um tile do Tempo volta às ROLETAS (o painel é escrito pelo tile).
    const rel = await pg.evaluate(() => {
      chronoReset();
      document.getElementById('ferrTile_clock').click();
      return { tool: miscTool, modo: chrono.mode, roletas: !!document.getElementById('chronoRoletas'),
        msg: !!document.getElementById('msgWrap') };
    });
    checar(rel.tool === 'chrono' && rel.modo === 'clock' && rel.roletas && !rel.msg,
      'G · e depois de Mensagens o tile do Relógio abre as ROLETAS no Relógio — o painel é escrito pelo tile', rel);
    await pg.evaluate(() => voltarAGradeDeFerramentas());

    // SEM MOVIMENTO, a troca assenta no ato: nenhuma camada.
    await pg.emulateMedia({ reducedMotion: 'reduce' });
    const rm = await pg.evaluate(() => {
      document.getElementById('ferrTile_msg').click();
      return { saindo: !!document.querySelector('.ferr-saindo'), anima: document.getElementById('toolsBody').getAnimations().length,
        painel: !!document.getElementById('msgWrap') };
    });
    await pg.emulateMedia({ reducedMotion: null });
    checar(!rm.saindo && rm.anima === 0 && rm.painel,
      'G · com `prefers-reduced-motion` a troca não anima: a ferramenta aparece no ato', rm);
    await pg.evaluate(() => voltarAGradeDeFerramentas());
  }

  // ── V. A LISTA VERTICAL (v1.13.4) ────────────────────────────────────────
  //
  // Pedido do operador: *"ao invés de uma grade, faça apenas uma lista vertical …
  // aproveitando e distribuindo toda a altura disponível para esses 6 itens. Use o
  // icone a esquerda e texto a direita"*. O que se erra calado: a lista deixar sobra
  // embaixo (ou rolar, no celular pequeno, onde o corpo da folha mede ~190px); o
  // ícone ir para cima do nome; e a linha encolher abaixo do piso de toque (`--hit`,
  // 34px) para caber.
  //
  // E DESDE A v1.13.5 A LISTA NÃO ROLA EM CÉLULA NENHUMA, e ela tem a LARGURA DA
  // PORTA. Pedido do operador: *"verifique em telas menores, para garantir que essa
  // janela de ferramentas não necessite de scroll, mas sim tenha seus botões
  // encolhidos verticalmente para caber de forma correta"*. A folha estreita cede
  // o recuo e o vão do cabeçalho; onde nem assim seis pisos cabem (só a 360×600
  // com a fonte do sistema em 1,3× — com a faixa do Itinerário fora do caminho,
  // desde a v1.14.34, a 360×640 eles cabem até a 1,3×), a linha mede a SEXTA
  // PARTE do corpo — a exceção NOMEADA do `geometria.mjs`.
  // REVERSÕES: `min-height: var(--hit)` na linha (o piso de antes) — a célula de
  // 360×600 · 1,3× volta a rolar; e o recuo do cabeçalho de volta a `.5rem .7rem .6rem` —
  // a de 1,25× passa a ficar abaixo do piso.
  // A QUARTA COLUNA É A EXCEÇÃO: a célula em que seis pisos NÃO cabem (360×600 com a fonte em 1,3× — a
  // premissa abaixo confere que ela de fato não cabe, senão o ramo da exceção não seria exercido).
  //
  // E DESDE A v1.13.6 A LISTA NÃO TEM CABEÇALHO: quem fecha é a SETA, no retângulo
  // exato da porta (±1px, nas quatro bordas), e as MARGENS cresceram com a letra um
  // pouco menor. As réguas relativas são contra os números da v1.13.5, que estão
  // escritos aqui porque a pergunta é "cresceu?": o recuo de DENTRO da linha era
  // `--sp-4` e passou a `--sp-6`; o de FORA (linha × folha) era `--sp-2` e passou a
  // `--sp-4`; e o corpo do nome tinha o teto `--fs-4xl` e passou a `--fs-3xl`.
  // REVERSÕES: os três números de volta no CSS — reprova a régua de cada um; a seta
  // dentro do recuo da folha (`left`/`right` em `--sp-4`) — reprova a régua do
  // retângulo; o cabeçalho de volta à lista — reprova a régua dele. (A ALTURA e a
  // BASE lidas da porta são defesa: em todas estas células a porta mede 42px, o
  // mesmo `--hit-foot` da falha aberta, e a base dela é a do `.list-body`.)
  // A LETRA DA v1.13.5, MEDIDA em cada célula (o último número é ela): na tela
  // estreita o corpo já era o teto da LARGURA, abaixo do `--fs-4xl`, e só a
  // comparação com o número daquela versão diz que ele encolheu ali também.
  for (const [w, h, raiz, excecao, letraAntes] of [[430, 900, '', false, 20], [412, 892, '', false, 20],
    [360, 640, '', false, 15.9], [360, 640, '20px', false, 14.2],
    [360, 640, '20.8px', false, 13.7], [360, 600, '20.8px', true, 13.7]]) {
    await pg.setViewportSize({ width: w, height: h });
    await pg.evaluate((r) => { document.documentElement.style.fontSize = r; fecharFerramentas(); }, raiz);
    await esperar(pg, () => toolsSheetEl.hidden);
    await pg.evaluate(() => abrirFerramentas());
    const r = await esperar(pg, () => {
      const f = document.getElementById('toolsSheet');
      return !!document.getElementById('ferrGrade') && f.getAnimations().every((a) => a.playState !== 'running');
    }, null, 3000);
    const v = await pg.evaluate(() => {
      const corpo = document.getElementById('toolsBody');
      const cr = corpo.getBoundingClientRect();
      const linhas = [...document.querySelectorAll('#ferrGrade .ferr-tile')].map((t) => {
        const b = t.getBoundingClientRect();
        const ic = t.querySelector('svg').getBoundingClientRect();
        const nm = t.querySelector('.qs-titulo');
        const nr = nm.getBoundingClientRect();
        return { top: b.top, bottom: b.bottom, h: b.height,
          iconeAEsquerda: ic.right <= nr.left + 0.5 && Math.abs((ic.top + ic.bottom) / 2 - (nr.top + nr.bottom) / 2) < 3,
          nomeInteiro: nm.scrollWidth <= nm.clientWidth };
      });
      const f = toolsSheetEl.getBoundingClientRect();
      const p = document.getElementById('toolsBtn').getBoundingClientRect();
      const sr = document.getElementById('toolsFechar').getBoundingClientRect();
      const raiz = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const t0 = document.querySelector('#ferrGrade .ferr-tile');
      const t0r = t0.getBoundingClientRect();
      const rem = (v) => parseFloat(v) * raiz;
      const tok = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
      return {
        n: linhas.length,
        // A SOMA DAS LINHAS (com os vãos) É O CORPO: do topo da primeira à base da última.
        topo: linhas.length ? linhas[0].top - cr.top : -1,
        base: linhas.length ? cr.bottom - linhas[linhas.length - 1].bottom : -1,
        alturas: linhas.map((l) => +l.h.toFixed(2)),
        // O VÃO ENTRE AS LINHAS, que é também a margem de cima e a de baixo (v1.13.6).
        vao: linhas.length > 1 ? +(linhas[1].top - linhas[0].bottom).toFixed(2) : -1,
        icones: linhas.every((l) => l.iconeAEsquerda), nomes: linhas.every((l) => l.nomeInteiro),
        rola: corpo.scrollHeight - corpo.clientHeight,
        corpo: +cr.height.toFixed(1),
        piso: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hit')),
        bordas: [+(f.left - p.left).toFixed(2), +(f.right - p.right).toFixed(2)],
        cabecalho: getComputedStyle(document.querySelector('#toolsSheet > .tools-head')).display,
        // A SETA NO RETÂNGULO DA PORTA, nas quatro bordas.
        seta: [sr.left - p.left, sr.right - p.right, sr.top - p.top, sr.bottom - p.bottom].map((x) => +x.toFixed(2)),
        setaRotulo: document.getElementById('toolsFechar').getAttribute('aria-label'),
        // AS TRÊS MARGENS, e o teto da letra — contra os valores da v1.13.5.
        dentro: parseFloat(getComputedStyle(t0).paddingLeft), dentroAntes: rem(tok('--sp-4')),
        fora: +(t0r.left - f.left).toFixed(2), foraAntes: rem(tok('--sp-2')),
        letra: parseFloat(getComputedStyle(t0.querySelector('.qs-titulo')).fontSize),
        tetoAntes: rem(tok('--fs-4xl')), tetoAgora: rem(tok('--fs-3xl')),
      };
    });
    const cel = w + '×' + h + (raiz ? ' (fonte ' + (parseFloat(raiz) / 16).toFixed(2).replace('.', ',') + '×)' : '');
    checar(r === true && v.n === 6 && Math.max(...v.alturas) - Math.min(...v.alturas) < 1,
      'V · [' + cel + '] seis linhas da mesma altura', { r: porque(r), v });
    checar(Math.abs(v.topo - v.vao) <= 1 && Math.abs(v.base - v.vao) <= 1 && v.rola <= 0,
      'V · [' + cel + '] e elas dividem a altura do corpo da folha, com a margem de cima e a de baixo iguais ao vão '
      + 'entre elas (' + v.vao + 'px), SEM ROLAR', v);
    // A 360×640 com a fonte em 1,25× seis pisos CABEM, e é a folha estreita cedendo o recuo e o vão do
    // cabeçalho que os faz caber (MEDIDO: com o recuo de antes a linha media 33,9px): ali a régua é o piso.
    if (excecao) {
      checar(v.corpo < 6 * v.piso,
        'V · [' + cel + '] (premissa) aqui seis pisos NÃO cabem — ' + v.corpo + 'px de corpo', v);
    }
    checar(excecao ? Math.min(...v.alturas) >= v.corpo / 6 - 0.5 : Math.min(...v.alturas) >= v.piso - 0.05,
      'V · [' + cel + '] e nenhuma abaixo do piso de toque (' + v.corpo + 'px de corpo)'
      + (excecao ? ' — aqui não cabem seis: a SEXTA parte do corpo, a exceção nomeada' : ''), v);
    checar(Math.abs(v.bordas[0]) <= 1 && Math.abs(v.bordas[1]) <= 1 && v.cabecalho === 'none',
      'V · [' + cel + '] e a folha tem as BORDAS DA PORTA (±1px), SEM cabeçalho (v1.13.6)', v);
    checar(v.seta.every((x) => Math.abs(x) <= 1) && v.setaRotulo === 'Fechar ferramentas',
      'V · [' + cel + '] e a SETA de fechar ocupa o retângulo EXATO da porta (±1px nas quatro bordas): '
      + JSON.stringify(v.seta), v);
    checar(v.dentro > v.dentroAntes + 0.5 && v.fora > v.foraAntes + 0.5,
      'V · [' + cel + '] as MARGENS cresceram: dentro da linha ' + v.dentro + 'px (era ' + v.dentroAntes
      + '), entre a linha e a folha ' + v.fora + 'px (era ' + v.foraAntes + ')', v);
    // v1.14.7 — A RÉGUA POR CÉLULA (`letraAntes`, medida com a fonte do RUNNER na
    // v1.13.5) não é portátil para a fonte desta máquina: ela reprova também no
    // commit anterior ao lote (era o §4 do `ACHADOS-EM-ABERTO`; migrou para o
    // `docs/RESIDUOS.md` em 2026-11-14). O que se exige
    // aqui é o que a decisão da v1.13.5 prometeu e não depende de fonte: a letra
    // cabe no TETO NOVO e é menor que o TETO ANTIGO (`--fs-4xl`).
    checar(v.letra <= v.tetoAgora + 0.05 && v.letra < v.tetoAntes - 0.3,
      'V · [' + cel + '] e a letra é um pouco MENOR: ' + v.letra + 'px, contra ' + letraAntes
      + ' na v1.13.5 (teto ' + v.tetoAgora + 'px, era ' + v.tetoAntes + ')', v);
    checar(v.icones && v.nomes, 'V · [' + cel + '] o ícone à ESQUERDA do nome, na mesma linha, e nenhum nome cortado', v);
  }
  await pg.setViewportSize({ width: 412, height: 892 });
  await pg.evaluate(() => { document.documentElement.style.fontSize = ''; });
  {
    // O TÍTULO DA FOLHA É O NOME DA FERRAMENTA ABERTA e, de volta à lista, "Ferramentas". O Itinerário não é
    // ferramenta (v1.14.32: é opção do Cronograma, a faixa `#itinBar`), então nada dele sobra aqui: nem o campo do
    // nome que tomava o título, nem a gaveta, o véu ou a lista.
    const tf = await pg.evaluate(() => {
      abrirFerramenta('draw');
      const cab = document.querySelector('#toolsSheet > .tools-head');
      const dentro = {
        titulo: document.getElementById('toolsTitle').textContent,
        visivel: !document.getElementById('toolsTitle').hidden && cab.getBoundingClientRect().height > 0,
        restos: ['itinTitulo', 'itinNome', 'itinGaveta', 'itinGavetaLista', 'itinVeu', 'itinLista']
          .filter((id) => document.getElementById(id)),
      };
      voltarAGradeDeFerramentas();
      return { dentro, fora: { titulo: document.getElementById('toolsTitle').textContent,
        visivel: !document.getElementById('toolsTitle').hidden } };
    });
    checar(tf.dentro.titulo === 'Sorteio' && tf.dentro.visivel && tf.dentro.restos.length === 0,
      'V · com uma ferramenta aberta o TÍTULO DA FOLHA é o nome dela, e nada do Itinerário-ferramenta (campo do nome, '
      + 'gaveta, véu, lista) sobrou na folha', tf);
    checar(tf.fora.titulo === 'Ferramentas' && tf.fora.visivel,
      'V · e de volta à lista o cabeçalho volta a dizer "Ferramentas"', tf);
  }

  // ── W. A PORTA VIRA SETA, E A TROCA NÃO FAZ A FOLHA PULAR (v1.13.6) ──────
  //
  // Pedido do operador: *"apenas para essa seção de lista de ferramentas, substitua
  // a barra de topo com o título 'ferramentas' e o botão de fechar, por um botão de
  // seta que ficara na base da lista, na exata posição onde originalmente fica o
  // botão de abrir ferramentas … (Remova o botão de retornar das abas de
  // ferramentas)"*. O retângulo é medido no bloco V; aqui, o que se erra calado:
  // a seta que não FECHA (um botão desenhado sem ouvinte); e a troca lista ↔
  // ferramenta em que o cabeçalho e a seta trocam de lugar MEXENDO NA FOLHA — a
  // caixa dela tem de ficar parada no eixo vertical em TODO quadro da animação
  // (só as bordas laterais andam), e quem sai esmaece como FANTASMA, sem toque.
  // REVERSÕES: o ouvinte da seta removido — reprova W1; os fantasmas desligados
  // (`saem` vazio) — reprova W2 nas duas direções.
  await pg.setViewportSize({ width: 412, height: 892 });
  await pg.evaluate(() => { document.documentElement.style.fontSize = ''; fecharFerramentas(); });
  await esperar(pg, () => toolsSheetEl.hidden);
  await pg.click('#toolsBtn');
  await esperar(pg, () => !!document.getElementById('ferrGrade') && toolsSheetEl.getAnimations().every((a) => a.playState !== 'running'), null, 3000);
  {
    await pg.click('#toolsFechar');
    const r = await esperar(pg, () => toolsSheetEl.hidden, null, 3000);
    checar(r === true, 'W1 · tocar na SETA da lista fecha a folha de Ferramentas', porque(r));

    await pg.click('#toolsBtn');
    await esperar(pg, () => !!document.getElementById('ferrGrade') && toolsSheetEl.getAnimations().every((a) => a.playState !== 'running'), null, 3000);
    // QUADRO A QUADRO, nos dois sentidos.
    const amostrar = (acao) => pg.evaluate(async (qual) => {
      const f0 = toolsSheetEl.getBoundingClientRect();
      if (qual === 'entra') document.getElementById('ferrTile_msg').click();
      else voltarAGradeDeFerramentas({ animar: true });
      const fant = [...toolsSheetEl.querySelectorAll(':scope > .ferr-fantasma')].map((n) => n.className);
      let pior = 0;
      let quadros = 0;
      const t0 = performance.now();
      await new Promise((ok) => {
        const passo = () => {
          const f = toolsSheetEl.getBoundingClientRect();
          pior = Math.max(pior, Math.abs(f.top - f0.top), Math.abs(f.bottom - f0.bottom));
          quadros++;
          if (performance.now() - t0 < 700) requestAnimationFrame(passo); else ok();
        };
        requestAnimationFrame(passo);
      });
      return { fant, pior: +pior.toFixed(2), quadros,
        sobra: toolsSheetEl.querySelectorAll(':scope > .ferr-fantasma, :scope > .ferr-saindo').length };
    }, acao);
    const ida = await amostrar('entra');
    checar(ida.fant.length === 1 && /tools-fechar/.test(ida.fant[0]) && ida.pior <= 0.5 && ida.sobra === 0,
      'W2 · lista → ferramenta: a SETA sai como fantasma, e a folha não anda no eixo vertical em nenhum quadro '
      + '(' + ida.quadros + ' quadros, pior ' + ida.pior + 'px)', ida);
    const volta = await amostrar('volta');
    checar(volta.fant.length === 1 && /tools-head/.test(volta.fant[0]) && volta.pior <= 0.5 && volta.sobra === 0,
      'W2 · ferramenta → lista: o CABEÇALHO sai como fantasma, e a folha também não anda '
      + '(' + volta.quadros + ' quadros, pior ' + volta.pior + 'px)', volta);
  }

  // ── S. UM SORTEIO SÓ, COM O TOGGLE "NÚMEROS" (v1.13.3) ──────────────────
  //
  // Pedido do operador: *"temos apenas um sorteio, o de texto, mas teremos um
  // toggle que preenche esse sorteio com números"*. O que se erra calado: ligar os
  // números APAGAR a lista que o operador digitou; o histórico de nomes sobreviver
  // à troca (e o "Não repetir" filtrar números por nomes); e o descritor que vai ao
  // telão — e o que as cenas guardadas trazem — mudar de forma.
  {
    const s1 = await pg.evaluate(async () => {
      draw.kind = 'text'; draw.pool = ['Ana', 'Bia', 'Caio']; draw.used = ['Ana']; draw.value = 'Ana';
      draw.min = 1; draw.max = 10; draw.noRepeat = true;
      await saveDrawPrefs();
      document.getElementById('ferrTile_draw').click();
      const n = document.getElementById('drawNumerosBtn');
      return {
        segs: document.querySelectorAll('#drawWrap .misc-seg, #drawWrap .misc-modes').length,
        chip: !!n && n.classList.contains('misc-chip'), press: n && n.getAttribute('aria-pressed'),
        lista: !!document.querySelector('.draw-col--dir > textarea.draw-pool'),
        titulo: document.getElementById('toolsTitle').textContent,
      };
    });
    checar(s1.segs === 0 && s1.chip && s1.press === 'false' && s1.lista && s1.titulo === 'Sorteio',
      'S · o Sorteio é UM painel: sem segmentado Número · Texto, com o chip "Números" desligado e a lista na direita', s1);
    const espiao = await pg.evaluate(() => {
      window.__cmds = [];
      const orig = AVDB.sendCommand;
      AVDB.sendCommand = (c) => { window.__cmds.push(JSON.parse(JSON.stringify(c))); return orig.call(AVDB, c); };
      projectDraw();
      return true;
    });
    const s2 = await pg.evaluate(async () => {
      document.getElementById('drawNumerosBtn').click();
      await new Promise((f) => setTimeout(f, 150));
      const p = await AVDB.getState('drawPrefs');
      const ult = window.__cmds.filter((c) => c.type === 'text' && c.mode === 'draw').pop();
      return {
        kind: draw.kind, used: draw.used.length, value: draw.value, pool: draw.pool.join('|'),
        press: document.getElementById('drawNumerosBtn').getAttribute('aria-pressed'),
        faixa: [...document.querySelectorAll('.draw-col--dir .draw-range input')].map((i) => i.value).join('-'),
        info: document.getElementById('drawInfo').textContent,
        gravado: p && p.kind, gravadoPool: p && p.pool.join('|'),
        telao: ult && ult.draw && ult.draw.kind, telaoFaixa: ult && ult.draw && (ult.draw.min + '-' + ult.draw.max),
      };
    });
    checar(espiao && s2.kind === 'number' && s2.press === 'true' && s2.faixa === '1-10' && s2.info === '10 de 10 restantes',
      'S · ligado, o MESMO sorteio passa a sortear a faixa De/Até (1–10), na coluna da direita', s2);
    checar(s2.pool === 'Ana|Bia|Caio' && s2.gravadoPool === 'Ana|Bia|Caio',
      'S · e a LISTA FICA — na memória e no que foi gravado: ligar os números não apaga o que o operador digitou', s2);
    checar(s2.used === 0 && s2.value === null && s2.gravado === 'number',
      'S · o histórico sai na troca ("12" e "Maria" não são o mesmo conjunto), e a escolha é gravada', s2);
    checar(s2.telao === 'number' && s2.telaoFaixa === '1-10',
      'S · com o sorteio no ar, o telão recebe o descritor de sempre (`kind: number`, a faixa)', s2);
    const s3 = await pg.evaluate(async () => {
      document.getElementById('drawNumerosBtn').click();
      await new Promise((f) => setTimeout(f, 150));
      hideDraw();
      return { kind: draw.kind, ta: (document.querySelector('textarea.draw-pool') || {}).value,
        faixa: !!document.querySelector('.draw-range') };
    });
    checar(s3.kind === 'text' && s3.ta === 'Ana\nBia\nCaio' && !s3.faixa,
      'S · desligado, a lista VOLTA como estava', s3);
    // AS CENAS GUARDADAS dos dois tipos continuam tocando pelo descritor de sempre.
    const s4 = await pg.evaluate(() => {
      projetarSorteioCue({ kind: 'number', min: 1, max: 60, label: 'Rifa' });
      const a = { kind: draw.kind, faixa: draw.min + '-' + draw.max, no: drawProjecting(),
        press: (document.getElementById('drawNumerosBtn') || {}).getAttribute && document.getElementById('drawNumerosBtn').getAttribute('aria-pressed') };
      projetarSorteioCue({ kind: 'text', pool: ['X', 'Y'] });
      const b = { kind: draw.kind, pool: draw.pool.join('|'), no: drawProjecting(),
        press: document.getElementById('drawNumerosBtn').getAttribute('aria-pressed') };
      hideDraw();
      return { a, b };
    });
    checar(s4.a.kind === 'number' && s4.a.faixa === '1-60' && s4.a.no && s4.a.press === 'true',
      'S · uma cena de sorteio de NÚMEROS guardada antes toca como tocava — e o painel mostra o chip ligado', s4);
    checar(s4.b.kind === 'text' && s4.b.pool === 'X|Y' && s4.b.no && s4.b.press === 'false',
      'S · e uma de TEXTO também', s4);
    await pg.evaluate(() => { voltarAGradeDeFerramentas(); });
  }

  checar(erros.length === 0, 'nenhum erro de página', erros);
} finally {
  await navegador.close();
  servidor.close();
}

if (falhas.length) {
  console.log('\n' + falhas.length + ' falha(s).');
  process.exit(1);
}
console.log('\nTodos passaram.');
