/* QR versão 4-L, modo byte ASCII: suficiente para o endereço IPv4 do leitor.
 * Sem rede, imagem remota ou dependência. Quiet zone: quatro módulos. */
(function (global) {
  'use strict';
  const N = 33, DADOS = 80, ECC = 20;
  function gf(a, b) {
    let r = 0;
    for (; b; b >>>= 1) { if (b & 1) r ^= a; a <<= 1; if (a & 256) a ^= 0x11d; }
    return r;
  }
  function codigo(texto) {
    if (typeof texto !== 'string' || texto.length > 78 || /[^\x20-\x7e]/.test(texto)) {
      throw new Error('Endereço local inválido para o QR.');
    }
    const bits = [];
    const por = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
    por(4, 4); por(texto.length, 8);
    for (const c of texto) por(c.charCodeAt(0), 8);
    por(0, Math.min(4, DADOS * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    const data = [];
    for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => a * 2 + b, 0));
    for (let i = 0; data.length < DADOS; i++) data.push(i % 2 ? 0x11 : 0xec);
    let gen = [1], potencia = 1;
    for (let i = 0; i < ECC; i++) {
      const prox = new Array(gen.length + 1).fill(0);
      gen.forEach((v, j) => { prox[j] ^= v; prox[j + 1] ^= gf(v, potencia); });
      gen = prox; potencia = gf(potencia, 2);
    }
    const resto = new Array(ECC).fill(0);
    for (const v of data) {
      const fator = v ^ resto.shift(); resto.push(0);
      for (let i = 0; i < ECC; i++) resto[i] ^= gf(gen[i + 1], fator);
    }
    return data.concat(resto);
  }
  const mascaras = [
    (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0,
    (x, y) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
    (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
    (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0,
    (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0,
  ];
  function matriz(texto, mascara = 0) {
    if (!Number.isInteger(mascara) || mascara < 0 || mascara > 7) throw new Error('Máscara QR inválida.');
    const bytes = codigo(texto);
    const m = Array.from({length: N}, () => Array(N).fill(false));
    const func = Array.from({length: N}, () => Array(N).fill(false));
    const fixo = (x, y, cor) => { if (x >= 0 && x < N && y >= 0 && y < N) { m[y][x] = !!cor; func[y][x] = true; } };
    for (let i = 0; i < N; i++) { fixo(6, i, i % 2 === 0); fixo(i, 6, i % 2 === 0); }
    for (const [cx, cy] of [[3, 3], [N - 4, 3], [3, N - 4]]) {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy)); fixo(cx + dx, cy + dy, dist !== 2 && dist !== 4);
      }
    }
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      fixo(26 + dx, 26 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
    const formato = () => {
      const dados = (1 << 3) | mascara;
      let resto = dados;
      for (let i = 0; i < 10; i++) resto = (resto << 1) ^ ((resto >>> 9) * 0x537);
      const v = ((dados << 10) | resto) ^ 0x5412;
      const bit = (i) => !!((v >>> i) & 1);
      for (let i = 0; i <= 5; i++) fixo(8, i, bit(i));
      fixo(8, 7, bit(6)); fixo(8, 8, bit(7)); fixo(7, 8, bit(8));
      for (let i = 9; i < 15; i++) fixo(14 - i, 8, bit(i));
      for (let i = 0; i < 8; i++) fixo(N - 1 - i, 8, bit(i));
      for (let i = 8; i < 15; i++) fixo(8, N - 15 + i, bit(i));
      fixo(8, N - 8, true);
    };
    formato();
    let pos = 0, cima = true;
    for (let direita = N - 1; direita >= 1; direita -= 2) {
      if (direita === 6) direita--;
      for (let v = 0; v < N; v++) {
        const y = cima ? N - 1 - v : v;
        for (let j = 0; j < 2; j++) {
          const x = direita - j;
          if (func[y][x]) continue;
          const cor = pos < bytes.length * 8 ? ((bytes[pos >>> 3] >>> (7 - (pos & 7))) & 1) !== 0 : false;
          m[y][x] = cor !== mascaras[mascara](x, y); pos++;
        }
      }
      cima = !cima;
    }
    return m;
  }
  function desenhar(svg, texto) {
    const m = matriz(texto), ns = 'http://www.w3.org/2000/svg';
    svg.replaceChildren(); svg.setAttribute('viewBox', '0 0 41 41');
    svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'QR Code para abrir a letra na rede local');
    const fundo = document.createElementNS(ns, 'rect');
    fundo.setAttribute('width', '41'); fundo.setAttribute('height', '41'); fundo.setAttribute('class', 'qr-fundo');
    const desenho = document.createElementNS(ns, 'path');
    const partes = [];
    m.forEach((linha, y) => linha.forEach((cor, x) => { if (cor) partes.push('M' + (x + 4) + ',' + (y + 4) + 'h1v1h-1z'); }));
    desenho.setAttribute('d', partes.join('')); desenho.setAttribute('class', 'qr-modulos');
    svg.setAttribute('shape-rendering', 'crispEdges'); svg.append(fundo, desenho);
  }
  global.AVQrLocal = Object.freeze({ matriz, desenhar });
})(typeof window !== 'undefined' ? window : globalThis);
