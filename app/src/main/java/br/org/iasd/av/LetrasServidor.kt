package br.org.iasd.av

import android.content.Context
import android.os.Build
import android.os.ParcelFileDescriptor
import android.system.Os
import android.system.OsConstants
import org.json.JSONArray
import org.json.JSONObject
import java.net.Socket
import kotlin.concurrent.thread

/** Costura Android: escolhe só rede já servível, mantém a via e não toca telões. */
class LetrasServidor(ctx: Context, private val mudou: () -> Unit) {
    private val app = ctx.applicationContext
    private val bundle = WebPathHandler(app)
    @Volatile private var transporte: LetrasTransporte? = null
    @Volatile private var rede: EspelhoServidor.Rede? = null
    @Volatile private var erro = ""
    @Volatile private var geracao = 0L
    private var snapshot = LetrasContrato.vazio
    private var wake: android.os.PowerManager.WakeLock? = null

    /**
     * O aparelho que sai do Wi-Fi não manda FIN, e o TCP insistiria por ~15 min com a vaga presa.
     * O prazo conta só o que o TCP do outro lado não CONFIRMOU: tela apagada confirma sozinha e
     * continua conectada — por isso não é um batimento feito pela página, que o navegador congela.
     *
     * Só da API 29 em diante: antes dela o `fromSocket` devolvia o PRÓPRIO descritor em vez de
     * uma cópia, e o `use` fecharia a conexão do leitor.
     */
    private fun limitarSilencio(s: Socket) {
        if (Build.VERSION.SDK_INT < 29) return
        try {
            ParcelFileDescriptor.fromSocket(s).use {
                Os.setsockoptInt(it.fileDescriptor, OsConstants.IPPROTO_TCP, TCP_USER_TIMEOUT,
                    LetrasContrato.SILENCIO_MS)
            }
        } catch (_: Exception) { /* sem o prazo, a vaga volta quando o TCP desistir */ }
    }

    private fun novoTransporte() = LetrasTransporte(::limitarSilencio) { path ->
        bundle.handle(path)?.data?.use { entrada ->
            val bytes = entrada.readBytes()
            Pair(bundle.mimeOf(path) + if (bundle.encodingOf(path) != null) "; charset=utf-8" else "", bytes)
        }
    }

    @Synchronized fun ligar(via: String): JSONObject {
        if (transporte?.ativo == true) return estado()
        val redes = try { EspelhoServidor.redeParaServir(app) }
            catch (_: Exception) { emptyList<EspelhoServidor.Rede>() }
        val r = redes.firstOrNull { via.isEmpty() || via == nomeVia(it) || via == it.ip.hostAddress }
        if (r == null) {
            erro = if (via.isEmpty()) EspelhoServidor.motivoSemRede(app) else "a rede escolhida nao esta disponivel"
            return estado()
        }
        val t = novoTransporte()
        try { t.ligar(r.ip) } catch (e: Exception) {
            t.close(); erro = e.message ?: "nao foi possivel compartilhar a letra"; return estado()
        }
        rede = r
        transporte = t
        erro = ""
        snapshot = LetrasContrato.vazio
        try {
            wake = app.getSystemService(android.os.PowerManager::class.java)
                ?.newWakeLock(android.os.PowerManager.PARTIAL_WAKE_LOCK, "av:letras")
                ?.apply { setReferenceCounted(false); acquire(2 * 60 * 60 * 1000L) }
        } catch (_: Exception) { /* primeiro plano ainda protege o processo */ }
        val g = ++geracao
        thread(name = "av-letras-rede", isDaemon = true) {
            var faltaDesde = 0L
            var rebinds = 0
            var renovou = android.os.SystemClock.elapsedRealtime()
            var progressoRenovado = 0L
            while (geracao == g && transporte?.ativo == true) {
                try { Thread.sleep(2000) } catch (_: InterruptedException) { break }
                synchronized(this) {
                    if (geracao != g) return@thread
                    val agora = android.os.SystemClock.elapsedRealtime()
                    val progresso = transporte?.ultimaEntregaMs ?: 0L
                    if (agora - renovou > 10 * 60 * 1000L &&
                        progresso != 0L && progresso != progressoRenovado) {
                        try { wake?.acquire(2 * 60 * 60 * 1000L) } catch (_: Exception) { }
                        renovou = agora
                        progressoRenovado = progresso
                    }
                    val atual = rede ?: return@thread
                    val candidatas = try { EspelhoServidor.redeParaServir(app).filter { it.via == atual.via } }
                        catch (_: Exception) { emptyList<EspelhoServidor.Rede>() }
                    if (candidatas.any { it.ip == atual.ip }) { faltaDesde = 0; return@synchronized }
                    if (faltaDesde == 0L) faltaDesde = agora
                    if (agora - faltaDesde < 6000) return@synchronized
                    transporte?.close()
                    transporte = null
                    val proxima = candidatas.firstOrNull()
                    if (proxima != null && rebinds < 3) {
                        val novo = novoTransporte()
                        try {
                            novo.ligar(proxima.ip)
                            novo.publicar(snapshot)
                            transporte = novo
                            rede = proxima
                            rebinds++
                            faltaDesde = 0
                        } catch (_: Exception) { novo.close() }
                    }
                    if (transporte == null) {
                        rede = null
                        erro = "a rede do compartilhamento saiu do ar"
                        geracao++
                        soltarWake()
                    }
                    mudou()
                }
            }
        }
        return estado()
    }

    @Synchronized fun desligar(): JSONObject {
        geracao++
        transporte?.close()
        transporte = null
        rede = null
        erro = ""
        snapshot = LetrasContrato.vazio
        soltarWake()
        return estado()
    }

    private fun soltarWake() {
        try { wake?.let { if (it.isHeld) it.release() } } catch (_: Exception) { }
        wake = null
    }

    @Synchronized fun estado(): JSONObject {
        val ativo = transporte?.ativo == true
        return JSONObject().put("ativo", ativo)
            .put("url", if (ativo) "http://${rede?.ip?.hostAddress}:${LetrasContrato.PORTA}/letras/" else "")
            .put("via", if (ativo) rede?.let { nomeVia(it) } ?: "" else "")
            .put("leitores", if (ativo) transporte?.quantidade ?: 0 else 0)
            .apply { if (erro.isNotEmpty()) put("erro", erro) }
    }

    @Synchronized fun publicar(texto: String): Boolean {
        if (transporte?.ativo != true || texto.length > LetrasContrato.MAX_SNAPSHOT ||
            texto.toByteArray(Charsets.UTF_8).size > LetrasContrato.MAX_SNAPSHOT) return false
        return try {
            val j = JSONObject(texto)
            val titulo = j.get("titulo") as? String ?: return false
            val estado = j.get("estado") as? String ?: return false
            val indice = inteiro(j.get("indice")) ?: return false
            val revisao = inteiro(j.get("revisao")) ?: return false
            if (indice !in -1..Int.MAX_VALUE.toLong()) return false
            val a = j.getJSONArray("estrofes")
            if (a.length() > LetrasContrato.MAX_ESTROFES) return false
            val estrofes = (0 until a.length()).map { i ->
                val e = a.getJSONObject(i)
                LetrasContrato.Estrofe(rotulo = e.get("rotulo") as? String ?: return false,
                    texto = e.get("texto") as? String ?: return false,
                    capa = if (e.has("capa")) e.get("capa") as? Boolean ?: return false else false)
            }
            // Só estes campos saem. JSON arbitrário, URLs, blobs e HTML em campos
            // extras nunca são serializados; os textos são literais, não markup.
            val s = LetrasContrato.Snapshot(titulo = titulo, estrofes = estrofes,
                indice = indice.toInt(), estado = estado, revisao = revisao)
            if (transporte?.publicar(s) != true) return false
            snapshot = s
            true
        } catch (_: Exception) { false }
    }

    private fun inteiro(v: Any): Long? = when (v) {
        is Int -> v.toLong()
        is Long -> v
        else -> null
    }

    companion object {
        /** `linux/tcp.h`; o valor é da ABI do kernel. */
        private const val TCP_USER_TIMEOUT = 18

        private fun nomeVia(r: EspelhoServidor.Rede) =
            if (r.via == EspelhoServidor.Via.WIFI) "wifi" else "ponto-de-acesso"

        fun vias(ctx: Context): JSONArray = JSONArray().apply {
            val redes = try { EspelhoServidor.redeParaServir(ctx) }
                catch (_: Exception) { emptyList<EspelhoServidor.Rede>() }
            redes.forEach { put(JSONObject().put("via", nomeVia(it)).put("ip", it.ip.hostAddress)) }
        }
    }
}
