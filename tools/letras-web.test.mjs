// O Controle real publica só texto; o leitor real recebe SSE, sem ponte ou banco.
import { servirEstatico, abrirNavegador, esperarCortina, RAIZ_WEB, checar, falhas } from './arnes.mjs';
import fs from 'node:fs';
import { semRedeExterna } from './sem-rede.mjs';

let atual = { titulo: '', estrofes: [], indice: -1, estado: 'aguardando', revisao: 0 };
let cheio = false;
const clientes = new Set();
const publicar = (s) => { atual = s; for (const r of clientes) r.write('event: snapshot\ndata: ' + JSON.stringify(s) + '\n\n'); };
const servidor = servirEstatico(RAIZ_WEB, (req, res) => {
  // O aparelho serve a MESMA página na raiz (`LetrasContrato.estaticos`): é o endereço que se digita.
  if (req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(fs.readFileSync(RAIZ_WEB + '/letras/index.html')); return true;
  }
  if (req.url !== '/eventos') return false;
  if (cheio) { res.writeHead(503, { 'Retry-After': '3' }); res.end(); return true; }
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
  res.write('event: snapshot\ndata: ' + JSON.stringify(atual) + '\n\n');
  clientes.add(res); req.on('close', () => clientes.delete(res)); return true;
});
await new Promise((r) => servidor.listen(0, r));
const base = 'http://localhost:' + servidor.address().port;
const navegador = await abrirNavegador();
const erros = [];
try {
  const ctx = await navegador.newContext({ viewport: { width: 430, height: 900 }, hasTouch: true });
  await semRedeExterna(ctx);
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => erros.push(e.message));
  await pg.addInitScript(() => {
    window.__publicados = [];
    window.__servidor = { ativo: true, url: 'http://192.168.1.2:8788/letras/', via: 'wifi', leitores: 0,
      vias: [{ via: 'wifi', ip: '192.168.1.2' }, { via: 'ponto-de-acesso', ip: '192.168.43.1' }] };
    const resolver = (id, v) => setTimeout(() => window.__avResolve(id, v), 0);
    const B = {
      shellVersion: () => 99, role: () => 'controle', appVersion: () => 'teste',
      takeShare: (id) => resolver(id, ''), busPost() {}, otaConfirm() {},
      letrasEstado: (id) => resolver(id, window.__mudo ? null : window.__servidor),
      letrasLigar: (id, via) => { window.__viaPedida = via; window.__servidor.ativo = true; resolver(id, window.__servidor); },
      letrasDesligar: (id) => { window.__servidor.ativo = false; resolver(id, window.__servidor); },
      letrasPublicar: (id, json) => {
        const s = JSON.parse(json); window.__publicados.push(s);
        resolver(id, !window.__rejeitar || !s.estrofes.length);
      },
      displays: (id) => resolver(id, []), listFolder: (id) => resolver(id, []),
    };
    window.__AVBridge = new Proxy(B, { get(t, n) {
      if (n in t) return t[n];
      return (id) => { if (typeof id === 'string') resolver(id, null); };
    } });
  });
  await pg.goto(base + '/controle/', { waitUntil: 'domcontentloaded' });
  await esperarCortina(pg);
  await pg.waitForFunction(() => window.__publicados.length > 0);
  checar(await pg.evaluate(() => __publicados[0].estado === 'aguardando' && !__publicados[0].estrofes.length),
    'boot de WebView republica o vazio para servidor já ativo');
  await pg.evaluate(() => {
    window.__tempoLetra = 0; window.authoritativeTime = () => window.__tempoLetra;
    currentItem = { id: 'teste-letra', name: 'Hino completo', kind: 'audio', lyrics: [
      { cover: true, time: 0, text: 'Não deve repetir', imageOpfsPath: 'segredo-capa' },
      { time: 5, auxText: 'Estrofe 1', text: 'linha um\nlinha dois\n\nOutro parágrafo', imageOpfsPath: 'segredo' },
      { time: 10, text: 'Outra estrofe' },
    ], cifra: 'não transmite', blob: new Blob(['mídia']) };
    currentId = currentItem.id; midiaNoAr = true; playing = true;
    renderSlideNav();
  });
  await pg.waitForFunction(() => __publicados.at(-1).titulo === 'Hino completo');
  const snap = await pg.evaluate(() => __publicados.at(-1));
  checar(snap.estrofes.length === 3 && snap.estrofes[0].capa && snap.indice === 0
    && !JSON.stringify(snap).includes('segredo') && Object.keys(snap.estrofes[1]).sort().join() === 'capa,rotulo,texto',
    'íntegra/capa/índice preservados; whitelist exclui caminhos, tempo, cifras e mídia');
  const antes = await pg.evaluate(() => __publicados.length);
  await pg.evaluate(() => { for (let i = 0; i < 30; i++) renderSlideNav(); });
  await pg.waitForTimeout(600);
  checar(await pg.evaluate(() => __publicados.length) === antes, 'ticks idênticos são deduplicados');
  await pg.evaluate(() => { __tempoLetra = 7; setPlaying(false); });
  await pg.waitForFunction(() => __publicados.at(-1).estado === 'pausado' && __publicados.at(-1).indice === 1);
  checar(await pg.evaluate(() => __publicados.at(-1).estrofes.length === 3), 'pausa mantém a íntegra e seek acompanha o relógio');
  const pausado = await pg.evaluate(() => JSON.stringify(__publicados.at(-1)));
  await pg.evaluate(async () => {
    openLyricsPopup({ id: 'ensaio', name: 'Privado', kind: 'audio', lyrics: [{ text: 'segredo de ensaio' }] });
    await setView('wallpaper'); renderSlideNav();
  });
  await pg.waitForTimeout(400);
  checar(await pg.evaluate(() => JSON.stringify(__publicados.at(-1))) === pausado,
    'ensaio da Biblioteca e ocultar telão não alteram a letra pública');
  await pg.evaluate(() => {
    closeLyricsPopup(); lyricSession = { title: 'Avulsa', projecting: true, idx: 1,
      slides: [{ text: 'um' }, { text: 'dois' }] }; renderSlideNav();
  });
  await pg.waitForFunction(() => __publicados.at(-1).titulo === 'Avulsa');
  checar(await pg.evaluate(() => __publicados.at(-1).indice === 1 && __publicados.at(-1).estado === 'ao-vivo'),
    'avulsa usa índice manual sem time, mesmo sobre música pausada');
  await pg.evaluate(async () => { midiaNoAr = false; await stopClear(); });
  await pg.waitForFunction(() => __publicados.at(-1).estado === 'aguardando');
  checar(await pg.evaluate(() => !__publicados.at(-1).estrofes.length && !!currentItem), 'Parar limpa avulsa sem depender de apagar currentItem');
  await pg.evaluate(() => { midiaNoAr = true; playing = true; renderSlideNav(); });
  await pg.waitForFunction(() => __publicados.at(-1).estrofes.length === 3);
  await pg.evaluate(() => resetAfterEnd());
  await pg.waitForFunction(() => !__publicados.at(-1).estrofes.length);
  checar(true, 'fim natural limpa o leitor');
  await pg.evaluate(() => { midiaNoAr = true; __rejeitar = true; renderSlideNav(); });
  await pg.waitForFunction(() => __publicados.length > 2 && !__publicados.at(-1).estrofes.length && !!letrasFalhaPublicacao);
  checar(true, 'rejeição do shell publica vazio seguro, nunca deixa conteúdo anterior');
  await pg.evaluate(() => { __rejeitar = false; currentItem.lyrics = Array.from({ length: 201 }, () => ({ text: 'excesso' })); renderSlideNav(); });
  await pg.waitForFunction(() => letrasFalhaPublicacao.includes('limite'));
  checar(await pg.evaluate(() => !__publicados.at(-1).estrofes.length), 'acima de 200 estrofes limpa e avisa, sem truncar');
  await pg.evaluate(() => { abrirCast(); });
  checar(await pg.locator('#letrasQr path').count() > 0, 'Conexões mostra QR local');
  await pg.evaluate(() => { hostCastConn(true); });
  checar(await pg.locator('#simpleConn #letrasBtn').count() === 1, 'opção acompanha o nó movido ao Modo Fácil');
  checar(await pg.evaluate(() => !haDestinoDeProjecao()), 'leitores não contam como telão ou destino de projeção');
  await pg.evaluate(async () => { await alternarLetras(); });
  await pg.waitForFunction(() => !letrasEstado.ativo && letrasEstado.vias.length === 2);
  checar(await pg.locator('#letrasRedesGrupo').evaluate((e) => !e.hidden), 'seletor aparece com duas redes e servidor desligado');
  const vias = await pg.locator('#letrasRedes .cast-rede').allTextContents();
  checar(vias.join() === 'Wi-Fi,Ponto de acesso', 'seletor nomeia Wi-Fi e ponto de acesso com os valores reais do shell', vias.join(' · '));

  // O PADRÃO DA FOLHA: as peças e o movimento da transmissão, e o endereço dela junto do botão dela.
  const altura = () => pg.evaluate(() => document.getElementById('letrasLive').getBoundingClientRect().height);
  await pg.evaluate(() => { hostCastConn(false); castPopupEl.classList.add('open'); });
  await pg.waitForFunction(() => document.getElementById('letrasLive').getBoundingClientRect().height < 1);
  await pg.evaluate(() => alternarLetras());
  await pg.waitForFunction(() => document.getElementById('letrasLive').classList.contains('aberto'));
  checar(await pg.evaluate(() => document.getElementById('letrasLive').getAnimations()
    .some((a) => a.transitionProperty === 'grid-template-rows')), 'ligar faz o bloco CRESCER (transição), não saltar');
  await pg.waitForFunction(() => document.getElementById('letrasLive').getAnimations({ subtree: true }).length === 0);
  checar(await altura() > 200, 'e aberto ele mostra QR, endereço e contagem');
  checar(await pg.evaluate(() => window.__viaPedida) === '', 'sem escolha, a rede é decidida pelo shell (pedido vazio), como na transmissão');
  const pecas = await pg.evaluate(() => {
    const css = (s, k) => getComputedStyle(document.querySelector(s))[k];
    const antes = (a, b) => !!(document.querySelector(a).compareDocumentPosition(document.querySelector(b)) & 4);
    document.getElementById('castNetBtn').classList.add('ligado');
    const r = { fundo: css('#letrasBtn', 'backgroundColor') === css('#castNetBtn', 'backgroundColor'),
      cartao: css('#letrasLive .cast-addr', 'backgroundColor') === css('#castLive .cast-addr', 'backgroundColor')
        && css('#letrasLive .cast-addr', 'borderRadius') === css('#castLive .cast-addr', 'borderRadius'),
      url: css('#letrasUrl', 'color') === css('#castUrl', 'color') && document.getElementById('letrasUrl').tagName === 'SPAN'
        && document.getElementById('letrasUrl').textContent === 'http://192.168.1.2:8788',
      ordem: antes('#castNetBtn', '#castLive') && antes('#castLive', '#letrasBtn') };
    document.getElementById('castNetBtn').classList.remove('ligado');
    return r;
  });
  checar(Object.values(pecas).every(Boolean), 'botão, cartão e endereço são as peças da transmissão, e o bloco dela vem antes', JSON.stringify(pecas));
  // UMA RESPOSTA PERDIDA não é "app antigo": o botão de desligar e a publicação continuam.
  await pg.evaluate(async () => { window.__mudo = true; await lerLetras(); });
  checar(await pg.evaluate(() => letrasNoAr() && !document.getElementById('letrasBtn').disabled),
    'uma resposta nula da ponte não trava o botão nem derruba o estado');
  // A leitura que partiu ANTES do toque volta com a fotografia velha, e é descartada.
  await pg.evaluate(async () => { window.__mudo = false; await alternarLetras(); });
  await pg.waitForFunction(() => !letrasNoAr() && !letrasSondando);
  const corrida = await pg.evaluate(async () => {
    const real = AVNative.letrasEstado; let soltar;
    AVNative.letrasEstado = () => new Promise((r) => { soltar = r; });
    const leitura = lerLetras();
    AVNative.letrasEstado = real;
    await alternarLetras();
    soltar({ ativo: false, vias: [] }); await leitura;
    return letrasNoAr();
  });
  checar(corrida, 'leitura de estado anterior ao toque não desfaz o ligar');
  // SEM O RECURSO NO APK a ponte responde `null` desde a primeira leitura; e a pergunta segue aberta.
  await pg.evaluate(async () => { letrasEstado = null; window.__mudo = true; letrasSondando = false; await lerLetras(); });
  checar(await pg.evaluate(() => document.getElementById('letrasBtn').disabled
    && document.getElementById('letrasMsg').textContent.includes('Atualize')), 'APK sem o recurso: botão apagado e o que fazer');
  await pg.evaluate(async () => { window.__mudo = false; letrasSondando = false; await lerLetras(); });
  checar(await pg.evaluate(() => !document.getElementById('letrasBtn').disabled), 'e a primeira resposta boa o devolve');

  // Página pública, em outro contexto: nenhuma herança do Controle/DB.
  const leitorCtx = await navegador.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await semRedeExterna(leitorCtx);
  const leitor = await leitorCtx.newPage(), pedidos = [];
  leitor.on('request', (r) => pedidos.push(r.url()));
  leitor.on('pageerror', (e) => erros.push(e.message));
  publicar({ titulo: 'Hino remoto', estrofes: [
    { capa: true, texto: '', rotulo: '' },
    ...Array.from({ length: 30 }, (_, i) => ({ capa: false, rotulo: 'Estrofe ' + i,
      texto: i === 0 ? '<img src="/nao-carregar" onerror="alert(1)">\nlinha\n\nSegundo bloco' : 'Palavras para ler na tela do celular\nMais uma linha' })),
  ], indice: 1, estado: 'ao-vivo', revisao: 50 });
  await leitor.goto(base + '/letras/', { waitUntil: 'domcontentloaded' });
  await leitor.waitForSelector('.lv-row.current[data-i="1"]');
  checar(await leitor.locator('.lv-row').count() === 31 && await leitor.locator('.lv-row[data-i="1"] .lv-text').count() === 2
    && await leitor.locator('img').count() === 0, 'leitor recebe íntegra e parágrafos; HTML é texto, não mídia');
  checar(await leitor.evaluate(() => !window.AVDB && !window.AVNative && !window.createStage)
    && pedidos.every((u) => /^\/(letras\/|shared\/(tokens.css|letra-reader\.(js|css))|eventos)/.test(new URL(u).pathname)),
    'leitor independente não carrega Controle, DB, ponte, stage ou recursos externos', pedidos.join('\n'));
  await leitor.locator('#leitura').dispatchEvent('wheel', { deltaY: 400 });
  await leitor.locator('#leitura').evaluate((e) => { e.scrollTop = 700; });
  publicar({ ...atual, indice: 28, revisao: 51 });
  await leitor.waitForSelector('.lv-row.current[data-i="28"]');
  checar(await leitor.locator('#acompanhar').getAttribute('aria-pressed') === 'false'
    && await leitor.locator('#leitura').evaluate((e) => e.scrollTop < 900), 'scroll manual suspende follow, mas destaque continua');
  await leitor.locator('#acompanhar').click();
  await leitor.waitForFunction(() => document.getElementById('leitura').scrollTop > 2000);
  checar(true, 'Acompanhar ao vivo retoma e centraliza imediatamente');
  await leitor.locator('#mais').click(); await leitor.locator('#tema').click();
  const prefs = await leitor.evaluate(() => [getComputedStyle(document.documentElement).getPropertyValue('--lv-fonte'), document.documentElement.dataset.tema]);
  await leitor.reload({ waitUntil: 'domcontentloaded' });
  await leitor.waitForSelector('.lv-row.current[data-i="28"]');
  checar(await leitor.evaluate((p) => document.documentElement.style.getPropertyValue('--lv-fonte') === p[0].trim()
    && document.documentElement.dataset.tema === p[1], prefs), 'fonte/tema persistem localmente; entrada tardia recebe snapshot completo');
  await leitor.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await leitor.waitForSelector('.lv-row.current[data-i="28"]');
  checar(await leitor.evaluate(() => getComputedStyle(document.body).display === 'flex'), 'o endereço curto (só ip:porta) abre a mesma página, com folha e script');
  cheio = true; for (const c of clientes) c.end();
  await leitor.waitForFunction(() => document.getElementById('conexao').textContent.includes('50 leitores'));
  checar(true, '503 informa limite de 50 leitores');
  cheio = false; publicar({ titulo: '', estrofes: [], indice: -1, estado: 'aguardando', revisao: 0 });
  await leitor.waitForFunction(() => document.getElementById('conexao').textContent.includes('Conectado') && !document.querySelector('.lv-row'));
  checar(true, 'reconexão aceita revisão reiniciada e limpa a letra');
  await leitorCtx.close();
  checar(erros.length === 0, 'nenhum erro de página', erros.join('\n'));
} finally {
  await navegador.close();
  for (const c of clientes) c.end();
  servidor.close();
}
if (falhas.length) process.exitCode = 1;
