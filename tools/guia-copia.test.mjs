#!/usr/bin/env node
// ============================================================================
// A CÓPIA OFFLINE DO GUIA DE SONOPLASTIA (shell 93)
//
// O guia abre sem internet porque o app responde pela URL do site com uma cópia
// local. TRÊS listas dizem o que entra nela, em três linguagens — a do Gradle
// (o que vai no APK), a do `tools/guia-copia.mjs` (o que o site publica) e a do
// `GuiaCopia.kt` (o que o WebView intercepta). Este arquivo trava:
//  A. toda referência LOCAL do guia (`href`/`src`/`url()`) está na cópia — uma
//     captura nova fora dela apareceria quebrada só para quem está sem rede;
//  B. as três listas concordam, caminho a caminho;
//  C. o índice publicado passa na leitura do Kotlin (as mesmas expressões);
//  D. o `n` do índice é a MESMA conta do `versionCode` do APK;
//  E. o guia segue sem recurso externo que ele precise para abrir.
//
//   node tools/guia-copia.test.mjs
// ============================================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checar, falhas } from './checar.mjs';
import { arquivosDaCopia, indiceDaCopia } from './guia-copia.mjs';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ler = (p) => fs.readFileSync(path.join(RAIZ, p), 'utf8');
const guia = ler('site/sonoplastia/index.html');
const kt = ler('app/src/main/java/br/org/iasd/av/GuiaCopia.kt');
const gradle = ler('app/build.gradle.kts');
const copia = new Set(arquivosDaCopia());

// ===== A · as referências locais do guia =====
const refs = [...guia.matchAll(/(?:href|src|poster)\s*=\s*"([^"]+)"|url\(\s*['"]?([^'")]+)['"]?\s*\)/g)]
  .map((m) => m[1] || m[2])
  .filter((r) => !/^(#|data:|https?:|avguia:|mailto:|tel:|\$\{)/.test(r));
const locais = [...new Set(refs.map((r) => path.posix.normalize('sonoplastia/' + r.replace(/[?#].*$/, ''))))]
  .filter((r) => r !== './' && r !== '.' && r !== 'sonoplastia/');   // `../` é a página inicial do site
checar(locais.length >= 15, 'A · premissa: a varredura achou as referências locais do guia', locais.length);
const fora = locais.filter((r) => !copia.has(r));
checar(!fora.length, 'A · toda referência local do guia está na cópia offline', fora);

// ===== B · as três listas =====
const inclui = (gradle.match(/include\(([^)]*)\)/) || ['', ''])[1];
checar([...inclui.matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort().join() === 'icone.svg,sonoplastia/index.html,telas/320/*.webp',
  'B · o Gradle embarca a página, o ícone e as capturas de 320 — e só', inclui);
const captura = new RegExp('^(?:' + (kt.match(/CAPTURA = Regex\("([^"]+)"\)/) || ['', '(?!)'])[1].replace(/\\\\/g, '\\') + ')$');
const nomes = [(kt.match(/PAGINA = "([^"]+)"/) || [])[1], (kt.match(/ICONE = "([^"]+)"/) || [])[1]];
const recusados = [...copia].filter((c) => !nomes.includes(c) && !captura.test(c));
checar(!recusados.length, 'B · tudo o que o site publica na cópia passa na lista FECHADA do Kotlin (um nome fora dela reprovaria o índice inteiro no aparelho)', recusados);
checar(!captura.test('telas/320/../../index.html') && !captura.test('telas/biblia.webp') && !captura.test('index.html'),
  'B · e a lista do Kotlin não aceita `..`, outra pasta nem a página inicial');
const teto = Number((kt.match(/MAX_ARQUIVOS = (\d+)/) || [])[1]);
checar(copia.size < teto, 'B · a cópia cabe no teto do Kotlin', { arquivos: copia.size, teto });

// ===== C · o índice publicado =====
const texto = JSON.stringify(indiceDaCopia(101234));
const pares = [...texto.matchAll(/"([^"\\]*)"\s*:\s*"([^"\\]*)"/g)];
checar(pares.length === copia.size && pares.every((m) => copia.has(m[1]) && /^[0-9a-f]{64}$/.test(m[2])) && /"n"\s*:\s*101234\b/.test(texto),
  'C · o índice sai na forma que o `GuiaCopia.lerIndice` lê: `n` e um sha256 por caminho', texto.slice(0, 120));

// ===== D · a régua do `n` =====
const REGUA = /\$\(\(100000 \+ \$\(git rev-list --count HEAD\)\)\)/;
const pages = ler('.github/workflows/pages.yml');
checar(REGUA.test(ler('.github/workflows/apk.yml')) && REGUA.test(pages) && /fetch-depth: 0/.test(pages),
  'D · o `n` do índice e o `versionCode` do APK são a MESMA conta, e o `pages.yml` tem o histórico inteiro para fazê-la');
checar(pages.indexOf('guia-copia.mjs "$N"') > 0 && pages.indexOf('guia-copia.mjs "$N"') < pages.indexOf('upload-pages-artifact'),
  'D · e o índice é escrito antes de o site subir');
checar(!fs.existsSync(path.join(RAIZ, 'site/sonoplastia/copia.json')),
  'D · o `copia.json` não é versionado (no git ele envelheceria a cada edição do guia)');

// ===== E · o guia abre sozinho =====
const externos = [...guia.matchAll(/<(?:script|img|iframe|link|source|video|audio)\b[^>]*\b(?:src|href)\s*=\s*"(https?:[^"]+)"[^>]*>/g)]
  .filter((m) => !/rel="canonical"/.test(m[0])).map((m) => m[1]);
checar(!externos.length, 'E · o guia não carrega script, folha, fonte ou imagem de fora — com um, ele abriria torto sem internet', externos);

console.log(falhas.length ? '\n' + falhas.length + ' FALHA(S)' : '\nTodos passaram.');
process.exit(falhas.length ? 1 : 0);
