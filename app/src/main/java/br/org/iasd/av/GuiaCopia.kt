package br.org.iasd.av

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.util.Log
import androidx.core.content.pm.PackageInfoCompat
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

/**
 * A CÓPIA LOCAL DO GUIA DE SONOPLASTIA (shell 93) — a parte PURA, com JUnit
 * (`GuiaCopiaTest`). A URL do guia continua a do site; quem responde por ela é
 * o aparelho, e por isso o guia abre sem internet.
 *
 * | peça | regra |
 * |---|---|
 * | [caminhoLocal] | a lista FECHADA do que se intercepta: `GET`, o host do site ([GuiaSom.urlDoGuia]) e três formas de caminho. O resto segue pela rede |
 * | a embarcada | `assets/guia/`, copiada de `site/` pelo Gradle a cada build (nada em dobro no git) |
 * | a baixada | `files/guia/c<n>/`, um diretório por versão publicada |
 * | [Indice.n] | `100000 + commits`, a MESMA régua do `versionCode`: a baixada vale enquanto `n` ≥ o `versionCode` instalado — é o que faz um APK novo aposentar a cópia velha, e um site atrasado nunca rebaixar a embarcada |
 * | [montar] | baixa numa pasta provisória, confere TODO sha256 e só então renomeia: ou a cópia nova inteira, ou nada |
 * | [baixadaValida] | reconfere o sha256 de tudo ao escolher — uma cópia estragada no disco cai na embarcada |
 */
object GuiaCopia {
    const val PAGINA = "sonoplastia/index.html"
    const val INDICE = "copia.json"

    private const val ICONE = "icone.svg"
    private const val PROVISORIA = "novo-"
    private const val MAX_ARQUIVOS = 80
    private val CAPTURA = Regex("telas/320/[a-z0-9][a-z0-9-]{0,60}\\.webp")
    private val SHA = Regex("[0-9a-f]{64}")
    private val TEXTO = Regex("\"([^\"\\\\]*)\"\\s*:\\s*\"([^\"\\\\]*)\"")
    private val NUMERO = Regex("\"n\"\\s*:\\s*(\\d{1,9})\\b")
    private val VERSAO = Regex("c(\\d{1,9})")

    /** `arquivos`: caminho → sha256 (hex minúsculo). */
    data class Indice(val n: Long, val arquivos: Map<String, String>)

    fun permitido(caminho: String): Boolean =
        caminho == PAGINA || caminho == ICONE || CAPTURA.matches(caminho)

    /**
     * O arquivo da cópia que responde por este pedido, ou `null` (vai à rede).
     * O caminho é o CRU, sem decodificar: `%2e%2e` e afins não casam com nada.
     */
    fun caminhoLocal(metodo: String?, url: String?): String? {
        if (metodo != "GET" || !GuiaSom.urlDoGuia(url)) return null
        val cru = try { URI(url!!).rawPath } catch (_: Exception) { return null } ?: return null
        val caminho = if (cru == "/sonoplastia/") PAGINA else cru.removePrefix("/")
        return if (permitido(caminho)) caminho else null
    }

    fun tipo(caminho: String): String = when {
        caminho.endsWith(".html") -> "text/html"
        caminho.endsWith(".svg") -> "image/svg+xml"
        else -> "image/webp"
    }

    /**
     * O `copia.json` que o `pages.yml` publica (`tools/guia-copia.mjs`):
     * `{"n":…,"arquivos":{"<caminho>":"<sha256>"}}`. FALHA FECHADO: qualquer
     * caminho fora da lista, hash malformado ou texto cortado devolve `null`.
     * Lido por expressão, e não por `org.json`, que na JVM do JUnit é um stub.
     */
    fun lerIndice(texto: String?): Indice? {
        val t = texto?.trim() ?: return null
        if (!t.startsWith("{") || !t.endsWith("}")) return null
        val n = NUMERO.find(t)?.groupValues?.get(1)?.toLongOrNull() ?: return null
        val arquivos = LinkedHashMap<String, String>()
        for (m in TEXTO.findAll(t)) {
            val (caminho, sha) = m.destructured
            if (!permitido(caminho) || !SHA.matches(sha)) return null
            arquivos[caminho] = sha
        }
        if (PAGINA !in arquivos || arquivos.size > MAX_ARQUIVOS) return null
        return Indice(n = n, arquivos = arquivos)
    }

    fun sha256(bytes: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

    /** A cópia baixada mais nova que está INTEIRA e não é anterior a `minimo`, ou `null`. */
    fun baixadaValida(raiz: File, minimo: Long): File? =
        raiz.listFiles().orEmpty()
            .filter { it.isDirectory }
            .mapNotNull { d -> VERSAO.matchEntire(d.name)?.groupValues?.get(1)?.toLong()?.let { it to d } }
            .filter { it.first >= minimo }
            .sortedByDescending { it.first }
            .firstOrNull { (n, d) -> inteira(d, n) }
            ?.second

    fun numeroDe(dir: File): Long = VERSAO.matchEntire(dir.name)?.groupValues?.get(1)?.toLong() ?: -1L

    private fun inteira(dir: File, n: Long): Boolean = try {
        val i = lerIndice(File(dir, INDICE).readText())
        i != null && i.n == n && i.arquivos.all { (c, sha) -> sha256(File(dir, c).readBytes()) == sha }
    } catch (_: Exception) {
        false
    }

    /** Já se tem tudo o que `indice` descreve? (`lerAtual`: os bytes da cópia em uso.) */
    fun emDia(indice: Indice, lerAtual: (String) -> ByteArray?): Boolean =
        indice.arquivos.all { (c, sha) -> lerAtual(c)?.let { sha256(it) } == sha }

    /**
     * Monta `raiz/c<n>` com o que `indice` pede: o que a cópia em uso já tem
     * igual se reaproveita, o resto vem de `baixar`. Qualquer falha — rede, sha
     * errado, disco — LANÇA e apaga a provisória; a cópia em uso não é tocada.
     * O `renameTo` é o instante da troca, e o índice é gravado por último.
     */
    fun montar(
        raiz: File,
        texto: String,
        indice: Indice,
        lerAtual: (String) -> ByteArray?,
        baixar: (String, String) -> ByteArray,
    ): File {
        val provisoria = File(raiz, PROVISORIA + UUID.randomUUID())
        val alvo = File(raiz, "c" + indice.n)
        try {
            for ((caminho, sha) in indice.arquivos) {
                val bytes = lerAtual(caminho)?.takeIf { sha256(it) == sha } ?: baixar(caminho, sha)
                if (sha256(bytes) != sha) error("sha256 de $caminho não confere")
                gravar(File(provisoria, caminho), bytes)
            }
            gravar(File(provisoria, INDICE), texto.toByteArray())
            // Só existe se estiver estragada: a inteira teria respondido no `baixadaValida`.
            if (alvo.exists()) alvo.deleteRecursively()
            if (!provisoria.renameTo(alvo)) error("a cópia nova não pôde ser renomeada")
            return alvo
        } catch (e: Exception) {
            provisoria.deleteRecursively()
            throw e
        }
    }

    private fun gravar(f: File, bytes: ByteArray) {
        f.parentFile?.mkdirs()
        FileOutputStream(f).use { it.write(bytes); it.fd.sync() }
    }

    /** Recolhe tudo menos `manter`: cópias antigas, estragadas e provisórias de um processo morto. */
    fun recolher(raiz: File, manter: File?) {
        raiz.listFiles().orEmpty().filter { it != manter }.forEach { it.deleteRecursively() }
    }
}

/**
 * A metade ANDROID da cópia do guia: escolhe a fonte, serve e atualiza.
 *
 * Thread PRÓPRIA (a do OTA e a do [Farol] são outras; as seis filas são da
 * ponte), uma procura por vez. Dois gatilhos: a ABERTURA DO GUIA, em qualquer
 * rede (abrir a página já gastava isso), e a ABERTURA DO APP, só em rede sem
 * medição e com [INTERVALO_MS] entre buscas. O que chega aparece na abertura
 * SEGUINTE do guia: a que está na tela fica com a fonte que escolheu, e o
 * recolhimento do disco é só da abertura do app, antes de haver guia aberto.
 *
 * O sha256 é INTEGRIDADE (viaja no mesmo canal que os arquivos); a autenticidade
 * é a do `https` do site, a mesma da página aberta pela rede.
 */
object GuiaAtualizacao {
    private const val TAG = "GuiaCopia"
    private const val SITE = "https://audiovisualiasd.com.br/"
    private const val PASTA = "guia"
    private const val PREFS = "guia"
    private const val KEY_BUSCA = "ultima-busca"
    private const val INTERVALO_MS = 12L * 60 * 60 * 1000
    private const val MAX_BYTES = 4 * 1024 * 1024

    private val buscando = AtomicBoolean(false)

    @Volatile private var ultimo = "não procurou nesta sessão"

    /** De onde sai cada arquivo do guia. Imutável: um guia aberto não troca de fonte no meio. */
    class Fonte internal constructor(private val ctx: Context, val baixada: File?) {
        /** Da baixada; sem ela (ou sem o arquivo nela), da embarcada; `null` = só pela rede. */
        fun abrir(caminho: String): InputStream? {
            if (!GuiaCopia.permitido(caminho)) return null
            baixada?.let { d -> try { return File(d, caminho).inputStream() } catch (_: Exception) { } }
            return try { ctx.assets.open("$PASTA/$caminho") } catch (_: Exception) { null }
        }

        fun ler(caminho: String): ByteArray? = try { abrir(caminho)?.use { it.readBytes() } } catch (_: Exception) { null }
    }

    private fun raiz(ctx: Context) = File(ctx.filesDir, PASTA)

    private fun versaoDoApk(ctx: Context): Long = try {
        PackageInfoCompat.getLongVersionCode(ctx.packageManager.getPackageInfo(ctx.packageName, 0))
    } catch (_: Exception) {
        Long.MAX_VALUE // sem régua, a embarcada é a escolha segura
    }

    /** Lê e confere o disco (~1,3 MB de sha256): NUNCA no UI thread. */
    fun escolher(ctx: Context): Fonte {
        val app = ctx.applicationContext
        return Fonte(app, GuiaCopia.baixadaValida(raiz(app), versaoDoApk(app)))
    }

    fun procurar(ctx: Context, naAberturaDoApp: Boolean) {
        val app = ctx.applicationContext
        if (!buscando.compareAndSet(false, true)) return
        try {
            thread(name = "guia-copia", isDaemon = true, priority = Thread.MIN_PRIORITY) {
                try {
                    if (naAberturaDoApp) {
                        GuiaCopia.recolher(raiz(app), escolher(app).baixada)
                        if (!horaDeProcurar(app)) return@thread
                    }
                    ultimo = atualizar(app)
                } catch (e: Exception) {
                    // Sem rede, site fora, `copia.json` ausente (404), sha errado: fica a que há.
                    ultimo = "não atualizou: " + (e.message ?: e.javaClass.simpleName)
                    Log.i(TAG, ultimo)
                } finally {
                    buscando.set(false)
                }
            }
        } catch (e: Throwable) {
            buscando.set(false) // a thread não nasceu, e o `finally` dela não roda
        }
    }

    private fun horaDeProcurar(ctx: Context): Boolean {
        val passou = System.currentTimeMillis() -
            ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getLong(KEY_BUSCA, 0L)
        if (passou in 0 until INTERVALO_MS) return false
        val cm = ctx.getSystemService(ConnectivityManager::class.java) ?: return false
        val caps = cm.getNetworkCapabilities(cm.activeNetwork ?: return false) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
    }

    private fun atualizar(ctx: Context): String {
        val texto = String(baixar(SITE + "sonoplastia/" + GuiaCopia.INDICE + "?t=" + System.currentTimeMillis()))
        val indice = GuiaCopia.lerIndice(texto) ?: error("índice publicado ilegível")
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putLong(KEY_BUSCA, System.currentTimeMillis()).apply()
        val fonte = escolher(ctx)
        val atual = maxOf(versaoDoApk(ctx), fonte.baixada?.let { GuiaCopia.numeroDe(it) } ?: 0L)
        if (indice.n < atual) return "o site publica uma cópia anterior (${indice.n} < $atual)"
        if (GuiaCopia.emDia(indice, fonte::ler)) return "em dia"
        GuiaCopia.montar(raiz(ctx), texto, indice, fonte::ler) { caminho, sha ->
            // O sha na consulta fura o cache do Pages: índice novo com arquivo velho não confere.
            baixar(SITE + caminho + "?c=" + sha.take(12))
        }
        return "atualizada"
    }

    private fun baixar(url: String): ByteArray {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 10_000
            c.readTimeout = 20_000
            c.instanceFollowRedirects = false
            c.setRequestProperty("Cache-Control", "no-cache")
            if (c.responseCode != 200) error("HTTP ${c.responseCode}")
            val fora = java.io.ByteArrayOutputStream()
            c.inputStream.use { entrada ->
                val buf = ByteArray(32 * 1024)
                while (true) {
                    val n = entrada.read(buf)
                    if (n < 0) break
                    if (fora.size() + n > MAX_BYTES) error("arquivo grande demais")
                    fora.write(buf, 0, n)
                }
            }
            return fora.toByteArray()
        } finally {
            c.disconnect()
        }
    }

    /** Para o Registro (na linha do `otaDiag`): qual cópia abre e o desfecho da última busca. */
    fun diag(ctx: Context): String =
        "guia: cópia " + (escolher(ctx).baixada?.let { "baixada " + GuiaCopia.numeroDe(it) } ?: "do APK") + " · " + ultimo
}
