package br.org.iasd.av

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.io.IOException

/**
 * A CÓPIA OFFLINE DO GUIA (shell 93): a lista fechada do que o WebView intercepta, a leitura do
 * índice publicado e a troca que ou acontece inteira ou não acontece — a falha de rede não pode
 * piorar a cópia que há.
 */
class GuiaCopiaTest {

    @get:Rule
    val pasta = TemporaryFolder()

    private val site = "https://audiovisualiasd.com.br"
    private val pagina = GuiaCopia.PAGINA
    private val captura = "telas/320/biblia.webp"

    private fun indice(n: Long, arquivos: Map<String, String>) =
        "{\"n\":$n,\"arquivos\":{" +
            arquivos.entries.joinToString(",") { "\"${it.key}\":\"${GuiaCopia.sha256(it.value.toByteArray())}\"" } + "}}"

    private fun montar(
        n: Long,
        arquivos: Map<String, String>,
        atual: (String) -> ByteArray? = { null },
        baixar: (String, String) -> ByteArray = { c, _ -> arquivos.getValue(c).toByteArray() },
    ): File {
        val texto = indice(n, arquivos)
        return GuiaCopia.montar(pasta.root, texto, GuiaCopia.lerIndice(texto)!!, atual, baixar)
    }

    private fun nomes() = pasta.root.list().orEmpty().sorted()

    @Test
    fun interceptaSoAListaFechadaDoGuia() {
        assertEquals(pagina, GuiaCopia.caminhoLocal("GET", "$site/sonoplastia/?app=1#dia"))
        assertEquals(pagina, GuiaCopia.caminhoLocal("GET", "$site/sonoplastia/index.html"))
        assertEquals(captura, GuiaCopia.caminhoLocal("GET", "$site/telas/320/biblia.webp"))
        assertEquals("icone.svg", GuiaCopia.caminhoLocal("GET", "$site/icone.svg"))
    }

    @Test
    fun recusaOVizinhoDeCadaCaso() {
        for (u in listOf(
            "$site/", "$site/index.html", "$site/registro/", "$site/sonoplastia", "$site/sonoplastia/copia.json",
            "$site/telas/biblia.webp", "$site/telas/320/../../index.html", "$site/telas/320/%2e%2e/x.webp",
            "$site/telas/320/a/b.webp", "$site/telas/320/.webp", "$site/telas/320/biblia.webp/",
            "http://audiovisualiasd.com.br/sonoplastia/", "$site.evil.com/sonoplastia/",
            "https://x@audiovisualiasd.com.br/sonoplastia/", "https://appassets.androidplatform.net/sonoplastia/",
        )) assertNull(u, GuiaCopia.caminhoLocal("GET", u))
        assertNull(GuiaCopia.caminhoLocal("POST", "$site/sonoplastia/"))
        assertNull(GuiaCopia.caminhoLocal("HEAD", "$site/sonoplastia/"))
        assertNull(GuiaCopia.caminhoLocal("GET", null))
    }

    @Test
    fun leOIndiceEFalhaFechado() {
        val bom = indice(100007, mapOf(pagina to "a", captura to "b"))
        val i = GuiaCopia.lerIndice(bom)!!
        assertEquals(100007L, i.n)
        assertEquals(setOf(pagina, captura), i.arquivos.keys)
        for (ruim in listOf(
            null, "", "<html>não encontrado</html>",
            bom.dropLast(1).dropLast(1),                                            // cortado
            bom.replace("\"n\":100007,", ""),                                       // sem a régua
            indice(1, mapOf(captura to "b")),                                       // sem a página
            indice(1, mapOf(pagina to "a", "../shared_prefs/x.xml" to "b")),        // fora da lista
            indice(1, mapOf(pagina to "a", "web/controle/index.html" to "b")),
            "{\"n\":1,\"arquivos\":{\"$pagina\":\"abc\"}}",                         // não é sha256
        )) assertNull(ruim, GuiaCopia.lerIndice(ruim))
    }

    @Test
    fun aCopiaNovaEntraInteiraESoBaixaOQueMudou() {
        val antes = montar(10, mapOf(pagina to "v1", captura to "foto"))
        assertEquals("c10", antes.name)
        assertEquals(antes, GuiaCopia.baixadaValida(pasta.root, 10))
        val pedidos = mutableListOf<String>()
        val novo = montar(12, mapOf(pagina to "v2", captura to "foto"), { File(antes, it).readBytes() }) { c, _ ->
            pedidos += c; "v2".toByteArray()
        }
        assertEquals(listOf(pagina), pedidos)
        assertEquals("v2", File(novo, pagina).readText())
        assertEquals("foto", File(novo, captura).readText())
        assertEquals(novo, GuiaCopia.baixadaValida(pasta.root, 10))
        GuiaCopia.recolher(pasta.root, novo)
        assertEquals(listOf("c12"), nomes())
    }

    @Test
    fun falhaDeRedeOuShaErradoNaoTocaACopiaQueHa() {
        val antes = montar(10, mapOf(pagina to "v1", captura to "foto"))
        val quebras = listOf<(String, String) -> ByteArray>(
            { c, _ -> if (c == captura) throw IOException("sem rede") else "v2".toByteArray() },
            { _, _ -> "adulterado".toByteArray() },
        )
        for (q in quebras) {
            try {
                montar(12, mapOf(pagina to "v2", captura to "foto nova"), { null }, q)
                fail("era para lançar")
            } catch (_: Exception) { }
            assertEquals("a provisória não fica para trás", listOf("c10"), nomes())
            assertEquals(antes, GuiaCopia.baixadaValida(pasta.root, 10))
            assertEquals("v1", File(antes, pagina).readText())
        }
    }

    @Test
    fun oApkNovoAposentaACopiaAnteriorEAEstragadaNaoServe() {
        val c10 = montar(10, mapOf(pagina to "v1"))
        val c12 = montar(12, mapOf(pagina to "v2"))
        assertNull("APK mais novo que as duas", GuiaCopia.baixadaValida(pasta.root, 13))
        assertEquals("do mesmo commit, vale", c12, GuiaCopia.baixadaValida(pasta.root, 12))
        File(c12, pagina).writeText("")
        assertEquals("estragada no disco: cai na anterior inteira", c10, GuiaCopia.baixadaValida(pasta.root, 5))
        File(c10, GuiaCopia.INDICE).delete()
        assertNull("sem índice não há prova", GuiaCopia.baixadaValida(pasta.root, 5))
        // E a estragada é REFEITA por cima, com o mesmo número.
        assertEquals("v2", File(montar(12, mapOf(pagina to "v2")), pagina).readText())
        assertNotNull(GuiaCopia.baixadaValida(pasta.root, 12))
    }

    @Test
    fun emDiaCompararPeloConteudo() {
        val i = GuiaCopia.lerIndice(indice(9, mapOf(pagina to "x", captura to "y")))!!
        val tem = mapOf(pagina to "x", captura to "y")
        assertTrue(GuiaCopia.emDia(i) { tem[it]?.toByteArray() })
        assertFalse(GuiaCopia.emDia(i) { if (it == captura) null else tem[it]?.toByteArray() })
        assertFalse(GuiaCopia.emDia(i) { "outro".toByteArray() })
    }
}
