package kr.workshopdesk.sms;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.DisplayCutout;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final int SCAN = 1;
    private static final int CAMERA = 2;
    private static final int SMS = 3;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService pairing = Executors.newSingleThreadExecutor();
    private SharedPreferences settings;
    private DeskCards ui;
    private PhoneOperations operations;
    private ScrollView screen;
    private LinearLayout nav;
    private LinearLayout pinned;
    private LinearLayout actions;
    private LinearLayout directory;
    private TextView connection;
    private TextView status;
    private TextView diagnostics;
    private Button scan;
    private Button toggle;
    private Button forget;
    private ImageButton reload;
    private Button toolbarAction;
    private Button alertSettings;
    private boolean pairingInProgress;
    private boolean requestInProgress;
    private boolean applyingReview;
    private boolean visible;
    private boolean reachable;
    private String lookupError = "";
    private String section = "home";
    private String repairFilter = "active";
    private int page;
    private int restoreScroll = -1;
    private long selection;
    private long lastResponse;
    private long refreshDelay;
    private boolean refreshRequested;
    private BridgeClient overviewClient;
    private String overviewToken;
    private JSONObject overview;
    private final Runnable refresh = () -> loadOverview(false);

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        prepareWindow(this);
        settings = BridgeClient.settings(this);
        if (settings.contains("token_box")) section = "jobs";
        if (state != null && settings.contains("token_box")) {
            section = state.getString("section", section);
            repairFilter = state.getString("repairFilter", repairFilter);
            page = state.getInt("page");
            restoreScroll = state.getInt("scroll");
        }
        ui = new DeskCards(this);
        operations = new PhoneOperations(this, ui);
        RelayService.ensureLinkChannel(this);
        LinearLayout frame = new LinearLayout(this);
        frame.setOrientation(LinearLayout.VERTICAL);
        frame.setBackgroundColor(ui.color(R.color.desk_surface));
        LinearLayout header = new LinearLayout(this);
        header.setOrientation(LinearLayout.VERTICAL);
        header.setPadding(ui.dp(14), ui.dp(4), ui.dp(14), ui.dp(5));
        frame.addView(header);
        LinearLayout toolbar = ui.row(header);
        toolbar.setGravity(Gravity.CENTER_VERTICAL);
        TextView title = ui.label("정비 데스크", 23, true);
        title.setMaxLines(1);
        title.setEllipsize(TextUtils.TruncateAt.END);
        toolbar.addView(title, new LinearLayout.LayoutParams(0, -2, 1));
        toolbarAction = ui.action("정비 접수", R.drawable.ms_add, true, () -> {
            if ("jobs".equals(section)) operations.intake();
            else operations.manual();
        });
        toolbar.addView(toolbarAction, new LinearLayout.LayoutParams(-2, -2));
        reload = ui.iconButton("장부 새로고침", R.drawable.ms_refresh, () -> loadOverview(true));
        toolbar.addView(reload);
        status = ui.label("", 13, true);
        status.setMaxLines(1);
        status.setEllipsize(TextUtils.TruncateAt.END);
        header.addView(status);
        pinned = new LinearLayout(this);
        pinned.setOrientation(LinearLayout.VERTICAL);
        pinned.setPadding(ui.dp(12), 0, ui.dp(12), ui.dp(4));
        frame.addView(pinned);
        divider(frame);

        screen = new ScrollView(this);
        screen.setFillViewport(true);
        screen.setBackgroundColor(ui.color(R.color.desk_background));
        frame.addView(screen, new LinearLayout.LayoutParams(-1, 0, 1));
        LinearLayout panel = new LinearLayout(this);
        panel.setPadding(ui.dp(14), ui.dp(12), ui.dp(14), ui.dp(12));
        panel.setOrientation(LinearLayout.VERTICAL);
        screen.addView(panel);
        actions = ui.card(panel);
        connection = ui.label("", 14, false);
        diagnostics = ui.label("", 14, false);
        actions.addView(connection);
        actions.addView(diagnostics);
        scan = ui.action("페어링 QR 스캔", R.drawable.ms_qr_code_scanner, true, this::askCamera);
        toggle = ui.action("발송 대기 시작", R.drawable.ms_play_arrow, true, this::toggle);
        forget = ui.action("이 폰에서 연결 정보 지우기", R.drawable.ms_link_off, false, this::forget);
        actions.addView(scan);
        actions.addView(toggle);
        LinearLayout settingsRow = ui.row(actions);
        ui.shareRow(settingsRow, ui.action("Wi-Fi 설정", R.drawable.ms_wifi, false, () -> startActivity(new Intent(Settings.ACTION_WIFI_SETTINGS))));
        alertSettings = ui.action("끊김 알림", R.drawable.ms_notifications, false, this::openAlertSettings);
        ui.shareRow(settingsRow, alertSettings);
        actions.addView(forget);
        directory = new LinearLayout(this);
        directory.setOrientation(LinearLayout.VERTICAL);
        panel.addView(directory);
        divider(frame);
        nav = ui.row(frame);
        nav.setPadding(ui.dp(6), 0, ui.dp(6), 0);
        applyInsets(frame);
        setContentView(frame);
        rebuildTabs();
        renderControls();
        renderDirectory();
        render();
    }

    private void divider(LinearLayout parent) {
        View line = new View(this);
        line.setBackgroundColor(ui.color(R.color.desk_border));
        parent.addView(line, new LinearLayout.LayoutParams(-1, ui.dp(1)));
    }

    // 시스템 시계와 배터리 표시는 Android가 그린다. 앱은 그 자리까지 배경만
    // 칠하고 라이트 모드에서는 어두운 시스템 글자, 다크 모드에서는 밝은 글자를 요청한다.
    static void prepareWindow(Activity activity) {
        Window window = activity.getWindow();
        WindowManager.LayoutParams layout = window.getAttributes();
        layout.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        window.setAttributes(layout);
        boolean light = (activity.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) !=
                Configuration.UI_MODE_NIGHT_YES;
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false);
            window.getDecorView().post(() -> {
                WindowInsetsController bars = window.getInsetsController();
                int contrast = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS |
                        WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                if (bars != null) bars.setSystemBarsAppearance(light ? contrast : 0, contrast);
            });
        } else {
            window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE |
                    View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION |
                    (light ? View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0));
        }
    }

    // 바와 화면 컷아웃만큼 실제 콘텐츠를 안쪽에 둔다. 가운데 목록만 스크롤하고
    // 상단 제어와 하단 메뉴는 기기 제스처 바 안쪽에 고정된다.
    static void applyInsets(View view) {
        view.setOnApplyWindowInsetsListener((target, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                int bottom = Math.max(bars.bottom, insets.getInsets(WindowInsets.Type.ime()).bottom);
                target.setPadding(bars.left, bars.top, bars.right, bottom);
            } else {
                DisplayCutout cutout = insets.getDisplayCutout();
                int left = insets.getSystemWindowInsetLeft();
                int top = insets.getSystemWindowInsetTop();
                int right = insets.getSystemWindowInsetRight();
                int bottom = insets.getSystemWindowInsetBottom();
                if (cutout != null) {
                    left = Math.max(left, cutout.getSafeInsetLeft());
                    top = Math.max(top, cutout.getSafeInsetTop());
                    right = Math.max(right, cutout.getSafeInsetRight());
                    bottom = Math.max(bottom, cutout.getSafeInsetBottom());
                }
                target.setPadding(left, top, right, bottom);
            }
            return insets;
        });
    }

    private void render() {
        boolean paired = settings.contains("token_box");
        boolean sender = paired && BridgeClient.sender(settings);
        boolean armed = settings.getBoolean("armed", false);
        String relay = settings.getString("relay_health", "");
        long lastRelay = settings.getLong("last_relay_response", 0);
        boolean relayReachable = armed && !relay.equals("offline") && !relay.equals("checking") &&
                System.currentTimeMillis() - lastRelay < 45_000;
        String linkState = "PC 연결 확인 중";
        if (!paired) linkState = "연결 전";
        else if (relay.equals("revoked") || BridgeClient.EXPIRED.equals(lookupError)) linkState = "PC에서 연결 해제됨";
        else if ((reachable && (!armed || !relay.equals("offline"))) || relayReachable) linkState = "PC 연결됨";
        else if (!lookupError.isEmpty() || (armed && relay.equals("offline"))) linkState = "연결 확인 필요";
        status.setText(pairingInProgress ? "정비 데스크에 연결 중" : linkState);
        status.setTextColor(ui.color("PC 연결됨".equals(linkState) ? R.color.desk_primary :
                linkState.contains("해제") || linkState.contains("필요") ? R.color.desk_warning : R.color.desk_muted));
        connection.setText(paired ? settings.getString("account_name", "사장") + " · " +
                (sender ? "지정 발송폰" : BridgeClient.owner(settings) ? "사장 업무폰" : "직원 업무폰") +
                "\n" + settings.getString("origin", "") :
                "PC에서 pair-phone.bat을 실행하고, 매장폰 페어링 화면에서 QR을 만들어 주세요.");
        String relayText = !sender ? "" : armed ? settings.getString("status", "발송 서비스 시작 중") : "문자 자동 발송 일시 중지";
        String setupHelp = settings.getString("status", "");
        if (!armed && (setupHelp.contains("권한") || setupHelp.contains("재개하지 못했습니다"))) relayText += "\n" + setupHelp;
        diagnostics.setText(!paired ? settings.getString("status", "") :
                (relayText.isEmpty() ? "" : relayText + "\n") + "마지막 응답 " +
                DeskCards.time(Math.max(lastResponse, lastRelay)) + (lookupError.isEmpty() ? "" : "\n" + lookupError));
        nav.setVisibility(paired ? View.VISIBLE : View.GONE);
        actions.setVisibility(!paired || "home".equals(section) ? View.VISIBLE : View.GONE);
        scan.setVisibility(paired ? View.GONE : View.VISIBLE);
        scan.setEnabled(!pairingInProgress);
        toggle.setVisibility(sender ? View.VISIBLE : View.GONE);
        alertSettings.setVisibility(sender ? View.VISIBLE : View.GONE);
        toggle.setText(armed ? "발송 대기 중지" : "발송 대기 시작");
        int relayIcon = armed ? R.drawable.ms_stop : R.drawable.ms_play_arrow;
        if (!Integer.valueOf(relayIcon).equals(toggle.getTag())) {
            ui.setIcon(toggle, relayIcon);
            toggle.setTag(relayIcon);
        }
        forget.setVisibility(paired && !armed ? View.VISIBLE : View.GONE);
        reload.setVisibility(paired ? View.VISIBLE : View.GONE);
        reload.setEnabled(!requestInProgress);
        boolean repairs = "jobs".equals(section);
        boolean manual = "queue".equals(section) && BridgeClient.owner(settings);
        toolbarAction.setVisibility(paired && (repairs || manual) ? View.VISIBLE : View.GONE);
        toolbarAction.setEnabled(reachable && (repairs || (overview != null && overview.optBoolean("enabled"))));
        toolbarAction.setText(repairs ? "정비 접수" : "문자 요청");
        int actionIcon = repairs ? R.drawable.ms_add : R.drawable.ms_sms;
        if (!Integer.valueOf(actionIcon).equals(toolbarAction.getTag())) {
            ui.setIcon(toolbarAction, actionIcon);
            toolbarAction.setTag(actionIcon);
        }
        pinned.setVisibility(paired && pinned.getChildCount() > 0 ? View.VISIBLE : View.GONE);
    }

    private void openAlertSettings() {
        Intent channel = new Intent(canShowNotification(this) ? Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS :
                Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName())
                .putExtra(Settings.EXTRA_CHANNEL_ID, RelayService.LINK_CHANNEL);
        startActivity(channel);
    }

    private void rebuildTabs() {
        nav.removeAllViews();
        tab("정비", "jobs", R.drawable.ms_construction);
        if (BridgeClient.owner(settings)) {
            tab("문자", "queue", R.drawable.ms_sms);
            tab("문자 주기", "schedules", R.drawable.ms_event_repeat);
        }
        tab("연결", "home", R.drawable.ms_settings);
    }

    private void tab(String name, String key, int icon) {
        boolean current = key.equals(section) || (key.equals("queue") && section.equals("history")) ||
                (key.equals("jobs") && section.equals("maintenance"));
        ui.navItem(nav, name, icon, current, () -> select(key, 0));
    }

    private void select(String key, int index) {
        section = key;
        page = index;
        restoreScroll = -1;
        refreshDelay = 0;
        selection++;
        overview = null;
        rebuildTabs();
        renderControls();
        renderDirectory();
        render();
        screen.scrollTo(0, 0);
        loadOverview(true);
    }

    private void showRepairs(String filter) {
        repairFilter = filter;
        select("jobs", 0);
    }

    // 정비 목록 조회는 문자 발송 서비스와 별도다. 발송을 중지해도 연결된 폰에서
    // 장부를 볼 수 있고, 오래 걸린 이전 탭 응답은 현재 탭에 그리지 않는다.
    private void loadOverview(boolean immediate) {
        if (!settings.contains("token_box") || pairingInProgress) return;
        if (!immediate && !visible) return;
        handler.removeCallbacks(refresh);
        if (requestInProgress) { refreshRequested |= immediate; return; }
        requestInProgress = true;
        refreshRequested = false;
        final String requested = section;
        final String filter = repairFilter;
        final int index = page;
        final long version = selection;
        final String known = overview == null ? "" : overview.optString("version");
        render();
        pairing.execute(() -> {
            try {
                String token = settings.getString("token_box", "");
                if (overviewClient == null || !token.equals(overviewToken)) {
                    overviewClient = BridgeClient.load(this);
                    overviewToken = token;
                }
                JSONObject reply = overviewClient.post(BridgeClient.wifi(this), "overview",
                        new JSONObject().put("section", requested).put("page", index).put("filter", filter).put("version", known));
                handler.post(() -> acceptOverview(version, reply, ""));
            } catch (Exception error) {
                // 이전 PC 버전은 jobs 조회 범위를 모르므로 400을 돌려준다.
                String message = "jobs".equals(requested) && error instanceof BridgeClient.ProtocolError &&
                        ((BridgeClient.ProtocolError) error).status == 400 ?
                        "정비 현황을 보려면 PC 정비 데스크를 업데이트하고 다시 실행해 주세요." : friendlyError(error);
                handler.post(() -> acceptOverview(version, null, message));
            }
        });
    }

    private static String friendlyError(Exception error) {
        if (error instanceof BridgeClient.ProtocolError) {
            BridgeClient.ProtocolError response = (BridgeClient.ProtocolError) error;
            if (response.status == 404) return "PC 정비 데스크를 업데이트하고 다시 실행해 주세요.";
            return response.getMessage();
        }
        if (error instanceof javax.net.ssl.SSLException) return "PC HTTPS 인증서를 확인할 수 없습니다. 연결 QR을 다시 확인해 주세요.";
        return "매장 Wi-Fi와 PC 실행 상태를 확인해 주세요.";
    }

    private void acceptOverview(long version, JSONObject reply, String error) {
        if (isDestroyed()) return;
        requestInProgress = false;
        if (version != selection) {
            if (visible) loadOverview(true);
            return;
        }
        reachable = reply != null;
        lookupError = error;
        if (BridgeClient.EXPIRED.equals(error)) overview = null;
        if (reply != null) {
            lastResponse = System.currentTimeMillis();
            boolean wasOwner = BridgeClient.owner(settings);
            boolean wasSender = BridgeClient.sender(settings);
            BridgeClient.updateIdentity(settings, reply);
            if (wasOwner != BridgeClient.owner(settings)) rebuildTabs();
            if (wasSender && !BridgeClient.sender(settings) && settings.getBoolean("armed", false)) {
                settings.edit().putBoolean("armed", false).apply();
                stopService(new Intent(this, RelayService.class));
            }
            boolean unchanged = reply.optBoolean("unchanged") && overview != null;
            boolean changed = !unchanged && (overview == null || overview.optBoolean("enabled") != reply.optBoolean("enabled") ||
                    overview.optBoolean("more") != reply.optBoolean("more") ||
                    !overview.optString("rows").equals(reply.optString("rows")) ||
                    !overview.optString("counts").equals(reply.optString("counts")));
            if (!unchanged) overview = reply;
            if (changed) renderDirectory();
            long base = "jobs".equals(section) ? 5_000 : 15_000;
            refreshDelay = changed ? base : Math.min(30_000, Math.max(base, refreshDelay * 2));
            if (restoreScroll >= 0) {
                int position = restoreScroll;
                restoreScroll = -1;
                screen.post(() -> screen.scrollTo(0, position));
            }
        } else {
            if (overview == null) renderDirectory();
            refreshDelay = Math.min(60_000, Math.max(5_000, refreshDelay * 2));
        }
        render();
        // 화면을 멈추면 예약을 지운다. 저장이나 탭 전환으로 들어온 즉시
        // 갱신은 대기 간격과 관계없이 현재 요청이 끝나는 대로 수행한다.
        if (visible && refreshRequested) loadOverview(true);
        else if (visible) handler.postDelayed(refresh, refreshDelay);
    }

    private void renderDirectory() {
        directory.removeAllViews();
        if (!settings.contains("token_box")) return;
        if ("home".equals(section)) {
            if (overview == null) return;
            LinearLayout summary = ui.card(directory);
            if (!BridgeClient.owner(settings)) {
                summary.addView(ui.action("정비 현황 열기", R.drawable.ms_construction, true, () -> select("jobs", 0)));
                return;
            }
            summary.addView(ui.label(overview.optBoolean("enabled") ? "매장폰 문자 운영 중" : "PC에서 운영 시작 대기", 17, true));
            JSONObject counts = overview.optJSONObject("counts");
            if (counts != null) {
                summary.addView(ui.label("승인 대기 " + counts.optInt("review") + "건 · 발송 대기 " +
                        (counts.optInt("queued") + counts.optInt("approved")) + "건 · 처리 중 " + counts.optInt("sending") + "건", 14, false));
                if (counts.optInt("unknown") > 0) summary.addView(ui.label("결과 확인 필요 " + counts.optInt("unknown") + "건", 14, false));
            }
            summary.addView(ui.action("문자 대기열 보기", R.drawable.ms_sms, false, () -> select("queue", 0)));
            return;
        }
        if (overview == null) {
            directory.addView(ui.label(lookupError.isEmpty() ? "PC 장부를 불러오는 중" : "연결을 확인한 뒤 다시 조회해 주세요.", 14, false));
        } else {
            ui.list(directory, section, overview, this::confirmReview, operations::job);
            if (page > 0 || overview.optBoolean("more")) {
                LinearLayout pager = ui.row(directory);
                Button back = ui.action("이전", R.drawable.ms_chevron_left, false, () -> select(section, page - 1));
                back.setEnabled(page > 0);
                Button next = ui.action("다음", R.drawable.ms_chevron_right, false, () -> select(section, page + 1));
                next.setEnabled(overview.optBoolean("more"));
                ui.shareRow(pager, back);
                ui.shareRow(pager, next);
            }
        }
    }

    // 조회 응답에서는 목록만 바꾼다. 필터와 탭은 메뉴를 고를 때만 다시
    // 그려, 새 정비가 생겨도 눌러 둔 버튼과 스크롤 위치가 흔들리지 않는다.
    private void renderControls() {
        pinned.removeAllViews();
        if ("queue".equals(section) || "history".equals(section)) {
            LinearLayout tabs = ui.row(pinned);
            ui.shareRow(tabs, ui.action("대기열", R.drawable.ms_sms, section.equals("queue"), () -> select("queue", 0)));
            ui.shareRow(tabs, ui.action("발송 이력", R.drawable.ms_history, section.equals("history"), () -> select("history", 0)));
        }
        if ("jobs".equals(section) || "maintenance".equals(section)) {
            LinearLayout views = ui.row(pinned);
            ui.shareRow(views, ui.action("정비 현황", R.drawable.ms_construction, section.equals("jobs"), () -> select("jobs", 0)));
            ui.shareRow(views, ui.action("교체 주기", R.drawable.ms_event_repeat, section.equals("maintenance"), () -> select("maintenance", 0)));
        }
        if ("jobs".equals(section)) {
            LinearLayout filters = ui.row(pinned);
            repairFilterButton(filters, "진행", "active");
            repairFilterButton(filters, "접수", "received");
            repairFilterButton(filters, "정비 중", "working");
            repairFilterButton(filters, "완료", "done");
            repairFilterButton(filters, "전체", "all");
        }
    }

    private void repairFilterButton(LinearLayout filters, String label, String filter) {
        Button button = ui.action(label, repairFilter.equals(filter), () -> showRepairs(filter));
        button.setPadding(ui.dp(4), ui.dp(6), ui.dp(4), ui.dp(6));
        ui.shareRow(filters, button);
    }

    private void confirmReview(JSONObject item, boolean approve) {
        if (!BridgeClient.owner(settings) || applyingReview || !reachable) {
            if (!reachable) loadOverview(true);
            return;
        }
        String verb = approve ? "발송 승인" : "건너뛰기";
        new AlertDialog.Builder(this).setTitle(verb)
                .setMessage(DeskCards.copy(item, "number") + "\n\n" + DeskCards.copy(item, "message"))
                .setNegativeButton("취소", null)
                .setPositiveButton(verb, (dialog, which) -> applyReview(item.optString("id"), approve)).show();
    }

    // Dialog 네트워크 작업도 인증된 같은 PC 연결을 사용한다. 화면이 닫혔거나
    // 기기가 교체된 후 도착한 결과를 예전 Activity에 그리지 않는다.
    void phoneRequest(String path, JSONObject body, Consumer<JSONObject> success, Consumer<String> failure) {
        pairing.execute(() -> {
            try {
                JSONObject result = BridgeClient.load(this).post(BridgeClient.wifi(this), path, body);
                handler.post(() -> { if (!isDestroyed() && !isFinishing()) success.accept(result); });
            } catch (Exception error) {
                String explanation = friendlyError(error);
                handler.post(() -> { if (!isDestroyed() && !isFinishing()) failure.accept(explanation); });
            }
        });
    }

    void message(String detail) { android.widget.Toast.makeText(this, detail, android.widget.Toast.LENGTH_SHORT).show(); }

    void operationDone(String detail) {
        message(detail);
        loadOverview(true);
    }

    private void applyReview(String id, boolean approve) {
        if (applyingReview) return;
        applyingReview = true;
        pairing.execute(() -> {
            String result;
            try {
                BridgeClient.load(this).post(BridgeClient.wifi(this), "review", new JSONObject()
                        .put("id", id).put("action", approve ? "approve" : "skip").put("confirmed", true));
                result = approve ? "발송을 승인했습니다." : "이번 문자를 건너뛰었습니다.";
            } catch (Exception error) { result = friendlyError(error); }
            String notice = result;
            handler.post(() -> {
                applyingReview = false;
                if (isDestroyed()) return;
                android.widget.Toast.makeText(this, notice, android.widget.Toast.LENGTH_SHORT).show();
                loadOverview(true);
            });
        });
    }

    private void askCamera() {
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) scan();
        else requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA);
    }

    private void scan() { startActivityForResult(new Intent(this, QrActivity.class), SCAN); }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != SCAN || result != RESULT_OK || data == null) return;
        final String qr = data.getStringExtra("qr");
        if (qr == null) return;
        pairingInProgress = true;
        render();
        pairing.execute(() -> {
            try {
                BridgeClient.pair(getApplicationContext(), qr);
                RelayService.setStatus(this, "PC 연결 완료");
            } catch (Exception error) {
                String message = error instanceof javax.net.ssl.SSLException ?
                        "PC의 HTTPS 인증서를 확인하지 못했습니다. PC에서 새 QR을 열어 주세요." : error.getMessage();
                RelayService.setStatus(this, message == null ? "PC에 연결할 수 없습니다." : message);
            }
            runOnUiThread(() -> {
                pairingInProgress = false;
                if (isDestroyed()) return;
                if (settings.contains("token_box")) select(BridgeClient.sender(settings) ? "home" : "jobs", 0);
                else render();
            });
        });
    }

    static boolean canShowNotification(android.content.Context context) {
        return context.getSystemService(android.app.NotificationManager.class).areNotificationsEnabled() &&
                (Build.VERSION.SDK_INT < 33 || context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED);
    }

    private void toggle() {
        if (!BridgeClient.sender(settings)) return;
        if (settings.getBoolean("armed", false)) {
            settings.edit().putBoolean("armed", false).commit();
            stopService(new Intent(this, RelayService.class));
            RelayService.setStatus(this, "발송을 중지했습니다.");
            render();
            return;
        }
        ArrayList<String> permissions = new ArrayList<>();
        if (checkSelfPermission(Manifest.permission.SEND_SMS) != PackageManager.PERMISSION_GRANTED) permissions.add(Manifest.permission.SEND_SMS);
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            permissions.add(Manifest.permission.POST_NOTIFICATIONS);
        }
        if (permissions.isEmpty()) start();
        else requestPermissions(permissions.toArray(new String[0]), SMS);
    }

    private void start() {
        if (!BridgeClient.sender(settings)) return;
        if (checkSelfPermission(Manifest.permission.SEND_SMS) != PackageManager.PERMISSION_GRANTED || !canShowNotification(this)) {
            RelayService.setStatus(this, "설정 → 앱 → 정비 데스크 문자에서 문자와 알림 권한을 허용해 주세요.");
        } else if (settings.edit().putBoolean("armed", true).commit()) {
            RelayService.setStatus(this, "PC 연결 확인 중");
            try { startForegroundService(new Intent(this, RelayService.class)); }
            catch (IllegalStateException | SecurityException error) {
                settings.edit().putBoolean("armed", false).commit();
                RelayService.setStatus(this, "발송 서비스를 시작할 수 없습니다. 화면에서 다시 시작해 주세요.");
            }
        }
        render();
    }

    private void forget() {
        new AlertDialog.Builder(this).setTitle("저장된 연결을 지울까요?")
                .setMessage("새 QR을 만들려면 PC에서도 기존 휴대전화 연결을 해제해 주세요.")
                .setNegativeButton("취소", null).setPositiveButton("연결 정보 지우기", (dialog, choice) -> {
                    settings.edit().clear().commit();
                    reachable = false;
                    lastResponse = 0;
                    lookupError = "";
                    select("home", 0);
                }).show();
    }

    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request == CAMERA) {
            if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) scan();
            else RelayService.setStatus(this, "연결 QR을 스캔하려면 카메라 권한을 허용해 주세요.");
        }
        if (request == SMS) start();
    }

    @Override protected void onResume() { super.onResume(); visible = true; refreshDelay = 0; loadOverview(true); }
    @Override protected void onPause() { visible = false; handler.removeCallbacks(refresh); super.onPause(); }
    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        state.putString("section", section);
        state.putString("repairFilter", repairFilter);
        state.putInt("page", page);
        state.putInt("scroll", screen.getScrollY());
    }
    @Override protected void onDestroy() { pairing.shutdown(); super.onDestroy(); }
}
