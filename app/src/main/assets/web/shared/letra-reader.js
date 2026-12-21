/* A mesma folha de letra no Controle e nos leitores: só DOM e texto, sem estado do culto. */
(function (global) {
  'use strict';
  function desenhar(el, titulo, estrofes, indice) {
    el.textContent = '';
    if (titulo && !estrofes.some((e) => e.capa)) {
      const cab = document.createElement('div');
      cab.className = 'lv-cab lv-cab--letra';
      cab.textContent = titulo;
      el.appendChild(cab);
    }
    estrofes.forEach((e, i) => {
      const row = document.createElement('div');
      row.className = 'lv-row lv-row--letra' + (e.capa ? ' lv-row--cover' : '');
      row.dataset.i = String(i);
      if (e.capa) row.textContent = titulo || '';
      else {
        if (e.rotulo) {
          const aux = document.createElement('div');
          aux.className = 'lv-aux'; aux.textContent = e.rotulo;
          row.appendChild(aux);
        }
        String(e.texto || '').split(/\n[ \t]*\n+/).map((b) => b.trim()).filter(Boolean).forEach((bloco) => {
          const txt = document.createElement('div');
          txt.className = 'lv-text'; txt.textContent = bloco;
          row.appendChild(txt);
        });
      }
      if (i === indice) row.classList.add('current');
      el.appendChild(row);
    });
  }
  function marcar(el, indice) {
    const prev = el.querySelector('.lv-row.current');
    if (prev) prev.classList.remove('current');
    const row = el.querySelector('.lv-row[data-i="' + indice + '"]');
    if (row) row.classList.add('current');
  }
  function acompanhar(el, suave) {
    const row = el.querySelector('.lv-row.current');
    if (row) el.scrollTo({ top: Math.max(0, row.offsetTop - (el.clientHeight - row.offsetHeight) / 2),
      behavior: suave ? 'smooth' : 'auto' });
  }
  const API = Object.freeze({ desenhar, marcar, acompanhar });
  global.AVLetraReader = API;
})(window);
