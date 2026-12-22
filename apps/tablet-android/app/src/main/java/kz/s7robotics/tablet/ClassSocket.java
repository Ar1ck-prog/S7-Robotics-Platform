package kz.s7robotics.tablet;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/**
 * The classroom channel without the web page: a small socket.io v4 client (WebSocket transport, one namespace, text
 * events only). The page's own socket sleeps with the page; this one lives in LinkService. Pure Java, no Android
 * classes, so it is checked on the plain JDK (test/SocketTest.java).
 */
public final class ClassSocket {
    public interface Listener {
        void onOnline();

        /** json: the first argument of the event exactly as the server sent it, or "" */
        void onEvent(String name, String json);
    }

    private static final String NS = "/classroom";
    private static final int CONNECT_MS = 8000, MAX_MESSAGE = 1 << 20;
    private static final Pattern PING = Pattern.compile("\"ping(Interval|Timeout)\"\\s*:\\s*(\\d+)");
    private static final Pattern EVENT = Pattern.compile("^\\[\\s*\"([^\"\\\\]+)\"\\s*(?:,(.*))?\\]$", Pattern.DOTALL);

    private final URI base;
    private final String token;
    private final Listener listener;
    private final SecureRandom random = new SecureRandom();
    private volatile Socket socket;
    private volatile boolean closed;
    private InputStream in;
    private OutputStream out;

    /** origin: https://host[:port] */
    public ClassSocket(String origin, String token, Listener listener) {
        this.base = URI.create(origin);
        this.token = token;
        this.listener = listener;
    }

    /** Connects and reads until the connection ends. Always leaves by an IOException. */
    public void run() throws IOException {
        try {
            open();
            while (true) handle(readMessage());
        } catch (RuntimeException e) {
            throw new IOException("bad packet", e);
        } finally {
            close();
        }
    }

    public void close() {
        closed = true;
        Socket s = socket;
        if (s == null) return;
        try {
            s.close();
        } catch (IOException ignored) {
            // already closed
        }
    }

    private void open() throws IOException {
        boolean tls = !"http".equals(base.getScheme());
        int port = base.getPort() > 0 ? base.getPort() : tls ? 443 : 80;
        Socket s = new Socket();
        socket = s;
        if (closed) throw new IOException("closed");
        s.connect(new InetSocketAddress(base.getHost(), port), CONNECT_MS);
        s.setSoTimeout(CONNECT_MS);
        s.setTcpNoDelay(true);
        if (tls) {
            SSLSocket t = (SSLSocket) ((SSLSocketFactory) SSLSocketFactory.getDefault()).createSocket(s, base.getHost(), port, true);
            SSLParameters p = t.getSSLParameters();
            p.setEndpointIdentificationAlgorithm("HTTPS"); // a raw SSLSocket does not check the host name by itself
            t.setSSLParameters(p);
            t.startHandshake();
            s = t;
            socket = t;
            if (closed) throw new IOException("closed");
        }
        in = new BufferedInputStream(s.getInputStream());
        out = s.getOutputStream();
        byte[] key = new byte[16];
        random.nextBytes(key);
        String host = base.getPort() > 0 ? base.getHost() + ":" + port : base.getHost();
        out.write(("GET /socket.io/?EIO=4&transport=websocket HTTP/1.1\r\nHost: " + host
                + "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: "
                + Base64.getEncoder().encodeToString(key) + "\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
        out.flush();
        String status = readLine();
        if (!status.contains(" 101")) throw new IOException("no upgrade: " + status);
        while (!readLine().isEmpty()) { /* headers */ }
    }

    /** engine.io packet: 0 open, 1 close, 2 ping, 4 message (socket.io packet inside). */
    private void handle(String m) throws IOException {
        if (m.isEmpty()) return;
        char type = m.charAt(0);
        if (type == '0') {
            int wait = 0;
            Matcher p = PING.matcher(m);
            while (p.find()) wait += Integer.parseInt(p.group(2));
            socket.setSoTimeout(wait > 0 ? wait + 5000 : 50000); // no ping for that long: the connection is dead
            send("40" + NS + ",{\"tablet\":\"" + token + "\"}");
        } else if (type == '1') {
            throw new EOFException("closed by server");
        } else if (type == '2') {
            send("3" + m.substring(1));
        } else if (type == '4' && m.startsWith(NS + ",", 2)) {
            String body = m.substring(2 + NS.length() + 1);
            char kind = m.charAt(1);
            if (kind == '0') listener.onOnline();
            else if (kind == '1' || kind == '4') throw new EOFException("namespace closed");
            else if (kind == '2') {
                Matcher e = EVENT.matcher(body.trim());
                if (e.matches()) listener.onEvent(e.group(1), e.group(2) == null ? "" : e.group(2).trim());
            }
        }
    }

    // ---------- WebSocket frames (RFC 6455) ----------

    private String readMessage() throws IOException {
        ByteArrayOutputStream message = new ByteArrayOutputStream();
        while (true) {
            int b0 = readByte(), b1 = readByte();
            int op = b0 & 0x0f;
            long len = b1 & 0x7f;
            if (len == 126) len = ((long) readByte() << 8) | readByte();
            else if (len == 127) {
                len = 0;
                for (int i = 0; i < 8; i++) len = (len << 8) | readByte();
            }
            if (len < 0 || len + message.size() > MAX_MESSAGE) throw new IOException("message too long");
            byte[] data = new byte[(int) len];
            for (int off = 0; off < data.length; ) {
                int n = in.read(data, off, data.length - off);
                if (n < 0) throw new EOFException();
                off += n;
            }
            if (op == 8) throw new EOFException("closed by server");
            if (op == 9) frame(10, data);
            if (op >= 8) continue;
            message.write(data, 0, data.length);
            if ((b0 & 0x80) != 0) return new String(message.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private void send(String text) throws IOException {
        frame(1, text.getBytes(StandardCharsets.UTF_8));
    }

    private void frame(int op, byte[] data) throws IOException {
        ByteArrayOutputStream f = new ByteArrayOutputStream(data.length + 8);
        f.write(0x80 | op);
        if (data.length < 126) f.write(0x80 | data.length);
        else {
            f.write(0x80 | 126); // the client never sends 64 KB
            f.write(data.length >> 8);
            f.write(data.length);
        }
        byte[] mask = new byte[4];
        random.nextBytes(mask);
        f.write(mask, 0, 4);
        for (int i = 0; i < data.length; i++) f.write(data[i] ^ mask[i & 3]);
        out.write(f.toByteArray());
        out.flush();
    }

    private int readByte() throws IOException {
        int b = in.read();
        if (b < 0) throw new EOFException();
        return b;
    }

    private String readLine() throws IOException {
        StringBuilder s = new StringBuilder();
        for (int b = readByte(); b != '\n'; b = readByte()) {
            if (b != '\r') s.append((char) b);
            if (s.length() > 8192) throw new IOException("header too long");
        }
        return s.toString();
    }
}
