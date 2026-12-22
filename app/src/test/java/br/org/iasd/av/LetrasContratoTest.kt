package br.org.iasd.av

import org.junit.Assert.*
import org.junit.Test

class LetrasContratoTest {
    private fun s(texto: String = "Linha\nOutra") = LetrasContrato.Snapshot("Hino",
        listOf(LetrasContrato.Estrofe("1", texto), LetrasContrato.Estrofe("", "Titulo", true)),
        0, "ao-vivo", 1)

    @Test fun snapshotCompletoEscapadoESoTexto() {
        val json = s("\"\\\r\n\t\u0000<script>literal</script>😀").json()
        assertTrue(LetrasContrato.validar(s()))
        assertFalse(json.contains('\n'))
        assertTrue(json.contains("\\r\\n\\t\\u0000"))
        assertTrue(json.contains("\"capa\":true"))
        assertTrue(json.contains("\\ud83d\\ude00"))
    }

    @Test fun limitesEIndices() {
        assertTrue(LetrasContrato.validar(LetrasContrato.vazio))
        assertFalse(LetrasContrato.validar(s().copy(indice = 2)))
        assertFalse(LetrasContrato.validar(s().copy(indice = -2)))
        assertFalse(LetrasContrato.validar(s().copy(revisao = -1)))
        assertFalse(LetrasContrato.validar(s().copy(titulo = "x".repeat(513))))
        assertFalse(LetrasContrato.validar(s("x".repeat(8193))))
        assertFalse(LetrasContrato.validar(s().copy(estrofes = List(201) { LetrasContrato.Estrofe("", "") })))
        assertFalse(LetrasContrato.validar(s().copy(estrofes = List(100) { LetrasContrato.Estrofe("", "á".repeat(2000)) })))
    }

    @Test fun allowlistExataNaoExpandeShared() {
        listOf("/r", "/m/token", "/par", "/controle/", "/shared/native.js", "/shared/db.js",
            "/saf/token", "/display/display.js", "/shared/../controle/controle.js").forEach {
            assertNull(it, LetrasContrato.estaticos[it])
        }
        for (r in listOf("/", "/letras", "/letras/")) {
            assertEquals("web/letras/index.html", LetrasContrato.estaticos[r])
        }
        assertTrue(LetrasContrato.cabecalhos.any { it.contains("default-src 'none'") })
        assertFalse(LetrasContrato.cabecalhos.any { it.startsWith("Access-Control") })
    }
}
