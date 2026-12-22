import kz.s7robotics.tablet.ClassSocket;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

/** ClassSocket against a tiny WebSocket server that speaks the packets of socket.io v4. */
public class SocketTest {
    static int n = 0;

    static void check(boolean ok, String what) {
        n++;
        if (!ok) {
            System.out.println("FAIL " + what);
            System.exit(1);
        }
    }

    static void frame(OutputStream o, int b0, byte[] d) throws IOException {
        ByteArrayOutputStream f = new ByteArrayOutputStream();
        f.write(b0);
        if (d.length < 126) f.write(d.length);
        else if (d.length < 65536) { f.write(126); f.write(d.length >> 8); f.write(d.length); }
        else { f.write(127); for (int i = 7; i >= 0; i--) f.write((int) ((long) d.length >> (8 * i))); }
        f.write(d);
        o.write(f.toByteArray());
        o.flush();
    }

    static void text(OutputStream o, String s) throws IOException {
        frame(o, 0x81, s.getBytes(StandardCharsets.UTF_8));
    }

    /** One masked client frame: opcode + text. */
    static String read(InputStream in) throws IOException {
        int op = in.read() & 15, l = in.read();
        if ((l & 0x80) == 0) throw new IOException("client frame is not masked");
        l &= 0x7f;
        if (l == 126) l = in.read() << 8 | in.read();
        byte[] m = in.readNBytes(4), d = in.readNBytes(l);
        for (int i = 0; i < d.length; i++) d[i] ^= m[i & 3];
        return op + ":" + new String(d, StandardCharsets.UTF_8);
    }

    public static void main(String[] a) throws Exception {
        List<String> got = new CopyOnWriteArrayList<>();
        ServerSocket server = new ServerSocket(0);
        String big = "x".repeat(70000);
        Thread t = new Thread(() -> {
            try (Socket s = server.accept()) {
                InputStream in = s.getInputStream();
                OutputStream o = s.getOutputStream();
                StringBuilder head = new StringBuilder();
                while (head.indexOf("\r\n\r\n") < 0) head.append((char) in.read());
                got.add(head.toString());
                o.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\n\r\n".getBytes());
                text(o, "0{\"sid\":\"q\",\"upgrades\":[],\"pingInterval\":25000,\"pingTimeout\":20000,\"maxPayload\":1000000}");
                got.add(read(in));
                text(o, "40/classroom,{\"sid\":\"w\"}");
                text(o, "42/classroom,[\"hello\",{\"id\":\"1\",\"name\":\"Планшет 1\"}]");
                text(o, "2");
                got.add(read(in));
                frame(o, 0x89, "hb".getBytes()); // WebSocket ping
                got.add(read(in));
                byte[] ev = "42/classroom,[\"screen\",{\"type\":\"message\",\"text\":\"Сәлем [1], \\\"а\\\"\",\"seq\":7}]".getBytes(StandardCharsets.UTF_8);
                frame(o, 0x01, java.util.Arrays.copyOfRange(ev, 0, 60)); // one event in two frames
                frame(o, 0x80, java.util.Arrays.copyOfRange(ev, 60, ev.length));
                text(o, "42/classroom,[\"screen\",{\"text\":\"" + big + "\"}]");
                text(o, "42/classroom,[\"unpaired\"]");
                text(o, "42/other,[\"screen\",{}]");
                text(o, "41/classroom,");
            } catch (IOException e) {
                got.add("server: " + e);
            }
        });
        t.start();
        List<String> ev = new CopyOnWriteArrayList<>();
        ClassSocket c = new ClassSocket("http://127.0.0.1:" + server.getLocalPort(), "tok_EN-1", new ClassSocket.Listener() {
            public void onOnline() { ev.add("online"); }
            public void onEvent(String name, String json) { ev.add(name + "|" + json); }
        });
        String end = "";
        try { c.run(); } catch (IOException e) { end = e.getMessage(); }
        t.join(3000);

        check(got.get(0).startsWith("GET /socket.io/?EIO=4&transport=websocket HTTP/1.1\r\n") && got.get(0).contains("Sec-WebSocket-Key: "), "handshake");
        check(got.get(1).equals("1:40/classroom,{\"tablet\":\"tok_EN-1\"}"), "joins the namespace with the token: " + got.get(1));
        check(got.get(2).equals("1:3"), "answers the engine ping");
        check(got.get(3).equals("10:hb"), "answers the WebSocket ping");
        check(ev.size() == 5, "events: " + ev.size());
        check(ev.get(0).equals("online"), "online after the namespace answer");
        check(ev.get(1).equals("hello|{\"id\":\"1\",\"name\":\"Планшет 1\"}"), "hello");
        check(ev.get(2).equals("screen|{\"type\":\"message\",\"text\":\"Сәлем [1], \\\"а\\\"\",\"seq\":7}"), "event in two frames: " + ev.get(2));
        check(ev.get(3).length() > 70000, "long event");
        check(ev.get(4).equals("unpaired|"), "event without data");
        check(end.equals("namespace closed"), "ends when the server closes: " + end);

        // close() from another thread ends a waiting connection; a dead port is an ordinary IOException
        ServerSocket silent = new ServerSocket(0);
        ClassSocket w = new ClassSocket("http://127.0.0.1:" + silent.getLocalPort(), "t", new ClassSocket.Listener() {
            public void onOnline() { }
            public void onEvent(String name, String json) { }
        });
        boolean[] done = {false};
        Thread r = new Thread(() -> { try { w.run(); } catch (IOException e) { done[0] = true; } });
        r.start();
        Thread.sleep(200);
        w.close();
        r.join(2000);
        check(done[0], "close() ends the wait");
        System.out.println("SocketTest: " + n + " checks ok");
    }
}
