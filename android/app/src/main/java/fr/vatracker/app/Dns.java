package fr.vatracker.app;

import android.util.Log;

import androidx.webkit.ProxyConfig;
import androidx.webkit.ProxyController;
import androidx.webkit.WebViewFeature;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Internet providers block voiranime by lying in their DNS answers. The app's pages (WebView)
 * and its own requests go through a small proxy inside the app, which looks the addresses up
 * at Cloudflare over HTTPS (DNS over HTTPS: the provider can't read nor change it), then only
 * relays the bytes: HTTPS stays end to end between the app and the site.
 */
final class Dns {
    private static final String TAG = "VADns";
    // By IP: no DNS needed to reach the resolver itself (its certificate covers these IPs)
    private static final String[] RESOLVERS = {"https://1.1.1.1/dns-query", "https://1.0.0.1/dns-query"};
    private static final long MIN_TTL = 60_000, MAX_TTL = 3_600_000;
    private static final Map<String, Entry> cache = new ConcurrentHashMap<>();
    private static final ExecutorService pool = Executors.newCachedThreadPool(r -> {
        Thread t = new Thread(r, "va-dns");
        t.setDaemon(true);
        return t;
    });
    private static volatile int port;
    static volatile boolean debug;

    private record Entry(InetAddress[] ips, long until) {}

    private Dns() {}

    /** App.onCreate: start the proxy and route the WebViews through it. */
    static void start(boolean debugLogs) {
        debug = debugLogs;
        try {
            ServerSocket server = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
            port = server.getLocalPort();
            pool.execute(() -> {
                while (true) {
                    try {
                        Socket client = server.accept();
                        pool.execute(() -> handle(client));
                    } catch (IOException e) {
                        Log.w(TAG, "accept", e);
                    }
                }
            });
        } catch (IOException e) {
            Log.w(TAG, "no proxy, system DNS", e);
            return;
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
            ProxyConfig config = new ProxyConfig.Builder().addProxyRule("127.0.0.1:" + port)
                    .addBypassRule("appassets.androidplatform.net") // the app's own files, never on the network
                    .build();
            ProxyController.getInstance().setProxyOverride(config, pool, () -> Log.i(TAG, "WebView proxy on :" + port));
        } else {
            Log.w(TAG, "WebView too old for a proxy: system DNS");
        }
    }

    /** For the app's own requests (HttpURLConnection): through the proxy too. */
    static Proxy proxy() {
        return port == 0 ? Proxy.NO_PROXY : new Proxy(Proxy.Type.HTTP, new InetSocketAddress("127.0.0.1", port));
    }

    // ---- Proxy ----

    // One client connection: "CONNECT host:443" (HTTPS, tunnelled) or a plain http:// request.
    private static void handle(Socket client) {
        Socket server = null;
        try {
            client.setSoTimeout(30_000);
            InputStream in = client.getInputStream();
            byte[] head = readHead(in);
            if (head == null) throw new IOException("no request");
            String text = new String(head, StandardCharsets.ISO_8859_1);
            String[] line = text.substring(0, text.indexOf("\r\n")).split(" ");
            if (line.length < 3) throw new IOException("bad request: " + line[0]);
            String method = line[0], target = line[1];
            String host;
            int hostPort;
            byte[] forward = null;
            if (method.equals("CONNECT")) {
                int colon = target.lastIndexOf(':');
                host = unbracket(target.substring(0, colon));
                hostPort = Integer.parseInt(target.substring(colon + 1));
            } else {
                // http://host[:port]/path → "METHOD /path HTTP/1.1" to host
                URL url = new URL(target);
                host = url.getHost();
                hostPort = url.getPort() > 0 ? url.getPort() : 80;
                String path = url.getFile().isEmpty() ? "/" : url.getFile();
                forward = (method + " " + path + " " + line[2] + text.substring(text.indexOf("\r\n")))
                        .getBytes(StandardCharsets.ISO_8859_1);
            }
            server = connect(host, hostPort);
            OutputStream toClient = client.getOutputStream();
            OutputStream toServer = server.getOutputStream();
            if (forward == null) toClient.write("HTTP/1.1 200 Connection Established\r\n\r\n".getBytes(StandardCharsets.ISO_8859_1));
            else toServer.write(forward);
            client.setSoTimeout(0);
            Socket s = server;
            pool.execute(() -> pipe(s, client));
            pipe(client, server);
        } catch (Exception e) {
            if (debug) Log.d(TAG, "proxy: " + e);
            close(client);
            close(server);
        }
    }

    // Request line and headers, up to the blank line
    private static byte[] readHead(InputStream in) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        int last4 = 0;
        while (buf.size() < 32_768) {
            int b = in.read();
            if (b < 0) return null;
            buf.write(b);
            last4 = (last4 << 8) | b;
            if (last4 == 0x0D0A0D0A) return buf.toByteArray(); // \r\n\r\n
        }
        throw new IOException("headers too long");
    }

    private static Socket connect(String host, int port) throws IOException {
        IOException last = null;
        for (InetAddress ip : resolve(host)) {
            try {
                Socket s = new Socket();
                s.connect(new InetSocketAddress(ip, port), 10_000);
                return s;
            } catch (IOException e) {
                last = e;
            }
        }
        throw last != null ? last : new IOException("no address for " + host);
    }

    private static void pipe(Socket from, Socket to) {
        byte[] b = new byte[32_768];
        try (InputStream in = from.getInputStream()) {
            OutputStream out = to.getOutputStream();
            for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
        } catch (IOException ignored) {
            // closed by either side
        } finally {
            close(from);
            close(to);
        }
    }

    private static void close(Socket s) {
        try {
            if (s != null) s.close();
        } catch (IOException ignored) {
        }
    }

    private static String unbracket(String host) {
        return host.startsWith("[") && host.endsWith("]") ? host.substring(1, host.length() - 1) : host;
    }

    // ---- DNS over HTTPS ----

    static InetAddress[] resolve(String host) throws IOException {
        if (host.matches("[\\d.]+") || host.contains(":")) return new InetAddress[]{InetAddress.getByName(host)};
        Entry e = cache.get(host);
        if (e != null && e.until > System.currentTimeMillis()) return e.ips;
        for (String resolver : RESOLVERS) {
            try {
                Entry fresh = doh(resolver, host);
                if (fresh != null) {
                    cache.put(host, fresh);
                    if (debug) Log.d(TAG, host + " → " + fresh.ips[0].getHostAddress() + " (Cloudflare)");
                    return fresh.ips;
                }
            } catch (Exception ex) {
                if (debug) Log.d(TAG, "doh " + resolver + " " + host + ": " + ex);
            }
        }
        // Cloudflare unreachable (or no answer): the phone's own DNS, as without the app's help
        if (debug) Log.d(TAG, host + ": system DNS");
        return InetAddress.getAllByName(host);
    }

    private static Entry doh(String resolver, String host) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(resolver + "?type=A&name=" + host).openConnection(Proxy.NO_PROXY);
        c.setRequestProperty("Accept", "application/dns-json");
        c.setConnectTimeout(5000);
        c.setReadTimeout(5000);
        if (c.getResponseCode() != 200) return null;
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        try (InputStream in = c.getInputStream()) {
            byte[] b = new byte[8192];
            for (int n; (n = in.read(b)) > 0; ) buf.write(b, 0, n);
        }
        JSONArray answers = new JSONObject(buf.toString(StandardCharsets.UTF_8.name())).optJSONArray("Answer");
        if (answers == null) return null;
        List<InetAddress> ips = new ArrayList<>();
        long ttl = MAX_TTL;
        for (int i = 0; i < answers.length(); i++) {
            JSONObject a = answers.getJSONObject(i);
            if (a.optInt("type") != 1) continue; // A records (CNAMEs are followed by the resolver)
            ips.add(InetAddress.getByAddress(host, InetAddress.getByName(a.getString("data")).getAddress()));
            ttl = Math.min(ttl, a.optLong("TTL", 300) * 1000);
        }
        if (ips.isEmpty()) return null;
        return new Entry(ips.toArray(new InetAddress[0]), System.currentTimeMillis() + Math.max(MIN_TTL, ttl));
    }
}
