# Claude Code — Audio Visual IASD

A **base web** do sistema de projeção de mídia para culto (IASD): duas telas no
mesmo origin — **Controle** (celular do operador) e **Display** (o telão) — em
JavaScript puro, sem frameworks nem dependências de build. Funciona 100%
offline.

> Este documento cobre **só a base web** (`app/src/main/assets/web/`). A casca
> Android que a hospeda — Presentation, ponte `AVNative`, SAF, OTA, serviço de
> segundo plano — está em [`NUCLEO-TECNICO.md`](NUCLEO-TECNICO.md), e o
> contrato que a rege, em [`../CLAUDE.md`](../CLAUDE.md).

## Índice — QUAL ARQUIVO ABRIR

Este documento é o HUB: aqui ficam as regras que valem para a base inteira e o
mapa dos arquivos. **Cada capítulo mora num arquivo próprio** (`docs/arquitetura/`),
para uma pergunta sobre a Bíblia não custar a leitura do Controle inteiro.

| capítulo | arquivo | quando abrir |
|---|---|---|
| Controle — o HUB | [`arquitetura/CONTROLE.md`](arquitetura/CONTROLE.md) | o mapa das partes abaixo, o índice por assunto e as regras do Controle inteiro (feedback, diálogo, teclado virtual) |
| Controle — o mapa do miolo | [`arquitetura/MIOLO.md`](arquitetura/MIOLO.md) | **antes de abrir o `controle.js`**: as nove fatias, e como perguntar onde uma coisa mora (`node tools/miolo.mjs`) |
| Controle — modos | [`arquitetura/CONTROLE-MODOS.md`](arquitetura/CONTROLE-MODOS.md) | Modo Fácil × avançado, o modo pela sessão, o modo sem tela, o vídeo do Modo Fácil em tela cheia |
| Controle — layout | [`arquitetura/CONTROLE-LAYOUT.md`](arquitetura/CONTROLE-LAYOUT.md) | layout geral, transporte, a pílula de volume, os dois botões de slide, os controles dentro do fullscreen |
| Controle — navegação | [`arquitetura/CONTROLE-NAVEGACAO.md`](arquitetura/CONTROLE-NAVEGACAO.md) | uma tela, duas folhas e uma janela: as portas do rodapé, a folha da Bíblia, a barra da Biblioteca |
| Controle — Configurações | [`arquitetura/CONTROLE-CONFIGURACOES.md`](arquitetura/CONTROLE-CONFIGURACOES.md) | tema, painel rápido e seções, rodapé, Registro, wallpaper, girar a mídia, histórico do culto |
| Controle — tour guiado | [`arquitetura/CONTROLE-TOUR.md`](arquitetura/CONTROLE-TOUR.md) | o tour de cada modo (conexão, controles, avançado), a marca de "já visto", os botões Tour e Guia de sonoplastia |
| Controle — telão | [`arquitetura/CONTROLE-TELAO.md`](arquitetura/CONTROLE-TELAO.md) | abertura (cortina, versão), retomada do telão, a referência da preview, a saída de áudio, a prévia recolhível |
| Controle — Biblioteca | [`arquitetura/CONTROLE-BIBLIOTECA.md`](arquitetura/CONTROLE-BIBLIOTECA.md) | abas, destinos de um item, a linha da lista, o rodízio das coleções, a coletânea, deslizar entre abas |
| Controle — listas | [`arquitetura/CONTROLE-LISTAS.md`](arquitetura/CONTROLE-LISTAS.md) | cronogramas múltiplos, gestos nos itens, favoritos, editar mídia |
| Controle — coleções | [`arquitetura/CONTROLE-COLECOES.md`](arquitetura/CONTROLE-COLECOES.md) | coleções (LouvorJA), sincronização, acordeões, completude, peso, classificação |
| Controle — sorteio | [`arquitetura/CONTROLE-SORTEIO.md`](arquitetura/CONTROLE-SORTEIO.md) | playlist automática: filtros, pool, fundo musical, lote, baralho |
| Controle — YouTube | [`arquitetura/CONTROLE-YOUTUBE.md`](arquitetura/CONTROLE-YOUTUBE.md) | busca e download, o download como estado da tela, compartilhamento, `shouldInterceptRequest`, séries |
| Controle — leitura | [`arquitetura/CONTROLE-LEITURA.md`](arquitetura/CONTROLE-LEITURA.md) | folha de ferramentas, leitura auxiliar (letra, Bíblia, cifra deitada) |
| Compartilhar letra | [`recursos/COMPARTILHAR-LETRA.md`](recursos/COMPARTILHAR-LETRA.md) | leitor público local somente texto, QR, 50 conexões independentes dos telões |
| Modelo de dados | [`arquitetura/MODELO-DE-DADOS.md`](arquitetura/MODELO-DE-DADOS.md) | `shared/db.js`: IDB, OPFS, BroadcastChannel, coletor de lixo |
| Motor de renderização | [`arquitetura/MOTOR-STAGE.md`](arquitetura/MOTOR-STAGE.md) | `shared/stage.js`: cortina, fades, concorrência de load |
| Camada de Texto | [`arquitetura/CAMADA-DE-TEXTO.md`](arquitetura/CAMADA-DE-TEXTO.md) | Bíblia, Mensagens, letra avulsa, cronômetro, sorteio, itinerário, letra sincronizada, IMAGEM sobre o áudio |
| Bíblia | [`arquitetura/BIBLIA.md`](arquitetura/BIBLIA.md) | a aba `bible`: seleção, leitura e projeção |
| Display | [`arquitetura/DISPLAY.md`](arquitetura/DISPLAY.md) | wallpaper, recuperação de áudio, o telão |
| Design System | [`arquitetura/DESIGN-SYSTEM.md`](arquitetura/DESIGN-SYSTEM.md) | **antes de escrever qualquer cor**; tokens, dois temas, contraste, ícones |
| Documento em cena | [`arquitetura/DOCUMENTO-EM-CENA.md`](arquitetura/DOCUMENTO-EM-CENA.md) | PDF, PowerPoint e Google Apresentações virando páginas |
| Divergências web × nativo | [`DIVERGENCIAS-WEB-NATIVO.md`](DIVERGENCIAS-WEB-NATIVO.md) | o que muda entre navegador e app, ponto a ponto (fora de `arquitetura/`: cobre shell e web) |
| Diagnóstico | [`DIAGNOSTICO.md`](DIAGNOSTICO.md) | a Verificação do Sistema, o Registro e as regras de diagnóstico |

Neste arquivo:

1. [Regra obrigatória após qualquer alteração](#regra-obrigatória-após-qualquer-alteração) — fluxo de git/merge
2. [Regras de desenvolvimento](#regras-de-desenvolvimento) — invariantes da base web
3. [A ideia](#a-ideia-duas-telas-um-só-estado) — duas telas, um só estado
4. [Estrutura de arquivos](#estrutura-de-arquivos)
5. [Build, distribuição e instalação](#build-distribuição-e-instalação) — e como esta base é SERVIDA (asset loader + OTA)

---

## Regra obrigatória após qualquer alteração

**A entrega é direto em `main`** (decisão do operador, 2026-11-14) — sem ramo,
sem `checkout`/`merge`. O rito é UM só e mora em
[`BUILD.md`](BUILD.md#o-rito-de-entrega) — versão, notas, histórico, resíduo,
portão, commit, push e Release, nessa ordem; aqui não se repete o comando.

---

## Regras de desenvolvimento

- **Contexto de execução fixo: as duas telas SEMPRE rodam dentro do app
  Android**, em dispositivo móvel — o Controle no celular do operador, o
  Display numa `Presentation` na TV. Não projetar nem otimizar para aba de
  navegador ou desktop: decisões de UX/autoplay/layout assumem esse contexto.
  Rodar no navegador continua sendo obrigatório (é como se desenvolve e testa
  fora do aparelho), mas não é o alvo do desenho.
- Nunca perder funcionalidades existentes ao refatorar.
- **Seleção de texto desligada globalmente nos dois apps** (`user-select:
  none !important` + `-webkit-touch-callout: none` +
  `-webkit-tap-highlight-color: transparent` no seletor `*`, em
  `controle.css`/`display.css`) — nenhum dos dois é um documento de texto; um
  toque comprido em botão/linha/telão não deve abrir menu de seleção/copiar. O
  `!important` é necessário porque a UA stylesheet do navegador tem
  especificidade maior que `*` e podia reativar a seleção em algum elemento no
  aparelho. Única exceção: `input, textarea` no Controle (`user-select: text
  !important`, que vence o `*` pela maior especificidade) — os campos de busca
  (`#libSearch`/`#hymnSearchInput`) precisam continuar editáveis/selecionáveis.
- Toda operação IDB multi-passo que precise de atomicidade deve usar `storeTx()`.
- **Mídia PARADA não tem pulso — teste com ela.** Boa parte da UI do Controle é
  reposta de graça pelo `timeupdate` da preview, que só existe em áudio e vídeo.
  Uma imagem (e uma apresentação, que é imagem) não dispara nada: ali, um estado
  que alguém esqueceu de redesenhar fica **permanente**, enquanto no áudio ele se
  conserta sozinho no quadro seguinte e passa despercebido. Foi assim o defeito
  da v5.101 (ver "Documento em cena"). Ao mexer em qualquer render de cena,
  repita o teste com uma imagem em cena, não só com uma música.
- Não introduzir dependências externas — JavaScript puro no cliente, Kotlin puro
  + AndroidX oficial no shell. **UMA exceção deste lado, e ela carrega sob
  demanda:**
  - (a **IFrame Player API do YouTube** era a segunda e SAIU na v5.212, com o
    embed inteiro — ver "YouTube — o EMBED SAIU". Ela executava no MESMO
    documento em que o shell publica `__AVBridge`, e `addJavascriptInterface`
    injeta a ponte em todas as frames: no Controle isso era a ponte COMPLETA à
    disposição de um script de terceiro. Hoje o YouTube toca por transmissão
    direta ou pelo arquivo baixado, nos dois casos num `<video>` comum;)
  - o **renderizador de `.pptx`** (`vendor/pptx-renderer.js`, Apache-2.0, por
    `import()` dinâmico) — existe porque o Android **não desenha PowerPoint** e
    as alternativas eram todas piores: bibliotecas nativas comerciais, um
    servidor de conversão (que manda o material do culto para fora do aparelho)
    ou escrever DrawingML à mão (que produz um slide PARECIDO com o que o pastor
    montou). O levantamento inteiro está no `LEIA-ME.md` daquela pasta.

  Uma segunda exceção precisa do mesmo tipo de justificativa: um problema que
  não se resolve de outro jeito, e a conta da manutenção paga por quem publica
  a biblioteca.
- Ao atualizar o código, atualizar este documento se a mudança afetar arquitetura, protocolo de comandos ou API pública. Mudanças no shell (Kotlin) vão no `NUCLEO-TECNICO.md`.
- **Todo código novo precisa continuar rodando no navegador.** Caminhos
  específicos do nativo entram sempre como `if (!window.__NATIVE__) { …web… }`
  — nunca o inverso: o comportamento de navegador é o padrão, e o nativo é a
  exceção que se declara. Os pontos onde os dois divergem (autoplay, pastas do
  dispositivo, compartilhamento, fullscreen, atualização) estão tabelados em
  [`DIVERGENCIAS-WEB-NATIVO.md`](DIVERGENCIAS-WEB-NATIVO.md) (resumo em
  `NUCLEO-TECNICO.md`, "Divergências entre o caminho web e o nativo").
- **A cada atualização de código, incrementar a versão visual do Controle** em
  **três lugares que precisam bater**:
  1. `version` em `assets/web/version.json` — **a fonte da verdade**. É este
     valor que o `WebUpdater` compara e que dispara (ou não) a atualização por
     OTA nos aparelhos.
  2. a constante `WEB_VERSION` em `controle/controle.js` — é ela que as TRÊS
     casas renderizavam (`renderVersionLabel()`; hoje só o rótulo de versão do
     cabeçalho de Configurações, v1.12.50). Esquecê-la é o erro mais
     traiçoeiro dos três: o OTA entrega o bundle novo e o aparelho continua
     **exibindo a versão antiga**, que é exatamente a leitura que o indicador
     existe para dar.
  3. o fallback estático do `<span id="appVersion">` em `controle/index.html`
     — o que aparece antes de o JS rodar.

  Versionamento incremental simples (5.46, 5.47, 5.48…). **Este documento não
  registra a versão corrente**: um número fixo aqui é a 19ª cópia a
  desatualizar, e quem partisse dela escreveria em `version.json` um valor
  MENOR que o já publicado — caso em que `WebUpdater.compareVersions` ignora o
  bundle em silêncio. Para saber onde a base está, leia `version.json`.

  **Desde a v1.7.0 a UI mostra UM número — o da base web —, hoje só no rótulo de
  versão do cabeçalho de Configurações (v1.12.50; foi o rodapé da folha e, na
  v1.12.49, a Verificação).** O índice do SHELL saiu da tela e
  vive no REGISTRO: base web e shell atualizam por caminhos independentes (OTA ×
  instalar APK), e a distinção só responde alguma pergunta para quem está
  diagnosticando. **O rótulo do rodapé mora no popup de Configurações** desde a
  v5.49 (antes ficava no cabeçalho da lista,
  visível só na aba Cronograma): versão é metadado de diagnóstico, e o lugar
  onde se procura diagnóstico é junto do estado do telão e do alvo de
  espelhamento.

---

## A ideia: duas telas, um só estado

O sistema é **duas telas** — o **Controle** (celular do operador) e o
**Display** (o telão) — que rodam no **mesmo origin** e por isso compartilham:

- **IndexedDB** — metadados, listas e blobs importados, visíveis pelas duas.
- **OPFS** (Origin Private File System) — bytes dos arquivos sincronizados de
  pastas do dispositivo; acesso permanente, sem prompts de permissão.
- **BroadcastChannel** (`av-iasd`) — o Controle envia comandos em tempo real
  para o Display.

**Onde cada uma roda:** no aparelho, o shell nativo abre as duas em WebViews do
mesmo processo/origin — o Controle na Activity e o Display numa
`android.app.Presentation`, que vai **só ele** para a TV. No navegador (só para
desenvolver) são duas páginas, `/controle/` e `/display/`.

> **De onde isso veio.** A arquitetura nasceu como **dois PWAs instaláveis**,
> porque o Miracast só espelha a tela inteira do celular e a única saída era
> instalar o Display como app separado para espelhar apenas ele. A
> `Presentation` resolveu isso de verdade, e os andaimes daquele modelo
> (`manifest.json`, ícones de WebAPK, service workers, a página com os dois
> links) **foram removidos** — ver `DIVERGENCIAS-WEB-NATIVO.md`, "Andaimes do modelo de dois
> PWAs". O que ficou é justamente o que era bom: mesmo origin, IDB/OPFS/
> BroadcastChannel compartilhados e um protocolo de comandos que não mudou.

Tudo funciona **100% offline** — os arquivos vêm do APK (ou do bundle OTA já
baixado) —, exceto o que depende de rede por natureza: vídeos do YouTube,
itens de URL externa e a primeira sincronização do acervo LouvorJA.

---

## Estrutura de arquivos

```
app/src/main/assets/web/
├── version.json                # identidade do bundle OTA (version + minShell)
├── shared/
│   ├── tokens.css              # A PALETA — fonte única, carregada pelos DOIS apps
│   ├── letra-reader.js          # renderer puro da letra, também usado pelo leitor da rede
│   ├── letra-reader.css         # anatomia visual comum da letra
│   ├── qr-local.js              # QR local de endereço IPv4, sem imagem nem serviço externo
│   ├── native.js               # ponte AVNative (só existe no app; no-op no navegador)
│   ├── db.js                   # Camada comum: IndexedDB + OPFS + BroadcastChannel (+ relay nativo)
│   ├── stage.js                # Motor de renderização compartilhado
│   ├── wallpaper-padrao.svg    # Fundo padrão: cor e sombra, sem marca embutida
│   ├── iasd-simbolo.svg        # Símbolo oficial IASD: camada de identificação do wallpaper
│   ├── material-symbols.css    # Font-face da fonte de ícones (subset offline; só o Controle usa)
│   └── fonts/
│       └── material-symbols.woff2  # 2.220 B — subset de 31 codepoints, dos
│                                    # quais o bundle pede 25 (glifos.test.mjs
│                                    # trava que todo pedido existe na fonte)
├── vendor/                     # ÚNICO código de terceiro daqui — carregado sob demanda
│   ├── pptx-renderer.js        # desenha .pptx (Apache-2.0); ver o LEIA-ME da pasta
│   ├── LICENSE-pptx-renderer.txt
│   └── LEIA-ME.md              # por que a exceção existe, e como atualizar
├── controle/
│   ├── index.html              # UI do operador
│   ├── controle.css            # Estilos do Controle
│   ├── controle.js             # Lógica do Controle
│   ├── louvorja.js             # Cliente da API pública do LouvorJA (Coleções de mídia — ver seção própria)
│   ├── serie.js                # A REGRA das SÉRIES do YouTube — PURA (sem DOM, sem
│   │                           # rede), com oráculo em Node: decide quais playlists
│   │                           # de um canal formam um álbum e o que é LIBRAS
│   ├── sorteio.js              # A REGRA da PLAYLIST AUTOMÁTICA — PURA, com as
│   │                           # capacidades INJETADAS (normalizar, casar letra,
│   │                           # "está no aparelho?") e oráculo em Node: decide
│   │                           # o que pode ser sorteado para o telão
│   ├── progresso.js            # O PERCENTUAL do YouTube, do TOQUE à mídia TOCANDO —
│   │                           # PURA, com oráculo em Node (v1.12.36): as fases, o
│   │                           # peso APRENDIDO de cada uma (mediana das últimas
│   │                           # amostras) e a exibição que nunca volta nem congela
│   ├── hinario.js              # As SEÇÕES do Hinário 2022 — PURA, com oráculo em
│   │                           # Node: traduz NÚMERO em SEÇÃO (35 faixas, 8
│   │                           # blocos). O banco NÃO tem esse campo — o que
│   │                           # identifica a seção é a POSIÇÃO do hino
│   ├── cifra.js                # A CIFRA — PURA, com oráculo em Node: lê uma
│   │                           # página do Cifra Club (slug, folha, transposição)
│   │                           # e a RAMPA da rolagem. Quem faz o GET é o shell
│   │                           # (`CifraFonte.kt`); aqui não há rede nem DOM
│   ├── coletanea.js            # A LEITURA EDITORIAL das coletâneas — PURA, com
│   │                           # oráculo em Node: qual coletânea não tem
│   │                           # independência e se DISSOLVE em outra. Aplicada
│   │                           # no DESENHO: o catálogo do banco continua cru
│   ├── pptxzip.js              # O ZIP de um `.pptx` lido por FATIAS — PURO, com
│   │                           # oráculo em Node: lê o índice por `Blob.slice()`
│   │                           # (sem materializar o arquivo), separa os VÍDEOS
│   │                           # embutidos e remonta um `.pptx` enxuto. Nada é
│   │                           # recomprimido. É ele que faz uma apresentação de
│   │                           # centenas de MB caber
│   ├── deck.js                 # A APRESENTAÇÃO EM IMAGENS: o `.pptx` desenhado
│   │                           # dentro do WebView, com oráculo em Chromium. As
│   │                           # QUATRO coisas que o `<foreignObject>` não
│   │                           # alcança, e o FORMATO de cada página
│   ├── pacote.js               # A REGRA do PACOTE DE TRANSFERÊNCIA — PURA, com
│   │                           # oráculo em Node: como o acervo de um aparelho
│   │                           # vira UM arquivo e volta noutro. Os BYTES não
│   │                           # passam por aqui: quem os move é o controle.js,
│   │                           # pelo canal `__avPacote` do shell
│   ├── capa.js                 # A CAPA DO CULTO (v1.14.74): as páginas PNG
│   │                           # (até 6) com o itinerário de um cronograma,
│   │                           # que viajam no `info` do pacote de um culto.
│   │                           # Diagramação PURA, com oráculo em Node
│   ├── tour.js                 # O TOUR GUIADO (v1.14.0): véu, recorte e balão,
│   │                           # um tour por estado da tela, automático uma vez.
│   │                           # Só lê o DOM e os ganchos do controle.js — ver
│   │                           # `arquitetura/CONTROLE-TOUR.md`
│   └── bible.js                # Cliente da parte bíblica do banco LouvorJA (livros/versões/capítulos — ver seção "Bíblia")
├── espelho/                    # o papel `tela` (telão nas telas da rede)
│   ├── tela.js                 # a casca: SSE, dreno de subida, entrada, relógio
│   └── tela.css                # o CSS da ENTRADA — folha, e não `<style>` em
│                               # runtime: a CSP das telas da rede bloqueia
│                               # estilo embutido (v5.205)
├── passador-de-slides/         # O PASSADOR DE SLIDES (v1.14.33, Pacote 34) —
│   │                           # servido em `/passador-de-slides/` (v1.14.56; era `/prega`), no navegador de
│   │                           # OUTRO aparelho. NÃO é telão: o servidor não
│   │                           # injeta a marca `av-tela` aqui
│   │                           # (`TELAO-POR-COMANDOS` §5.7)
│   ├── index.html              # três cartões (anterior/atual/próximo), as duas
│   │                           # setas e a cortina; sem apresentação, os três
│   │                           # DESENHAM a espera e o ESTADO mora no quadro
│   │                           # do MEIO (v1.14.60 e v1.14.61)
│   ├── passador.css            # o desenho vertical — folha, pelo mesmo motivo da
│   │                           # `espelho/tela.css`; cores do `shared/tokens.css`
│   └── passador.js             # o cliente: `POST /par`, SSE `/e`, o comando
│                               # `passador-estado`, e as três ações do `POST /r`
├── letras/                     # leitor público de letra na porta 8788, somente leitura
│   ├── index.html              # título, letra, A+/A−, tema e acompanhar ao vivo
│   ├── letras.css              # caixa móvel local, sem carregar o Controle
│   └── letras.js               # SSE `/eventos`, snapshot completo, reconexão e scroll local
└── display/
    ├── index.html              # UI do Display (SEM iframe: o embed do YouTube
    │                           # saiu na v5.212)
    ├── display.css             # Estilos do Display
    └── display.js              # Lógica do Display
docs/
└── FONTE-DE-DADOS-LOUVORJA.md  # Referência técnica do banco compartilhado (app-ja/LouvorJA)
```

Sem `manifest.json`, sem `icons/`, sem `sw.js` e sem `server.js`: ícone, nome e
orientação vêm do APK, os arquivos são locais por natureza e a atualização é
por OTA (ver "Build, distribuição e instalação", no fim, e o `BUILD.md`).

`vendor/` é a única pasta aqui que não é código do projeto, e **nada fora do
caminho do `.pptx` a carrega**: ela entra por `import()` dinâmico, na hora em
que alguém importa uma apresentação. Um arquivo buildado de 1,5 MB no boot
custaria isso a todo culto, e a todo aparelho, para um recurso que a maioria
dos cultos não usa.

---

## Build, distribuição e instalação

Tudo isso vive no shell, não aqui: o APK é gerado e assinado pelo CI
(`.github/workflows/apk.yml`) e a base web é publicada como bundle OTA na
release de tag fixa `web-latest`. Ver `NUCLEO-TECNICO.md`, "OTA da base web", e
`BUILD.md`.

Do modelo antigo saíram: o deploy do `public/` no GitHub Pages, a instalação
dos dois PWAs pelo Chrome ("Adicionar à tela inicial"), os `manifest.json` com
`scope`/`orientation`/`share_target`, os ícones PNG/maskable exigidos pelo
gerador de WebAPK e o espelhamento do Display via Miracast de app isolado —
substituído pela `Presentation`, que manda só o Display para a TV.
