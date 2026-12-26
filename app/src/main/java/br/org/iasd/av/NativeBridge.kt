package br.org.iasd.av

import android.app.NotificationManager
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.os.Build
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * Serviços que só a Activity pode prestar (SAF, telas, volume, mic, share).
 * O Display não tem host — seu WebView só usa o barramento de mensagens.
 */
interface BridgeHost {
    /** Abre o seletor de pasta do sistema (ACTION_OPEN_DOCUMENT_TREE). */
    fun requestFolderPick(onResult: (Uri?) -> Unit)

    /**
     * Abre o seletor de ARQUIVOS do sistema e devolve os `content://`
     * escolhidos (lista vazia se o operador desistir). Ver o porquê de não ser
     * o `<input type="file">` em `MainActivity.docPicker`.
     */
    fun requestDocPick(mimes: Array<String>, onResult: (List<Uri>) -> Unit)

    /**
     * Declara ao sistema que há download em andamento, para o processo não
     * ser congelado com o app minimizado (ver [SyncService]).
     */
    fun setBackgroundWork(on: Boolean)

    /** Telas de apresentação conectadas agora. */
    fun listDisplays(): JSONArray

    /** Abre o seletor de espelhamento de tela do Android. */
    fun openCastPicker()

    /** Rótulo do alvo de espelhamento disponível neste aparelho. */
    fun describeCastTarget(): String

    /**
     * Abre o seletor de **SAÍDA DE ÁUDIO** do Android (alto-falante, Bluetooth,
     * fone) — ver [MainActivity.openAudioOutputPicker].
     *
     * **Isto é um ATALHO, não controle.** Quem roteia áudio é o sistema: as APIs
     * que escolheriam o aparelho de saída ([android.media.AudioManager] e
     * `AudioPolicy.setUidDeviceAffinity`, `setPreferredDeviceForStrategy`) são
     * `@SystemApi` atrás de `MODIFY_AUDIO_ROUTING`
     * (`signature|privileged|role`), inalcançáveis para um APK assinado com a
     * keystore deste projeto. O que o app pode fazer é levar o operador à tela
     * que o sistema já tem, sem que ele precise achá-la na aba de notificações.
     */
    fun openAudioOutputPicker()

    /** Rótulo do seletor de saída de áudio que este aparelho oferece. */
    fun describeAudioOutputTarget(): String

    /**
     * A CADEIA de saída de áudio inteira, candidato a candidato — cada um com a
     * ação, o rótulo, o tipo (`tela` ou `broadcast`) e o componente que o
     * aparelho oferece, ou `null` se ele não tem esse endereço.
     *
     * Ela existe porque o relato da v1.9.9 não era respondível com o alvo
     * ESCOLHIDO: *"o atalho está abrindo essa janela 'som', enquanto o 'saída de
     * mídia' abre essa outra janela"*. Saber qual pegou não diz quais EXISTEM, e
     * sem isso o ajuste seguinte é palpite.
     */
    fun listAudioOutputCandidates(): JSONArray

    /**
     * O desfecho do ÚLTIMO toque no tile de saída de áudio: `nunca`,
     * `aguardando`, `abriu`, `engolido` — ou **`bloqueado`** (shell 76), que é o
     * engolido LEMBRADO de uma sessão anterior: o app deixou de tentar aquele
     * candidato neste aparelho, e o tile abre a tela seguinte no ato.
     *
     * Ele existe porque o primeiro candidato é um BROADCAST, e `sendBroadcast`
     * não devolve desfecho nenhum — o relato que o criou é *"dessa vez ele não
     * abriu nenhuma janela"*, num aparelho cujo Registro mostrava o receptor
     * PRESENTE. Sem esta memória, um aparelho em que o diálogo nunca sobe é
     * indistinguível de um em que ele sobe.
     */
    fun audioOutputLastOutcome(): String

    /**
     * Abre uma URL `https` FORA do app (navegador, ou o app que a reivindicar).
     * O WebView do Controle recusa navegar para outro origin — ver
     * [WebViewFactory] —, então sem esta rota um link externo não faz nada.
     */
    fun openExternalUrl(url: String)

    /**
     * Abre o GUIA DE SONOPLASTIA numa tela do próprio app ([GuiaSomDialog],
     * shell 87). A URL já passou por [GuiaSom.urlDoGuia] em
     * [NativeBridge.abrirGuia]; [url] leva o marcador `app=1`, [urlFora] é a
     * mesma SEM ele. Se a tela não puder abrir (Activity acabando, `show()`
     * lançando), quem cai no [openExternalUrl] com [urlFora] é o
     * implementador — a ponte já respondeu `true` ao web.
     */
    fun abrirGuia(url: String, urlFora: String)

    /**
     * Abre o SELETOR DE COMPARTILHAMENTO do Android com um texto
     * (`ACTION_SEND` + `createChooser`) — ver [NativeBridge.compartilharTexto].
     *
     * É irmão do [openExternalUrl] e não uma variante dele: aquele MANDA o
     * aparelho abrir um endereço, este OFERECE um texto a quem o operador
     * escolher. Um link aberto no navegador não chega a ninguém.
     */
    fun shareText(texto: String)

    /**
     * Grava [texto] num arquivo do próprio app (`files/registro/[nome]`) e abre
     * o SELETOR DE COMPARTILHAMENTO com ele — o Registro da Verificação
     * (shell 82). [onResult] diz se o seletor abriu.
     */
    fun shareTextFile(nome: String, texto: String, onResult: (Boolean) -> Unit)

    /**
     * Abre o "Salvar como" do sistema para um arquivo BINÁRIO e deixa o destino
     * ABERTO para escrita — ver [PacoteCanal], que é quem escreve nele.
     *
     * Devolve o nome escolhido, ou `""` se o operador desistir (ou se nada
     * pôde ser aberto). É o herdeiro do `salvarTexto` (aposentado no shell 85)
     * para o caso em que os bytes não cabem numa string: o pacote de
     * transferência do acervo passa de gigabytes, e é por isso que ele não
     * pode entrar por aqui de uma vez.
     */
    fun requestPacoteCreate(nome: String, onResult: (String) -> Unit)

    /**
     * Fecha o destino aberto por [requestPacoteCreate] e devolve quantos bytes
     * foram gravados (`-1` se nada estava aberto ou se o fecho falhou).
     */
    fun pacoteFinish(onResult: (Long) -> Unit)

    /**
     * Desiste do pacote em curso: fecha o destino e APAGA o documento parcial.
     * Meio acervo num arquivo é pior que arquivo nenhum — ele importa como se
     * estivesse inteiro até o registro em que os bytes acabam.
     */
    fun pacoteCancel()

    /** Interceptar os botões físicos de volume e mandá-los para o app. */
    fun setCaptureVolumeKeys(on: Boolean)

    /**
     * A TELA INTEIRA SEM A API DE TELA CHEIA (shell 80): paisagem e barras do
     * sistema escondidas, pedidas pelo web quando o vídeo do Modo Fácil entra
     * no ar sem tela conectada. `requestFullscreen` exige um toque recente, e o
     * vídeo que baixa antes de tocar chega tarde; isto não exige nada.
     */
    fun setTelaInteira(on: Boolean)

    /**
     * A PROJEÇÃO É ESTE APARELHO — não há tela conectada, e há algo no ar.
     *
     * Ver [NativeBridge.projecaoLocal]: quem sabe responder isso é o lado web
     * (ele conhece as telas e a cena), e o que o shell faz com a resposta é
     * impedir que o WebView do Controle seja suspenso.
     */
    fun setProjecaoLocal(on: Boolean)

    /** Devolver um passo de volume ao SISTEMA (fader já no limite). */
    fun adjustSystemVolume(step: Int)

    /**
     * Um passo no volume do SISTEMA que DEVOLVE o que aconteceu: `antes`,
     * `depois` e `max`, em degraus de `STREAM_MUSIC`. É a leitura que o
     * `adjustSystemVolume` não dá — sem ela o lado web só podia CONTAR os
     * degraus que pedira, e um degrau recusado (já no máximo, volume fixo)
     * parecia um degrau dado.
     */
    fun stepSystemVolume(step: Int, done: (JSONObject) -> Unit)

    /**
     * O volume de mídia do SISTEMA **lido sem mexer nele**: `{atual, max}`, em
     * degraus de `STREAM_MUSIC`. É o que faltava para o app saber que a barra
     * dele em 100% não faz som nenhum com o telefone no zero (v1.13.65).
     */
    fun systemVolumeAtual(done: (JSONObject) -> Unit)

    /**
     * **DEFINE** o volume de mídia do sistema em fração do máximo (0..1), sem
     * painel e sem som de ajuste — é a abertura do app acertando um piso, não
     * uma ação do operador. `setStreamVolume` com flags 0.
     */
    fun definirSystemVolume(fracao: Double)

    /**
     * O estado do **Não perturbe** do sistema: `{acesso, ligado, filtro}`.
     * `acesso` é a autorização de *Acesso a Não perturbe* — a única coisa que
     * deixa mexer no filtro —, e é ela que o aviso da abertura pergunta antes
     * de oferecer o botão (shell 89).
     */
    fun naoPerturbe(done: (JSONObject) -> Unit)

    /**
     * Liga ou desliga o **Não perturbe**, devolvendo `{ok, motivo}`.
     *
     * O filtro é `ALARMS`, e não `NONE`: o silêncio total amarra as saídas de
     * mídia e de alarme ao toque mudo (o `AudioService` do AOSP), e calaria o
     * louvor. `ALARMS` cala chamada e notificação, deixa o alarme tocar e
     * deixa a mídia sair — que é o "sem toque, mas com som" do pedido.
     */
    fun definirNaoPerturbe(on: Boolean, done: (JSONObject) -> Unit)

    /** Abre a tela de **acesso a Não perturbe** do sistema (a autorização manual). */
    fun abrirAcessoNaoPerturbe()

    /**
     * O tema escolhido no Controle. Ver [NativeBridge.temaClaro] — o CSS não
     * alcança nem os ícones das barras de sistema nem o `windowBackground`.
     */
    fun setTemaClaro(claro: Boolean)

    /** Consome (uma única vez) um compartilhamento recebido por intent. */
    fun takePendingShare(): JSONObject?

    /**
     * O LINK que está na ÁREA DE TRANSFERÊNCIA, se ele for novo.
     *
     * `desde` é o carimbo (`ClipDescription.getTimestamp`) do último conteúdo
     * que o lado web já examinou. **A comparação acontece ANTES de ler**, e é o
     * ponto inteiro deste método: do Android 12 em diante, LER a área de
     * transferência de outro app mostra um aviso do sistema na tela
     * ("… colou do seu bloco de notas"). Consultar a DESCRIÇÃO não mostra nada,
     * então perguntar o carimbo primeiro faz o aviso aparecer no máximo uma vez
     * por item recém-copiado — e nunca a cada vinda ao app.
     *
     * Devolve `{ texto, carimbo }` ou `null`. `null` também quando:
     *
     * - o carimbo é `0` (o sistema não sabe dizer quando aquilo foi copiado):
     *   sem carimbo não há como não reler, e reler a cada retomada é o aviso do
     *   sistema em toda vinda ao app — o preço não vale o recurso;
     * - o app não tem foco (do Android 10 em diante a área de transferência só
     *   é legível com foco, e a descrição volta nula);
     * - o conteúdo não é texto simples, ou não COMEÇA com `http://`/`https://`.
     *
     * Esse último filtro é privacidade, não classificação: quem decide se um
     * endereço é do YouTube é o `controle.js` (invariante 5, e o
     * `extractYouTubeId` já existe lá). O que o filtro faz é impedir que uma
     * senha copiada entre no heap do JavaScript para ser descartada um passo
     * depois — a mesma família do `ShareIntake`, que só aceita `content://`.
     */
    fun readClipboardUrl(desde: Long, onResult: (JSONObject?) -> Unit)

    /**
     * Aplica AGORA a base web que esperava o próximo lançamento e recarrega os
     * dois WebViews. Devolve a versão aplicada, ou `null` se não havia nada.
     * Só a Activity pode fazê-lo: é ela que tem as duas páginas.
     */
    fun applyWebUpdate(onResult: (String?) -> Unit)

    // ---------- telão nas telas da rede local ----------

    /**
     * LIGA a transmissão: o servidor HTTP da rede local que serve o próprio
     * `/web/display/` às telas (bundle + comandos por SSE + mídia por `/m/`).
     *
     * `ip` é o endereço ESCOLHIDO pelo operador, e vazio significa "escolha
     * você" — o primeiro da lista de [EspelhoServidor.redeParaServir], que já
     * vem com o ponto de acesso na frente. Ele só existe porque um aparelho
     * pode ter DUAS redes servíveis ao mesmo tempo (a Wi-Fi da igreja e o
     * ponto de acesso, num rádio duplo), e aí a certa não é adivinhável daqui.
     *
     * Só a Activity pode fazê-lo, e o motivo é a fila: ligar isto na fila de IO
     * da ponte venceria pelo prazo de 60 s durante um download (ver o bloco do
     * telão em [NativeBridge]).
     *
     * Devolve o MESMO objeto de [mirrorState] — com `erro` não-vazio quando não
     * deu —, para o lado web ter um formato só e um desenho só.
     */
    fun startMirror(ip: String, onResult: (JSONObject) -> Unit)

    /** Compartilhamento público de texto, independente das sessões de telão. */
    fun startLyrics(via: String, onResult: (JSONObject) -> Unit)
    fun stopLyrics(onResult: (JSONObject) -> Unit)
    fun lyricsState(onResult: (JSONObject) -> Unit)
    fun publishLyrics(snapshot: String): Boolean

    /**
     * DESLIGA o espelho. Síncrono e sem resposta: quem chama já sabe o que
     * pediu, e o desfecho aparece no [mirrorState] seguinte.
     */
    fun stopMirror()

    /** Estado da transmissão para a folha do Controle (endereço, telas). */
    fun mirrorState(onResult: (JSONObject) -> Unit)

    /** O anel de diagnóstico do espelho, em DADO — a frase é do `controle.js`. */
    fun mirrorDiag(onResult: (JSONObject) -> Unit)

    /**
     * DERRUBA UMA tela da rede, pelo RÓTULO ("tela B") — o único identificador
     * que a folha do operador tem. Rótulo em branco é recusado, e não vale
     * "todas".
     */
    fun derrubarTela(rotulo: String, onResult: (Boolean) -> Unit)

    /** Importa o `.p12` do espelho. `onResult("")` = deu certo; senão, a frase. */
    fun mirrorCertImport(origem: String, senha: String, onResult: (String) -> Unit)

    /**
     * `{ temCert, host, ate, nome, noAr, servindoTls }` — o que a folha do
     * espelho desenha. Os dois últimos NÃO são supérfluos: o estado GUARDADO e
     * o estado NO AR divergem (importar um certificado com o espelho já ligado
     * não promove o socket a TLS), e sem eles a folha anuncia "certificado
     * válido" sobre um endereço `http://`.
     */
    fun mirrorCertState(onResult: (JSONObject) -> Unit)

    /**
     * Apaga o certificado: o espelho volta a HTTP claro no próximo ligar.
     *
     * **Devolve o desfecho** (`true` = não há mais `.p12`), e não um "pedi" —
     * um `File.delete()` que falha deixava a folha dizer "apagado" com a chave
     * privada ainda no disco. Fechado na K4; ver o KDoc do
     * [EspelhoCert.apagar].
     */
    fun mirrorCertRemove(onResult: (Boolean) -> Unit)

    /** Bytes livres no armazenamento PRÓPRIO do app — é lá que o pacote a
     *  compartilhar é escrito, e ele não tem como pedir o cartão do operador. */
    fun pacoteEspacoLivre(): Long

    /** Abre o pacote num arquivo do PRÓPRIO app, sem seletor. Devolve o nome
     *  gravado, ou `""` quando não deu (sem espaço, sem permissão de escrita). */
    fun pacoteCreateLocal(nome: String, onResult: (String) -> Unit)

    /** Oferece o pacote JÁ PRONTO pelo seletor de compartilhamento. Devolve os
     *  bytes do arquivo, ou `-1` (não há pronto, ou ele sumiu do disco). Não
     *  fecha nada: é isso que o torna repetível. */
    fun pacoteShare(onResult: (Long) -> Unit)

    /** Joga fora o pacote pronto — o operador quer fazer outro. */
    fun pacoteDescartarPronto()

    /** O que o shell sabe do pacote, em texto, para o Registro. */
    fun pacoteDiag(): String

    /**
     * O PACOTE PRONTO que espera o envio, ou `null` quando não há.
     *
     * `{ nome, bytes }`, com os `bytes` saindo do `length()` do DISCO e não de
     * memória — é a distinção que a v1.8.22 pagou ("o que o canal contou não é
     * o que o outro app vai ler"), e aqui ela decide se o tile deve sequer
     * oferecer o envio.
     *
     * Ele existe porque o `pacotePronto` do companion SOBREVIVE ao documento e
     * o do lado WEB não: lá é um `let` de página, e um OTA aplicado, a morte do
     * renderer ou uma recriação de Activity recarregam a página com ele em
     * `null`. O tile voltava a oferecer "Exportar" com gigabytes prontos no
     * disco, e tocar nele refazia minutos de trabalho. É o mesmo buraco que o
     * `lerEspelho()` do `init()` fecha para o `mirrorEstado`, e pela mesma
     * razão escrita: *"o servidor vive no SHELL e sobrevive ao documento"*.
     */
    fun pacoteProntoEstado(): JSONObject?

    /**
     * APAGA o documento do SAF que uma URL `/saf/<token>` serve — o arquivo do
     * pacote que a importação acabou de consumir.
     *
     * Devolve `""` quando apagou, ou a FRASE do motivo quando não deu. Duas
     * respostas e não um booleano, pela mesma razão do `espelhoCertImportar`:
     * "não apagou" tem causas que pedem coisas diferentes de quem lê o
     * Registro (o provedor não permite, o arquivo já não existe, o token não é
     * mais conhecido).
     */
    fun pacoteConsumirOrigem(url: String, onResult: (String) -> Unit)

    /** Abre o `.avpkg` de UM CULTO em `files/pacote/culto/` (shell 90). O fecho o promove ao
     *  pronto do CULTO, nunca ao do acervo. Devolve o nome gravado, ou `""`. */
    fun pacoteCreateCulto(nome: String, onResult: (String) -> Unit)

    /** Grava a página `pagina` (1..6) da capa, PNG em base64, ao lado do culto. Bytes ou `-1`. */
    fun pacoteCapaGravar(pagina: Int, base64: String): Long

    /** Oferece o culto pronto + as capas (`ACTION_SEND_MULTIPLE`). Bytes do `.avpkg`, ou `-1`. */
    fun pacoteShareCulto(onResult: (Long) -> Unit)

    /** Oferece SÓ as páginas 1..`paginas` já gravadas (shell 93). Quantas foram, ou `-1`. */
    fun pacoteShareCapas(paginas: Int, onResult: (Int) -> Unit)
}

/**
 * `window.__AVBridge` — a superfície nativa vista pelo JavaScript.
 *
 * O lado web nunca fala com esta classe diretamente: `shared/native.js`
 * embrulha tudo em Promises e publica a API pública `window.AVNative`
 * documentada no contrato. Aqui só existe o transporte.
 *
 * ATENÇÃO: todo método `@JavascriptInterface` é chamado numa thread própria
 * do WebView — nada aqui pode tocar a UI sem `post`/`runOnUiThread`.
 */
class NativeBridge(
    private val ctx: Context,
    private val role: String,
    private val host: BridgeHost?,
    private val webRef: () -> WebView?,
) {

    companion object {
        /**
         * Versão do shell nativo. Um bundle web declara em `minShell` a versão
         * mínima de que precisa, e o OTA recusa atualizações que exijam mais do
         * que o shell instalado oferece (ver [WebUpdater]).
         *
         * **Subir SEMPRE que a superfície da ponte mudar** — e "superfície"
         * inclui a FORMA de um retorno e o COMPORTAMENTO de um método, não só a
         * assinatura. Três regras que o histórico deste contrato já cobrou:
         *
         * - **Remoção de recurso é remoção dos DOIS lados do fio, no mesmo
         *   lote.** Apagar o produtor de um campo e deixar o consumidor de pé
         *   não produz silêncio: `optBoolean`/`optLong` leem ausente como
         *   `false`/`0`, valores LEGÍTIMOS que o consumidor interpreta como
         *   medição. O inverso também vale — um produtor sem consumidor é a
         *   armadilha de quem repuser a leitura amanhã.
         * - **A degradação vale nos dois sentidos:** bundle antigo em shell
         *   novo e bundle novo em shell antigo caem num comportamento
         *   declarado, nunca numa meia-verdade.
         * - **Um método novo NÃO chega por OTA**, e guarda de versão no lado
         *   web é proibida — nada de comparar este número. O método novo nasce
         *   OPCIONAL: o `native.js` pergunta `typeof B.<nome> === 'function'`
         *   e, sem ele, devolve o desfecho de "não há" (`null`/`false`) na
         *   hora, e quem chama tem um caminho para isso. É capacidade, não
         *   versão: o PISO é o `minShell`, que não sobe por um método opcional.
         *
         * A regra inteira está no `docs/shell/PONTE.md` (seção do
         * `SHELL_VERSION`); a tabela dos degraus, no `docs/HISTORICO.md`.
         */
        const val SHELL_VERSION = 93

        /**
         * O CONSUMIDOR DA LAN para o barramento (telão por comandos, E2 —
         * `docs/TELAO-POR-COMANDOS.md` §3.2): a `MainActivity` o aponta para o
         * `EspelhoServidor.difundirJson` enquanto o servidor estiver no ar, e
         * o anula ao desmontar. Ele vive no `companion` porque `busPost` chega
         * pelas pontes de TODOS os WebViews (Controle, telão, espelho) e o
         * consumidor é um só. `@Volatile`: escrito pela main, lido de qualquer
         * thread de WebView. Nulo = nenhum custo no caminho quente.
         */
        @Volatile
        var tapLan: ((String) -> Unit)? = null

        /**
         * Por quanto tempo um `display-status` do TELÃO cala o `tela-status`
         * — ver [snoopDisplayStatus]. Folga sobre o compasso do status (~4 Hz)
         * para uma batida perdida não devolver a palavra às telas da rede.
         *
         * ESPELHA O `DISPLAY_TIMEOUT` DO `controle.js` (2500), e o valor tem de
         * bater: lá é o `telaoAtivo()` que decide a MESMA precedência, no
         * `if (!doTelao && telaoAtivo()) return`. Valeu 3.000 até a v1.8.42 —
         * meio segundo em que o web já tinha passado a referência à tela da
         * rede e este lado ainda suprimia o `tela-status`, congelando a posição
         * na notificação e na tela de bloqueio. Duas contas com réguas
         * diferentes elegem telas diferentes; é o mesmo argumento que já
         * mantém o [TELA_REF_SILENCIO_MS] abaixo colado no do `controle.js`.
         */
        private const val PRECEDENCIA_TELAO_MS = 2_500L

        /**
         * Quando o TELÃO de verdade falou pela última vez. NO COMPANION, e a
         * mudança é correção além de conveniência: cada papel tem a PRÓPRIA
         * instância de ponte, então um campo de instância nunca cruzava o
         * display-status (que chega pela ponte do telão) com o `tela-status`
         * — a precedência era comparada contra um relógio que o outro lado
         * nunca escrevia. Compartilhado, ela passa a valer entre papéis — e
         * para o `tela-status` do telão por comandos, que nem ponte tem (chega
         * pelo `POST /r` do servidor da LAN).
         */
        @Volatile
        private var ultimoStatusDoTelaoMs = 0L

        /**
         * Por quanto tempo a TELA ELEITA continua sendo a referência depois de
         * calar. Espelha o `TELA_REF_SILENCIO_MS` do `controle.js`, e o valor
         * espelha de propósito: duas contas de eleição com réguas diferentes
         * elegeriam telas diferentes.
         */
        private const val TELA_REF_SILENCIO_MS = 5_000L

        /**
         * A TELA ELEITA como referência de tempo, e quando ela falou.
         *
         * [ultimoStatusDoTelaoMs] resolve telão × telas; esta é a outra metade
         * da mesma regra, ENTRE as até três telas pareadas. Cada uma emite
         * `tela-status` a ~4 Hz pelo `POST /r` e
         * [SessionService.updateFromDisplay] supõe UMA fonte: com duas
         * alternando, o `playing` e a posição de uma contradizem os da outra a
         * cada batida — uma tela que acabou de entrar (ou de recarregar)
         * reporta 0 s e pausado enquanto as outras reportam o meio do louvor, e
         * a barra da tela de bloqueio anda para a frente e para trás. É o mesmo
         * defeito que a precedência existe para impedir, um nível abaixo.
         *
         * A eleita é a PRIMEIRA VISTA e troca quando cala por
         * [TELA_REF_SILENCIO_MS] — a regra do `controle.js` (`telaRefId`),
         * verbatim; a única diferença é o relógio (`elapsedRealtime`,
         * monotônico, contra o `Date.now()` de lá). Não precisa ser zerada ao
         * fim da cena: o silêncio já troca a eleita.
         */
        @Volatile
        private var telaRefId: String? = null

        @Volatile
        private var telaRefEmMs = 0L

        /**
         * O snoop da notificação de mídia, chamável DE FORA de uma ponte —
         * é o que alimenta a MediaSession quando o status vem do servidor da
         * LAN (`tela-status`, E5) com o app minimizado e o WebView do Controle
         * estrangulado. Não é decisão de transporte: copia campos que o lado
         * web já calculou — a exceção documentada do snoop desde sempre.
         */
        fun snoopStatusDeFora(ctx: Context, json: String) {
            if (!json.contains("display-status") && !json.contains("tela-status")) return
            val o = try { JSONObject(json) } catch (e: Exception) { return }
            val tipo = o.optString("type")
            if (tipo != "display-status" && tipo != "tela-status") return
            // A PRECEDÊNCIA é a mesma do `controle.js`: com um telão de verdade
            // emitindo, espelho e telas da rede são ruído — duas fontes
            // alternadas dão uma barra que anda para a frente e para trás.
            val agora = android.os.SystemClock.elapsedRealtime()
            if (tipo == "display-status") {
                ultimoStatusDoTelaoMs = agora
            } else {
                if (agora - ultimoStatusDoTelaoMs < PRECEDENCIA_TELAO_MS) return
                // E ENTRE AS TELAS vale a ELEIÇÃO — ver [telaRefId]. Sem ela a
                // precedência resolve só metade do problema: calado o telão, as
                // até três telas pareadas passam a alternar entre si.
                val id = o.optString("__tela").ifEmpty { "?" }
                if (telaRefId == null || agora - telaRefEmMs > TELA_REF_SILENCIO_MS) {
                    telaRefId = id
                }
                if (id != telaRefId) return
                telaRefEmMs = agora
            }
            SessionService.updateFromDisplay(
                ctx,
                playing = o.optBoolean("playing"),
                positionMs = (o.optDouble("currentTime", 0.0) * 1000).toLong(),
                durationMs = (o.optDouble("duration", 0.0) * 1000).toLong(),
            )
        }

        /**
         * Fila do IO CURTO da ponte, **compartilhada por todas as instâncias**.
         *
         * Só o que responde em milissegundos: leitura de `version.json`, o
         * estado do OTA, e a varredura de uma pasta pelo `ContentResolver`. O
         * trabalho LONGO mora em [transferencia] e [extracao] — ver o porquê
         * lá.
         *
         * **NADA DE REDE AQUI, nem uma consulta "rápida".** O antigo
         * `apkProcurar` morou nesta fila (até a X1 o remover) e é a lição: uma
         * pergunta à API do GitHub com 20 s de connect mais 20 s de read
         * trava, no pior caso, por 40 s a fila de que `atualizacaoEstado` e
         * `listFolder` dependem — e os dois não erram, mentem baixinho (o
         * `call()` do lado web resolve
         * `null` aos 60 s, e a lista vazia do `listFolder` o `controle.js` lê
         * como "a pasta sumiu do aparelho"). Rede lendo metadados é a
         * definição da [extracao].
         *
         * Um executor por instância vazava: `newSingleThreadExecutor` cria uma
         * thread de core sem timeout e não-daemon, viva até um `shutdown` que
         * nunca acontecia — e a ponte é reconstruída a cada morte de renderer e
         * a cada ciclo de desconexão/reconexão do dongle, cada uma retendo a
         * `NativeBridge` inteira (e, por ela, a Activity/Presentation antigas).
         * Nada nesta fila é por-WebView: é IO genérico. Daemon para nunca
         * segurar o encerramento do processo.
         */
        private val io = Executors.newSingleThreadExecutor { r ->
            Thread(r, "av-bridge-io").apply { isDaemon = true }
        }

        /**
         * A fila das TRANSFERÊNCIAS LONGAS — o download do YouTube e o do APK.
         *
         * Ela existe porque [io] é de UMA thread só, e é isso que fazia uma
         * transferência de minutos bloquear tudo o mais que passa pela ponte.
         * Do lado web `CALL_TIMEOUT_MS` é de 60 s e o `call()` resolve `null` ao
         * vencer — então, com um vídeo de 300 MB baixando, `listFolder` devolvia
         * lista vazia e `atualizacaoEstado` respondia nada. Nenhum deles erra:
         * todos mentem
         * baixinho, e o pior é o `listFolder`, cuja lista vazia o `controle.js`
         * lê como "a pasta sumiu do aparelho".
         *
         * Continua sendo UMA THREAD, e isso é invariante e não economia: o
         * resgate de download do [YoutubeGrab] é um slot único e o mapa de
         * parciais supõe **um download por vez**. O `ytDiscard` mora aqui pelo
         * mesmo motivo — ele mexe nesse mesmo estado, e fora desta fila poderia
         * apagar o parcial de um download em curso.
         */
        private val transferencia = Executors.newSingleThreadExecutor { r ->
            Thread(r, "av-bridge-transf").apply { isDaemon = true }
        }

        /**
         * A fila das EXTRAÇÕES — o que vai à rede ler metadados (busca do
         * YouTube, playlists de um canal, os detalhes de um vídeo) e a
         * rasterização de um PDF.
         *
         * Separada da [transferencia] porque estas são de SEGUNDOS e aquela é de
         * minutos: enfileirá-las atrás de um download deixaria o "Tocar agora"
         * de um vídeo esperando o hinário terminar de baixar — e, vencido o
         * prazo de 60 s, caindo no download sem que nada explicasse por quê.
         *
         * Também de uma thread só: as extrações compartilham a inicialização
         * global do NewPipe, e serializá-las é mais barato que auditar a
         * biblioteca inteira.
         *
         * **E é a fila de um TOQUE, nunca de uma varredura.** O preço acima é
         * aceitável para UMA pergunta esporádica na frente do operador; trabalho
         * de MASSA aqui esgota o único fio e empurra todo "Tocar agora" para
         * além dos 60 s. É por isso que a varredura de cifras tem fila própria
         * ([cifra]), e é a pergunta a fazer antes de pôr qualquer coisa aqui.
         */
        private val extracao = Executors.newSingleThreadExecutor { r ->
            Thread(r, "av-bridge-extr").apply { isDaemon = true }
        }

        /**
         * A fila da CIFRA — o `GET` da página do Cifra Club ([cifraHtml]), e
         * só ele.
         *
         * Ela é PRÓPRIA porque o trabalho dela é de MASSA e o da [extracao] é
         * de TOQUE. A varredura do acervo roda na ABERTURA sobre tudo que está
         * baixado e com SEIS requisições concorrentes do lado web, então
         * enquanto ela corre há sempre ~6 tarefas de cifra à frente de quem
         * chegar depois — cada uma com o prazo do [CifraFonte] valendo para
         * connect E para read. Compartilhando a fila, um "Tocar agora"
         * esperava essa cabeça inteira e podia vencer os 60 s do `call()`: a
         * promessa resolve `null` e a cena cai no download de centenas de MB,
         * sem nada na tela que explique.
         *
         * Sair da [extracao] é seguro porque o que obriga AQUELA fila a ser de
         * uma thread só é a inicialização global do NewPipe, e o [CifraFonte]
         * não o toca (é um `HttpURLConnection` avulso). Esta continua de UMA
         * thread pelo motivo dela: `CifraFonte.ultimaTentativa` é o veredito da
         * ÚLTIMA busca, e escritas concorrentes fariam a linha "Cifra:" do
         * Registro descrever uma tentativa que não é a que o `cifra.js` está
         * relatando ao lado.
         */
        private val cifra = Executors.newSingleThreadExecutor { r ->
            Thread(r, "av-bridge-cifra").apply { isDaemon = true }
        }

        /**
         * A fila do APK — o download do pacote de atualização e a entrega dele
         * ao instalador do sistema ([apkInstalar]).
         *
         * Própria, e NÃO a [transferencia]: aquela é de uma thread porque o
         * resgate do [YoutubeGrab] é um slot único, e o APK não compartilha
         * estado nenhum com ele. Enfileirado ali, o download do app começava
         * depois de um vídeo de centenas de megabytes — e os 15 min do
         * `APK_TIMEOUT_MS` do lado web contavam essa ESPERA. Quando o APK
         * enfim começava, o web já tinha resolvido `null` e declarado "não
         * deu", enquanto o pacote terminava e o instalador abria sozinho
         * minutos depois: o desfecho que o prazo longo existe para evitar.
         */
        private val apk = Executors.newSingleThreadExecutor { r ->
            Thread(r, "av-bridge-apk").apply { isDaemon = true }
        }

        /**
         * Há um download de APK EM CURSO — ligado no fio do WebView, ANTES de
         * enfileirar. Sem ele, dois toques em "Atualizar" viram duas tarefas:
         * a segunda acha o `.apk` já baixado, não baixa nada e abre o
         * instalador DE NOVO. Vive no `companion` porque a ponte é
         * reconstruída a cada morte de renderer e a fila é uma só.
         */
        private val apkEmCurso = java.util.concurrent.atomic.AtomicBoolean(false)

        /**
         * A fila do DESVIO DE CORS das fotos de fundo ([r2Imagem]) — mesmo
         * motivo da [cifra], pelo mesmo argumento: o trabalho dela é de MASSA
         * (a varredura automática dos fundos busca até `NET_CONCURRENCY` — 6 —
         * fotos concorrentes do lado web) e a da [extracao] é de TOQUE.
         * Compartilhar [extracao] faria um "Tocar agora" de vídeo esperar
         * atrás de uma fila de centenas de fotos, e o `busca do canal` de uma
         * série na frente de quem chegasse depois.
         *
         * Própria e não a [cifra]: são hosts, protocolos e cargas diferentes
         * (imagem binária × HTML), e nada aqui toca `CifraFonte.ultimaTentativa`
         * nem o inverso — dois vereditos de diagnóstico independentes que uma
         * fila só faria colidir.
         */
        private val r2img = Executors.newSingleThreadExecutor { r ->
            Thread(r, "av-bridge-r2img").apply { isDaemon = true }
        }
    }

    // ---------- identidade ----------

    @JavascriptInterface
    fun shellVersion(): Int = SHELL_VERSION

    /** `"controle"` ou `"display"` — o web usa para saber qual papel executa. */
    @JavascriptInterface
    fun role(): String = role

    /**
     * `versionName` do APK instalado — o índice de versão do SHELL mostrado na
     * UI. É diferente de [SHELL_VERSION] (contrato interno da ponte, usado pela
     * válvula `minShell` do OTA): este é legível pelo operador e muda a cada
     * Release. Shell e base web atualizam por caminhos independentes (instalar
     * APK × OTA), então precisam ser legíveis à parte.
     */
    @JavascriptInterface
    fun appVersion(): String = try {
        ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName ?: ""
    } catch (e: Exception) {
        ""
    }

    /**
     * A base web carregou por inteiro — desarma o watchdog de boot do OTA.
     * Sem esta confirmação, um bundle baixado que quebre é descartado no
     * lançamento seguinte e o app volta ao embutido no APK.
     *
     * **Só o Controle confirma.** O papel já chega aqui pelo construtor, e
     * aceitar a confirmação do telão furava o watchdog por um caminho
     * independente: o Display carrega uma fração do código (não tem playlist,
     * transporte, Bíblia, Cronograma), então um bundle que quebre SÓ o
     * `controle.js` — de longe o arquivo mais provável de quebrar — era
     * confirmado pela página do Display, que carregou bem, e adotado para
     * sempre. Confirmar por ele não prova nada sobre o Controle.
     */
    @JavascriptInterface
    fun otaConfirm() {
        if (role != "controle") return
        WebUpdater.confirmBoot(ctx)
    }


    /**
     * APLICA a atualização agora e recarrega as duas páginas — a pedido
     * explícito do operador (ver `WebUpdater.applyNow` para o que isto flexiona
     * e por quê).
     *
     * Só o Controle: o telão não decide isto, e não tem como — ele não tem host.
     */
    @JavascriptInterface
    fun otaApply(callId: String) {
        if (host == null) { resolve(callId, "null"); return }
        host.applyWebUpdate { versao ->
            resolve(callId, if (versao == null) "null" else JSONObject.quote(versao))
        }
    }

    /**
     * PROCURAR. Com `forcar`, pula o piso entre consultas — é o operador
     * tocando um botão, e um botão que não faz nada porque um relógio interno
     * acha que é cedo demais é pior que a requisição extra. Sem ele, é o
     * cutucão de rotina da enquete do lado web, e aí quem decide é o piso
     * PRÓPRIO dela (`WebUpdater.cutucaoDaTela`): a enquete bate a cada 10 s, e
     * o piso comum de 5 s não reprovava nenhuma delas — o que se anunciava como
     * "lê o disco" era uma consulta à rede a cada dez segundos, para sempre.
     *
     * NÃO espera a resposta da rede: quem entrega o desfecho é a enquete do
     * lado web ou o empurrão do shell quando o bundle fica pronto
     * (`window.__avAtualizacao`). Segurar a promise pelo tempo de um download
     * de megabytes só daria um botão travado.
     *
     * Só o Controle — o telão não pede atualização.
     */
    @JavascriptInterface
    fun otaCheck(forcar: Boolean) {
        if (host == null) return
        if (forcar) WebUpdater.checkAsync(ctx, "pedido do operador", true)
        else WebUpdater.cutucaoDaTela(ctx)
    }

    /**
     * O estado da procura, em uma linha, para o Registro — com a cópia do guia
     * de sonoplastia no fim ([GuiaAtualizacao.diag], shell 93).
     *
     * "Não apareceu aviso nenhum" tem pelo menos quatro causas indistinguíveis
     * da tela: não há versão nova, a busca falhou, o bundle exige um shell mais
     * novo, ou a pergunta está esperando o telão esvaziar. Sem isto a única
     * resposta possível era um palpite.
     */
    @JavascriptInterface
    fun otaDiag(callId: String) {
        io.execute {
            resolve(callId, JSONObject.quote(if (host == null) ""
                else WebUpdater.diag(ctx) + " · " + GuiaAtualizacao.diag(ctx)))
        }
    }

    /**
     * O canal do OTA (shell 91) → `{teste}`; `null` sem host. A chave mora no
     * SHELL (`WebUpdater.canalTeste`), e não no `localStorage`: quem busca o
     * manifesto é a ronda do Kotlin, que roda sem página nenhuma.
     */
    @JavascriptInterface
    fun otaCanal(callId: String) {
        if (host == null) { resolve(callId, "null"); return }
        io.execute {
            resolve(callId, JSONObject().put("teste", WebUpdater.canalTeste(ctx)).toString())
        }
    }

    /**
     * Liga/desliga o canal de teste (shell 91) e procura na hora; resolve o
     * `{teste}` que ficou gravado. Só o Controle — sem host, `null`.
     */
    @JavascriptInterface
    fun otaCanalDefinir(teste: Boolean, callId: String) {
        if (host == null) { resolve(callId, "null"); return }
        io.execute {
            WebUpdater.definirCanalTeste(ctx, teste)
            resolve(callId, JSONObject().put("teste", WebUpdater.canalTeste(ctx)).toString())
        }
    }

    // ---------- o FAROL: medir o alcance sem medir ninguém (shell 58) ----------

    /**
     * O estado do farol → `{ conta, ultimo, diag }`.
     *
     * Ver [Farol] para o desenho. Aqui só o que a ponte precisa dizer:
     *
     * - `conta` é o VEREDITO, não a chave. Ele já embute o build debuggável,
     *   então a tela não precisa saber que existe um segundo motivo para um
     *   aparelho não contar — e não pode ficar desatualizada quando aparecer um
     *   terceiro. Quem decide é [Farol.contar], num lugar só.
     * - `ultimo` é epoch em ms, e `0` é "nunca acendeu". Quem escreve a frase é
     *   o `controle.js`: Kotlin devolve JSON, a UI monta o texto.
     *
     * Na fila [io] porque é isso mesmo — duas leituras de `SharedPreferences`,
     * sem rede. O farol EM SI nunca roda aqui: ele tem fila própria, e é a
     * ronda do OTA que o aciona.
     *
     * ELE É SÓ LEITURA desde o shell 61, e o consumidor é o REGISTRO: a linha
     * "Alcance:" responde *"o farol chegou a acender?"*, que é a pergunta que
     * faz aquele texto ser copiado. A chave que ele acompanhava (`farolContar`)
     * saiu — ver o bloco logo abaixo.
     *
     * Sem `host` devolve `{}` (invariante 9): é diagnóstico do Controle, e um
     * script de terceiro no documento do telão não tem por que saber quando
     * aquele aparelho acendeu — nem que o farol existe.
     */
    @JavascriptInterface
    fun farolEstado(callId: String) {
        io.execute {
            if (host == null) { resolve(callId, "{}"); return@execute }
            val o = JSONObject()
            runCatching {
                o.put("conta", Farol.contar(ctx))
                o.put("ultimo", Farol.ultimo(ctx))
                o.put("diag", Farol.diag())
            }
            resolve(callId, o.toString())
        }
    }

    /*
     * (`farolContar` saiu no shell 61. Era a chave "este aparelho entra na
     *  contagem", e ela foi descartada a pedido do operador — *"descarte a
     *  opção de contagem de uso como opcional, deixe sempre ativo, não preciso
     *  do sistema de exclusividade"*. Ver o KDoc de [Farol]: o que sobra é a
     *  exclusão do build debuggável, que nunca foi opção de ninguém.
     *
     *  ENCOLHER A PONTE É UM LOTE APK + WEB PUBLICADO JUNTO, e é por isso que
     *  este lote leva `shellTag` no `version.json`: um bundle que já não desenha
     *  a chave é inofensivo num shell 60, mas o `Farol.contar` que deixa de ler
     *  a preferência só chega instalando o APK — e é ELE que devolve à contagem
     *  um aparelho marcado "fica de fora" que ficaria sem tela para desmarcar.)
     */

    /**
     * OS DOIS CANAIS DE ATUALIZAÇÃO, numa fotografia só (shell 43).
     *
     * `{ web, webAtual, shell, shellBytes, shellAtual, webNotas, diag }` — ver
     * [WebUpdater.estado] para o que cada campo responde e para por que eles
     * precisam ser lidos no mesmo instante.
     *
     * `webNotas` (shell 47) é a LINHA DO TEMPO do que vem na atualização, lida
     * do `notas.json` do PRÓPRIO bundle baixado — ver [WebUpdater.notasPendentes]
     * para por que ela não viaja no manifesto.
     *
     * Na fila de IO porque lê o `version.json` do bundle staged — e agora o
     * `notas.json` ao lado dele, do mesmo diretório e com teto de tamanho. Só o
     * Controle, como os irmãos: o telão não pergunta por atualização.
     */
    @JavascriptInterface
    fun atualizacaoEstado(callId: String) {
        if (host == null) { resolve(callId, "null"); return }
        io.execute { resolve(callId, WebUpdater.estado(ctx).toString()) }
    }

    // ---------- atualização do PRÓPRIO APK (shell 35) ----------

    /**
     * Baixa o APK e ABRE O INSTALADOR do sistema. `''` = deu certo, senão a
     * FRASE do erro — o mesmo contrato do `espelhoCertImportar`.
     *
     * Ele **não instala**: quem instala é o diálogo do Android, e está certo
     * que seja. Instalar derruba o app inteiro, com a projeção junto, e a hora
     * é decisão do operador. Quem nem oferece o botão na hora errada é o
     * `controle.js`, pelo `horaRuimParaAtualizar()`.
     *
     * O progresso vai por `window.__avApk(pct)` — um download de dezenas de MB
     * numa rede de igreja é minutos, e uma tela parada sem número é
     * indistinguível de travamento.
     */
    @JavascriptInterface
    fun apkInstalar(callId: String) {
        if (host == null) { resolve(callId, JSONObject.quote("indisponivel")); return }
        // A GUARDA É AQUI, no fio do WebView — ver [apkEmCurso]: a fila de uma
        // thread serializa as tarefas, mas duas delas seriam duas INSTALAÇÕES,
        // uma atrás da outra.
        if (!apkEmCurso.compareAndSet(false, true)) {
            resolve(callId, JSONObject.quote("ja ha um download em curso"))
            return
        }
        apk.execute {
            val erro = try {
                ShellUpdater.baixarEInstalar(ctx) { pct ->
                    val w = webRef()
                    w?.post { w.evaluateJavascript("window.__avApk && window.__avApk($pct);", null) }
                }
            } finally {
                apkEmCurso.set(false)
            }
            resolve(callId, JSONObject.quote(erro))
        }
    }

    // ---------- barramento de comandos ----------

    @JavascriptInterface
    fun busPost(json: String) {
        MessageBus.post(webRef(), json)
        snoopDisplayStatus(json)
        // O TAP DA LAN (telão por comandos, spec §3.2). Aqui, e NUNCA no
        // `MessageBus.post`: por aqui só passa o que o LADO WEB emitiu — uma
        // mensagem que o Kotlin injetar de volta no barramento (o `tela-status`
        // da E5) entra por `MessageBus.post(null, …)` e não ecoa para as telas
        // da rede. É o que fecha o laço de eco por construção.
        tapLan?.invoke(json)
    }


    /**
     * Lê de passagem o `display-status` que o telão emite a 2 Hz e mantém a
     * sessão de mídia em dia com ele.
     *
     * Existe porque a notificação NÃO pode depender do JS do Controle estar
     * rodando: com o app minimizado e sem áudio audível no celular, o sistema
     * estrangula aquele WebView e `pushNowPlaying` para de ser chamado — a
     * notificação congela com o botão em "play" e a barra parada enquanto o
     * telão segue projetando. (A pista foi que ligar o áudio local fazia o
     * defeito sumir: áudio audível isenta a página do estrangulamento.)
     *
     * O status do telão já passa por aqui de qualquer jeito (o WebView do
     * Display o envia por `busPost`), e a `Presentation` não é estrangulada — é
     * uma fonte que continua viva quando a outra não está.
     *
     * NÃO é decisão de transporte (invariante 5): só copia dois campos que o
     * lado web já calculou. Título, subtítulo e modo de slide continuam vindo de
     * `nowPlaying`; sem cena publicada, nada é inventado aqui.
     */
    private fun snoopDisplayStatus(json: String) = snoopStatusDeFora(ctx, json)

    // ---------- sessão de culto ----------

    /**
     * Ligado enquanto houver QUALQUER download em curso (hinos, álbuns,
     * Bíblia, pastas). O lado web conta as tarefas ativas e só desliga na
     * última — ver `bgWorkBegin`/`bgWorkEnd` em `controle.js`.
     */
    @JavascriptInterface
    fun keepAlive(on: Boolean) {
        host?.setBackgroundWork(on)
    }

    /**
     * Progresso do download em curso, para a notificação do serviço em primeiro
     * plano. Com o app minimizado — o uso normal durante uma sincronização —
     * ela é a única janela para o que está acontecendo.
     *
     * O JSON vem do lado web (`AVNative.bgProgress`), que sabe o que está
     * baixando e a que ritmo:
     * `{ label, done, total, etaMs, items, idleMs, bytes }`. CAMPO NOVO AQUI É
     * CAMPO NOVO NO `native.js`, sempre: ele REMONTA o objeto campo a campo, e
     * `optBoolean`/`optLong` leem ausente como `false`/`0` — valores legítimos,
     * sem exceção e sem log. Foi assim que `bytes` passou dezenove versões sem
     * viajar, e a notificação mostrou BYTES como se fossem ITENS.
     *
     * `items` traz UM nome em destaque. São 6 downloads simultâneos, mas o lado
     * web manda um de cada vez, tirado de uma FILA (FIFO) dos itens que já
     * entraram em download: cada nome sai uma ÚNICA vez, em ordem, no ritmo
     * médio medido por item (`bgItemStart`/`bgSpinMs`). Não é rodízio entre os
     * itens em voo — rodízio traria o mesmo nome de volta e a lista não iria a
     * lugar nenhum — nem espelho do que está no ar: é ilustrativo, e CONGELA
     * quando a tarefa passa de 90 s sem evento real. Continua sendo lista só por
     * compatibilidade com bundles anteriores à v5.13.
     *
     * `idleMs` é há quanto tempo NADA acontece: separa "travado" de "esta faixa
     * é grande", que na tela são a mesma coisa parada.
     */
    @JavascriptInterface
    fun bgProgress(json: String) {
        // Só o Controle, como os irmãos que já recusam com `host == null`:
        // a notificação de download não pode ser FALSIFICÁVEL a partir do
        // WebView do telão — é o Controle quem baixa, então é só dele que o
        // progresso pode vir.
        if (host == null) return
        val o = try { JSONObject(json) } catch (e: Exception) { return }
        val arr = o.optJSONArray("items")
        val itens = buildList {
            for (i in 0 until (arr?.length() ?: 0)) {
                arr?.optString(i)?.takeIf { it.isNotBlank() }?.let { add(it) }
            }
        }
        SyncService.updateProgress(
            ctx,
            label = o.optString("label"),
            done = o.optLong("done"),
            total = o.optLong("total"),
            etaMs = o.optLong("etaMs"),
            items = itens,
            idleMs = o.optLong("idleMs"),
            // `bytes` (v5.118): quando ligado, `done`/`total` são BYTES e não
            // itens — é o que dá barra e estimativa a um download único, que é
            // justamente o caso em que a notificação é a única janela. Ver
            // `SyncService.formatBytes` e `bgTaskStart` no lado web.
            //
            // `Long` desde agora, e não `Int`: um vídeo de 1080p passa
            // folgadamente dos 2 GB que o `Int` comporta, e o estouro sairia
            // como uma barra andando para trás.
            bytes = o.optBoolean("bytes"),
            // O DESENHO da barra de notificação, por NOME e não por
            // booleano: são três coisas diferentes (bytes entrando, bytes
            // saindo, e trabalho que não move byte nenhum). Nome ausente ou
            // desconhecido cai em "baixar", que é o comportamento de sempre —
            // um bundle mais antigo que a ponte não manda o campo, e falhar
            // para o lado que já existia é a regra desta fronteira.
            // `Companion.Icone` E NÃO `Progress.Icone`: os dois são
            // classificadores IRMÃOS dentro do `companion object` do
            // `SyncService`, e um classificador aninhado num companion só é
            // alcançável de fora por `Outer.Companion.Nome` — `Outer.Nome`
            // não resolve. Foi o `Unresolved reference 'Progress'` que
            // derrubou a `main` na v1.8.29, e o
            // `kotlin-simbolo-importado` não o pega: `SyncService` é do
            // pacote, então a conferência de IMPORT passa e o que falha é a
            // QUALIFICAÇÃO, um nível abaixo do que ele sabe olhar.
            icone = SyncService.Companion.Icone.de(o.optString("icone")),
            // O PERCENTUAL DO TOQUE À TELA (shell 81): quando o web o manda,
            // ele vale para a barra e para o número — `done`/`total` seguem
            // sendo os BYTES do texto. Ausente (-1) = a razão de sempre.
            pct = o.optInt("pct", -1),
        )
    }

    /**
     * O TRABALHO ACABOU — o cartão de conclusão, com o CHECK.
     *
     * Pedido do operador: *"ao terminar o processo de exportar ou importar, o
     * ícone não desapareça na barra, mas vire um ícone de check, para não ter a
     * impressão de falha ou erro"*. Até aqui o fim de um trabalho e a MORTE do
     * processo produziam a mesma coisa na barra — o ícone sumindo —, e com o
     * app minimizado não havia como distinguir as duas.
     *
     * MÉTODO PRÓPRIO, e não um campo do [bgProgress]: aquele descreve trabalho
     * EM CURSO e é chamado dezenas de vezes por minuto; este é um evento
     * terminal, chamado uma vez. Achatá-los faria toda atualização de progresso
     * carregar um campo que só interessa na última.
     *
     * Quem decide QUANDO e com que texto é o lado web — é ele que sabe se a
     * importação terminou, foi interrompida ou falhou, e só a primeira merece
     * um check (invariante 5).
     */
    @JavascriptInterface
    fun bgConcluido(json: String) {
        // Só o Controle, como os irmãos que recusam com `host == null`: um
        // cartão de conclusão vindo do WebView do telão seria falsificável.
        if (host == null) return
        val o = try { JSONObject(json) } catch (e: Exception) { return }
        val titulo = o.optString("titulo")
        if (titulo.isBlank()) return
        SyncService.concluir(ctx, titulo, o.optString("texto"))
    }

    /**
     * O que está no ar, para a notificação de controles e a sessão de mídia
     * (ver [SessionService]). Vem do lado web porque é lá que o estado mora —
     * o mesmo princípio de [bgProgress].
     *
     * `active:false` significa "nada em cena": derruba o serviço, e a
     * notificação some junto. É o lado web que decide isso, não um palpite
     * daqui sobre o que seria "tocando".
     */
    @JavascriptInterface
    fun nowPlaying(json: String) {
        // Só o Controle, como os irmãos que já recusam com `host == null`. O WebView do
        // telão carrega script de terceiro por design, e este método DERRUBA o
        // [SessionService] com um `active:false` — justamente o serviço
        // `mediaPlayback` que impede o processo (e a Presentation) de ser morto
        // sob pressão de memória. Como o lado web deduplica por chave e não
        // reenvia estado igual, o serviço derrubado ficaria derrubado.
        if (host == null) return
        val o = try { JSONObject(json) } catch (e: Exception) { return }
        if (!o.optBoolean("active")) {
            SessionService.stop(ctx)
            return
        }
        SessionService.update(
            ctx,
            SessionService.Companion.Scene(
                title = o.optString("title").ifBlank { "Em exibição" },
                subtitle = o.optString("subtitle"),
                playing = o.optBoolean("playing"),
                slideMode = o.optBoolean("slideMode"),
                slideLabel = o.optString("slideLabel"),
                wallpaper = o.optBoolean("wallpaper"),
                positionMs = o.optLong("positionMs"),
                durationMs = o.optLong("durationMs"),
                // OS BOTÕES DA NOTIFICAÇÃO, escolhidos pelo lado web (v5.231 /
                // shell 42) — ver [SessionService.Companion.Scene.actions].
                // Ausente ou vazio = o conjunto clássico de cinco, que é o que
                // um bundle antigo neste shell tem de continuar produzindo.
                actions = o.optJSONArray("actions")?.let { arr ->
                    (0 until arr.length()).mapNotNull { i ->
                        arr.optString(i, "").takeIf { it.isNotBlank() }
                    }
                } ?: emptyList(),
            ),
        )
    }

    // ---------- telas ----------

    @JavascriptInterface
    fun displays(callId: String) {
        val list = host?.listDisplays() ?: JSONArray()
        resolve(callId, list.toString())
    }

    /**
     * Botão de cast da preview: abre o seletor de **espelhamento de tela**
     * (Smart View / Wireless display), não o Google Cast — ver
     * [BridgeHost.openCastPicker], que explica por que os dois não são a mesma
     * coisa e como o alvo é escolhido.
     */
    @JavascriptInterface
    fun openCast() {
        host?.openCastPicker()
    }

    /**
     * Tile "Saída de áudio" de Configurações: abre o seletor de saída do
     * SISTEMA. Síncrono e sem resposta, como o [openCast] — o desfecho de uma
     * tela do sistema é uma pessoa, não um valor.
     */
    @JavascriptInterface
    fun abrirSaidaDeAudio() {
        host?.openAudioOutputPicker()
    }

    /**
     * Abre uma URL fora do app — hoje a busca do YouTube oferecida no fim da
     * busca do acervo, quando a música não está no LouvorJA.
     *
     * **Só `https`, e a decisão é aqui.** Este método é chamado de JavaScript,
     * e um `ACTION_VIEW` aceita muito mais do que web: `intent://`,
     * `content://`, esquemas de outros apps. Deixar o esquema livre
     * transformaria a ponte num disparador genérico de intents a partir de
     * qualquer script que rodasse no WebView. O `native.js` também filtra, mas
     * ali é conveniência — a guarda que vale é esta, porque `__AVBridge` é
     * alcançável sem passar por ele.
     *
     * O WebView do telão recebe a ponte com `host = null` e não chega aqui.
     */
    @JavascriptInterface
    fun openExternal(url: String) {
        val u = try { Uri.parse(url) } catch (_: Exception) { return }
        if (!u.scheme.equals("https", ignoreCase = true) || u.host.isNullOrBlank()) return
        host?.openExternalUrl(u.toString())
    }

    /**
     * O GUIA DE SONOPLASTIA DENTRO DO APP (shell 87): a página do site num
     * WebView SEM ponte ([GuiaSomDialog]), em tela cheia, e o voltar devolve ao
     * app. Devolve `true` quando ACEITOU: daí em diante o guia é do Kotlin;
     * `false` é "não abri" — e o web cai no `openExternal` de sempre, que é
     * também o caminho do casco antigo.
     *
     * **O `true` sai ANTES do `show()`**, que só pode rodar no UI thread — e
     * esperar por ele travaria a thread do JavaBridge. Por isso a queda mora no
     * [BridgeHost.abrirGuia]: se a tela recusar (Activity acabando) ou o
     * `show()` lançar, o próprio Kotlin abre a MESMA URL fora do app
     * ([BridgeHost.openExternalUrl], sem o `app=1`), o caminho que o web teria
     * tomado com `false`. Diálogo já aberto é sucesso: nada a fazer.
     *
     * **Falha FECHADO, e a decisão é aqui:** só `https` e só o host do site,
     * por componente do `URI` ([GuiaSom.urlDoGuia], com JUnit). Sem a cerca, a
     * ponte viraria um navegador embutido para qualquer endereço. O telão
     * (`host = null`) recebe `false`.
     *
     * A URL que chega à tela leva o marcador `app=1`
     * ([GuiaSom.comMarcadorDeApp]): é ele que manda a página esconder o
     * "voltar ao site" e reservar a esquerda ao "fechar" do app. Casco antigo
     * não o manda — e continua com a página inteira, sem o botão à esquerda.
     */
    @JavascriptInterface
    fun abrirGuia(url: String?): Boolean {
        val h = host
        if (h == null || url == null || !GuiaSom.urlDoGuia(url)) return false
        h.abrirGuia(GuiaSom.comMarcadorDeApp(url), url)
        return true
    }

    /**
     * O REGISTRO COMPARTILHADO COMO ARQUIVO (shell 82). Ele não cabe no
     * [compartilharTexto]: um Registro passa de 100 kB, e um `EXTRA_TEXT` desse
     * tamanho é cortado por quem recebe ou estoura o `Intent`. Vai como
     * arquivo, pelo mesmo `FileProvider` do pacote.
     *
     * FILA `io`: é a escrita de um texto, na casa dos milissegundos.
     */
    @JavascriptInterface
    fun compartilharArquivoTexto(callId: String, nome: String, texto: String) {
        val h = host
        if (h == null) { resolve(callId, "false"); return }
        io.execute {
            h.shareTextFile(nome, texto) { ok -> resolve(callId, if (ok) "true" else "false") }
        }
    }

    /**
     * O SELETOR DE COMPARTILHAMENTO DO ANDROID, com um texto (shell 63).
     *
     * Nasceu para o link da página de download: até a v1.7.0 não havia, DE
     * DENTRO DO APP, nenhuma forma de o operador passar o app adiante — e é ele
     * quem conversa com as outras igrejas. `openExternal` não resolve isso:
     * abrir a página no navegador do PRÓPRIO aparelho é o oposto de mandá-la
     * para outro.
     *
     * **Não é `navigator.share`**: o WebView do Android não implementa a Web
     * Share API (nem com `WebChromeClient` nenhum), então a chamada
     * simplesmente não existe do lado da página — sem erro, sem chooser.
     *
     * SÍNCRONO E SEM RESPOSTA, como o [openCast] e o `ytCancel`: o desfecho de
     * um chooser é uma pessoa escolhendo (ou não) um app, e não há nada que o
     * lado web pudesse fazer com esse veredito — nem existe API que o entregue.
     *
     * TETO DE 4 kB: isto é um link, e um `Intent` grande demais lança
     * `TransactionTooLargeException` no `startActivity` — que derrubaria o app
     * com a projeção junto. O corte é mudo de propósito; o único chamador manda
     * ~60 caracteres.
     *
     * O WebView do telão recebe a ponte com `host = null` e não chega aqui.
     */
    @JavascriptInterface
    fun compartilharTexto(texto: String) {
        val t = texto.trim()
        if (t.isEmpty() || t.length > 4096) return
        host?.shareText(t)
    }

    // ---------- telão nas telas da rede local ----------
    //
    // Os NOVE métodos deste bloco NÃO vão para fila nenhuma, e essa é a decisão
    // que os separa do resto da ponte. Cada fila é de uma thread ÚNICA
    // compartilhada por todas as instâncias, e é na [transferencia] que roda o
    // download do YouTube: um vídeo de 380 MB a segura por minutos. Enfileirado,
    // "ligar a transmissão" no meio de um download não aconteceria — a Promise
    // venceria pelo prazo de 60 s do `native.js` e resolveria `null`, um "erro"
    // sem causa no toque de um botão.
    // Mesmo raciocínio já publicado para o `ytCancel`.
    //
    // Onde o trabalho ACONTECE são TRÊS lugares, não um (ver [BridgeHost]):
    //  · [espelhoLigar], [espelhoLigarEm], [espelhoEstado], [espelhoDiag] e
    //    [espelhoDerrubar]
    //    saltam para a MAIN THREAD (`runOnUiThread`), que é a trava com que a
    //    `MainActivity` serializa `espelhoSrv`/`espelhoMidia`. Não é mais o
    //    requisito de `Looper` do espelho de pixels — aquele criava uma
    //    `Presentation`, que é um `Dialog`, e saiu na v5.187.
    //  · [espelhoDesligar] fica na thread do WebView, de propósito: quem
    //    responde são os laços de cliente do [EspelhoServidor], e enfileirar a
    //    desistência atrás do que se quer parar é o oposto de parar (a lição do
    //    `ytCancel`).
    //  · os três de certificado abrem THREAD PRÓPRIA (`av-cert`) — ler o `.p12`
    //    do SAF e reescrever o PKCS12 é disco e cripto.
    //
    // E é por [espelhoDesligar] escrever `espelhoSrv`/`espelhoMidia` FORA da
    // main thread que os dois campos são `@Volatile`: a anotação não é
    // redundante com a main thread, é o que torna essa escrita segura.
    //
    // Todos guardados por `host != null`: superfície nativa é privilégio do
    // Controle (invariante 9). O WebView do telão recebe a ponte com
    // `host = null`, e sem a guarda um script rodando lá dentro ligaria e
    // desligaria o servidor da rede da igreja.

    /**
     * LIGA o espelho e resolve o estado resultante (o MESMO objeto do
     * [espelhoEstado], com `erro` não-vazio quando não deu).
     *
     * Sem argumentos: o shell escolhe a rede (a melhor da lista, ponto de
     * acesso na frente). Quem quer ESCOLHER usa o [espelhoLigarEm].
     * Ver [BridgeHost.startMirror].
     *
     * O espelho é AUXILIAR por contrato: ele liga por ação do operador e
     * desliga por ação do operador, pelo fechamento do app, ou por uma falha que
     * o app nomeia em texto. Uma TV que conecta não o derruba — e ligar COM a TV
     * já conectada é uma pergunta que o lado web faz antes de chegar aqui.
     */
    @JavascriptInterface
    fun espelhoLigar(callId: String) {
        val h = host
        if (h == null) { resolve(callId, "null"); return }
        h.startMirror("") { estado -> resolve(callId, estado.toString()) }
    }

    /** API de texto público; só o Controle recebe um host capaz de publicá-lo. */
    @JavascriptInterface
    fun letrasLigar(callId: String, via: String) {
        val h = host
        if (h == null) { resolve(callId, "null"); return }
        h.startLyrics(via) { estado -> resolve(callId, estado.toString()) }
    }

    @JavascriptInterface
    fun letrasDesligar(callId: String) {
        val h = host
        if (h == null) { resolve(callId, "null"); return }
        h.stopLyrics { estado -> resolve(callId, estado.toString()) }
    }

    @JavascriptInterface
    fun letrasEstado(callId: String) {
        val h = host
        if (h == null) { resolve(callId, "null"); return }
        h.lyricsState { estado -> resolve(callId, estado.toString()) }
    }

    @JavascriptInterface
    fun letrasPublicar(callId: String, snapshot: String) {
        val h = host
        if (h == null) { resolve(callId, "false"); return }
        resolve(callId, h.publishLyrics(snapshot).toString())
    }

    /**
     * LIGA NUMA REDE ESCOLHIDA — o irmão ADITIVO do [espelhoLigar] (shell 57).
     *
     * Ele existe porque um aparelho pode ter duas redes servíveis ao mesmo
     * tempo (a Wi-Fi da igreja e o próprio ponto de acesso, num rádio duplo), e
     * qual delas as telas alcançam **não é decidível daqui**: quem sabe onde o
     * computador está conectado é a pessoa. O `espelhoLigar` FICA, e é o
     * caminho de todo aparelho com uma rede só.
     *
     * ADITIVO, e não uma assinatura trocada: encolher ou mudar a forma de um
     * método existente faz o bundle novo chamar contra um APK que ainda tem a
     * forma velha, e o recurso morre sem nada na tela que o explique.
     *
     * **Guardado por `host != null` como os outros — invariante 9: este método
     * abre um servidor na rede da igreja.**
     */
    @JavascriptInterface
    fun espelhoLigarEm(callId: String, ip: String) {
        val h = host
        if (h == null) { resolve(callId, "null"); return }
        h.startMirror(ip) { estado -> resolve(callId, estado.toString()) }
    }

    /**
     * DESLIGA o espelho.
     *
     * Sem `callId` e sem espera, como o [ytCancel]: do outro lado isto escreve
     * um campo `@Volatile` e volta — quem responde são os laços que o consultam
     * (as threads de cliente). Segurar a Promise pelo tempo de soltar os
     * sockets e o fan-out daria um botão travado justamente no caminho de
     * desistir. O desfecho aparece no
     * [espelhoEstado] seguinte.
     */
    @JavascriptInterface
    fun espelhoDesligar() {
        host?.stopMirror()
    }

    /**
     * O estado do espelho para a folha do Controle. O produtor é
     * [MainActivity.mirrorJson], e ele põe
     * `{ ligado, endereco, erro, via, redes[], telas[] }` — `via` e `redes`
     * são as DUAS vias (Wi-Fi cliente × ponto de acesso) que a folha desenha
     * para o operador escolher. Cada tela: `{ rotulo, comando, conectadaMs,
     * telaAcesaMin, aviso, eventos, pronta, fila }`.
     *
     * DADO, não frase — a mesma regra do [otaDiag] e do [ytDiag] levada ao
     * limite: aqui o Kotlin devolve JSON e quem escreve o texto é o
     * `controle.js` (invariante 5). Um Kotlin que formatasse parágrafos seria
     * UI de diagnóstico escrita do lado errado.
     */
    @JavascriptInterface
    fun espelhoEstado(callId: String) {
        val h = host
        if (h == null) { resolve(callId, "null"); return }
        h.mirrorState { estado -> resolve(callId, estado.toString()) }
    }

    /**
     * O anel de diagnóstico do espelho — o diário mais `ligado`, `servidor` e
     * `servico` ([MainActivity.mirrorDiag]) —, em JSON, pelo mesmo motivo do
     * [espelhoEstado]. Vira um BLOCO do Registro, nunca uma caixa nova.
     */
    @JavascriptInterface
    fun espelhoDiag(callId: String) {
        val h = host
        if (h == null) { resolve(callId, "null"); return }
        h.mirrorDiag { diag -> resolve(callId, diag.toString()) }
    }

    /**
     * DERRUBAR UMA TELA — a única coisa que este método faz, e agora o nome
     * diz isso.
     *
     * `rotulo` é o da tela ("tela B"), o único identificador que a lista do
     * operador tem; rótulo em branco é RECUSADO, e não vale "todas".
     *
     * NÃO HÁ PIN NEM FILA DE PENDENTES: a porta é o ENDEREÇO na rede, e o
     * controle real é o teto de 3 sessões mais este derrubar, com castigo de
     * 2 min (ver [EspelhoPares]). Ver [MainActivity.derrubarTela].
     */
    @JavascriptInterface
    fun espelhoDerrubar(callId: String, rotulo: String) {
        val h = host
        if (h == null) { resolve(callId, "false"); return }
        h.derrubarTela(rotulo) { ok -> resolve(callId, if (ok) "true" else "false") }
    }

    /**
     * O CERTIFICADO DO ESPELHO — importar, consultar, apagar.
     *
     * Três métodos e não um: importar precisa de dois argumentos e devolve uma
     * FRASE de erro, consultar é chamado a cada abertura da folha, e apagar é
     * destrutivo. Espremê-los num só com um verbo em string produziria
     * exatamente o tipo de API que o próprio `espelhoDerrubar` evita ter: ele
     * faz UMA coisa, e o nome diz qual. Aqui são três atos.
     *
     * **Privilégio do Controle** (`host != null`), como os irmãos que já
     * recusam com `host == null`: o
     * telão e o espelho carregam código de terceiro por design, e importar uma
     * chave privada é a última coisa que eles deveriam poder pedir.
     *
     * A senha vai por argumento e **não é guardada**: o [EspelhoCert] reescreve
     * o `.p12` com uma senha nossa e descarta a do operador (ver o KDoc de lá).
     */
    @JavascriptInterface
    fun espelhoCertImportar(callId: String, origem: String, senha: String) {
        val h = host
        if (h == null) { resolve(callId, JSONObject.quote("sem host")); return }
        h.mirrorCertImport(origem, senha) { erro -> resolve(callId, JSONObject.quote(erro)) }
    }

    @JavascriptInterface
    fun espelhoCertEstado(callId: String) {
        val h = host
        if (h == null) { resolve(callId, "null"); return }
        h.mirrorCertState { json -> resolve(callId, json.toString()) }
    }

    @JavascriptInterface
    fun espelhoCertApagar(callId: String) {
        val h = host
        if (h == null) { resolve(callId, "false"); return }
        h.mirrorCertRemove { saiu -> resolve(callId, saiu.toString()) }
    }

    // ---------- vídeo do YouTube como ARQUIVO ----------

    /**
     * Baixa um vídeo do YouTube no aparelho e devolve
     * `{ url, name, size, type }` — com `url` servível pelo mesmo `/saf/` das
     * pastas do dispositivo. O lado web faz `fetch` + `Blob` sem saber de onde
     * veio; ver [YoutubeGrab] para o porquê de a extração ser NATIVA.
     *
     * Roda na fila de TRANSFERÊNCIA, nunca na de [io]: é rede e parsing, e um
     * vídeo leva minutos — ver o KDoc de [transferencia] para o que a mistura
     * quebrava (`listFolder` vencendo o prazo de 60 s do `native.js`). O
     * andamento vai por `window.__avYtProgress(id, lidos, total)` — sem isso o
     * operador ficaria olhando um cartão parado durante todo o download.
     */
    @JavascriptInterface
    fun ytFetch(callId: String, url: String) = ytFetchInterno(callId, url, false)

    /**
     * PARA o download deste link, se ele for o que está em curso.
     *
     * **NÃO vai para fila nenhuma** — e não poderia: a [transferencia] é de uma
     * thread só e está ocupada justamente pelo download que se quer parar. Enfileirar o
     * cancelamento o faria rodar depois de o download terminar, que é o oposto
     * de cancelar. Escrever um campo `@Volatile` da thread do WebView é seguro e
     * imediato; quem responde é o laço de cópia, que o consulta a cada bloco.
     *
     * Sem `callId`: não há o que devolver. O resultado chega pelo caminho de
     * sempre — a Promise do `ytFetch` resolve `null`, como em qualquer falha —,
     * e quem sabe que a causa foi um cancelamento é o lado web, que o pediu.
     *
     * Só o Controle (`host != null`): o telão não baixa nada, logo não tem o que
     * cancelar.
     */
    @JavascriptInterface
    fun ytCancel(url: String) {
        if (host == null) return
        YoutubeGrab.cancelar(url)
    }

    /**
     * O mesmo, mas baixando **só a faixa de áudio** (m4a) — o louvor de fundo,
     * o instrumental da oração, o que não tem por que ocupar o telão.
     *
     * MÉTODO SEPARADO, e não um parâmetro a mais no [ytFetch]: a ponte casa o
     * método pelo NOME e pela quantidade de argumentos, então mudar a assinatura
     * do `ytFetch` quebraria o download inteiro num shell antigo que recebesse o
     * bundle novo por OTA — e "sem YouTube nenhum" é muito pior que "sem a opção
     * de áudio". Assim o shell antigo continua baixando vídeo, e o lado web só
     * oferece a escolha quando `__SHELL_VERSION__` já a tem (ver `openYtMenu`).
     */
    @JavascriptInterface
    fun ytFetchAudio(callId: String, url: String) = ytFetchInterno(callId, url, true)

    /**
     * Vídeo com **teto de resolução escolhido pelo operador** (1080p · 720p ·
     * 480p, na folha de download).
     *
     * TERCEIRO MÉTODO, pelo mesmo motivo que existe o [ytFetchAudio]: a ponte
     * casa o método por nome **e aridade**, então acrescentar o parâmetro ao
     * [ytFetch] deixaria todo download quebrado num shell antigo que recebesse o
     * bundle novo por OTA. Aqui a degradação é a certa — sem este método o lado
     * web nem desenha o seletor e continua chamando o [ytFetch] de sempre, que
     * baixa no padrão de [YoutubeGrab.TETO_ALTURA].
     *
     * E é por isso que o lado web só usa este caminho quando o operador escolhe
     * um teto MENOR que o padrão: pedir 1080p pelo `ytFetch` comum funciona em
     * qualquer shell, então não há razão para exigir um APK novo de quem quer o
     * comportamento de sempre.
     */
    @JavascriptInterface
    fun ytFetchAte(callId: String, url: String, altura: Int) =
        ytFetchInterno(callId, url, false, altura)

    private fun ytFetchInterno(
        callId: String,
        url: String,
        somenteAudio: Boolean,
        teto: Int = YoutubeGrab.TETO_ALTURA,
    ) {
        if (host == null) { resolve(callId, "null"); return }   // telão não baixa nada
        transferencia.execute {
            // O teto é SANEADO aqui, não lá dentro: este parâmetro vem de
            // JavaScript, e um 0 (ou um negativo) esvaziaria a fila de
            // candidatos e derrubaria o download inteiro num caminho que
            // pareceria "vídeo indisponível".
            val alvo = teto.coerceIn(144, YoutubeGrab.TETO_ALTURA)
            // O DOWNLOAD ÓRFÃO, RECLAMADO: se o renderer morreu no meio, o
            // arquivo terminou aqui e ninguém o recebeu. A página nova pede o
            // mesmo download outra vez e leva o resultado guardado, sem rede e
            // sem esperar (ver `YoutubeGrab.resgatar`).
            val resgatado = try {
                YoutubeGrab.resgatar(url, somenteAudio, alvo)
            } catch (_: Exception) { null }
            val r = resgatado ?: try {
                YoutubeGrab.buscar(
                    ctx, url, somenteAudio, alvo,
                    onProgresso = { lidos, total -> ytProgresso(callId, lidos, total) },
                    onFase = { nome, info -> ytFase(callId, nome, info) },
                )
                // `Throwable` pelo mesmo motivo do [deckPages]: este download
                // não tem prazo do lado web, e uma morte da tarefa que não passe
                // por aqui deixa o cartão girando para sempre.
            } catch (_: Throwable) { null }
            resolve(callId, r?.toString() ?: "null")
        }
    }

    /**
     * Busca no YouTube, de dentro do app — devolve uma lista de
     * `{ id, url, name, author, seconds, thumb }`. Ver [YoutubeGrab.pesquisar]
     * para por que isto não pode ser um iframe nem a API oficial.
     */
    @JavascriptInterface
    fun ytSearch(callId: String, termo: String) {
        if (host == null) { resolve(callId, "[]"); return }
        extracao.execute {
            val r = try { YoutubeGrab.pesquisar(termo) } catch (_: Exception) { JSONArray() }
            resolve(callId, r.toString())
        }
    }

    /**
     * As PLAYLISTS que um canal publica — `[{ name, url, count }]`.
     *
     * A metade de descoberta das SÉRIES da Biblioteca (shell 41). É a aba
     * Playlists do canal, **não uma busca por texto**, e a diferença é de
     * autoridade: numa busca quem escolhe é o ranking do YouTube, e qualquer
     * pessoa pode nomear uma playlist "Provai e Vede 2026". Vindo do canal, o
     * pior caso é uma playlist a menos — nunca o vídeo de um desconhecido na
     * projeção do culto.
     *
     * Sem opinião sobre o conteúdo: quem lê os nomes é o `serie.js`.
     */
    @JavascriptInterface
    fun ytCanalPlaylists(callId: String, canalUrl: String) {
        if (host == null) { resolve(callId, "[]"); return }
        extracao.execute {
            val r = try { YoutubeGrab.playlistsDoCanal(canalUrl) } catch (_: Exception) { JSONArray() }
            resolve(callId, r.toString())
        }
    }

    /**
     * Os vídeos de UMA playlist — `{ name, author, items:[…] }`.
     *
     * O `name` de cada item é o título CRU do YouTube, sem o `tituloLimpo` que
     * a busca aplica: é dele que o `serie.js` tira a data do episódio
     * (`(15/Ago)`) e a marca de Libras, e cortar antes de entregar seria
     * decidir do lado errado do fio.
     */
    @JavascriptInterface
    fun ytPlaylist(callId: String, url: String) {
        if (host == null) { resolve(callId, "null"); return }
        extracao.execute {
            val r = try { YoutubeGrab.playlist(url) } catch (_: Exception) { null }
            resolve(callId, r?.toString() ?: "null")
        }
    }

    /**
     * OS DADOS DE UM VÍDEO, sob demanda — `{ titulo, canal, seconds, descricao }`
     * ou `null` (shell 62).
     *
     * A metade do card de detalhe que NÃO cabe no índice da série: título,
     * canal e duração a listagem de playlist já entrega e o `serie.js` os
     * guarda (valem offline); a DESCRIÇÃO só existe extraindo o vídeo, uma
     * requisição por vídeo. Ver [YoutubeGrab.detalhes] — inclusive por que o
     * campo `descricao` é **sempre texto simples**, e por que o TIPO original
     * não viaja.
     *
     * **UM TOQUE, e é isso que o autoriza a morar na [extracao].** Ela é de UMA
     * thread, e trabalho de MASSA aqui empurra todo "Tocar agora" para além dos
     * 60 s do `call()` — foi por isso que a cifra ganhou fila própria. Quem
     * chama este método é o botão "Detalhes" de UMA linha, com cache em
     * memória do outro lado: nunca a montagem de uma lista, nunca uma varredura
     * de álbum. As outras três filas estão fora por eliminação: [io] é a de
     * MILISSEGUNDOS (rede ali é o defeito que faz o `listFolder` mentir lista
     * vazia), [transferencia] é de MINUTOS e o download em curso seguraria o
     * toque, e [cifra] é a fila da varredura.
     *
     * `null` no papel `display` (invariante 9): o telão não tem card de detalhe
     * nem lista de acervo, e a superfície nativa é privilégio do Controle.
     */
    @JavascriptInterface
    fun ytDetalhes(callId: String, url: String) {
        if (host == null) { resolve(callId, "null"); return }
        extracao.execute {
            val r = try { YoutubeGrab.detalhes(url) } catch (_: Exception) { null }
            resolve(callId, r?.toString() ?: "null")
        }
    }

    /**
     * O QUE O EXTRATOR DEVOLVEU na última extração, em uma linha — para o
     * rodapé de Configurações. Diagnóstico, não recurso.
     *
     * A pergunta que ele responde não se responde lendo código: sem PO Token a
     * biblioteca busca os streams por um endpoint que devolve um conjunto
     * reduzido de formatos, e o que cabe nesse conjunto varia por vídeo. Saber
     * se as faixas ADAPTATIVAS (1080p e o áudio puro moram nelas) chegam a este
     * aparelho é o que decide se vale implementar o remux — e só o aparelho
     * responde.
     *
     * String vazia antes da primeira extração.
     */
    @JavascriptInterface
    fun ytDiag(callId: String) {
        // `JSONObject.quote` e não uma concatenação com aspas: o texto é montado
        // a partir do que o YouTube devolveu, e é ele que vai INLINE dentro de
        // um `evaluateJavascript` (ver `resolve`).
        // UMA LINHA SÓ desde a X1: a transmissão direta (que escrevia em
        // `diagnosticoStream`) saiu do shell com o `ytStream`, e o único
        // caminho que resta é o download. Do lado web isto vai para dentro de
        // um `<pre>` que rola (o "Registro" de Configurações).
        val texto = if (host == null) "" else YoutubeGrab.diagnostico
        resolve(callId, JSONObject.quote(texto))
    }

    /**
     * A MEDIDA do último download do YouTube, em JSON (shell 79) — o que só o
     * shell vê: a extração separada da conexão, cada faixa tentada (pedaços,
     * conexões, pedaços refeitos, retentativas), se áudio e vídeo correram
     * juntos, a junção isolada e o que sobrou no cache. Ver
     * `YoutubeGrab.ultimaMedida`. Vale também para a FALHA, que no `ytFetch`
     * resolve `null` e levaria a medida junto.
     *
     * Quem monta a frase é a Verificação completa (`controle.js`); aqui é dado.
     * `null` antes do primeiro download desta execução.
     */
    @JavascriptInterface
    fun ytMedida(callId: String) {
        resolve(callId, if (host == null) "null" else (YoutubeGrab.ultimaMedida?.toString() ?: "null"))
    }

    /**
     * A PÁGINA DE CIFRA, CRUA — `{ status, html }` (shell 48).
     *
     * O transporte da aba de cifra do visualizador de letras, e **só o
     * transporte**: quem sabe ler o HTML é `controle/cifra.js`. A razão de a
     * busca sair do Kotlin em vez de um `fetch()` da página é CORS — ver o
     * KDoc de [CifraFonte], que também guarda as guardas (host travado,
     * `https`, teto de bytes, prazos).
     *
     * **Os dois campos do retorno respondem perguntas diferentes**, e é por
     * isso que não é uma string: `status 0` é "não houve resposta" (sem rede,
     * prazo vencido) e `status 404` é "o site respondeu que não tem". A aba
     * diz coisas opostas nos dois casos — e um retorno único as tornaria
     * indistinguíveis, que é o modo de falhar que este projeto chama de mentir
     * baixinho.
     *
     * Na fila [cifra], que é dela e de mais ninguém. Em `io` ela travaria a
     * fila de que `listFolder` e `atualizacaoEstado` dependem; em
     * `transferencia` ela esperaria um download de minutos para responder a um
     * toque numa aba; e na [extracao] a VARREDURA do acervo põe seis páginas
     * na frente de um "Tocar agora", que assim vence os 60 s do `call()` e cai
     * no download, calado. Ver o KDoc das duas filas.
     *
     * **Privilégio do Controle** (`host == null` no telão): sem a guarda,
     * qualquer script no documento do Display ganharia um cliente HTTP de
     * saída rodando com o IP do aparelho.
     */
    @JavascriptInterface
    fun cifraHtml(callId: String, url: String) {
        if (host == null) { resolve(callId, "null"); return }
        cifra.execute {
            val (status, html) = try {
                CifraFonte.buscar(url)
            } catch (_: Exception) {
                0 to ""
            }
            resolve(
                callId,
                JSONObject().put("status", status).put("html", html).toString(),
            )
        }
    }

    /**
     * O que a última busca de cifra recebeu — a linha "Cifra:" do Registro.
     *
     * Vazio antes da primeira busca e num papel sem host. Como todo diagnóstico
     * deste app, ele guarda o VEREDITO de quem decidiu ([CifraFonte.buscar]) e
     * não uma segunda opinião montada aqui: quem escreve a frase é o
     * `controle.js`.
     */
    @JavascriptInterface
    fun cifraDiag(callId: String) {
        val texto = if (host == null) "" else CifraFonte.ultimaTentativa
        resolve(callId, JSONObject.quote(texto))
    }

    /**
     * O DESVIO DE CORS das fotos de fundo (v1.11.3) — ver o KDoc de
     * [R2ImagemFonte]. `GET url` **no shell** (sem CORS, porque CORS é regra do
     * navegador) e devolve `{ status, url }`: `url` é uma URL SERVÍVEL do
     * próprio origin (`/r2img/<token>`), nunca os bytes — o mesmo princípio do
     * `SafPathHandler`. `status 0` é "não houve resposta"; qualquer outro
     * status é resposta de verdade, e os dois pedem frases opostas do lado web
     * (a mesma distinção do `cifraHtml`).
     *
     * Fila [r2img], própria — ver o KDoc dela para o porquê. **Privilégio do
     * Controle** (`host == null` no telão), pela mesma razão do `cifraHtml`:
     * sem a guarda, o Display ganharia um cliente HTTP de saída.
     */
    @JavascriptInterface
    fun r2Imagem(callId: String, url: String) {
        if (host == null) { resolve(callId, "null"); return }
        r2img.execute {
            val resultado: Triple<Int, ByteArray?, String?> = try {
                R2ImagemFonte.buscar(url)
            } catch (_: Exception) {
                Triple(0, null, null)
            }
            val (status, bytes, mime) = resultado
            val servivel = if (bytes != null && mime != null) R2ImagemRegistry.store(bytes, mime) else null
            resolve(
                callId,
                JSONObject().put("status", status).put("url", servivel ?: JSONObject.NULL).toString(),
            )
        }
    }

    /**
     * Apaga o arquivo intermediário depois que o lado web copiou os bytes para
     * a biblioteca. Sem isto o vídeo ficaria duas vezes no aparelho.
     */
    @JavascriptInterface
    fun ytDiscard(url: String) {
        if (host == null) return
        transferencia.execute { YoutubeGrab.descartar(ctx, url) }
    }

    // ---------- apresentação (PDF / Google Apresentações) como IMAGENS ----------

    /**
     * Rasteriza uma apresentação e devolve `{ name, pages: [url] }` — uma
     * imagem por página, servível pelo mesmo `/saf/` das pastas do dispositivo.
     * Ver [SlideDeck] para por que o caminho é o PDF e por que ele é nativo.
     *
     * `origem` é o `/saf/<token>` de um PDF que chegou ao app, ou a URL de
     * exportação de uma apresentação do Google (que o próprio Kotlin baixa: o
     * `fetch` do WebView esbarraria no CORS do Google).
     *
     * Roda na fila de EXTRAÇÃO, nunca na de [io] — é disco, rede e
     * rasterização —, e o andamento vai
     * por `window.__avDeckProgress(id, feitas, total)`: uma apresentação de
     * dezenas de páginas leva segundos, e um cartão parado não diz se está
     * andando.
     */
    @JavascriptInterface
    fun deckPages(callId: String, origem: String, nome: String) {
        if (host == null) { resolve(callId, "null"); return }   // telão não importa nada
        extracao.execute {
            // O motivo da falha viaja junto (`{ erro }`) — ver SlideDeck.paginas.
            val r = try {
                SlideDeck.paginas(ctx, origem, nome) { feitas, total ->
                    deckProgresso(callId, feitas, total)
                }
            } catch (e: Throwable) {
                // `Throwable`, e não `Exception`: esta chamada NÃO tem prazo do
                // lado web, e um `OutOfMemoryError` na rasterização de uma
                // apresentação grande mata a tarefa sem passar pelo `catch` —
                // a promise ficaria pendurada PARA SEMPRE, com o cartão
                // "Importando…" girando (nem erro, nem 60 s).
                JSONObject().put("erro", "ponte: " + e.javaClass.simpleName)
            }
            resolve(callId, r.toString())
        }
    }

    /**
     * A URL de exportação em PDF de uma apresentação do Google, ou `""` se o
     * link não for uma. Quem decide é o Kotlin porque é ele que sabe o que
     * consegue abrir — o lado web só pergunta.
     */
    @JavascriptInterface
    fun deckExportUrl(link: String): String = SlideDeck.urlDeExportacao(link) ?: ""

    /**
     * Apaga as páginas intermediárias depois que o lado web as copiou para a
     * biblioteca. Mesmo motivo do [ytDiscard]: sem isto a apresentação ficaria
     * duas vezes no aparelho.
     */
    @JavascriptInterface
    fun deckDiscard(url: String) {
        if (host == null) return
        extracao.execute { SlideDeck.descartar(ctx, url) }
    }

    private fun deckProgresso(callId: String, feitas: Int, total: Int) {
        val web = webRef() ?: return
        val id = JSONObject.quote(callId)
        web.post {
            web.evaluateJavascript(
                "window.__avDeckProgress && window.__avDeckProgress($id, $feitas, $total);",
                null,
            )
        }
    }

    /**
     * As FASES do download (shell 81) — `window.__avYtFase(id, nome, info)`,
     * com o id da chamada como o [ytProgresso]. O lado web usa-as para o
     * percentual do toque à tela; ver `YoutubeGrab.fase`.
     */
    private fun ytFase(callId: String, nome: String, info: JSONObject) {
        val web = webRef() ?: return
        val id = JSONObject.quote(callId)
        val n = JSONObject.quote(nome)
        val dados = info.toString()
        web.post {
            web.evaluateJavascript(
                "window.__avYtFase && window.__avYtFase($id, $n, $dados);",
                null,
            )
        }
    }

    private fun ytProgresso(callId: String, lidos: Long, total: Long) {
        val web = webRef() ?: return
        val id = JSONObject.quote(callId)
        web.post {
            web.evaluateJavascript(
                "window.__avYtProgress && window.__avYtProgress($id, $lidos, $total);",
                null,
            )
        }
    }

    /**
     * Para onde `openCast()` vai abrir, em texto. O popup de Exibição mostra
     * isso: os alvos de espelhamento variam por fabricante e não são API
     * documentada, então o operador precisa poder ver o que o aparelho tem.
     */
    @JavascriptInterface
    fun castTarget(callId: String) {
        resolve(callId, JSONObject().put("label", host?.describeCastTarget() ?: "").toString())
    }

    /**
     * Para onde `abrirSaidaDeAudio()` vai abrir, em texto. Só o REGISTRO o
     * mostra — a razão é a mesma do [castTarget]: o alvo não é API documentada
     * e varia por fabricante, então quando o botão abre a tela errada esta
     * string é o que responde qual candidato pegou, sem depender de logcat.
     */
    @JavascriptInterface
    fun saidaDeAudioAlvo(callId: String) {
        resolve(
            callId,
            JSONObject()
                .put("label", host?.describeAudioOutputTarget() ?: "")
                // A CADEIA INTEIRA viaja junto desde o shell 74 (ver
                // [BridgeHost.listAudioOutputCandidates]): o Registro precisa dizer
                // quais endereços o aparelho TEM, e não só qual pegou.
                .put("candidatos", host?.listAudioOutputCandidates() ?: JSONArray())
                // O DESFECHO DO ÚLTIMO TOQUE (shell 75): o primeiro candidato é um
                // broadcast, e ele pode ser ENGOLIDO em silêncio.
                .put("desfecho", host?.audioOutputLastOutcome() ?: "nunca")
                // POR ONDE A MÍDIA SAI AGORA e se o "Não Perturbe" está ligado
                // (shell 83): duas leituras públicas, sem permissão. O lado web
                // monta as frases (o Registro e a dica do "Não Perturbe").
                .put("saindoPor", if (host != null) saidaDeMidiaAgora() else JSONObject.NULL)
                .put("naoPerturbe", if (host != null) naoPerturbeAgora() else "desconhecido")
                .toString(),
        )
    }

    /**
     * Os aparelhos que tocariam MÍDIA agora (`getAudioDevicesForAttributes`,
     * API 33). Devolve o `type` cru de `AudioDeviceInfo` e o nome do produto;
     * a tradução para frase é do `controle.js`. Abaixo da API 33, `null`.
     */
    private fun saidaDeMidiaAgora(): Any {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return try {
                val am = ctx.getSystemService(AudioManager::class.java) ?: return JSONObject.NULL
                val attrs = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).build()
                val arr = JSONArray()
                for (d in am.getAudioDevicesForAttributes(attrs)) {
                    arr.put(JSONObject().put("tipo", d.type).put("nome", d.productName?.toString() ?: ""))
                }
                arr
            } catch (_: Exception) {
                JSONObject.NULL
            }
        }
        return JSONObject.NULL
    }

    /** `ligado` · `desligado` · `desconhecido` — o filtro de interrupção do sistema. */
    private fun naoPerturbeAgora(): String = try {
        when (ctx.getSystemService(NotificationManager::class.java)?.currentInterruptionFilter) {
            NotificationManager.INTERRUPTION_FILTER_ALL -> "desligado"
            NotificationManager.INTERRUPTION_FILTER_PRIORITY,
            NotificationManager.INTERRUPTION_FILTER_NONE,
            NotificationManager.INTERRUPTION_FILTER_ALARMS -> "ligado"
            else -> "desconhecido"
        }
    } catch (_: Exception) {
        "desconhecido"
    }

    // ---------- botões físicos de volume ----------

    /**
     * Pede que a Activity intercepte os botões de volume e os entregue ao
     * Controle (`window.__avVolumeKey`). Ligado pelo lado web só depois de
     * carregar — ver [BridgeHost.setCaptureVolumeKeys].
     */
    @JavascriptInterface
    fun captureVolumeKeys(on: Boolean) {
        host?.setCaptureVolumeKeys(on)
    }

    /** Ver [BridgeHost.setTelaInteira]. Sem host (o telão) não faz nada. */
    @JavascriptInterface
    fun telaInteira(on: Boolean) {
        host?.setTelaInteira(on)
    }

    // ---------- a preview que É a projeção ----------

    /**
     * **Sem tela conectada, quem projeta é o `<video>` da PREVIEW**, no WebView
     * do Controle — e o Chromium pausa o `<video>` de uma página oculta. Com o
     * app minimizado, o louvor calava.
     *
     * Isto é o caminho que `docs/arquitetura/DISPLAY.md` deixou escrito para
     * este dia, palavra por palavra: *"se um dia o louvor calar ao minimizar o
     * app com o som saindo do celular, é aqui que a resposta começa, e o caminho
     * é o `manterVisivel` + `RENDERER_PRIORITY_IMPORTANT`"*. As três correções
     * anteriores da mesma família (v1.26, v1.27, v1.28) protegiam o WebView do
     * TELÃO; esta protege o outro, e só quando ele é a projeção.
     *
     * **A DECISÃO É DO LADO WEB** (invariante 5), e não podia ser de outro: só
     * ele sabe se há TV, se há tela na rede e se há cena no ar. O shell recebe
     * um fato já apurado e responde com o que só ele pode fazer.
     *
     * **E ELA É CONDICIONAL, não permanente.** Com telão conectado o Controle
     * DEVE ser estrangulado em segundo plano — ele é a mesa de comando, o som
     * está na TV, e é justamente o que o `snoopDisplayStatus` existe para
     * contornar. Ligar isto sempre trocaria um defeito por um consumo.
     */
    @JavascriptInterface
    fun projecaoLocal(on: Boolean) {
        host?.setProjecaoLocal(on)
    }

    /**
     * O passo no volume do sistema SEM leitura: a tecla de baixo com o fader
     * do app no zero, e a de cima no máximo quando a passagem não vale (a
     * projeção só pelas telas da rede, que o volume daqui não alcança). No
     * máximo com a passagem valendo, quem sobe é [systemVolumeStep]. Sem isto,
     * um aparelho com o volume de mídia baixo ficaria sem como subir com o app
     * aberto.
     */
    @JavascriptInterface
    fun systemVolume(step: Int) {
        host?.adjustSystemVolume(step)
    }

    /**
     * O mesmo passo, com a LEITURA (shell 78): resolve `{antes, depois, max}`
     * em degraus do volume de mídia, ou `null` sem host. A decisão do que fazer
     * com o fader do app é do lado web (invariante 5) — aqui só se mexe e se
     * diz o que mexeu.
     */
    @JavascriptInterface
    fun systemVolumeStep(callId: String, step: Int) {
        val h = host
        if (h == null) { resolve(callId, "null"); return }
        h.stepSystemVolume(step) { json -> resolve(callId, json.toString()) }
    }

    /**
     * A LEITURA do volume de mídia do sistema (shell 86): resolve `{atual, max}`.
     * Separada do [systemVolumeStep] porque aquela, com passo zero, BAIXA um degrau
     * (o `dir` é `ADJUST_LOWER` para qualquer passo ≤ 0) e abre o painel do Android —
     * não serve para perguntar.
     */
    @JavascriptInterface
    fun systemVolumeAtual(callId: String) {
        val h = host
        if (h == null) { resolve(callId, "null"); return }
        h.systemVolumeAtual { json -> resolve(callId, json.toString()) }
    }

    /** O piso de volume do sistema na abertura do app (shell 86), sem UI. */
    @JavascriptInterface
    fun systemVolumeDefinir(fracao: Double) {
        host?.definirSystemVolume(fracao)
    }

    /**
     * O estado do Não perturbe (shell 89): `{acesso, ligado, filtro}`, ou
     * `null` sem host.
     *
     * A LEITURA é o que separa "o app não mudou nada" de "o app mudou e o
     * Android ignorou": sem `acesso`, `setInterruptionFilter` é um no-op
     * silencioso. Por isso o aviso da abertura pergunta ANTES de oferecer o
     * botão, em vez de descobrir no toque.
     */
    @JavascriptInterface
    fun naoPerturbe(callId: String) {
        val h = host
        if (h == null) { resolve(callId, "null"); return }
        h.naoPerturbe { json -> resolve(callId, json.toString()) }
    }

    /**
     * Liga/desliga o Não perturbe (shell 89): resolve `{ok, motivo}`, nunca
     * lança — `sem-acesso` e `negado` são desfechos, não exceções.
     */
    @JavascriptInterface
    fun naoPerturbeDefinir(on: Boolean, callId: String) {
        val h = host
        if (h == null) { resolve(callId, "null"); return }
        h.definirNaoPerturbe(on) { json -> resolve(callId, json.toString()) }
    }

    /** A tela de acesso a Não perturbe (shell 89) — a autorização manual. Sem host, nada. */
    @JavascriptInterface
    fun abrirAcessoNaoPerturbe() {
        host?.abrirAcessoNaoPerturbe()
    }

    // ---------- tema (claro × escuro) ----------

    /**
     * O tema escolhido em Configurações. A cor de tudo é decidida pelo CSS
     * (`shared/tokens.css`); o que sobra para o shell são as duas coisas que uma
     * folha de estilo não alcança:
     *
     * 1. **Os ÍCONES das barras de sistema.** Com `targetSdk` 35 o Android força
     *    edge-to-edge e IGNORA `statusBarColor`/`navigationBarColor` (ver
     *    `res/values/themes.xml`): quem pinta o FUNDO atrás das barras é o body
     *    da base web, com `--bg`. Mas relógio, bateria e botões de navegação
     *    seguem sendo desenhados pelo sistema, e a cor deles vem de
     *    `APPEARANCE_LIGHT_STATUS_BARS`. Sem virar essa chave, o tema claro fica
     *    com ícones brancos sobre fundo quase branco.
     * 2. **O `windowBackground`**, o que aparece ANTES de o WebView carregar. É
     *    recurso do APK, resolvido antes de existir JavaScript: o shell GUARDA a
     *    escolha e a aplica no lançamento seguinte. Trocar de tema tem, portanto,
     *    um lançamento de atraso nesse detalhe — e só nele.
     *
     * Privilégio do Controle por construção: quem responde é a Activity, e o
     * WebView do telão nasce com `host = null` (invariante 9).
     */
    @JavascriptInterface
    fun temaClaro(on: Boolean) {
        host?.setTemaClaro(on)
    }

    // ---------- compartilhamento (substitui o share_target do SW) ----------

    @JavascriptInterface
    fun takeShare(callId: String) {
        val share = host?.takePendingShare()
        resolve(callId, share?.toString() ?: "null")
    }

    /**
     * O link copiado, quando ele é NOVO — ver [BridgeHost.readClipboardUrl] para
     * o contrato e para o porquê do carimbo.
     *
     * **Fora de qualquer fila**, como os métodos do telão por comandos, e pelo
     * mesmo motivo somado a outro: é trabalho de microssegundos que não pode
     * esperar atrás de um download de 380 MB (venceria o prazo de 60 s e
     * resolveria `null`, que aqui é indistinguível de "não havia link"), e o
     * `ClipboardManager` precisa de uma thread com `Looper` — a fila `io` é uma
     * `Thread` daemon sem um.
     *
     * `host == null` (o WebView do telão) resolve `null`: invariante 9. Sem a
     * guarda, um script de terceiro naquele documento leria a área de
     * transferência do aparelho.
     *
     * `desde` chega como STRING de propósito: o carimbo é um `long` em
     * milissegundos e o `@JavascriptInterface` converte número de JS por
     * `double` — o texto atravessa sem intermediário que arredonde.
     */
    @JavascriptInterface
    fun areaTransferencia(callId: String, desde: String) {
        val h = host
        if (h == null) { resolve(callId, "null"); return }
        h.readClipboardUrl(desde.toLongOrNull() ?: 0L) { obj ->
            resolve(callId, obj?.toString() ?: "null")
        }
    }

    // ---------- pastas do dispositivo (SAF) ----------

    /**
     * Substitui `showDirectoryPicker()`, que **não existe no Android**. É o
     * que faz a sincronização de pastas funcionar no celular pela primeira
     * vez — no PWA esse recurso é letra morta em qualquer telefone.
     */
    @JavascriptInterface
    fun pickFolder(callId: String) {
        val h = host
        if (h == null) {
            resolve(callId, "null")
            return
        }
        h.requestFolderPick { uri ->
            if (uri == null) {
                resolve(callId, "null")
            } else {
                val obj = JSONObject()
                    .put("id", uri.toString())
                    .put("uri", uri.toString())
                    .put("name", folderName(uri))
                resolve(callId, obj.toString())
            }
        }
    }

    /**
     * Abre o seletor de ARQUIVOS do sistema (um ou vários) e devolve
     * `[{ url, name, type }]` — com `url` servível pelo mesmo `/saf/` das
     * pastas do dispositivo. É a importação INTEIRA do app no aparelho:
     * imagem, vídeo, áudio, PDF e PPTX pela mesma porta.
     *
     * Por que não o `<input type="file">` da página: ele entrega ao JavaScript
     * um `File` — bytes já lidos —, e o PDF precisa ser aberto pelo Kotlin
     * ([SlideDeck]), que só sabe abrir um ARQUIVO. Devolver os bytes pela ponte
     * inverteria o princípio dela e faria um vídeo de 2 GB passar pela memória
     * do WebView. Com o seletor do sistema, todo import chega como URL
     * servível — inclusive o que já chegava assim pelo compartilhamento.
     *
     * SEM PRAZO no lado web: quem responde aqui é uma PESSOA escolhendo um
     * arquivo, e um timeout resolveria null com o seletor ainda aberto — a
     * mesma regra do [pickFolder].
     */
    @JavascriptInterface
    fun pickDoc(callId: String, mimesCsv: String) {
        val h = host
        if (h == null) { resolve(callId, "[]"); return }
        val mimes = mimesCsv.split(',').map { it.trim() }.filter { it.isNotBlank() }
        h.requestDocPick(if (mimes.isEmpty()) arrayOf("*/*") else mimes.toTypedArray()) { uris ->
            // A MONTAGEM RODA NA `io`, e isso é culto: este callback chega na
            // MAIN THREAD (é o `ActivityResultRegistry`), e cada arquivo custa
            // dois `query` e um `openFileDescriptor().statSize` — IPC de
            // binder que, com o telão no ar, trava a main do processo que
            // hospeda o WebView do Controle E a `Presentation`.
            io.execute {
                val arr = JSONArray()
                for (uri in uris) {
                    arr.put(
                        JSONObject()
                            .put("url", SafRegistry.urlFor(uri))
                            .put("name", nomeDoDocumento(uri))
                            // O TAMANHO ENTROU NO SHELL 64, e ele é o que torna a
                            // leitura por JANELA possível: quem lê um pacote de
                            // gigabytes precisa saber onde o arquivo acaba, e o
                            // caminho antigo (`resp.blob()`) só tinha essa resposta
                            // depois de materializar o arquivo inteiro — que é
                            // justamente o que não cabe. `-1` = o provedor não
                            // respondeu; é diferente de `0` (arquivo vazio), e quem
                            // chama tem de distinguir os dois.
                            .put("size", tamanhoDoDocumento(uri))
                            .put("type", ctx.contentResolver.getType(uri) ?: "application/octet-stream"),
                    )
                }
                resolve(callId, arr.toString())
            }
        }
    }

    // ---------- O PACOTE DE TRANSFERÊNCIA (shell 63) ----------
    //
    // Três métodos e um canal, e a divisão entre eles é a mesma que separa
    // `pickFolder` de `listFolder`: **o que espera uma PESSOA entra pela ponte;
    // o que carrega BYTES entra pelo canal de `ArrayBuffer`.**
    //
    //   pacoteCriar(nome)  → o "Salvar como" do sistema. SEM PRAZO no lado web:
    //                        quem responde é alguém navegando no SAF.
    //   __avPacote         → os blocos, com ack por bloco ([PacoteCanal]).
    //   pacoteFechar()     → fecha e diz quantos bytes foram gravados.
    //   pacoteCancelar()   → fecha e APAGA o parcial.
    //
    // POR QUE OS BYTES NÃO PASSAM PELA PONTE: um `@JavascriptInterface` troca
    // STRINGS, e o acervo de uma igreja passa de gigabytes — base64 sobre isso
    // é exatamente o que o princípio da ponte proíbe ("URLs servíveis, nunca
    // bytes"). E por que não um `<a download>` sobre um Blob: o WebView deste
    // app não tem `DownloadListener`, e ali um clique desses não faz NADA (é a
    // mesma razão que criou o antigo `salvarTexto` (aposentado no shell 85),
    // um degrau acima).
    //
    // A IMPORTAÇÃO NÃO PRECISOU DE MÉTODO NENHUM, e isso é o princípio da ponte
    // pagando: `pickDoc` já devolve uma `/saf/<token>` servível, e o lado web a
    // lê por `fetch` + `Blob.slice()` — a mesma técnica com que o `pptxzip.js`
    // abre um `.pptx` de 570 MB sem materializar um byte a mais do que precisa.

    /**
     * Abre o "Salvar como" para o pacote e deixa o destino ABERTO.
     *
     * Devolve o NOME gravado ou `""` (desistiu, ou nada pôde ser aberto) —
     * mesma forma do `salvarTexto` (aposentado no shell 85), e pela mesma
     * razão: o vazio é a resposta
     * que a tela sabe explicar.
     *
     * SEM PRAZO no `native.js`, como `pickFolder`: um timeout resolveria `null`
     * com o operador ainda escolhendo a pasta, e o destino ficaria aberto sem
     * ninguém para fechá-lo.
     */
    @JavascriptInterface
    fun pacoteCriar(callId: String, nome: String) {
        val h = host
        if (h == null) { resolve(callId, JSONObject.quote("")); return }
        h.requestPacoteCreate(nome) { salvo -> resolve(callId, JSONObject.quote(salvo)) }
    }

    /**
     * Fecha o pacote e devolve os bytes gravados (`-1` = não havia nada aberto,
     * o fecho falhou, ou o arquivo saiu VAZIO).
     *
     * E NO CAMINHO LOCAL ELE PROMOVE (shell 68): o arquivo passa a ser o pacote
     * PRONTO, que o [pacoteCompartilhar] oferece quantas vezes o operador
     * pedir. O número que volta é o `length()` do disco, e não o que o canal
     * contou — são duas perguntas, e é a segunda que o outro app vai ler.
     *
     * O NÚMERO NÃO É ENFEITE: é a única confirmação que o lado web tem de que
     * os blocos que ele empurrou chegaram ao disco. Um `flush`/`close` que falha
     * — cartão cheio, o provedor do documento morrendo — é justamente o caso em
     * que os acks por bloco já disseram "recebi" e o arquivo está incompleto.
     */
    @JavascriptInterface
    fun pacoteFechar(callId: String) {
        val h = host
        if (h == null) { resolve(callId, "-1"); return }
        h.pacoteFinish { bytes -> resolve(callId, bytes.toString()) }
    }

    /**
     * Desiste do pacote em curso. SÍNCRONO E SEM RESPOSTA, como o `ytCancel` e
     * pelo mesmo motivo: quem chama isto é um cancelamento (ou um `finally`), e
     * uma promessa a mais no caminho de saída é uma promessa a mais para ficar
     * pendurada.
     */
    @JavascriptInterface
    fun pacoteCancelar() {
        host?.pacoteCancel()
    }

    // ---------- EXPORTAR DIRETO PARA O COMPARTILHAR (shell 67) ----------
    //
    // O caminho do SAF acima continua de pé e continua sendo o certo para um
    // acervo que não caiba no armazenamento próprio (é o operador quem escolhe
    // o cartão). O que estes três acrescentam é o caminho NORMAL: o pacote é
    // escrito no diretório do app e vai direto ao seletor de compartilhamento.
    //
    // POR QUE ELE É O NORMAL: o `.avpkg` existe para atravessar de um celular
    // para o outro, e quem o atravessa é o Quick Share. Pelo SAF isso são
    // quatro passos (salvar → abrir o gerenciador de arquivos → achar o
    // arquivo → compartilhar); aqui é um.
    //
    // O PREÇO ESTÁ NOS TRÊS MÉTODOS, e é por isso que o primeiro existe: o
    // arquivo ocupa espaço no PRÓPRIO app, e um acervo de quinze gigabytes não
    // cabe. Quem pergunta é o web, DEPOIS da medição e ANTES de escrever um
    // byte — e a resposta escolhe entre este caminho e o do SAF.

    /**
     * Bytes livres no armazenamento próprio do app.
     *
     * NÚMERO E NÃO VEREDITO (invariante 5): quanta folga um pacote precisa é
     * decisão do `controle.js`, que sabe o tamanho medido e a frase a escrever.
     * Um `podeCompartilhar(bytes)` em Kotlin envelheceria à parte da regra.
     */
    @JavascriptInterface
    fun pacoteEspaco(callId: String) {
        val h = host
        if (h == null) { resolve(callId, "0"); return }
        io.execute { resolve(callId, h.pacoteEspacoLivre().toString()) }
    }

    /**
     * Abre o pacote num arquivo do próprio app. SEM SELETOR e, portanto, sem a
     * espera por uma pessoa — ao contrário do [pacoteCriar], este responde em
     * milissegundos.
     *
     * Devolve o NOME ou `""`, a mesma forma do irmão: o vazio é a resposta que
     * a tela sabe explicar.
     */
    @JavascriptInterface
    fun pacoteCriarLocal(callId: String, nome: String) {
        val h = host
        if (h == null) { resolve(callId, JSONObject.quote("")); return }
        h.pacoteCreateLocal(nome) { salvo -> resolve(callId, JSONObject.quote(salvo)) }
    }

    /**
     * Abre o seletor de compartilhamento sobre o pacote JÁ PRONTO.
     *
     * ELE NÃO FECHA NADA (shell 68), e essa é a mudança que o torna repetível:
     * quem fecha é o [pacoteFechar], que PROMOVE o arquivo local a pronto. Até
     * o shell 67 os dois eram o mesmo instante — o envio acontecia sozinho, no
     * fim da escrita, e valia uma vez só. Hoje o operador decide QUANDO manda,
     * e manda quantas vezes quiser (um aparelho, depois outro) sem refazer um
     * pacote de gigabytes.
     *
     * O NÚMERO VOLTA ANTES DO SELETOR RESPONDER, e é de propósito: o desfecho
     * de um `createChooser` é uma pessoa escolhendo um app, e não há API que o
     * entregue (é a razão pela qual o [compartilharTexto] é síncrono e sem
     * resposta). O que este método promete é o que ele sabe — o tamanho do
     * arquivo no disco AGORA. `-1` = não há pronto, ele sumiu, ou nada recebeu.
     */
    @JavascriptInterface
    fun pacoteCompartilhar(callId: String) {
        val h = host
        if (h == null) { resolve(callId, "-1"); return }
        h.pacoteShare { bytes -> resolve(callId, bytes.toString()) }
    }

    /**
     * Joga fora o pacote pronto — o operador quer fazer OUTRO.
     *
     * Síncrono e sem resposta, como o [pacoteCancelar] e pelo mesmo motivo:
     * quem chama isto é o começo de uma exportação nova, e uma promessa a mais
     * no caminho é uma promessa a mais para ficar pendurada.
     */
    @JavascriptInterface
    fun pacoteDescartarPronto() {
        host?.pacoteDescartarPronto()
    }

    /**
     * CONSOME O ARQUIVO DA IMPORTAÇÃO — o `.avpkg` que o operador escolheu.
     *
     * Pedido do operador: *"você consegue apagar/consumir o arquivo original
     * da importação? não precisamos dele após esse processo, isso evita ficar
     * ocupando espaço no aparelho do usuário"*. Um pacote é o acervo inteiro:
     * deixá-lo em Downloads dobra o espaço que a biblioteca ocupa, e é o
     * aparelho que MENOS tem espaço que mais recebe pacote.
     *
     * QUEM DECIDE APAGAR É O WEB, e só depois de uma importação COMPLETA: o
     * shell não sabe se o arquivo foi lido inteiro nem se a aplicação terminou.
     * Aqui só existe o transporte, como em toda esta classe.
     *
     * FILA `io`: é um `delete` no `ContentResolver`, na casa dos
     * milissegundos, e a fila do trabalho pesado é a `transferencia`.
     */
    @JavascriptInterface
    fun pacoteConsumirOrigem(callId: String, url: String) {
        val h = host
        if (h == null) { resolve(callId, JSONObject.quote("sem host")); return }
        io.execute {
            h.pacoteConsumirOrigem(url) { motivo -> resolve(callId, JSONObject.quote(motivo)) }
        }
    }

    /**
     * O DIÁRIO DO PACOTE do lado do SHELL, para a linha do Registro.
     *
     * Ele existe porque o `-1` do [pacoteCompartilhar] colapsa TRÊS causas —
     * não há pronto, o arquivo sumiu, o seletor recusou —, e o lado web não tem
     * como separá-las. Três rodadas de campo se gastaram nessa distinção.
     *
     * SÓ LEITURA e SÍNCRONO: é um `toString` de estado, e mora na fila [io]
     * como o `otaDiag`. (O `ytDiag` NASCE fora de fila: é `buildString` de
     * campos já em memória, e o `otaDiag` vai à [io] porque lê disco.)
     */
    @JavascriptInterface
    fun pacoteDiag(callId: String) {
        val h = host
        if (h == null) { resolve(callId, JSONObject.quote("")); return }
        io.execute { resolve(callId, JSONObject.quote(h.pacoteDiag())) }
    }

    /**
     * O pacote PRONTO que espera o envio — `{ nome, bytes }` ou `null`.
     *
     * NA FILA `io` e não na `transferencia`: ele é um `length()` de um caminho
     * conhecido, isto é, milissegundos. Pô-lo atrás de um download faria a
     * SEMEADURA da abertura vencer os 60 s do `call()` e resolver `null` — o
     * tile voltaria a oferecer "Exportar" justamente no aparelho que estava
     * ocupado, que é o pior caso possível deste método.
     */
    @JavascriptInterface
    fun pacoteProntoEstado(callId: String) {
        val h = host
        if (h == null) { resolve(callId, "null"); return }
        io.execute {
            val o = try { h.pacoteProntoEstado() } catch (e: Exception) { null }
            resolve(callId, o?.toString() ?: "null")
        }
    }

    // ---------- O PACOTE DE UM CULTO, COM AS CAPAS (shell 90; OPCIONAIS) ----------
    //
    // O `native.js` pergunta `typeof` e, sem eles (APK velho), o `exportarCulto` segue o caminho
    // de um arquivo só (`pacoteCriarLocal` + `pacoteCompartilhar`). Ver `MainActivity`.

    /** Abre o culto num arquivo próprio — a forma do [pacoteCriarLocal] (o nome, ou `""`). */
    @JavascriptInterface
    fun pacoteCriarCulto(callId: String, nome: String) {
        val h = host
        if (h == null) { resolve(callId, JSONObject.quote("")); return }
        h.pacoteCreateCulto(nome) { salvo -> resolve(callId, JSONObject.quote(salvo)) }
    }

    /**
     * Grava uma página da capa. Os bytes atravessam em BASE64 (um PNG de centenas de kB, até seis
     * vezes): o canal do pacote é de UM destino aberto, e ele já fechou o `.avpkg` quando a capa
     * vem. FILA `io`: decodificar e gravar um arquivo pequeno é milissegundos.
     */
    @JavascriptInterface
    fun pacoteCapa(callId: String, pagina: Int, base64: String) {
        val h = host
        if (h == null) { resolve(callId, "-1"); return }
        io.execute {
            val n = try { h.pacoteCapaGravar(pagina, base64) } catch (e: Exception) { -1L }
            resolve(callId, n.toString())
        }
    }

    /** Abre o seletor com as capas + o culto pronto. Bytes do `.avpkg`, ou `-1`. */
    @JavascriptInterface
    fun pacoteCompartilharCulto(callId: String) {
        val h = host
        if (h == null) { resolve(callId, "-1"); return }
        h.pacoteShareCulto { bytes -> resolve(callId, bytes.toString()) }
    }

    /**
     * Abre o seletor SÓ com as imagens do cronograma (shell 93; OPCIONAL): as páginas 1..`paginas`
     * que o [pacoteCapa] acabou de gravar, `image/png`, sem `.avpkg`. Apaga as páginas acima de
     * `paginas`, que são de um envio anterior. Quantas foram, ou `-1`.
     */
    @JavascriptInterface
    fun pacoteCompartilharCapas(callId: String, paginas: Int) {
        val h = host
        if (h == null) { resolve(callId, "-1"); return }
        h.pacoteShareCapas(paginas) { n -> resolve(callId, n.toString()) }
    }

    /**
     * O tamanho de um documento do SAF, ou `-1` quando o provedor não o informa.
     *
     * `-1` E NÃO `0`: um arquivo vazio é uma resposta legítima, e achatar as
     * duas faria o leitor de pacotes tratar "não sei" como "acabou" — um
     * pacote recusado como vazio, sem nada explicando por quê.
     */
    private fun tamanhoDoDocumento(uri: Uri): Long {
        try {
            ctx.contentResolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)
                ?.use { c ->
                    val i = c.getColumnIndex(OpenableColumns.SIZE)
                    if (i >= 0 && c.moveToFirst() && !c.isNull(i)) return c.getLong(i)
                }
        } catch (_: Exception) { /* provedor sem a coluna */ }
        // PLANO B: o descritor sabe o tamanho de um arquivo de verdade mesmo
        // quando a coluna não vem — e é o caso normal de um `.avpkg` no cartão.
        return try {
            ctx.contentResolver.openFileDescriptor(uri, "r")?.use { it.statSize } ?: -1L
        } catch (_: Exception) { -1L }
    }

    /** O nome de exibição do documento, ou "Apresentação" se o provedor não o der. */
    private fun nomeDoDocumento(uri: Uri): String {
        val nome = try {
            ctx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
                ?.use { c ->
                    val i = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (i >= 0 && c.moveToFirst()) c.getString(i) else null
                }
        } catch (_: Exception) { null }
        return (nome ?: uri.lastPathSegment ?: "Apresentação").substringAfterLast('/')
    }

    /**
     * Lista os arquivos do primeiro nível da pasta — mesma profundidade do
     * `handle.entries()` usado no navegador (sem recursão), para o
     * comportamento ser idêntico nos dois contextos.
     *
     * Cada item traz uma `url` servível (`/saf/<token>`), nunca bytes.
     *
     * **Só com host** (ou seja, só no Controle). O WebView do telão recebe a
     * ponte com `host = null` justamente para não ter poderes de Activity, e
     * `pickFolder` já honrava isso; esta era a exceção, porque lê
     * o `ContentResolver` direto. Sem a guarda, qualquer script rodando no
     * documento do Display lia o índice inteiro — nome, tamanho e token
     * servível — de toda pasta que o operador já concedeu, num WebView que por
     * construção deveria ter zero superfície nativa. Devolve lista vazia: o
     * telão nunca chama isto, e um erro seria pior de diagnosticar que um vazio.
     */
    @JavascriptInterface
    fun listFolder(callId: String, treeUri: String) {
        if (host == null) {
            resolve(callId, "[]")
            return
        }
        io.execute {
            val out = try {
                listChildren(Uri.parse(treeUri))
            } catch (_: Exception) {
                JSONArray()
            }
            resolve(callId, out.toString())
        }
    }

    private fun listChildren(treeUri: Uri): JSONArray {
        val out = JSONArray()
        val docId = if (DocumentsContract.isDocumentUri(ctx, treeUri)) {
            DocumentsContract.getDocumentId(treeUri)
        } else {
            DocumentsContract.getTreeDocumentId(treeUri)
        }
        val children = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, docId)
        val projection = arrayOf(
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_SIZE,
            DocumentsContract.Document.COLUMN_LAST_MODIFIED,
        )
        ctx.contentResolver.query(children, projection, null, null, null)?.use { c ->
            val iId = c.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_DOCUMENT_ID)
            val iName = c.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
            val iMime = c.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_MIME_TYPE)
            val iSize = c.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_SIZE)
            val iTime = c.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_LAST_MODIFIED)
            while (c.moveToNext()) {
                val mime = c.getString(iMime) ?: ""
                if (mime == DocumentsContract.Document.MIME_TYPE_DIR) continue
                val id = c.getString(iId) ?: continue
                val name = c.getString(iName) ?: continue
                val uri = DocumentsContract.buildDocumentUriUsingTree(treeUri, id)
                out.put(
                    JSONObject()
                        .put("name", name)
                        .put("type", mime)
                        .put("size", if (c.isNull(iSize)) 0L else c.getLong(iSize))
                        .put("mtime", if (c.isNull(iTime)) 0L else c.getLong(iTime))
                        .put("url", SafRegistry.urlFor(uri)),
                )
            }
        }
        return out
    }

    /** Último segmento legível do tree URI, como nome sugerido da pasta. */
    private fun folderName(treeUri: Uri): String {
        val raw = try {
            DocumentsContract.getTreeDocumentId(treeUri)
        } catch (_: Exception) {
            treeUri.lastPathSegment ?: "Pasta"
        }
        val tail = raw.substringAfterLast(':').substringAfterLast('/')
        return if (tail.isBlank()) "Pasta" else tail
    }

    // ---------- resolução das Promises do lado web ----------

    /**
     * [jsonValue] é injetado como expressão JavaScript (já é JSON válido —
     * `JSONObject`/`JSONArray`/`null`), então o lado web recebe o valor
     * pronto, sem `JSON.parse` de string dupla.
     */
    private fun resolve(callId: String, jsonValue: String) {
        val web = webRef() ?: return
        val id = JSONObject.quote(callId)
        web.post {
            web.evaluateJavascript(
                "window.__avResolve && window.__avResolve($id, $jsonValue);",
                null,
            )
        }
    }
}
