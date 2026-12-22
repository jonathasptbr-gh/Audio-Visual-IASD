package br.org.iasd.av

/** Protocolo público só de texto. Sem Android, sessão de telão ou regra de letra. */
object LetrasContrato {
    const val PORTA = 8788
    const val MAX_LEITORES = 50
    const val MAX_SNAPSHOT = 128 * 1024
    const val MAX_ESTROFES = 200
    /** De quanto em quanto tempo o fluxo parado confere se o leitor ainda está lá. */
    const val RONDA_MS = 5_000L
    /** O sinal de vida. A página se dá por desconectada com 20 s (tela que acorda) e 40 s. */
    const val PING_MS = 15_000L
    /** Sem o TCP do outro lado confirmar NADA por este tempo, a vaga é devolvida. */
    const val SILENCIO_MS = 30_000

    // Mapa EXATO: nenhum prefixo do bundle, db, ponte, controle, mídia ou SAF.
    val estaticos = mapOf(
        "/" to "web/letras/index.html",
        "/letras" to "web/letras/index.html",
        "/letras/" to "web/letras/index.html",
        "/letras/index.html" to "web/letras/index.html",
        "/letras/letras.js" to "web/letras/letras.js",
        "/letras/letras.css" to "web/letras/letras.css",
        "/shared/letra-reader.js" to "web/shared/letra-reader.js",
        "/shared/letra-reader.css" to "web/shared/letra-reader.css",
        "/shared/tokens.css" to "web/shared/tokens.css",
        "/shared/fonts/material-symbols.woff2" to "web/shared/fonts/material-symbols.woff2",
    )

    val cabecalhos = listOf(
        "Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        "X-Frame-Options: DENY",
        "Cross-Origin-Resource-Policy: same-origin",
    )

    data class Estrofe(val rotulo: String, val texto: String, val capa: Boolean = false)
    data class Snapshot(
        val titulo: String,
        val estrofes: List<Estrofe>,
        val indice: Int,
        val estado: String,
        val revisao: Long,
    ) {
        fun json(): String = buildString {
            append("{\"titulo\":").append(aspas(titulo)).append(",\"estrofes\":[")
            estrofes.forEachIndexed { i, e ->
                if (i != 0) append(',')
                append("{\"rotulo\":").append(aspas(e.rotulo))
                append(",\"texto\":").append(aspas(e.texto))
                append(",\"capa\":").append(e.capa).append('}')
            }
            append("],\"indice\":").append(indice)
            append(",\"estado\":").append(aspas(estado))
            append(",\"revisao\":").append(revisao).append('}')
        }
    }

    val vazio = Snapshot(titulo = "", estrofes = emptyList(), indice = -1, estado = "aguardando", revisao = 0)

    fun validar(s: Snapshot): Boolean =
            s.titulo.length <= 512 && s.estado.length <= 40 &&
            s.estrofes.size <= MAX_ESTROFES && s.indice >= -1 &&
            (s.indice == -1 || s.indice in s.estrofes.indices) &&
            s.revisao in 0..9_007_199_254_740_991L &&
            s.estrofes.all { it.rotulo.length <= 80 && it.texto.length <= 8192 } &&
            s.json().toByteArray(Charsets.UTF_8).size <= MAX_SNAPSHOT

    private fun aspas(s: String): String = buildString {
        append('"')
        for (c in s) when (c) {
            '"' -> append("\\\"")
            '\\' -> append("\\\\")
            '\n' -> append("\\n")
            '\r' -> append("\\r")
            '\t' -> append("\\t")
            else -> if (c < ' ' || c.isSurrogate() || c == '\u2028' || c == '\u2029') {
                append("\\u").append(c.code.toString(16).padStart(4, '0'))
            } else append(c)
        }
        append('"')
    }
}
