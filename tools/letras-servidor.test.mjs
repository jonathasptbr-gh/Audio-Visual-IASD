import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const root = new URL('../', import.meta.url);
const ler = (p) => fs.readFileSync(new URL(p, root), 'utf8');
const kotlin = ler('app/src/main/java/br/org/iasd/av/NativeBridge.kt');
for (const nome of ['letrasLigar', 'letrasDesligar', 'letrasEstado', 'letrasPublicar']) {
  const corpo = kotlin.match(new RegExp(`fun ${nome}\\([^]*?\\n    \\}`))?.[0];
  assert.ok(corpo, nome);
  assert.match(corpo, /if \(h == null\).*resolve\(callId,/);
}
const texto = ler('app/src/main/assets/web/shared/native.js');
const semPonte = { addEventListener() {} };
vm.runInNewContext(texto, semPonte);
assert.equal(semPonte.AVNative, undefined);
const chamadas = [];
const w = {
  addEventListener() {}, setTimeout, clearTimeout,
  __AVBridge: {
    shellVersion: () => 92, role: () => 'controle', appVersion: () => 'teste',
    letrasLigar: (id, via) => { chamadas.push(via); w.__avResolve(id, { ativo: true, url: 'http://192.168.1.2:8788/', via, leitores: 0 }); },
    letrasDesligar: (id) => w.__avResolve(id, { ativo: false }),
    letrasEstado: (id) => w.__avResolve(id, { ativo: true, leitores: 50 }),
    letrasPublicar: (id, json) => { chamadas.push(JSON.parse(json)); w.__avResolve(id, true); },
  },
};
vm.runInNewContext(texto, w);
assert.equal((await w.AVNative.letrasLigar('wifi')).via, 'wifi');
assert.equal((await w.AVNative.letrasEstado()).leitores, 50);
const snapshot = { titulo: 'Hino', estrofes: [{ rotulo: '', texto: 'Olá', capa: true }], indice: 0, estado: 'ao-vivo', revisao: 1 };
assert.equal(await w.AVNative.letrasPublicar(snapshot), true);
assert.deepEqual(chamadas[1], snapshot);
assert.equal((await w.AVNative.letrasDesligar()).ativo, false);
const servidor = ler('app/src/main/java/br/org/iasd/av/LetrasServidor.kt');
assert.match(servidor, /EspelhoServidor.redeParaServir\(app\)/);
assert.doesNotMatch(servidor, /EspelhoPares|tapLan|\/saf\/|MediaSession/);
assert.match(servidor, /LetrasContrato\.Snapshot\(titulo = titulo, estrofes = estrofes,\s+indice = indice\.toInt\(\), estado = estado, revisao = revisao\)/);
assert.match(servidor, /\?\.newWakeLock\(android\.os\.PowerManager\.PARTIAL_WAKE_LOCK/);
assert.match(servidor, /soltarWake\(\)/);
assert.match(servidor, /\$\{LetrasContrato.PORTA\}\/letras\//);
const transporte = ler('app/src/main/java/br/org/iasd/av/LetrasTransporte.kt');
assert.match(transporte, /ArrayBlockingQueue<Runnable>\(300\)/);
assert.match(transporte, /removeOnCancelPolicy = true/);
assert.doesNotMatch(transporte, /Access-Control-Allow-Origin/);
assert.match(transporte, /monitor\.notifyAll\(\)/);
console.log('OK letras: ponte navegador/nativo, callbacks, payload, guardas host e fronteira isolada');
