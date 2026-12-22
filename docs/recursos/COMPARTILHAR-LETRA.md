# Compartilhar letra — rede local, somente leitura

**É outro servidor e outro papel de página, não o telão com mídia escondida.**
O Controle oferece a opção em **Conexões → Compartilhar letra**; o aparelho
Android abre uma porta HTTP separada, e quem está na mesma rede abre o QR/link
no navegador. Não há Internet, serviço de terceiro, conta ou instalação no
visitante. As telas de transmissão continuam na porta 8787 e no seu limite de
três; os leitores de letra ficam na 8788 e não entram em `mirrorEstado.telas`,
`haDestinoDeProjecao()` ou na escolha de saída de áudio.

## O que viaja e o que o visitante vê

- Só texto de **música em cena e letra avulsa projetada**, com a letra inteira
  disponível e a estrofe atual destacada. A seleção/ensaio aberto na Biblioteca
  não decide o que é compartilhado.
- O snapshot é uma função do estado no ar, com campos fechados:
  `{titulo, estrofes:[{rotulo,texto,capa}], indice, estado, revisao}`. `capa`
  conserva o título que ocupa uma posição real de introdução; os textos são
  literais, nunca HTML. Não viajam tempo, caminhos de imagem, cifra, Bíblia,
  avisos, áudio, vídeo, banco do app ou comandos de operação.
- Limites nativos: 200 estrofes, 128 KiB em UTF-8, 8192 caracteres por texto,
  512 no título, 80 no rótulo e 40 no estado. Uma letra acima do limite é
  substituída por um snapshot vazio, com aviso ao controlador — nunca é truncada
  em silêncio nem deixa a anterior passando por atual.
- Pausar conserva a letra com estado `pausado`; **Parar** e o fim natural
  publicam `aguardando` sem estrofes. Cobrir o telão com a cortina não mexe na
  letra compartilhada. Os estados usados pela página são `aguardando`,
  `ao-vivo` e `pausado`; o Kotlin apenas os transporta.

A página `letras/` carrega só `shared/tokens.css`, `shared/letra-reader.js` e
`.css` e os próprios arquivos. O renderer de letra foi extraído para
`shared/letra-reader.js` e é o mesmo desenho do auxiliar do Controle: linhas
`.lv-row.lv-row--letra`, capa, parágrafos separados por linha em branco e
destaque por `.current`. O visitante escolhe fonte e tema no seu navegador
(`localStorage`, chaves `av.letras.*`), não no aparelho do operador. A rolagem
manual suspende o acompanhamento automático, sem apagar o destaque; **Acompanhar
ao vivo** volta a centralizar. A tela que acorda depois de 20 s sem sinal refaz a
conexão na hora, sem esperar o prazo de 40 s. A entrada tardia e cada reconexão recebem o
snapshot completo; não há acesso a `/controle/`, `/shared/db.js`,
`/shared/native.js`, `/m/`, `/par`, `/r` ou `/saf/`. O QR é gerado localmente em
`shared/qr-local.js`, sem imagem externa.

## Fronteira e protocolo

O transporte puro é `LetrasTransporte.kt`; a escolha da rede, serviço em primeiro
plano e wake lock ficam em `LetrasServidor.kt`. Só liga em IPv4 servível por
Wi-Fi ou ponto de acesso, nunca `0.0.0.0`, celular ou VPN. A perda do endereço é
confirmada por 6 s e aí há **uma** tentativa de religar, **na mesma via**: sem
endereço novo nesse instante, ou sem conseguir abrir a porta, fecha só as letras.
Três é o teto de trocas de endereço bem-sucedidas enquanto estiver ligado, não de
tentativas por queda. A mesma regra de interfaces é a do telão, sem compartilhar
`sessões`, tokens ou caminhos dele.

- `GET /`, `GET /letras` e `GET /letras/`: a página do leitor — por isso o `letras/index.html`
  aponta para os próprios arquivos por `../letras/`, que resolve igual nos três
  endereços. Rotas estáticas são um mapa
  exato (página, JS, CSS, tokens e a fonte de ícones, se necessária); qualquer
  outra coisa é 404. Host desconhecido, `Origin` estranho, método diferente de
  GET e corpo recusam.
- `GET /eventos`: SSE público somente leitura, com `event: snapshot` e o JSON
  completo; `: ping` a cada 15 s. Há no máximo 50 fluxos SSE, cada um com sua
  thread depois da promoção; um 51º recebe 503 e a página informa o limite e
  tenta de novo. **A vaga volta por dois caminhos** (`LetrasContrato`): quem fecha
  a página é visto na ronda (`RONDA_MS`, 5 s: `foiEmbora` lê o fim do fluxo); quem
  some da rede sem se despedir, pelo `TCP_USER_TIMEOUT` do socket (`SILENCIO_MS`,
  30 s sem confirmação ⇒ ~35 s medidos no kernel; sem ele, ainda preso aos 100 s).
  O segundo só existe em Android 10+ (`LetrasServidor.limitarSilencio`): antes
  dele o descritor do socket não se duplica, e a vaga espera o TCP desistir.
- O pool curto inicial tem 12 workers e fila limitada de 300 pedidos, para não
  confundir uma rajada de carregamento de páginas com 50 fluxos longos. Cada
  publicação substitui UM último snapshot global; não há fila cumulativa por
  visitante. Escritas travadas têm prazo e fecham só o socket lento, sem segurar
  a publicação para os outros.

## No aparelho e no Controle

A ponte (shell 92) expõe `AVNative.letrasLigar(via)`, `letrasDesligar()`,
`letrasEstado()` e `letrasPublicar(snapshot)`, com `host == null` recusando no
telão. `letrasEstado()` devolve `{ativo,url,via,leitores,erro?,vias}`; somente a
consulta de estado enumera as redes servíveis para o seletor. A opção só aparece
no app; no navegador a seção fica escondida. O botão e o QR usam estado próprio, e
ligar/desligar letras não altera o espelho, o áudio, a mídia ou o Modo Fácil.

### A seção na folha Conexões (`#letrasSecao`, `renderLetras`)

**As peças e o movimento são os da transmissão**, e não uma segunda anatomia:

| peça | classe | regra |
|---|---|---|
| botão | `.cast-acao` / `.ligado` | o rótulo é o recado: `Ligando…`, `Desligando…`, `Desligar compartilhamento` |
| rede | `.cast-redes` | só com mais de uma e com a letra desligada; sem escolha, `letrasLigar('')` e o shell decide |
| bloco ligado | `#letrasLive.aberto` + `.cast-live-in` | expande por `grid-template-rows`, nunca por `hidden`; ao desligar o conteúdo fica até o bloco se recolher |
| endereço | `.cast-addr`, `.cast-url` | à vista o curto (`http://ip:8788`), que é o que se digita; o QR e o Copiar levam o link com `/letras/`. É TEXTO com botão de copiar: o WebView recusa navegar para fora, e um link não faria nada |
| contagem | `.cast-leitores` | uma linha, sem lista de quem lê |

A seção vem **depois** do `#castLive`: antes dele, separava o botão da transmissão
do endereço dela. **Uma resposta `null` da ponte não é "APK antigo"**: só vale isso
enquanto nenhuma leitura respondeu, e a enquete seguinte pergunta de novo; depois
de haver estado, a resposta perdida não muda nada. A leitura que partiu antes de um
toque é descartada (`letrasVez`). Recusa e queda deixam linha no Registro, e os
leitores ligados seguram a oferta de instalar APK (`horaRuimParaAtualizar`).

O `SessionService` recebe uma terceira razão independente, só de letras, e a
notificação própria quando não há cena nem transmissão. O Controle mantém seu
renderer visível enquanto as letras estão ativas, para o publicador continuar
vivo com o app minimizado; o wake lock das letras é separado do de transmissão e
só é renovado por progresso real de entrega. Se o renderer morrer e nascer de
novo, o novo documento consulta o estado e republica **imediatamente**, inclusive
o vazio, porque o servidor sobrevive ao WebView. Publicações são serializadas e
coalescidas, com o índice sendo atualizado pelo relógio ou pelo índice manual
da letra avulsa; conteúdo idêntico não gera revisão nova.

## Verificação e limites

`letras-servidor.test.mjs` cobre a ponte, o payload fechado e a fronteira;
`letras-qr.test.mjs` confere matrizes do QR local contra a libqrencode; o JUnit
`LetrasContratoTest`/`LetrasTransporteTest` cobre protocolo, 50 fluxos, 51º
recusado, rajada de estáticos, cliente lento e encerramento; `letras-web.test.mjs`
exercita o Controle com ponte simulada e a página do leitor com SSE real do
arnês. Esses testes provam o **teto lógico** e o comportamento web/VM. Não
provam sozinhos o desempenho físico em Wi-Fi/hotspot com 50 aparelhos, o app
minimizado em Android real, a tela apagada, nem todos os navegadores de celular.
Essas verificações ficam declaradas em `docs/RESIDUOS.md` e devem ser feitas num
aparelho com o APK novo, antes de contar com o número máximo num culto.
