package kr.workshopdesk.sms;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import android.telephony.SmsManager;
import android.telephony.TelephonyManager;
import java.io.IOException;
import java.util.ArrayList;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONObject;

public final class RelayService extends Service {
    private static final String CHANNEL = "sms_relay";
    static final String LINK_CHANNEL = "workshop_link_interruptions";
    private static final int NOTIFICATION = 1;
    private static final int LINK_NOTICE = 2;
    private final ScheduledExecutorService worker = Executors.newSingleThreadScheduledExecutor();
    private static volatile RelayService runningService;
    private volatile boolean stopped;
    private volatile BridgeClient client;
    private volatile Network lastNetwork;
    private ScheduledFuture<?> nextTick;
    private long tickId;
    private boolean ticking;
    private boolean tickSoon;
    private boolean supportsWaiting = true;
    private long retryMs = 5_000;
    private final AtomicInteger wifiLosses = new AtomicInteger();
    private int lastWifiLosses;
    private ConnectivityManager connections;
    private final ConnectivityManager.NetworkCallback wifiEvents = new ConnectivityManager.NetworkCallback() {
        @Override public void onAvailable(Network network) { requestTick(); }
        @Override public void onLost(Network network) {
            wifiLosses.incrementAndGet();
            BridgeClient current = client;
            if (current != null && network.equals(lastNetwork)) current.cancelWait();
        }
    };
    private PowerManager.WakeLock wake;
    private String session = UUID.randomUUID().toString();
    private SmsJournal journal;
    private String displayed;
    private int failedChecks;
    private boolean knewPc;
    private boolean outageNotified;

    static void setStatus(Context context, String text) {
        BridgeClient.settings(context).edit().putString("status", text).apply();
    }

    @Override public void onCreate() {
        super.onCreate();
        NotificationManager notifications = getSystemService(NotificationManager.class);
        notifications.createNotificationChannel(new NotificationChannel(CHANNEL, "매장폰 문자 연결 상태", NotificationManager.IMPORTANCE_LOW));
        ensureLinkChannel(this);
        knewPc = BridgeClient.settings(this).getLong("last_relay_response", 0) != 0;
        BridgeClient.settings(this).edit().putString("relay_health", "checking").apply();
        startForeground(NOTIFICATION, notification("정비 데스크에 연결 중"));
        wake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "WorkshopDesk:SmsRelay");
        wake.setReferenceCounted(false);
        journal = new SmsJournal(this);
        connections = getSystemService(ConnectivityManager.class);
        runningService = this;
        connections.registerNetworkCallback(new NetworkRequest.Builder()
                .addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build(), wifiEvents);
        requestTick();
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) { return START_STICKY; }
    @Override public IBinder onBind(Intent intent) { return null; }

    static void ensureLinkChannel(Context context) {
        NotificationChannel alerts = new NotificationChannel(LINK_CHANNEL, "정비 데스크 연결 끊김", NotificationManager.IMPORTANCE_HIGH);
        alerts.setDescription("문자 발송 대기 중 매장 PC에 다시 연결할 수 없을 때 알립니다.");
        context.getSystemService(NotificationManager.class).createNotificationChannel(alerts);
    }

    private PendingIntent openDesk() {
        return PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private Notification notification(String text) {
        return new Notification.Builder(this, CHANNEL).setContentTitle("정비 데스크 문자").setContentText(text)
                .setSmallIcon(R.drawable.status_icon).setOngoing(true).setOnlyAlertOnce(true).setContentIntent(openDesk()).build();
    }

    // 지속 알림은 조용히 상태를 갱신한다. 한 번 연결된 PC가 연속 두 번
    // 응답하지 않을 때만 별도 채널로 알리고, 같은 장애의 반복 알림은 막는다.
    private void linkFailed(String health, String detail) {
        BridgeClient.settings(this).edit().putString("relay_health", health).apply();
        show(detail);
        if (++failedChecks < 2 || !knewPc || outageNotified || stopped || !MainActivity.canShowNotification(this)) return;
        outageNotified = true;
        Notification alert = new Notification.Builder(this, LINK_CHANNEL).setSmallIcon(R.drawable.status_icon)
                .setContentTitle("정비 데스크 연결 끊김")
                .setContentText(detail).setStyle(new Notification.BigTextStyle().bigText(detail))
                .setContentIntent(openDesk()).setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true).build();
        getSystemService(NotificationManager.class).notify(LINK_NOTICE, alert);
    }

    private void linkRestored(String smsState) {
        if (stopped) return;
        knewPc = true;
        failedChecks = 0;
        if (outageNotified) getSystemService(NotificationManager.class).cancel(LINK_NOTICE);
        outageNotified = false;
        BridgeClient.settings(this).edit().putLong("last_relay_response", System.currentTimeMillis())
                .putString("relay_health", smsState).apply();
    }

    private void show(String text) {
        if (!stopped && !text.equals(displayed)) {
            displayed = text;
            setStatus(this, text);
            getSystemService(NotificationManager.class).notify(NOTIFICATION, notification(text));
        }
    }

    // 대기 요청 동안 CPU를 깨워 두지 않는다. 충전 중 실제 발송이나 결과
    // 보고가 필요할 때만 짧은 처리 시간을 확보한다.
    private void holdWhileSending() {
        Intent battery = registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        if (battery != null && battery.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0) wake.acquire(8_000);
    }

    private String readiness() {
        if (checkSelfPermission(Manifest.permission.SEND_SMS) != PackageManager.PERMISSION_GRANTED ||
                !MainActivity.canShowNotification(this)) return "permission";
        if (subscription() < 0) return "sim";
        return "ready";
    }

    private int subscription() {
        try {
            final int id = SmsManager.getDefaultSmsSubscriptionId();
            return id >= 0 && getSystemService(TelephonyManager.class).createForSubscriptionId(id).getSimState() ==
                    TelephonyManager.SIM_STATE_READY ? id : -1;
        } catch (RuntimeException error) { return -1; }
    }

    // 타이머와 Wi-Fi 복구 및 SMS 완료 콜백이 겹쳐도 인수 스레드는 하나다.
    private synchronized void requestTick() {
        if (stopped) return;
        if (ticking) { tickSoon = true; return; }
        scheduleTick(0);
    }

    private void scheduleTick(long delay) {
        if (nextTick != null) nextTick.cancel(false);
        long id = ++tickId;
        nextTick = worker.schedule(() -> runTick(id), delay, TimeUnit.MILLISECONDS);
    }

    private void runTick(long id) {
        synchronized (this) {
            if (id != tickId || stopped) return;
            ticking = true;
            tickSoon = false;
            nextTick = null;
        }
        long delay = tick();
        synchronized (this) {
            ticking = false;
            if (!stopped && delay >= 0) scheduleTick(tickSoon ? 0 : delay);
        }
    }

    private long tick() {
        if (stopped || !BridgeClient.settings(this).getBoolean("armed", false) ||
                !BridgeClient.sender(BridgeClient.settings(this))) {
            stopSelf();
            return -1;
        }
        try {
            if (client == null) client = BridgeClient.load(this);
            Network network = BridgeClient.wifi(this);
            int losses = wifiLosses.get();
            // 짧은 Wi-Fi 단절이 두 번의 폴링 사이에 끝나도 새 세션으로 알린다.
            // PC는 새 세션에서 밀린 문자를 먼저 승인 대기로 옮긴다.
            if (!network.equals(lastNetwork) || losses != lastWifiLosses) {
                session = UUID.randomUUID().toString();
                lastNetwork = network;
                lastWifiLosses = losses;
            }
            // 발송에는 성공하고 HTTP 결과만 유실될 수 있다. 대기열을 더 받기 전에
            // 로컬 결과를 먼저 보내고, 응답을 받은 기록만 동기화 완료로 표시한다.
            ArrayList<JSONObject> outcomes = journal.unreported();
            if (!outcomes.isEmpty()) holdWhileSending();
            for (JSONObject result : outcomes) {
                try { client.post(network, "result", result); }
                catch (BridgeClient.ProtocolError error) { if (error.status != 404) throw error; }
                journal.reported(result.getString("id"));
            }
            if (!outcomes.isEmpty() && wake.isHeld()) wake.release();
            String state = readiness();
            JSONObject heartbeat = new JSONObject().put("session", session).put("status", state);
            // 모뎀 결과가 남아 있으면 완료 콜백을 즉시 반영한다. 유휴 시에는
            // 작업을 예약하지 않는 대기 요청만 열고, 신호 뒤에 짧게 인수한다.
            if (supportsWaiting && !journal.hasPending()) {
                try {
                    if (wake.isHeld()) wake.release();
                    if (stopped) return -1;
                    JSONObject hint = client.waitForWork(network, heartbeat);
                    if (stopped) return -1;
                    if (losses != wifiLosses.get()) throw new IOException("Wi-Fi changed");
                    readyStatus(state);
                    if (!"ready".equals(state) || !hint.optBoolean("ready")) return 0;
                } catch (BridgeClient.ProtocolError error) {
                    if (error.status != 404) throw error;
                    supportsWaiting = false;
                }
            }
            long started = SystemClock.elapsedRealtime();
            JSONObject response = client.post(network, "poll", heartbeat);
            readyStatus(state);
            JSONObject dispatch = response.optJSONObject("dispatch");
            if (dispatch != null && !stopped) {
                holdWhileSending();
                send(dispatch, started);
            }
            return 5_000;
        } catch (Exception error) {
            if (stopped) return -1;
            lastNetwork = null;
            int response = error instanceof BridgeClient.ProtocolError ? ((BridgeClient.ProtocolError) error).status : 0;
            if (response == 401 || response == 403) {
                BridgeClient.settings(this).edit().putBoolean("armed", false).putBoolean("sender", false)
                        .putString("relay_health", response == 401 ? "revoked" : "stopped").commit();
                show(response == 401 ? BridgeClient.EXPIRED : "PC의 지정 발송폰을 확인해 주세요.");
                stopSelf();
                return -1;
            }
            linkFailed("offline", error instanceof javax.net.ssl.SSLException ?
                    "PC의 HTTPS 인증서가 바뀌었는지 확인해 주세요." : "매장 Wi-Fi와 PC의 정비 데스크 실행 상태를 확인해 주세요.");
            long delay = retryMs;
            retryMs = Math.min(60_000, retryMs * 2);
            return delay;
        }
    }

    private void readyStatus(String state) {
        retryMs = 5_000;
        linkRestored(state);
        show("ready".equals(state) ? "문자 발송 대기 중" : "sim".equals(state) ?
                "문자를 보낼 기본 SIM을 확인해 주세요." : "문자와 알림 권한을 허용해 주세요.");
    }

    private void send(JSONObject dispatch, long started) throws Exception {
        String id = dispatch.getString("id");
        String number = dispatch.getString("number");
        String message = dispatch.getString("message");
        if (!id.matches("[0-9a-f-]{36}") || !number.matches("010[0-9]{8}") || message.isEmpty() || message.length() > 660) {
            throw new IOException("Invalid SMS dispatch");
        }
        int currentSim = subscription();
        if (SystemClock.elapsedRealtime() - started >= dispatch.getLong("expiresInMs") ||
                !"ready".equals(readiness()) || currentSim < 0) {
            if (journal.reserve(id, 0)) journal.finish(id, "failed", "phone-not-ready");
            return;
        }
        SmsManager sms = android.os.Build.VERSION.SDK_INT >= 31 ?
                getSystemService(SmsManager.class).createForSubscriptionId(currentSim) : SmsManager.getSmsManagerForSubscriptionId(currentSim);
        ArrayList<String> parts = sms.divideMessage(message);
        if (!journal.reserve(id, parts.size())) return;
        if (stopped || !BridgeClient.settings(this).getBoolean("armed", false)) {
            journal.finish(id, "failed", "phone-stopped");
            return;
        }
        ArrayList<PendingIntent> callbacks = new ArrayList<>();
        for (int index = 0; index < parts.size(); index++) {
            Intent sent = new Intent(this, Sent.class).setData(Uri.parse("workshop-sms://sent/" + id + "/" + index));
            callbacks.add(PendingIntent.getBroadcast(this, 0, sent, PendingIntent.FLAG_IMMUTABLE));
        }
        try {
            if (parts.size() == 1) sms.sendTextMessage(number, null, parts.get(0), callbacks.get(0), null);
            else sms.sendMultipartTextMessage(number, null, parts, callbacks, null);
        } catch (RuntimeException error) {
            journal.finish(id, "unknown", "sms-api-error");
        }
    }

    @Override public void onDestroy() {
        synchronized (this) {
            stopped = true;
            if (nextTick != null) nextTick.cancel(false);
        }
        if (runningService == this) runningService = null;
        BridgeClient current = client;
        if (current != null) current.cancelWait();
        getSystemService(NotificationManager.class).cancel(LINK_NOTICE);
        connections.unregisterNetworkCallback(wifiEvents);
        worker.execute(() -> {
            if (wake.isHeld()) wake.release();
            journal.close();
            // 수동으로 정지한 경우 다음 연결 시간 초과까지 기다리지 않도록 PC에도
            // 알려 준다. 이 상태로는 PC가 새 문자를 내주지 않는다.
            if (client != null && !BridgeClient.settings(this).getBoolean("armed", false)) {
                try {
                    client.post(BridgeClient.wifi(this), "poll",
                            new JSONObject().put("session", session).put("status", "stopped"));
                } catch (Exception ignored) { /* 연결이 나가 있으면 PC의 타임아웃이 처리한다. */ }
            }
        });
        worker.shutdown();
        super.onDestroy();
    }

    public static final class Sent extends BroadcastReceiver {
        @Override public void onReceive(Context context, Intent intent) {
            Uri uri = intent.getData();
            if (uri == null || !"sent".equals(uri.getHost()) || uri.getPathSegments().size() != 2) return;
            try (SmsJournal journal = new SmsJournal(context)) {
                journal.part(uri.getPathSegments().get(0), Integer.parseInt(uri.getLastPathSegment()), getResultCode());
            }
            RelayService relay = runningService;
            if (relay != null) relay.requestTick();
        }
    }

    public static final class Boot extends BroadcastReceiver {
        @Override public void onReceive(Context context, Intent intent) {
            // BOOT_COMPLETED는 첫 잠금 해제 뒤 자격 증명 저장소를 읽을 수 있을 때
            // 도착한다. 재부팅 전에 직원이 정지했다면 대기 서비스를 다시 켜지 않는다.
            if (!BridgeClient.settings(context).getBoolean("armed", false) ||
                    !BridgeClient.sender(BridgeClient.settings(context))) return;
            try { context.startForegroundService(new Intent(context, RelayService.class)); }
            catch (SecurityException | IllegalStateException error) {
                BridgeClient.settings(context).edit().putBoolean("armed", false).commit();
                setStatus(context, "자동으로 재개하지 못했습니다. 앱에서 발송 대기 시작을 눌러 주세요.");
            }
        }
    }
}
