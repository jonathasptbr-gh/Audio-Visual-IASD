package br.org.iasd.av

import java.io.BufferedInputStream
import java.io.InputStream
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

/** Socket isolado e testável. O adaptador Android é quem autoriza a interface. */
class LetrasTransporte(
    /** Só o Android sabe pôr prazo no reconhecimento do TCP; a JVM dos testes passa em branco. */
    private val limitarSilencio: (Socket) -> Unit = {},
    private val carregar: (String) -> Pair<String, ByteArray>?,
) : AutoCloseable {
    private class Cliente(val socket: Socket) {
        @Volatile var escrevendo = 0L
    }
    private val clientes = ConcurrentHashMap<Socket, Cliente>()
    private val leitores = ConcurrentHashMap<Socket, Cliente>()
    private val monitor = Object()
    private val encerrado = AtomicBoolean(false)
    // Memória constante: só a última versão; nenhum cliente tem fila de snapshots.
    @Volatile private var ultimo = LetrasContrato.vazio.json()
    @Volatile private var versao = 0L
    /** Só uma escrita que voltou atualiza o progresso; fechar não o renova. */
    @Volatile var ultimaEntregaMs = 0L
        private set
    @Volatile private var servidor: ServerSocket? = null
    private val pool = ThreadPoolExecutor(12, 12, 0, TimeUnit.MILLISECONDS,
        ArrayBlockingQueue<Runnable>(300), { r -> Thread(r, "av-letras-http").apply { isDaemon = true } })
    private val vigia = ScheduledThreadPoolExecutor(1) { r ->
        Thread(r, "av-letras-prazos").apply { isDaemon = true }
    }.apply { removeOnCancelPolicy = true }

    val quantidade: Int get() = leitores.size
    val ativo: Boolean get() = servidor?.isClosed == false && !encerrado.get()

    fun ligar(ip: Inet4Address, porta: Int = LetrasContrato.PORTA): Int {
        check(!ip.isAnyLocalAddress && servidor == null && !encerrado.get())
        val ss = ServerSocket()
        try {
            ss.reuseAddress = true
            ss.bind(InetSocketAddress(ip, porta), 64)
        } catch (e: Exception) { ss.close(); throw e }
        servidor = ss
        val hosts = setOf(ip.hostAddress!!, "${ip.hostAddress}:${ss.localPort}")
        vigia.scheduleAtFixedRate({
            val agora = System.nanoTime()
            clientes.values.forEach { c ->
                val desde = c.escrevendo
                if (desde != 0L && agora - desde > TimeUnit.SECONDS.toNanos(5)) fechar(c.socket)
            }
        }, 1, 1, TimeUnit.SECONDS)
        thread(name = "av-letras-aceitar", isDaemon = true) {
            while (!encerrado.get() && !ss.isClosed) {
                val s = try { ss.accept() } catch (_: Exception) { break }
                val c = Cliente(s)
                synchronized(monitor) {
                    if (encerrado.get()) { s.close(); return@thread }
                    clientes[s] = c
                }
                // Prazo absoluto inclui espera na fila, além do prazo do parser.
                val prazo = try { vigia.schedule({ fechar(s) }, 20, TimeUnit.SECONDS) }
                catch (_: RejectedExecutionException) { fechar(s); break }
                try { pool.execute {
                    var promovido = false
                    try {
                        s.soTimeout = 5000
                        s.tcpNoDelay = true
                        s.sendBufferSize = 8192
                        val r = EspelhoHttp.lerRequisicao(BufferedInputStream(s.getInputStream()), hosts,
                            prazoTotalMs = 5000, tetoCorpo = { 0 }).getOrNull()
                        if (r == null || r.metodo != "GET" || r.corpo.isNotEmpty()) {
                            escrever(c, EspelhoHttp.naoEncontrado())
                        } else if (r.caminho == "/eventos") {
                            synchronized(monitor) {
                                if (!encerrado.get() && leitores.size < LetrasContrato.MAX_LEITORES) {
                                    leitores[s] = c
                                    promovido = true
                                }
                            }
                            if (promovido) {
                                prazo.cancel(false)
                                thread(name = "av-letras-sse", isDaemon = true) { servirEventos(c) }
                            } else escrever(c, EspelhoHttp.resposta(503, "text/plain", ByteArray(0), listOf("Retry-After: 3")))
                        } else {
                            val path = LetrasContrato.estaticos[r.caminho]
                            val asset = path?.let { carregar(it) }
                            escrever(c, if (asset == null) EspelhoHttp.naoEncontrado() else
                                EspelhoHttp.resposta(200, asset.first, asset.second, LetrasContrato.cabecalhos))
                        }
                    } catch (_: Exception) { /* desconexão, timeout ou asset ausente */ }
                    finally {
                        if (!promovido) { prazo.cancel(false); fechar(s) }
                    }
                } } catch (_: RejectedExecutionException) { prazo.cancel(false); fechar(s) }
            }
        }
        return ss.localPort
    }

    fun publicar(s: LetrasContrato.Snapshot): Boolean {
        if (!ativo || !LetrasContrato.validar(s)) return false
        val json = s.json()
        synchronized(monitor) {
            if (encerrado.get()) return false
            if (json == ultimo) return true
            ultimo = json
            versao++
            monitor.notifyAll()
        }
        return true
    }

    private fun servirEventos(c: Cliente) {
        try {
            limitarSilencio(c.socket)
            c.socket.soTimeout = 1
            val entrada = c.socket.getInputStream()
            escrever(c, EspelhoHttp.cabecalhoSse(LetrasContrato.cabecalhos))
            var enviada = -1L
            var escrita = System.nanoTime()
            while (!encerrado.get() && !c.socket.isClosed) {
                val json = synchronized(monitor) {
                    if (enviada == versao) monitor.wait(LetrasContrato.RONDA_MS)
                    if (enviada == versao) null else { enviada = versao; ultimo }
                }
                if (encerrado.get()) break
                if (json == null) {
                    if (foiEmbora(entrada)) break
                    if (System.nanoTime() - escrita < TimeUnit.MILLISECONDS.toNanos(LetrasContrato.PING_MS)) continue
                }
                val evento = if (json == null) ": ping\n\n" else "event: snapshot\ndata: $json\n\n"
                val bytes = evento.toByteArray(Charsets.UTF_8)
                escrever(c, EspelhoHttp.chunk(bytes, 0, bytes.size))
                escrita = System.nanoTime()
            }
        } catch (_: Exception) { /* cliente lento/morto fecha sem segurar os outros */ }
        finally { fechar(c.socket) }
    }

    /**
     * O leitor não manda nada depois do pedido: fim de fluxo é página fechada, e o prazo de 1 ms
     * é "continua aí". Conexão que o TCP já condenou lança, e o `catch` de [servirEventos] fecha.
     */
    private fun foiEmbora(entrada: InputStream): Boolean =
        try { entrada.read() == -1 } catch (_: SocketTimeoutException) { false }

    private fun escrever(c: Cliente, bytes: ByteArray) {
        c.escrevendo = System.nanoTime()
        try {
            c.socket.getOutputStream().apply { write(bytes); flush() }
            ultimaEntregaMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime())
        }
        finally { c.escrevendo = 0 }
    }

    private fun fechar(s: Socket) {
        try { s.close() } catch (_: Exception) { }
        synchronized(monitor) {
            clientes.remove(s)
            leitores.remove(s)
        }
    }

    override fun close() {
        if (!encerrado.compareAndSet(false, true)) return
        try { servidor?.close() } catch (_: Exception) { }
        servidor = null
        val abertos = synchronized(monitor) {
            monitor.notifyAll()
            clientes.keys.toList()
        }
        abertos.forEach { fechar(it) }
        pool.shutdownNow()
        vigia.shutdownNow()
        ultimo = LetrasContrato.vazio.json()
    }
}
