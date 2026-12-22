// ============================================================================
// O AVISO DAS PEÇAS NÃO PODE DIZER "EM DIA" SEM TER OLHADO.
//
// `dependencias.mjs` lê a versão de cada peça por regex no arquivo que a
// declara. Se a linha mudar de forma, a peça some da conta — e um aviso que não
// vê uma peça é igual, por fora, a um aviso que a viu em dia. Sem rede: aqui se
// prova a LEITURA do repositório e o VEREDITO; a consulta às fontes só o
// workflow mensal faz.
//
//   node tools/dependencias.test.mjs      (Node puro)
// ============================================================================
import { readFileSync } from 'node:fs';
import { checar, falhas } from './checar.mjs';
import { compara, ultimaEstavel, classificar, declaradas, relatorio, CONFERIDAS } from './dependencias.mjs';

const ler = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

const itens = declaradas();
const semVersao = itens.filter((i) => !/^\d+(\.\d+)*$/.test(i.atual || '')).map((i) => i.nome);
checar(itens.length >= 20 && !semVersao.length,
  'TODA peça tem a versão ACHADA no arquivo que a declara', semVersao);

// Toda dependência do Gradle está na conta — uma nova que ninguém pôs aqui
// envelheceria calada, que é o defeito que este arquivo existe para impedir.
const gradle = ler('app/build.gradle.kts').replace(/^\s*\/\/.*$/gm, '');
const externas = [...gradle.matchAll(/(?:[iI]mplementation|Desugaring)\("([^":]+):([^":]+):[^"]+"\)/g)];
const ignoradas = new Set(['nanojson']); // o pin acompanha o NewPipeExtractor
const foraDaConta = externas.filter(([, g, n]) => !ignoradas.has(n)
  && !itens.some((i) => i.nome === n || i.nome === g)).map((m) => m[2]);
checar(externas.length >= 5 && !foraDaConta.length,
  '  ↳ e toda dependência do `build.gradle.kts` está na conta', { achadas: externas.length, foraDaConta });

const workflows = ['apk', 'pages', 'dados', 'dependencias'].map((n) => ler(`.github/workflows/${n}.yml`)).join('\n');
const usos = [...workflows.matchAll(/^\s*(?:- )?uses:\s*(\S+)/gm)].map((m) => m[1]);
checar(usos.length > 10 && usos.every((u) => /@v\d+$/.test(u)),
  '  ↳ e toda action é declarada como `@vN` (outra forma o leitor não vê)', usos.filter((u) => !/@v\d+$/.test(u)));

checar(ultimaEstavel(['1.9.0', '1.10.0', '1.11.0-rc1', 'v1.2']) === '1.10.0',
  'a comparação é por NÚMERO, e versão de teste não conta');
checar(compara('v0.27.1', '0.27.1') === 0 && compara('1.4', '1.4.1') === -1, '  ↳ com ou sem `v`, e com casas a menos');

const teto = { ate: '2.0.0', porque: 'x' };
checar(classificar('1.0.0', '1.0.0', teto) === 'em-dia'
  && classificar('1.0.0', '2.0.0', teto) === 'esperando'
  && classificar('1.0.0', '2.0.1', teto) === 'nova'
  && classificar('1.0.0', '1.0.1') === 'nova',
'o que já foi olhado ESPERA; o que saiu depois disso AVISA');
const orfas = Object.keys(CONFERIDAS).filter((n) => !itens.some((i) => i.nome === n));
checar(!orfas.length, '  ↳ e toda linha de `CONFERIDAS` fala de uma peça que existe', orfas);

const r = relatorio([{ nome: 'Tal', veredito: 'falhou', erro: 'HTTP 500' }]);
checar(/Não consegui consultar[\s\S]*Tal: HTTP 500/.test(r) && !/Em dia: .*Tal/.test(r),
  'uma fonte que não respondeu é DITA, e nunca aparece como "em dia"', r);

// O workflow mensal só avisa.
const yml = ler('.github/workflows/dependencias.yml');
checar(/contents: read/.test(yml) && !/contents: write/.test(yml) && !/git push/.test(yml),
  'o workflow mensal NÃO tem como escrever no código');

// O `npm ci` do CI baixa do endereço escrito no lockfile: um espelho ali é uma
// terceira parte que ninguém escolheu.
const pacotes = Object.entries(JSON.parse(ler('package-lock.json')).packages).filter(([k]) => k);
const espelhos = pacotes.filter(([, p]) => !String(p.resolved).startsWith('https://registry.npmjs.org/')).map(([k]) => k);
checar(pacotes.length > 2 && !espelhos.length, 'o `package-lock.json` só aponta para o registro oficial do npm', espelhos);

console.log(falhas.length ? `\n${falhas.length} asserção(ões) reprovada(s).` : '\ntudo certo.');
process.exit(falhas.length ? 1 : 0);
