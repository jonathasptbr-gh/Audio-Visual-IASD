#!/usr/bin/env node
// O ÍNDICE DA CÓPIA OFFLINE DO GUIA — `{ n, arquivos: { caminho: sha256 } }`, o
// que o `pages.yml` publica em `sonoplastia/copia.json` e o `GuiaCopia.lerIndice`
// (Kotlin) lê. A lista é a mesma do `CopiarGuia` (`app/build.gradle.kts`) e do
// `GuiaCopia.permitido`; quem as mantém iguais é o `guia-copia.test.mjs`.
//
//   node tools/guia-copia.mjs <n> > site/sonoplastia/copia.json
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const SITE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'site');

export function arquivosDaCopia(site = SITE) {
  const capturas = fs.readdirSync(path.join(site, 'telas', '320')).filter((f) => f.endsWith('.webp')).sort();
  return ['sonoplastia/index.html', 'icone.svg', ...capturas.map((f) => 'telas/320/' + f)];
}
export function indiceDaCopia(n, site = SITE) {
  const arquivos = {};
  for (const c of arquivosDaCopia(site)) {
    arquivos[c] = createHash('sha256').update(fs.readFileSync(path.join(site, c))).digest('hex');
  }
  return { n, arquivos };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const n = Number(process.argv[2]);
  if (!Number.isInteger(n) || n < 1) { console.error('uso: node tools/guia-copia.mjs <n>'); process.exit(2); }
  process.stdout.write(JSON.stringify(indiceDaCopia(n)) + '\n');
}
