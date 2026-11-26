package kr.workshopdesk.sms;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONObject;

final class BridgeClient {
    static final String EXPIRED = "매장폰 연결이 해제되었습니다. 새 QR로 연결해 주세요.";
    private static final String KEY = "workshop-phone-token";
    final String origin;
    private final String token;
    private final SSLContext tls;
    private final AtomicReference<HttpsURLConnection> waiting = new AtomicReference<>();

    static SharedPreferences settings(Context context) {
        return context.getSharedPreferences("phone_sms", Context.MODE_PRIVATE);
    }

    // 휴대폰이 인터넷 없는 사내 Wi-Fi에 붙어 있어도 모바일 데이터와 섞지 않는다.
    // 해당 Wi-Fi의 소켓으로만 장부에 접근하고, SIM은 문자 발송에만 쓴다.
    static Network wifi(Context context) throws IOException {
        ConnectivityManager manager = context.getSystemService(ConnectivityManager.class);
        for (Network network : manager.getAllNetworks()) {
            NetworkCapabilities capabilities = manager.getNetworkCapabilities(network);
            if (capabilities != null && capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) return network;
        }
        throw new IOException("매장 Wi-Fi에 연결해 주세요.");
    }

    static void pair(Context context, String payload) throws Exception {
        String[] fields = payload.split("\\|", -1);
        if (fields.length != 4 || !fields[0].equals("WORKSHOP-SMS-1") ||
                !fields[3].matches("[A-Za-z0-9_-]{24}")) throw new IOException("정비 데스크 연결 QR을 읽어 주세요.");
        BridgeClient bootstrap = new BridgeClient(fields[1], fields[2], null);
        JSONObject reply = bootstrap.post(wifi(context), "pair", new JSONObject()
                .put("code", fields[3]).put("name", Build.MANUFACTURER + " " + Build.MODEL));
        String issued = reply.getString("token");
        if (!issued.matches("[A-Za-z0-9_-]{43}")) throw new IOException("PC 연결 응답을 확인해 주세요.");
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key(true));
            String box = encode(cipher.getIV()) + "." + encode(cipher.doFinal(issued.getBytes(StandardCharsets.UTF_8)));
            if (!settings(context).edit().putString("origin", fields[1]).putString("pin", fields[2])
                    .putString("token_box", box).putBoolean("armed", false)
                    .putString("device_role", reply.optString("role", "owner"))
                    .putString("account_name", reply.optString("accountName", "사장"))
                    .putBoolean("sender", reply.optBoolean("sender", true)).commit()) {
                throw new IOException("연결 정보를 저장하지 못했습니다. PC에서 연결을 해제한 뒤 다시 등록해 주세요.");
            }
        } catch (java.security.GeneralSecurityException error) {
            throw new IOException("연결 정보를 보호할 수 없습니다. PC에서 연결을 해제한 뒤 다시 등록해 주세요.", error);
        }
    }

    static boolean owner(SharedPreferences settings) { return !"staff".equals(settings.getString("device_role", "owner")); }
    static boolean sender(SharedPreferences settings) { return owner(settings) && settings.getBoolean("sender", true); }

    // 권한은 페어링 후에도 PC에서 바뀔 수 있다. 이전 APK에서 이어 받은 설정은
    // 기본값으로 읽되, 연결이 확인되면 서버가 보낸 역할과 발송 여부를 반영한다.
    static void updateIdentity(SharedPreferences settings, JSONObject reply) {
        if (!reply.has("role")) return;
        settings.edit().putString("device_role", reply.optString("role"))
                .putString("account_name", reply.optString("accountName"))
                .putBoolean("sender", reply.optBoolean("sender")).apply();
    }

    static BridgeClient load(Context context) throws Exception {
        SharedPreferences settings = settings(context);
        String[] box = settings.getString("token_box", "").split("\\.", -1);
        if (box.length != 2) throw new IOException("PC와 QR로 먼저 연결해 주세요.");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, decode(box[0])));
        String token = new String(cipher.doFinal(decode(box[1])), StandardCharsets.UTF_8);
        return new BridgeClient(settings.getString("origin", ""), settings.getString("pin", ""), token);
    }

    private static SecretKey key(boolean create) throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(KEY)) return (SecretKey) store.getKey(KEY, null);
        if (!create) throw new IOException("이 휴대전화의 연결 키가 없습니다. 새 QR로 등록해 주세요.");
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }

    private static String encode(byte[] bytes) { return Base64.encodeToString(bytes, Base64.NO_WRAP); }
    private static byte[] decode(String value) { return Base64.decode(value, Base64.NO_WRAP); }

    private BridgeClient(String origin, String pin, String token) throws Exception {
        if (!origin.matches("https://(?:10\\.[0-9]{1,3}\\.[0-9]{1,3}\\.|192\\.168\\.[0-9]{1,3}\\.|172\\.(?:1[6-9]|2[0-9]|3[01])\\.[0-9]{1,3}\\.)[0-9]{1,3}:[0-9]{4,5}")
                || !pin.matches("[a-f0-9]{64}")) {
            throw new IOException("정비 데스크 연결 주소가 올바르지 않습니다.");
        }
        this.origin = origin;
        this.token = token;
        byte[] fingerprint = new byte[32];
        for (int index = 0; index < 32; index++) fingerprint[index] = (byte) Integer.parseInt(pin.substring(index * 2, index * 2 + 2), 16);
        // QR에서 읽은 PC 인증서만 신뢰한다. IP 이름 검증은 HTTPS의 기본 검증기에
        // 맡긴다. 인증서를 교체한 경우 새 QR을 다시 스캔해야 한다.
        X509TrustManager trustedPc = new X509TrustManager() {
            public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
            public void checkClientTrusted(X509Certificate[] chain, String method) throws CertificateException {
                throw new CertificateException("Client certificates are not supported");
            }
            public void checkServerTrusted(X509Certificate[] chain, String method) throws CertificateException {
                if (chain == null || chain.length == 0) throw new CertificateException("Missing PC certificate");
                chain[0].checkValidity();
                try {
                    if (!MessageDigest.isEqual(fingerprint, MessageDigest.getInstance("SHA-256").digest(chain[0].getEncoded()))) {
                        throw new CertificateException("PC certificate fingerprint changed");
                    }
                } catch (java.security.NoSuchAlgorithmException error) { throw new CertificateException(error); }
            }
        };
        tls = SSLContext.getInstance("TLS");
        tls.init(null, new TrustManager[]{trustedPc}, null);
    }

    JSONObject post(Network network, String path, JSONObject body) throws Exception {
        return exchange(network, path, body, false);
    }

    JSONObject waitForWork(Network network, JSONObject body) throws Exception {
        return exchange(network, "wait", body, true);
    }

    void cancelWait() {
        HttpsURLConnection connection = waiting.getAndSet(null);
        if (connection != null) connection.disconnect();
    }

    private JSONObject exchange(Network network, String path, JSONObject body, boolean wait) throws Exception {
        HttpsURLConnection connection = (HttpsURLConnection) network.openConnection(new URL(origin + "/bridge/v1/" + path));
        connection.setSSLSocketFactory(tls.getSocketFactory());
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(3500);
        connection.setReadTimeout(wait ? 30_000 : 3500);
        connection.setRequestMethod("POST");
        connection.setRequestProperty("Content-Type", "application/json");
        if (token != null) connection.setRequestProperty("Authorization", "Bearer " + token);
        byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
        connection.setDoOutput(true);
        connection.setFixedLengthStreamingMode(bytes.length);
        if (wait) waiting.set(connection);
        boolean received = false;
        try {
            try (java.io.OutputStream output = connection.getOutputStream()) { output.write(bytes); }
            int status = connection.getResponseCode();
            if (status == 401) throw new ProtocolError(status, EXPIRED);
            if (status != 200) {
                String fallback = status == 403 ? "연결 QR이 만료되었거나 Wi-Fi 설정을 확인해야 합니다." :
                        "PC 응답을 처리할 수 없습니다. 상태 코드 " + status;
                try (InputStream error = connection.getErrorStream()) {
                    if (error != null) fallback = readJson(error).optString("error", fallback);
                } catch (Exception ignored) { /* 오류 응답 형식이 달라도 상태 코드를 보존한다. */ }
                throw new ProtocolError(status, fallback);
            }
            try (InputStream input = connection.getInputStream()) {
                JSONObject result = readJson(input);
                received = true;
                return result;
            }
        } finally {
            if (wait) waiting.compareAndSet(connection, null);
            // 정상 응답은 스트림을 끝까지 읽고 반환해 HTTP 연결 풀에서 재사용할
            // 수 있게 한다. 차단되거나 실패한 요청의 소켓만 즉시 정리한다.
            if (!received) connection.disconnect();
        }
    }

    private static JSONObject readJson(InputStream input) throws Exception {
        try (ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[2048];
            int size;
            while ((size = input.read(buffer)) >= 0) {
                if (output.size() + size > 32_768) throw new IOException("PC 응답이 너무 큽니다.");
                output.write(buffer, 0, size);
            }
            return new JSONObject(output.toString("UTF-8"));
        }
    }

    static final class ProtocolError extends IOException {
        final int status;
        ProtocolError(int status, String message) { super(message); this.status = status; }
    }
}
