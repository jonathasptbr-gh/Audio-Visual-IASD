(function () {
  'use strict';
  const corpo = document.getElementById('leitura');
  const aviso = document.getElementById('conexao');
  const seguir = document.getElementById('acompanhar');
  const menos = document.getElementById('menos');
  const mais = document.getElementById('mais');
  const tema = document.getElementById('tema');
  let fonte = 1.4, claro = false, follow = true, assinatura = '', indice = -1, estado = 'aguardando';
  let tentativa = 0, controlador = null, repeticao = null, ultimoSinal = 0;
  try {
    const n = Number(localStorage.getItem('av.letras.fonte'));
    if (n >= .8 && n <= 3) fonte = n;
    claro = localStorage.getItem('av.letras.tema') === 'claro';
  } catch (_) { /* armazenamento indisponível: só esta leitura */ }
  function ajustes() {
    document.documentElement.style.setProperty('--lv-fonte', fonte + 'rem');
    document.documentElement.dataset.tema = claro ? 'claro' : 'escuro';
    tema.textContent = claro ? 'Escuro' : 'Claro';
    menos.disabled = fonte <= .8; mais.disabled = fonte >= 3;
    try { localStorage.setItem('av.letras.fonte', fonte); localStorage.setItem('av.letras.tema', claro ? 'claro' : 'escuro'); } catch (_) { }
    if (follow) requestAnimationFrame(() => AVLetraReader.acompanhar(corpo, false));
  }
  menos.addEventListener('click', () => { fonte = Math.max(.8, +(fonte - .2).toFixed(1)); ajustes(); });
  mais.addEventListener('click', () => { fonte = Math.min(3, +(fonte + .2).toFixed(1)); ajustes(); });
  tema.addEventListener('click', () => { claro = !claro; ajustes(); });
  function acompanhar(v) {
    follow = v;
    seguir.setAttribute('aria-pressed', String(v));
    seguir.textContent = v ? 'Acompanhando ao vivo' : 'Acompanhar ao vivo';
    if (v) AVLetraReader.acompanhar(corpo, false);
  }
  seguir.addEventListener('click', () => acompanhar(true));
  corpo.addEventListener('wheel', () => acompanhar(false), { passive: true });
  let toque = null;
  corpo.addEventListener('pointerdown', (e) => { toque = { x: e.clientX, y: e.clientY }; });
  corpo.addEventListener('pointermove', (e) => {
    if (toque && Math.hypot(e.clientX - toque.x, e.clientY - toque.y) > 5) acompanhar(false);
  }, { passive: true });
  window.addEventListener('pointerup', () => { toque = null; });
  corpo.addEventListener('pointercancel', () => { toque = null; });
  corpo.addEventListener('touchmove', () => acompanhar(false), { passive: true });
  corpo.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(e.key)) acompanhar(false);
  });
  function receber(s) {
    if (!s || typeof s.titulo !== 'string' || !Array.isArray(s.estrofes) || s.estrofes.length > 200
      || !['aguardando', 'ao-vivo', 'pausado'].includes(s.estado) || !Number.isInteger(s.indice)
      || s.indice < -1 || s.indice >= s.estrofes.length
      || !s.estrofes.every((e) => e && typeof e.texto === 'string' && typeof e.rotulo === 'string' && typeof e.capa === 'boolean')) throw new Error('Letra inválida');
    const chave = JSON.stringify([s.titulo, s.estrofes]);
    const mudou = chave !== assinatura;
    if (mudou) {
      assinatura = chave;
      AVLetraReader.desenhar(corpo, s.titulo, s.estrofes, s.indice);
      if (!s.estrofes.length) {
        const p = document.createElement('p'); p.textContent = 'Aguardando a letra.'; corpo.appendChild(p);
      }
      corpo.scrollTop = 0;
    } else if (s.indice !== indice) AVLetraReader.marcar(corpo, s.indice);
    if (follow && (mudou || s.indice !== indice)) requestAnimationFrame(() => AVLetraReader.acompanhar(corpo, !mudou));
    indice = s.indice; estado = s.estado;
    aviso.textContent = estado === 'pausado' ? 'Pausado — a letra continua disponível.'
      : estado === 'ao-vivo' ? 'Conectado · ao vivo' : 'Conectado · aguardando a letra';
    tentativa = 0;
  }
  async function conectar() {
    if (controlador) return;
    controlador = new AbortController();
    let vigia;
    const renovar = () => { ultimoSinal = Date.now(); clearTimeout(vigia); vigia = setTimeout(() => controlador && controlador.abort(), 40000); };
    renovar();
    let motivo = 'Sem conexão — tentando novamente. A letra abaixo pode estar desatualizada.';
    try {
      const r = await fetch('/eventos', { signal: controlador.signal, cache: 'no-store', credentials: 'omit' });
      if (r.status === 503) {
        motivo = '50 leitores conectados. Aguardando uma vaga…';
        throw new Error('limite');
      }
      if (!r.ok || !r.body) throw new Error('conexão');
      const leitor = r.body.getReader(), decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const parte = await leitor.read();
        if (parte.done) throw new Error('fim');
        renovar(); buffer += decoder.decode(parte.value, { stream: true });
        if (buffer.length > 262144) throw new Error('evento grande');
        let fim;
        while ((fim = buffer.indexOf('\n\n')) >= 0) {
          const evento = buffer.slice(0, fim); buffer = buffer.slice(fim + 2);
          const linhas = evento.split('\n');
          if (linhas.includes('event: snapshot')) receber(JSON.parse(linhas.filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('\n')));
        }
      }
    } catch (_) {
      aviso.textContent = motivo;
    } finally {
      clearTimeout(vigia);
      controlador.abort(); controlador = null;
      const espera = Math.min(15000, 1000 * 2 ** Math.min(tentativa++, 4));
      repeticao = setTimeout(conectar, espera);
    }
  }
  window.addEventListener('online', () => { if (!controlador) { clearTimeout(repeticao); conectar(); } });
  // Tela que acorda: o servidor fala no mínimo a cada 15 s, então um silêncio maior é conexão
  // morta com a letra velha na tela. Não espera o vigia, cujo relógio parou com o aparelho.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && controlador && Date.now() - ultimoSinal > 20000) controlador.abort();
  });
  window.addEventListener('pagehide', () => { clearTimeout(repeticao); if (controlador) controlador.abort(); });
  ajustes(); conectar();
})();
