#!/usr/bin/env node
// Referências geradas independentemente com libqrencode 4.1.1:
// QRcode_encodeData(bytes, texto, 4, QR_ECLEVEL_L), modo byte, máscara 0.
// A ferramenta de referência não é dependência do app nem deste teste.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
const fonte = process.env.QR_FONTE || new URL('../app/src/main/assets/web/shared/qr-local.js', import.meta.url);
const contexto = vm.createContext({});
vm.runInContext(readFileSync(fonte, 'utf8'), contexto);
const qr = contexto.AVQrLocal;
assert.equal(typeof qr.matriz, 'function');
const casos = [
  ['http://192.168.43.1:8788/letras/', '5813d90b8e2d2462417fc19dff3a5ed9049a7bcf08ad3d610d7ae21982488972'],
  ['http://10.0.0.123:8788/letras/', '1bb455d3099b6a6e483b7b34c0a47fb36924b7f7fefc69f0c21402f88e5c5d87'],
  ['A'.repeat(78), '448ef2445c9847556269eb77637a871f6e734ff853db2c7b4ca25867a4778f7c'],
];
for (const [texto, esperado] of casos) {
  const m = qr.matriz(texto);
  assert.equal(m.length, 33);
  assert.ok(m.every((r) => r.length === 33 && r.every((v) => typeof v === 'boolean')));
  const bits = m.map((r) => r.map(Number).join('')).join('\n');
  assert.equal(createHash('sha256').update(bits).digest('hex'), esperado, 'matriz inteira coincide com referência independente');
  console.log('ok QR 4-L: ' + texto.slice(0, 40));
}
for (const texto of ['A'.repeat(79), 'http://exemplo/ação', 'http://x/\n', null]) {
  assert.throws(() => qr.matriz(texto), /inválido/);
}
for (const mascara of [-1, 8, 1.5, '0']) assert.throws(() => qr.matriz('http://10.0.0.1/', mascara), /inválida/);
console.log('ok QR: limites e entradas inválidas rejeitados');
