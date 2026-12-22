#!/usr/bin/env node
// ============================================================================
// AS PEÇAS DE TERCEIRO ESTÃO EM DIA? — a pergunta que ninguém fazia sozinho.
//
// O extrator do YouTube ficou quatro versões atrás sem nada avisar. Este
// arquivo lê a versão de cada peça no lugar em que ela é DECLARADA, pergunta à
// fonte qual é a última estável e escreve um relatório. Quem o roda todo mês e
// abre o aviso no GitHub é o `.github/workflows/dependencias.yml`.
//
// **ELE NÃO TROCA NADA.** Subir uma peça é um lote, com teste e, no caso do
// YouTube, um vídeo baixado no aparelho.
//
// ## O teto conferido (`CONFERIDAS`)
//
// Uma peça atrasada POR DECISÃO avisaria todo mês, e aviso que se repete deixa
// de ser lido. Ali fica a última versão que alguém já olhou e o porquê de não
// ter subido: só o que for MAIS NOVO que ela vira aviso; o resto aparece no
// relatório como "esperando de propósito".
//
//   node tools/dependencias.mjs          # o relatório
//
// Saída: 0 = nada novo · 3 = há novidade · 1 = alguma fonte não respondeu (o
// relatório diz qual; falha de consulta nunca se passa por "em dia").
// ============================================================================
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ler = (p) => fs.readFileSync(path.join(RAIZ, p), 'utf8');
const executar = promisify(execFile);

const JUNTO = 'as peças que montam o app sobem todas juntas, num lote só delas';
export const CONFERIDAS = {
  NewPipeExtractor: { ate: '0.27.2', porque: 'exige o Kotlin 2.5; de YouTube só traz a contagem dos Shorts' },
  'Android Gradle Plugin': { ate: '9.5.3', porque: JUNTO },
  Kotlin: { ate: '2.5.0', porque: JUNTO },
  Gradle: { ate: '9.9.4', porque: JUNTO },
  'androidx.core': { ate: '1.20.0', porque: JUNTO },
  'androidx.activity': { ate: '1.13.1', porque: JUNTO },
  'androidx.webkit': { ate: '1.18.0', porque: JUNTO },
  desugar_jdk_libs_nio: { ate: '2.1.5', porque: JUNTO },
  playwright: { ate: '1.66.1', porque: 'subir o pin pede repetir a campanha de determinismo (docs/BUILD.md)' },
};

// ---------- comparação ----------
const numeros = (v) => String(v).replace(/^v/, '').split('.').map((x) => parseInt(x, 10) || 0);
export function compara(a, b) {
  const x = numeros(a), y = numeros(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return Math.sign(d);
  }
  return 0;
}
/** A maior versão ESTÁVEL: só números e pontos, com ou sem o `v`. */
export function ultimaEstavel(versoes) {
  const ok = versoes.filter((v) => /^v?\d+(\.\d+)*$/.test(v));
  return ok.sort(compara).pop() || null;
}

// ---------- as fontes ----------
async function texto(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.text();
}
const maven = (base) => async (grupo, nome) => {
  const xml = await texto(`${base}/${grupo.replaceAll('.', '/')}/${nome}/maven-metadata.xml`);
  return [...xml.matchAll(/<version>([^<]+)</g)].map((m) => m[1]);
};
const google = maven('https://dl.google.com/dl/android/maven2');
const central = maven('https://repo1.maven.org/maven2');
const npm = async (nome) => [JSON.parse(await texto(`https://registry.npmjs.org/${nome}/latest`)).version];
// `git ls-remote`, e não a API: sem token e sem o teto de 60 pedidos por hora.
const tags = async (repo) => {
  const { stdout } = await executar('git', ['ls-remote', '--tags', '--refs', `https://github.com/${repo}`],
    { timeout: 30000, maxBuffer: 8 << 20 });
  return [...stdout.matchAll(/refs\/tags\/(\S+)/g)].map((m) => m[1]);
};

// ---------- o que este repositório declara ----------
export function declaradas() {
  const app = ler('app/build.gradle.kts'), raiz = ler('build.gradle.kts');
  const lock = JSON.parse(ler('package-lock.json')).packages;
  const acha = (t, re) => (t.match(re) || [])[1] || null;
  const lista = [
    ['NewPipeExtractor', acha(app, /NewPipeExtractor:v?([\d.]+)"/), () => tags('TeamNewPipe/NewPipeExtractor'), 'o download do YouTube'],
    ['pptx-renderer', acha(ler('app/src/main/assets/web/vendor/LEIA-ME.md'), /`@aiden0z\/pptx-renderer` ([\d.]+)/), () => npm('@aiden0z/pptx-renderer'), 'a leitura do PowerPoint'],
    ['androidx.core', acha(app, /core-ktx:([\d.]+)"/), () => google('androidx.core', 'core-ktx'), 'peça do Android'],
    ['androidx.activity', acha(app, /activity-ktx:([\d.]+)"/), () => google('androidx.activity', 'activity-ktx'), 'peça do Android'],
    ['androidx.webkit', acha(app, /webkit:webkit:([\d.]+)"/), () => google('androidx.webkit', 'webkit'), 'peça do Android'],
    ['desugar_jdk_libs_nio', acha(app, /desugar_jdk_libs_nio:([\d.]+)"/), () => google('com.android.tools', 'desugar_jdk_libs_nio'), 'peça do Android'],
    ['junit', acha(app, /junit:junit:([\d.]+)"/), () => central('junit', 'junit'), 'ferramenta de teste'],
    ['Android Gradle Plugin', acha(raiz, /com\.android\.application"\) version "([\d.]+)"/), () => google('com.android.application', 'com.android.application.gradle.plugin'), 'ferramenta que monta o app'],
    ['Kotlin', acha(raiz, /kotlin\.android"\) version "([\d.]+)"/), () => central('org.jetbrains.kotlin', 'kotlin-gradle-plugin'), 'ferramenta que monta o app'],
    ['Gradle', acha(ler('gradle/wrapper/gradle-wrapper.properties'), /gradle-([\d.]+)-bin/), async () => [JSON.parse(await texto('https://services.gradle.org/versions/current')).version], 'ferramenta que monta o app'],
    ['playwright', (lock['node_modules/playwright'] || {}).version || null, () => npm('playwright'), 'ferramenta de teste'],
    ['acorn', (lock['node_modules/acorn'] || {}).version || null, () => npm('acorn'), 'ferramenta de teste'],
  ].map(([nome, atual, buscar, papel]) => ({ nome, atual, buscar, papel }));

  // As actions: só o número MAIOR interessa — é o que o `@vN` declara.
  const usos = new Map();
  for (const f of fs.readdirSync(path.join(RAIZ, '.github/workflows'))) {
    for (const m of ler('.github/workflows/' + f).matchAll(/uses:\s*([\w.-]+\/[\w.-]+)(?:\/[\w./-]+)?@v(\d+)/g)) {
      const velho = usos.get(m[1]);
      if (!velho || +m[2] < +velho) usos.set(m[1], m[2]);
    }
  }
  for (const [repo, maior] of usos) {
    lista.push({
      nome: repo, atual: maior, papel: 'publicação automática',
      buscar: async () => (await tags(repo)).filter((t) => /^v\d+(\.\d+)*$/.test(t)).map((t) => t.split('.')[0]),
    });
  }
  return lista;
}

// ---------- o veredito ----------
export function classificar(atual, ultima, conferida) {
  if (compara(ultima, atual) <= 0) return 'em-dia';
  return conferida && compara(ultima, conferida.ate) <= 0 ? 'esperando' : 'nova';
}

export function relatorio(itens) {
  const linha = (i) => `| ${i.nome} | ${i.papel} | ${i.atual} | ${i.ultima} |`;
  const topo = '| peça | para que serve | no app | mais nova |\n|---|---|---|---|';
  const de = (v) => itens.filter((i) => i.veredito === v);
  const p = [];
  if (de('nova').length) p.push('### Saiu versão nova\n\n' + topo + '\n' + de('nova').map(linha).join('\n'));
  if (de('falhou').length) {
    p.push('### Não consegui consultar\n\n' + de('falhou').map((i) => `- ${i.nome}: ${i.erro}`).join('\n'));
  }
  if (de('esperando').length) {
    p.push('### Esperando de propósito\n\n' + de('esperando')
      .map((i) => `- ${i.nome} ${i.atual} → ${i.ultima}: ${CONFERIDAS[i.nome].porque}`).join('\n'));
  }
  p.push(`Em dia: ${de('em-dia').map((i) => i.nome).join(', ') || 'nenhuma'}.`);
  p.push('_Nada foi trocado. Para atualizar, peça numa sessão do Claude Code: "atualize as peças do aviso"._');
  return p.join('\n\n') + '\n';
}

async function principal() {
  const itens = await Promise.all(declaradas().map(async (i) => {
    try {
      if (!i.atual) throw new Error('não achei a versão declarada no repositório');
      const ultima = ultimaEstavel(await i.buscar());
      if (!ultima) throw new Error('a fonte respondeu sem nenhuma versão estável');
      const limpa = ultima.replace(/^v/, '');
      return { ...i, ultima: limpa, veredito: classificar(i.atual, limpa, CONFERIDAS[i.nome]) };
    } catch (e) {
      return { ...i, veredito: 'falhou', erro: String(e.message || e).split('\n')[0] };
    }
  }));
  process.stdout.write(relatorio(itens));
  if (itens.some((i) => i.veredito === 'falhou')) process.exitCode = 1;
  else if (itens.some((i) => i.veredito === 'nova')) process.exitCode = 3;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await principal();
