package br.org.iasd.av

import org.junit.Assert.*
import org.junit.Test
import java.net.InetAddress
import java.net.Inet4Address
import java.net.Socket
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class LetrasTransporteTest {
    private class Sessao : AutoCloseable {
        val servidor = LetrasTransporte { Pair("text/plain", "asset".toByteArray()) }
        val porta = servidor.ligar(InetAddress.getByName("127.0.0.1") as Inet4Address, 0)
        val sockets = ArrayList<Socket>()
        fun abrir(rota: String, host: String = "127.0.0.1:$porta", metodo: String = "GET", extra: String = ""): Socket {
            val s = Socket("127.0.0.1", porta)
            s.soTimeout = 8000
            synchronized(sockets) { sockets.add(s) }
            s.getOutputStream().write("$metodo $rota HTTP/1.1\r\nHost: $host\r\n${extra}\r\n".toByteArray())
            return s
        }
        override fun close() { servidor.close(); sockets.forEach { it.close() } }
    }

    @Test fun entradaTardiaRecebeSnapshotCompleto() = Sessao().use { t ->
        val s = LetrasContrato.Snapshot("Hino", listOf(LetrasContrato.Estrofe("1", "Tudo")), 0, "ao-vivo", 9)
        assertTrue(t.servidor.publicar(s))
        val r = t.abrir("/eventos").getInputStream().bufferedReader()
        assertTrue(r.readLine().contains("200"))
        while (r.readLine().isNotEmpty()) { }
        r.readLine() // tamanho do chunk
        assertEquals("event: snapshot", r.readLine())
        assertEquals("data: ${s.json()}", r.readLine())
        assertEquals(1, t.servidor.quantidade)
    }

    @Test fun cinquentaFluxosNaoConsomemPoolInicial() = Sessao().use { t ->
        repeat(50) {
            val r = t.abrir("/eventos").getInputStream().bufferedReader()
            assertTrue(r.readLine().contains("200"))
        }
        assertEquals(50, t.servidor.quantidade)
        assertTrue(t.abrir("/eventos").getInputStream().bufferedReader().readLine().contains("503"))
        assertTrue(t.abrir("/").getInputStream().bufferedReader().readLine().contains("200"))
    }

    @Test fun rajadaCinquentaNavegadoresComSeisAssets() = Sessao().use { t ->
        val pool = Executors.newFixedThreadPool(50)
        try {
            // 50 navegadores × seis conexões, abertos ANTES de ler respostas.
            val sockets = (1..300).map { t.abrir("/letras/letras.js") }
            val pedidos = sockets.map { s -> Callable {
                s.use {
                    assertTrue(s.getInputStream().bufferedReader().readLine().contains("200"))
                }
                true
            } }
            pool.invokeAll(pedidos).forEach { assertTrue(it.get(20, TimeUnit.SECONDS)) }
        } finally { pool.shutdownNow() }
    }

    @Test fun visitantesNaoPublicamNemLeemAcervo() = Sessao().use { t ->
        for (rota in listOf("/r", "/par", "/m/a", "/shared/native.js", "/controle/", "/saf/a")) {
            assertTrue(t.abrir(rota).getInputStream().bufferedReader().readLine().contains("404"))
        }
        assertTrue(t.abrir("/eventos", metodo = "POST").getInputStream().bufferedReader().readLine().contains("404"))
        assertTrue(t.abrir("/", host = "evil.test").getInputStream().bufferedReader().readLine().contains("404"))
        assertTrue(t.abrir("/", extra = "Origin: https://evil.test\r\n").getInputStream().bufferedReader().readLine().contains("404"))
    }

    @Test fun clienteQueNaoLeNaoBloqueiaPublicacaoNemEntradaTardia() = Sessao().use { t ->
        val lento = t.abrir("/eventos")
        assertTrue(lento.getInputStream().read() >= 0)
        val inicio = System.nanoTime()
        repeat(1000) { i ->
            assertTrue(t.servidor.publicar(LetrasContrato.Snapshot("Hino",
                listOf(LetrasContrato.Estrofe("1", "a".repeat(8192))), 0, "ao-vivo", i.toLong())))
        }
        assertTrue(TimeUnit.NANOSECONDS.toSeconds(System.nanoTime() - inicio) < 10)
        val r = t.abrir("/eventos").getInputStream().bufferedReader()
        assertTrue(r.readLine().contains("200"))
        while (r.readLine().isNotEmpty()) { }
        r.readLine()
        assertEquals("event: snapshot", r.readLine())
        assertTrue(r.readLine().endsWith("\"revisao\":999}"))
    }

    @Test fun desligarFechaTodosENaoAceitaPublicacao() = Sessao().use { t ->
        val r = t.abrir("/eventos").getInputStream()
        assertTrue(r.read() >= 0)
        t.servidor.close()
        assertEquals(0, t.servidor.quantidade)
        assertFalse(t.servidor.ativo)
        assertFalse(t.servidor.publicar(LetrasContrato.vazio))
    }
}
