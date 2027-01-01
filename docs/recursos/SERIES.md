<!-- Capítulo extraído do `CLAUDE.md` na faxina de 2026-09-07. -->
<!-- O núcleo guarda o RESUMO e o ponteiro; o detalhe mora aqui.  -->

> **Este capítulo saiu do `CLAUDE.md`** (a faxina de 2026-09-07), que era lido
> INTEIRO em toda sessão e por isso cobrava este texto de quem nunca ia abrir
> este assunto. O que ficou lá é o RESUMO — as regras que valem sem abrir
> capítulo nenhum — mais o ponteiro para cá. **O detalhe é este arquivo, e ele
> é a fonte:** uma segunda escrita do mesmo mecanismo divergiria no primeiro
> ajuste, que é o defeito que este repositório mais paga.

**Fora daqui:** [`../../CLAUDE.md`](../../CLAUDE.md) (invariantes, ponte,
barramento, entrega) · [`../HISTORICO.md`](../HISTORICO.md) (o porquê de cada
decisão, por `grep`).

---

# Séries do YouTube (o álbum "Provai e Vede 2027")

Um canal que publica **um episódio por semana** e organiza o ano em **playlists
por período** vira um **álbum da Biblioteca**. O catálogo em
`assets/web/controle/serie.js` guarda `{ canal, prefixo, ano, periodo, titulo,
futuros }` — uma linha a mais dá uma série nova sem código novo. São **duas**:

| Série | Canal | Playlists | Título do vídeo |
|---|---|---|---|
| **Provai e Vede 2027** | @provaievedeoficial | por MÊS — "Provai e Vede 2027 - Janeiro" (em 2026, "Provai e Vede - Agosto 2026") | nome do episódio à ESQUERDA da barra |
| **Informativo Mundial das Missões 2027** | @daniellocutor | por TRIMESTRE — "Informativo \| 1º Trimestre 2027" | **não há** nome de episódio: "… \| 02 JANEIRO 2027" |

```
 aba Playlists do canal   ytCanalPlaylists   serie.js      Biblioteca
   · Set 2026 (Libras) ──────────────────►  a REGRA  ──►  card da série
   · Set 2026             ytPlaylist(url)   (PURA)        "15/Ago · …"
   · Ago 2026 ← sem hífen ─────────────────►               syncCollection
```

**A divisão de trabalho é a invariante 5.** O shell entrega listas CRUAS — os
dois métodos não olham para o conteúdo, e o título sai **sem** o `tituloLimpo`
da busca, porque é dele que a regra tira a data e a marca de Libras. A
nomenclatura de um canal muda sem avisar: no web um ajuste chega por OTA em
minutos com oráculo em Node; em Kotlin custaria um degrau de `SHELL_VERSION` e
uma Release por vírgula.

**A regra de ouro: a PLAYLIST prova o pertencimento, o título é só RÓTULO.** Um
vídeo entra por estar numa playlist aceita, jamais por casar um padrão de
título; não casando a data, ele **entra do mesmo jeito**, na ordem em que veio.
Errar para um nome feio é recuperável; errar para um episódio ausente é o
operador descobrindo no sábado que o vídeo do culto não está lá.

**O MÊS DE UM ITEM VEM SEMPRE DA DATA DO TÍTULO, nunca da playlist.** Com
playlists mensais os dois quase sempre concordam; com um trimestre é a diferença
entre 13 episódios ordenados e 13 amontoados em julho. `mesDaPlaylist` devolve
**o mês em que o período começa**, e isso tem dois usos honestos: ordenar as
playlists entre si e ser o PISO de um vídeo sem data.

### As sete armadilhas da nomenclatura

Nenhuma é hipótese — todas foram lidas nas abas Playlists e Vídeos dos canais.

1. **O hífen não é garantido.** Uma playlist é "Provai e Vede Agosto 2026", sem o
   hífen que todas as outras têm. A regra não casa separador: pede o prefixo no
   começo e procura mês e ano **em qualquer posição**.
2. **Espaço duplo.** Tudo passa por `normalizar`.
3. **O marcador de LIBRAS muda de forma entre os níveis:** `(Libras)` na
   playlist, `- Libras` no vídeo. O teste é pela **palavra**, sem acento e sem
   caixa — testar uma das formas literais deixaria a outra passar.
4. **A duração não separa nada:** 4:54 × 4:55 num par, 5:07 × 5:07 noutro.
5. **`uploaderName` não é o canal:** os vídeos vêm como "Provai e Vede | Oficial
   **e Adventist…**" (colaboração). Filtrar por ele derrubaria tudo.
   **MAS ELE É MOSTRADO** desde a v1.5.21 (`canal`, na gaveta de detalhe): a
   armadilha é sobre CRITÉRIO, não sobre exibição — a colaboração é a verdade
   sobre quem publicou, e é a playlist que continua provando o pertencimento. O
   `serie.test.mjs` guarda as duas coisas na MESMA fixture, para ninguém
   "consertar" o canal transformando-o em filtro.
6. **A DATA tem DUAS formas, e o mesmo episódio usa as duas:** compacta entre
   parênteses ("… 2026 (03/Jan)") e por extenso ("… **sábado 3 janeiro**").
   `dataDoVideo` tenta as duas nessa ordem; a extensa aceita o "de" opcional e o
   ordinal ("1º"), e exige que o nome **seja** um mês em vez de só começar como
   um — sem essa guarda, "3 marcos" viraria 3 de março. Supor UMA forma era a
   aposta errada desde o começo.
7. **UM CANAL PUBLICA A MESMA SÉRIE EM VÁRIOS IDIOMAS.** O prefixo separa as
   **playlists** e **não separa os vídeos** — em espanhol eles começam com a
   mesma palavra ("Informativo Mundial **de las Misiones**"). Daí `ehOutroIdioma`,
   irmão do `ehLibras`, nos dois níveis: pela **ESCRITA** (cirílico, hebraico,
   árabe, tailandês, CJK, hangul — um caractere basta, porque "【聖工消息】" não
   tem sílaba que dê para procurar; emoji ficam de fora de propósito) e por
   **MARCA** (espanhol `misiones`/`mision`/`de las`, francês `missionnaire`, e o
   inglês pelo NOME DO PROGRAMA: "Mission Stories", "World Mission", "Mission
   Spotlight"), tudo contra o `normalizar`.
   **Uma marca de idioma tem de ser IMPOSSÍVEL na língua que se quer manter, não
   apenas típica da que se quer recusar** — o inglês era a palavra solta
   `mission` e isso custou um episódio ("Mission Refocus").

A sétima é a **exceção declarada à regra de ouro**: ela recusa pelo TÍTULO. Está
lá porque o erro que evita não é recuperável no sábado de manhã — é o testemunho
projetado em espanhol na frente de todo mundo. O preço está escrito no código: um
episódio em português que CITE "mission"/"misiones" é recusado, e volta à mão
pela busca.

**O ÁUDIO em português é outra pergunta, e é do SHELL.** O YouTube dubla sozinho,
e a dublagem não muda o título — é uma faixa a mais dentro do MESMO vídeo. Quem
escolhe é `TrilhaAudio.kt`: idioma antes do cliente, português EXCLUSIVO quando
existe. Nada no web tem como ver isso, e por isso nada em `serie.js` tenta; o
Registro imprime a trilha escolhida (`140@VISIONOS pt-BR`) para a metade de baixo
ser diagnosticável.

### As decisões que precisam estar ditas

- **A descoberta é a ABA DO CANAL, nunca busca por texto.** É AUTORIDADE: numa
  busca quem escolhe é o ranking do YouTube, e qualquer um pode nomear uma
  playlist "Provai e Vede 2026". Vindo do publicador, o pior caso é uma playlist
  a menos — nunca o vídeo de um desconhecido na projeção do culto.
- **A recusa de Libras existe DUAS vezes**, e a segunda nunca dispara hoje (as
  playlists PT e Libras são espelhos 1:1). Um único vídeo acrescentado por engano
  na playlist oficial iria direto ao telão.
- **O ano é EXPLÍCITO no catálogo** — "o ano corrente" trocaria o conteúdo do
  álbum sozinho na virada de dezembro, no meio da programação de janeiro.
  **Na virada, TROCA-SE o ano nas duas linhas** (`id`, `name`, `ano`), sem manter
  o álbum anterior (decisão do operador, v1.16.8), e confere-se antes, nos dois
  canais, se a forma dos nomes mudou: os nomes lidos entram no `serie.test.mjs`.
- **A JANELA É A SEMANA CORRENTE, E SÓ ELA** — a data de corte é a virada de
  sábado para domingo, dita pelo operador: *"o domingo é o primeiro dia da
  semana e já oferece a mídia para o sábado de sua semana, e quando acaba
  aquela semana, na virada do sábado para o domingo, já libera a próxima"*.
  `aindaNaoSaiu` **delega** em `ehDoSabadoAtual` e o que sobra dele é só *"está
  no futuro?"*.
  **O piso de 3 dias (`DIAS_DE_ANTECEDENCIA`, v5.256) saiu na v1.4.16**, e a
  remoção é no-op MEDIDO: sobre os 365×365 pares dia × episódio de 2026 ele
  mudava o veredito em 312, e em **zero** deles o episódio caía num sábado — só
  alcançava episódios datados de domingo, segunda ou terça DA SEMANA SEGUINTE.
  Era a única coisa do módulo capaz de mostrar um episódio antes de a semana
  dele abrir, isto é, de contrariar a data de corte. E o pedido que o criou não
  regride: a semana dá SEIS dias de antecedência contra os três dele. Oráculo:
  a propriedade exaustiva do `serie.test.mjs`, escrita **por fora** da
  implementação (o domingo sai da data do EPISÓDIO), provada por reversão —
  quem reintroduzir o piso vê 312 pares reprovarem.
  Enquanto a contagem de dias foi a régua
  inteira, ela e a semana adventista do `sabadoDaSemana` discordavam em **três
  dos sete dias** (domingo, segunda e terça): a lista escondia o episódio que o
  destaque do topo declarava o desta semana, e o topo dizia "Aguardando
  lançamento" sobre um vídeo já liberado. O piso é **contagem**, não dia da
  semana — é ele que sobrevive ao canal que publicar num domingo. Enquanto o
  sábado não chega o vídeo pode não estar público, e falhando o download a
  resposta diz o que fazer ("ainda não liberado pelo canal — tente mais perto de
  22/Ago"), em **dois lugares**, porque são dois fluxos: o cartão sobre a preview
  ("Tocar agora" fecha a Biblioteca) e o card da série (pelo Cronograma ela
  continua aberta). Sem a frase, é indistinguível de queda de rede.
- **E O APP PROCURA o episódio desta semana, em vez de esperar o TTL**
  (`serieTemODaSemana`, no `indiceVencido`). O TTL de 12 h responde *"a lista
  envelheceu?"*; a pergunta do operador ao abrir o app é outra — *"já saiu o
  vídeo deste sábado?"* —, e um índice de onze horas atrás é FRESCO para o
  primeiro e pode ser de antes da publicação. Enquanto o episódio faltar, o
  índice está vencido; **achado, a procura se desarma sozinha** e a série volta
  a custar zero requisição. Quem responde é `AVSerie.ehDoSabadoAtual`, a MESMA
  função do bloco de destaque — duas contas de calendário divergiriam, e foi
  uma divergência dessas que produziu o defeito da v1.2.19. Três guardas, e as
  três são o que a mantém invisível: **piso de 30 min** entre procuras (o
  `visibilitychange` chama o mesmo caminho dezenas de vezes por culto), **a
  primeira passada da SESSÃO ignora o piso** (é o pedido ao pé da letra — uma
  carga de página é rara e é o instante em que se pergunta), e **só o ANO
  CORRENTE** (em 2027 nenhum episódio do álbum de 2026 é "o desta semana", e sem
  a guarda um álbum antigo seria procurado para sempre). Nada aqui baixa vídeo:
  roda `fetchSerieIndex`, que só refaz a LISTA. O preço declarado é o episódio
  publicado SEM data no título — ele nunca satisfaz a pergunta, e a série é
  procurada a cada meia hora até a data entrar no título.
- **O QUE AINDA NÃO SAIU NÃO ENTRA NA LISTA** (campo `futuros`). **Os DOIS canais
  fazem isso** — sobem o período inteiro e liberam um sábado por vez —, e os que
  faltam aparecem na playlist e **não tocam**. A régua é a DATA (único sinal
  deste lado — o item de um vídeo restrito chega idêntico ao de um liberado), o
  corte é INCLUSIVO no dia do culto, e vídeo SEM data nunca é escondido. O DIA
  entra também na ASSINATURA das playlists, senão a economia devolveria a lista
  de ontem no sábado de manhã.
  - **O Provai e Vede entrou na regra na v1.4.15, e a medição que o mantinha de
    fora estava ERRADA.** Ela dizia *"em 15/ago já tinha até 26/set, e aqueles
    tocam"*: a primeira metade era verdade, a segunda nunca foi verificada — o
    que se olhou foi a LISTA, não a reprodução. O campo desmentiu (29/08/2026:
    `ContentNotAvailableException` num episódio de 22/Set).
  - **O campo FICA, embora hoje os dois valores sejam iguais.** Ele separa a
    política do mecanismo; um canal que um dia publique de verdade o mês inteiro
    volta a `mostrar` numa linha. O oráculo prova o MECANISMO com uma série
    sintética (os dois valores sobre a mesma entrada), e não os valores que o
    catálogo tem hoje — que mudam quando um canal muda.
- **O NOME DO ITEM pode não sair do título do vídeo.** No Informativo o título é
  a série mais a data, e "o nome é o que vem antes da barra" daria 52 linhas
  idênticas. São DOIS modos, no campo `titulo` do catálogo:
  `TITULO_ESQUERDA` (o padrão — o nome à esquerda da barra) e `TITULO_SERIE` (o
  rótulo da série mais a data). **O Informativo é `TITULO_SERIE` desde a
  v5.271**, porque o item SAI do álbum (vai para o Cronograma, para a fila) e
  uma data sozinha não o identifica lá fora. **O Provai e Vede também, desde a
  v1.13.15** (pedido do operador: *"esse título de nome na mídia não identifica
  que ele é um 'provai e vede' … use o título genérico de 'Provai e Vede 2026'"*):
  "15/Ago · Provai e Vede 2026". Sem `rotulo` no catálogo o nome é o `name`, COM
  o ano, que é o que ele pediu. Hoje nenhuma série usa `TITULO_ESQUERDA`; ele é o
  padrão de uma série nova, provado sobre uma série sintética. **O que já estava
  BAIXADO acompanha:** a `impressao` refaz o índice, e logo depois
  `renomearEpisodiosGuardados` troca o nome dos registros que ainda têm o nome
  AUTOMÁTICO da regra anterior — nunca um renomeado à mão. **`nomeDoItem` nunca devolve vazio** — sem data e sem
  título ele cai no título CRU, que é feio e longo, e é infinitamente melhor que
  uma linha em branco na lista do culto.
- **A assinatura das playlists evita doze extrações por retomada** (a aba do canal
  já diz quantos vídeos cada uma tem). Um episódio novo muda a contagem e a
  assinatura inteira é refeita — "tudo ou nada" de propósito.
- **E A REGRA ENTRA NESSA ASSINATURA** (`AVSerie.impressao`): o índice guarda os
  nomes JÁ FORMADOS e a ordem JÁ decidida, e a assinatura do canal não sabe nada
  sobre a regra que os produziu — sem a impressão, mudar a regra deixa o índice
  de pé para sempre, e nem limpar o cache resolve (ele mora no IndexedDB). É um
  hash do PRÓPRIO CÓDIGO das funções que decidem, e não um número à mão: quem
  esquecesse de subir o número reproduziria o defeito.
- **O índice falha com EXCEÇÃO, nunca com lista vazia.** `syncCollection` trata
  exceção como "sem internet" e PRESERVA o índice; zero itens apagaria da tela a
  série inteira que o operador já tem baixada, por uma oscilação de rede.
- **`lyrics: null` no registro não é enfeite:** `songVariantsNeeded` pergunta
  `fullRec.lyrics === undefined`, e sem o campo os 52 episódios seriam rebaixados
  a cada sincronização, para sempre e em silêncio.
- **`aportuguesar` em TODO extrator.** No padrão en-GB o YouTube devolve o título
  TRADUZIDO: `(15/Ago)` viraria `(15/Aug)` e a marca de Libras mudaria de
  palavra — as duas coisas de que a regra depende. A paginação sai do MESMO
  extrator (`ex.getPage`), nunca de `getMoreItems(service, …)`, que monta um
  extrator novo por dentro e nasceria sem o `forceLocalization`.
- **UM EPISÓDIO É UM VÍDEO DO YOUTUBE**, não uma faixa de hinário: `openSongMenu`
  desvia para `openYtMenu`, e com isso ganha de graça o caminho do YouTube
  inteiro — o download a pedido, nunca por abrir o álbum (~300 MB por episódio).
  `semSoAudio` tira o seletor Vídeo × Só áudio (um testemunho em vídeo não tem
  versão de áudio que faça sentido projetar).
- **E A LINHA TAMBÉM É A DO VÍDEO.** Quem decide é o TIPO da coleção
  (`tipoDaColecao`, com `temLetra` e `ehLink`), não um `if` por recurso: a gaveta
  que numa música abre a letra abre aqui a MINIATURA, a duração e o estado no
  aparelho — este último é o que decide, porque "Tocar agora" TRANSMITE e um
  episódio já guardado entra do disco. *Desviar as portas de um recurso não
  desvia o que estava atrás delas.*
- **A LETRA nunca é pedida para um vídeo** (`temLetra(coll)`, nos dois
  consumidores). `syncLyrics` varria toda coleção e pedia `music_<id>` ao
  LouvorJA com um id do YouTube; como falha de rede não grava `LYRIC_NONE` de
  propósito, eram ~52 requisições perdidas **por abertura, para sempre**,
  infladas no total da notificação.
- **MANTER O EPISÓDIO DA SEMANA BAIXADO** (v1.8.87). Uma rotina na fase 5 do
  `autoRefreshCollections` (`manterSeriesDaSemana`). **Ela nasceu com uma caixa
  de marcação no topo do card e hoje NÃO TEM SELETOR** (v1.11.10, pedido do
  operador: *"Remova o seletor e faça com que seja o padrão do app sempre
  baixar os vídeos da semana"*): vale para toda série, a chave `serieAuto` que um
  aparelho antigo tenha gravado fica no banco e ninguém a lê, e o que protege o
  plano de dados é a guarda de rede abaixo — não um interruptor por série. O
  que sobrou da linha é o AVISO (`serieAutoAviso`), na linha de status do card,
  quando a rede não deixa baixar.

  **NO MODO FÁCIL A SÉRIE NÃO É COLEÇÃO** (v1.13.15, pedido do operador: *"remova a coleção
  do informativo e do provai e vede, jogue o card/elemento do item diretamente para substituir
  o card de coleção … mantenha o título indicativo 'este sábado' e a data"*). Os dois cards
  saem da raiz da Biblioteca e entra UM bloco, `blocoSemanasRaiz` (`.semana-raiz.bloco-fixo`,
  o primeiro da raiz): o cabeçalho do destaque — "Este sábado" e a data do sábado — e uma linha
  por série, que é o ITEM VIRTUAL (abaixo): o nome da série, e embaixo "Episódio de DD/Mmm" ou
  "Aguardando lançamento". **O toque toca** (`semanaAcao(…, ['tocar'])`), sem gaveta de
  destinos: o Modo Fácil não tem listas à vista. **Um bloco, não dois**: as duas linhas
  respondem à mesma pergunta e o cabeçalho é o mesmo. Ele tem a altura do conteúdo e fica fora
  da repartição da tampa (`calcularTampa`), e desenhá-lo verifica a semana
  (`verificarSemanaAoAbrir`) — no Modo Fácil não há card a abrir. O avançado segue com as duas
  coleções e o destaque. (O `soASemana` da v1.11.11, que escondia a lista do card naquele modo,
  saiu com o card.) Oráculo: `semana-item.test.mjs`, bloco I.

  **O álbum de série continua não retendo arquivo**, e a regra da v1.1.21 não
  mudou: não há botão de baixar em lote, a barra não anuncia peso, e a série
  segue fora de "Baixar toda a biblioteca". O que entra é um detentor NOVO de
  tamanho **UM por série** — a lista `serie` de `shared/db.js`, o quinto membro
  de `LISTS`.

  - **Escrever na lista não é reter.** O que a torna detentora é estar em
    `LISTS`, que é o que o `lerDetentores` varre; fora dela o arquivo nasce
    órfão, o `gcOrfaos` da abertura seguinte o apaga, e o app rebaixa os mesmos
    ~300 MB toda semana com a lista de pé apontando para bytes que não existem.
  - **A limpeza é o `listSet`, não uma varredura.** A lista recalculada solta o
    que saiu e o blob morre na mesma transação, se nenhuma outra lista o
    segurar — o que honra de graça o episódio que o operador mandou ao
    Cronograma.
  - **MAS a lista só ENCOLHE com o substituto na mão** (`serieRetidosDa`). A
    ordem "baixar, depois limpar" não bastava, e isso foi MEDIDO: com o download
    falhando — rede caída, ou o vídeo ainda não liberado pelo canal, que é o
    caso normal de segunda a sexta — a lista saía vazia e o `listSet` matava o
    episódio da semana passada de qualquer jeito. O pior caso passa a ser um
    episódio a mais no aparelho até o download vir.
  - **A guarda de rede é `isConfirmedWifi`**, e não "não é celular" como o
    `syncLyrics`: lá são alguns kB de JSON e "na dúvida, baixa" é o certo; aqui
    são ~300 MB que ninguém pediu agora. **O preço é real, e por isso o CARD o
    diz** (`serieAutoAviso`): `connection.type` devolve `'unknown'` em boa parte
    dos aparelhos, e nesses a rotina nunca roda sem "Dados móveis" ligado — um
    no-op silencioso seria um recurso que nunca roda, sem nada na tela.
  - **A qualidade é a do OPERADOR** (`ytAlturaPadrao`), não um teto próprio da
    rotina.
  - **E a folha de um episódio JÁ BAIXADO omite a qualidade** (`semQualidade`),
    pela mesma régua que já a tira no caminho de só-áudio: com bytes no aparelho
    o `ytArquivo` reaproveita o registro e o teto não é consultado.
  - **O ARQUIVO BAIXADO NÃO DEPENDE DE A RODADA PASSAR** (v1.13.51). O atalho da
    semana baixa com `ytAcao(…, 'tocar')`, e um download SEM destino de guarda
    nasce em `avulsos` — rodízio de três (`fixarAvulso`), não depósito. A rotina
    é quem o move para `serie`, e ela DESCARTAVA a chamada feita durante outra
    rodada (`if (serieAutoRodando) return`): o arquivo ficava no rodízio, a
    quarta cena o despejava e o `listRemove` do `db.js` levava o blob. Hoje o
    caminho do atalho o reivindica na hora (`serieReterBaixado`, `listAdd`
    idempotente) e a chamada concorrente ENFILEIRA uma rodada
    (`serieAutoRefazer`). A lista continua sendo da rotina: o `listSet` dela
    recalcula tudo pela semana corrente.

  Oráculo: `serie-mantem-a-semana.test.mjs` (blocos L1 e L2).
- **O CARD DA SÉRIE NÃO TEM BOTÃO NENHUM NA BARRA** (v1.12.53). Ele teve UM, o de
  **atualizar a lista** (v1.1.21, `syncCollection(coll, { soIndice: true })`), e ele
  saiu a pedido do operador: *"Remover o botão de atualizar e verificar o
  informativo das missões e provai e vede, deixe essa ação automática quando o
  usuário abre as respectivas coleções … torne isso uma rotina, verificar os
  vídeos da semana."* Quem verifica é a **ABERTURA do card**, nos dois modos
  (`verificarSemanaAoAbrir`): refaz a lista e, com ela de pé, roda a rotina do
  episódio da semana. Piso de 5 min entre verificações (1 min depois de uma
  falha), uma por vez, e **CEDE à mídia no ar** — adiada, ela não arma o piso, o
  subtítulo diz por quê, e o próximo desenho do card aberto a retoma. O subtítulo
  da barra é o estado: "Verificando os vídeos da semana…", o número de episódios,
  ou o motivo de não ter acontecido. O detalhe está em
  `docs/arquitetura/CONTROLE-LAYOUT.md`, "A coluna da direita". Oráculo:
  `serie-mantem-a-semana.test.mjs`, bloco K.
  **Os outros dois botões saíram antes** (v1.1.21), porque **o álbum de série não retém arquivo**: um
  episódio só existe no aparelho enquanto está no Cronograma, nos Favoritos ou na
  playlist, e o coletor o recolhe quando sai de lá. Logo não há o que baixar em
  lote (~15 GB) nem o que remover — "Remover do dispositivo" ali apagaria o que
  está em OUTRA lista, ou nada. A série também sai de "Baixar toda a biblioteca",
  peso incluído, e a barra dela **não anuncia peso**: diz quantos episódios a
  lista tem, porque o peso ali era o custo de um download que não existe.
- **O EPISÓDIO DESTE SÁBADO fica DESTACADO no topo da lista** (v1.1.21,
  `blocoDestaque`), e SAI dela — duas linhas que fazem a mesma coisa, a dois
  centímetros uma da outra, é a de baixo que o operador toca por engano. Quem
  responde "qual é o desta semana?" é `AVSerie.ehDoSabadoAtual` (puro, com
  oráculo): a janela é a **semana adventista**, de domingo a sábado, e não o dia
  exato — a régua deste módulo é a data do TÍTULO, e exigir o dia faria um
  episódio datado de sexta sumir do destaque. Sem ele, o bloco diz **"Aguardando
  lançamento"** com a data do sábado ao lado: sem o bloco, um card sem o vídeo da
  semana fica indistinguível de um que não carregou.
- **O card não é desenhado abaixo do shell 41** — um card que não carrega nada é
  pior que card nenhum.

### O "vídeo da semana" como ITEM (v1.13.13)

Um item VIRTUAL por série — *"um item que automaticamente toca o respectivo
vídeo da semana… cronograma pode ser atemporal"* —, que entra no Cronograma, na
playlist e nos Favoritos e, ao TOCAR, vira o episódio desta semana.

| peça | o que é |
|---|---|
| o registro | `kind: 'semana'`, sem bytes, `semana: { chave }`, id FIXO `semana-<chave>` (`semanaRegistro`). Mandar de novo é o "já está" de sempre |
| a chave | `AVSerie.chaveDaSerie` — canal + prefixo, **sem o ano**. `AVSerie.serieDaChave` a devolve ao álbum do ano corrente, ou ao mais novo do catálogo. O `id` da coleção carrega o ano, e o item tem de servir em janeiro. Fora da `impressao`: não decide o conteúdo do álbum |
| a porta | no AVANÇADO (v1.13.34, pedido do operador), uma OPÇÃO da gaveta do EPISÓDIO DESTE SÁBADO: o seletor "Este sábado" (o arquivo do episódio) × "Atalho universal" (este item), no visual de Cantada/Playback (`ytSegRow`, `r.__semanaCat` em `openYtMenu`), e os botões diretos (Tocar agora · Cronograma · playlist · Favoritos) levam o escolhido. SEM episódio, o destaque mostra a linha "Aguardando lançamento" (`semanaLinha` → `openSemanaMenu`), a mesma gaveta com "Este sábado" APAGADO e o motivo. A linha "Vídeo da semana (sempre o atual)" no topo do card SAIU. No MODO FÁCIL (v1.13.15) o item é a linha da série no bloco "Este sábado" da RAIZ (`semanaLinhaRaiz`), e o toque TOCA — ali não há card nem listas à vista |
| o rótulo | o nome da série + "— vídeo da semana", e embaixo a DATA do episódio que ele toca agora (`semanaSubtitulo`), ou "o desta semana ainda não saiu" |
| tocar | `send` → `resolverSemana`, ANTES do `load` (como o `resolverLinkYoutube`): o episódio é o de `serieEpisodioDaSemana`, a MESMA régua do destaque e da rotina. Com o arquivo, projeta o arquivo; sem ele, `ytAcao(…, 'tocar')` — baixa e projeta, cartão e barra inclusos — e a lista `serie` passa a retê-lo (`manterSeriesDaSemana`) |
| não saiu | uma procura na lista do canal (`syncCollection(…, { soIndice })`) e, sem o episódio, a frase *"O vídeo desta semana do Provai e Vede ainda não saiu."* — NÃO toca nem baixa |

- **A RESOLUÇÃO É DO CONTROLE, não do `AVDB.getMedia`** (o desenho do item
  editado): ela pode precisar BAIXAR. O Display e as telas da rede nunca veem
  um `semana` — o `load` leva o id do ARQUIVO do episódio.
- **A FILA SABE QUEM ESTÁ NO AR.** `semanaAncora` liga o arquivo no ar ao item
  virtual que o pôs lá, e `ancoraDaFila()` é o que o `autoAdvance` e o `step`
  procuram na playlist — sem ela, o episódio (que não está na fila) teria
  `idx === -1` e a fila pararia nele. `linhaNoAr`/`linhaAtiva` acendem a linha
  virtual. `repeat: one` mantém a âncora; outra cena a solta.
- **ELE NÃO RETÉM ARQUIVO.** O `lerDetentores` não o conhece; quem segura o
  episódio continua sendo só a lista `serie`. O registro sai do banco com a
  última lista que o tiver, como uma cena.
- **No `.avpkg`** viaja como item virtual sem bytes — ver
  `docs/recursos/PACOTE.md`.

Oráculo: `semana-item.test.mjs` (a regra pura da chave no `serie.test.mjs`).

### O REGISTRO da varredura — o laço de manutenção, fechado

A regra decide a partir de NOMES que um canal muda sem avisar, e os dois modos de
errar são silenciosos por construção: playlist recusada some da Biblioteca sem
erro no console, vídeo aceito sem data entra fora de ordem. O bloco **"Séries do
YouTube (o que a regra achou)"** entra no Registro de Configurações e diz, por
série: o catálogo, a leitura da aba do canal (playlists aceitas e recusadas, com
o MOTIVO), a varredura dos vídeos (vistos, entraram, recusados) e os nomes na
ordem em que a lista mostra.

```
· Informativo Mundial das Missões 2026 — https://www.youtube.com/@daniellocutor
  prefixo "Informativo" · 2026 · playlists por trimestre · rótulo pela data e pelo nome da série
  aba do canal (há 2 min): 5 playlist(s), 2 aceita(s)
    - "Misiones | 3º Trimestre 2026" → não começa com "Informativo"
    + "Informativo | 3º Trimestre 2026" → mês 7 · 13 vídeo(s) no canal
  vídeos (varredura há 2 min): 14 vistos, 13 entraram, 1 recusado(s)
    - "Informativo Mundial de las Misiones | 15 AGOSTO 2026" → está em outro idioma
    ! 1 entrou(entraram) SEM data no título: "… | especial de encerramento"
```

- **O motivo sai de quem DECIDE.** `AVSerie.avaliarPlaylist`/`avaliarVideo`
  devolvem `{ mes, motivo }` e `{ motivo, data }`; `mesDaPlaylist` e
  `itensDaPlaylist` são consumidores delas.
- **A ORDEM das perguntas é o que o texto mostra**, e por isso virou contrato:
  uma playlist em espanhol sai como "não começa com Informativo" — o prefixo já
  a elimina —, e o motivo por IDIOMA fica para os VÍDEOS.
- **Guarda o nome CRU.** Um rótulo já formado prova que a regra rodou; só a
  entrada dela diz por que ela produziu aquilo.
- **DUAS metades com datas próprias**: a aba do canal é lida em toda passada, as
  playlists não (a assinatura pula as ~12 extrações). Um carimbo só anunciaria
  como "de agora" uma lista de três dias atrás.
- **O que ENTROU sem data é um ACHADO, não uma recusa** — é a única coisa deste
  caminho que erra em silêncio **e** continua funcionando.
- **O BLOCO É RESUMO, NÃO LISTAGEM** (v1.1.19). Ele nasceu nominal — cada recusa
  com o nome verbatim, e os nomes formados um por linha — e MEDIDO num aparelho
  isso deu **~140 de ~170 linhas** de uma cópia, com "não começa com Informativo"
  repetido sessenta vezes, **enterrando a linha do tempo**, que é o único bloco
  que responde *"o que aconteceu no culto?"*. Hoje: as ACEITAS saem nominais (são
  poucas e são o que prova que a regra achou), as RECUSADAS saem **contadas por
  motivo** com os primeiros nomes CRUS de cada grupo (`SERIE_NOMES_POR_MOTIVO`) —
  é lendo um nome que se descobre uma renomeação em massa, e é para isso que o
  bloco existe —, e os nomes formados viram as **BORDAS** (`N na lista, de "…" a
  "…"`), porque ordem se confere nas pontas e o defeito do MEIO tem sinal
  próprio: o `! entrou SEM data`, que segue nominal. Nenhum corte é silencioso —
  o que sai continua contado. Oráculo: `boot-nativo.test.mjs`.
- **O diário VENCE o índice.** Índice sem o carimbo `serieDiarioEm` conta como
  vencido (`indiceVencido`) — senão um aparelho que já tinha a lista passaria as
  12 h do TTL dizendo "ainda não varrido" justamente enquanto o operador olha. O
  carimbo é escrito nos **dois** caminhos do `fetchSerieIndex`, senão o canal
  seria extraído a cada abertura.
- **A metade do canal é gravada ANTES do primeiro `throw`**: "nenhuma playlist no
  canal" é o caso em que a pergunta "por quê?" mais importa.

### O tamanho, dito em vez de escondido

~52 episódios/ano de ~300 MB em 1080p: o ano passa de **15 GB**. Por isso **não
existe "baixar o álbum"** — o uso normal é tocar o episódio do sábado, que
TRANSMITE sem baixar nada; guardar offline é mandá-lo ao Cronograma ou aos
Favoritos pela folha, um a um.

---
