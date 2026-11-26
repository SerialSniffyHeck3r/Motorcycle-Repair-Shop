package kr.workshopdesk.sms;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.view.Gravity;
import android.widget.Button;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.text.NumberFormat;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.function.Consumer;
import org.json.JSONArray;
import org.json.JSONObject;

final class DeskCards {
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("MM.dd HH:mm", Locale.KOREA)
            .withZone(ZoneId.of("Asia/Seoul"));
    private final Context context;

    interface Review { void confirm(JSONObject row, boolean send); }

    DeskCards(Context context) { this.context = context; }
    int dp(int value) { return Math.round(value * context.getResources().getDisplayMetrics().density); }
    int color(int resource) { return context.getColor(resource); }

    TextView label(String text, int size, boolean strong) {
        TextView view = new TextView(context);
        view.setText(text);
        view.setTextSize(size);
        view.setTextColor(color(strong ? R.color.desk_ink : R.color.desk_muted));
        if (strong) view.setTypeface(null, Typeface.BOLD);
        view.setPadding(0, dp(3), 0, dp(3));
        return view;
    }

    Button action(String title, boolean highlighted, Runnable click) {
        return action(title, 0, highlighted, click);
    }

    Button action(String title, int symbol, boolean highlighted, Runnable click) {
        Button button = new Button(context, null, android.R.attr.buttonStyle);
        button.setText(title);
        button.setAllCaps(false);
        button.setTextSize(14);
        button.setMinHeight(dp(48));
        button.setMinWidth(0);
        button.setMinimumWidth(0);
        button.setPadding(dp(symbol == 0 ? 10 : 13), dp(7), dp(symbol == 0 ? 10 : 13), dp(7));
        button.setGravity(Gravity.CENTER);
        button.setStateListAnimator(null);
        int color = highlighted ? R.color.desk_on_primary : R.color.desk_ink;
        button.setTextColor(enabledColors(color));
        button.setBackground(touchSurface(highlighted ? R.color.desk_primary : R.color.desk_surface, 24, !highlighted));
        if (symbol != 0) {
            setIcon(button, symbol);
            button.setCompoundDrawablePadding(dp(8));
        }
        LinearLayout.LayoutParams space = new LinearLayout.LayoutParams(-1, -2);
        space.topMargin = dp(4);
        space.bottomMargin = dp(4);
        button.setLayoutParams(space);
        button.setOnClickListener(v -> click.run());
        return button;
    }

    void setIcon(Button button, int resource) {
        Drawable glyph = context.getDrawable(resource).mutate();
        glyph.setBounds(0, 0, dp(20), dp(20));
        glyph.setTintList(button.getTextColors());
        button.setCompoundDrawablesRelative(glyph, null, null, null);
    }

    ImageButton iconButton(String label, int symbol, Runnable click) {
        ImageButton button = new ImageButton(context);
        button.setImageResource(symbol);
        button.setScaleType(ImageView.ScaleType.CENTER);
        button.setImageTintList(enabledColors(R.color.desk_primary));
        button.setBackground(touchSurface(R.color.desk_selected, 24, false));
        button.setContentDescription(label);
        button.setTooltipText(label);
        LinearLayout.LayoutParams space = new LinearLayout.LayoutParams(dp(48), dp(48));
        space.setMarginStart(dp(6));
        button.setLayoutParams(space);
        button.setOnClickListener(v -> click.run());
        return button;
    }

    // 아이콘과 라벨을 한 터치 대상으로 묶는다. 선택 상태는 색상, 채움 표시,
    // 접근성 selected 속성으로 각각 전달된다.
    void navItem(LinearLayout bar, String text, int symbol, boolean current, Runnable click) {
        LinearLayout item = new LinearLayout(context);
        item.setOrientation(LinearLayout.VERTICAL);
        item.setGravity(Gravity.CENTER);
        item.setMinimumHeight(dp(66));
        item.setPadding(dp(3), dp(5), dp(3), dp(5));
        item.setBackground(touchSurface(R.color.desk_surface, 16, false));
        item.setSelected(current);
        item.setContentDescription(text);
        item.setFocusable(true);
        item.setOnClickListener(v -> click.run());
        ImageView glyph = new ImageView(context);
        glyph.setImageResource(symbol);
        glyph.setScaleType(ImageView.ScaleType.CENTER);
        glyph.setImageTintList(ColorStateList.valueOf(color(current ? R.color.desk_on_selected : R.color.desk_muted)));
        if (current) glyph.setBackground(surface(R.color.desk_selected, 18, false));
        item.addView(glyph, new LinearLayout.LayoutParams(dp(58), dp(30)));
        TextView caption = label(text, 12, current);
        caption.setGravity(Gravity.CENTER);
        caption.setImportantForAccessibility(android.view.View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        item.addView(caption);
        bar.addView(item, new LinearLayout.LayoutParams(0, -2, 1));
    }

    private ColorStateList enabledColors(int resource) {
        return new ColorStateList(new int[][]{{-android.R.attr.state_enabled}, {}},
                new int[]{color(R.color.desk_disabled), color(resource)});
    }

    private Drawable touchSurface(int resource, int radius, boolean outline) {
        return new RippleDrawable(ColorStateList.valueOf(color(R.color.desk_ripple)), surface(resource, radius, outline), null);
    }

    private GradientDrawable surface(int resource, int radius, boolean outline) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(color(resource));
        shape.setCornerRadius(dp(radius));
        if (outline) shape.setStroke(dp(1), color(R.color.desk_border));
        return shape;
    }

    LinearLayout card(LinearLayout parent) {
        LinearLayout section = new LinearLayout(context);
        section.setOrientation(LinearLayout.VERTICAL);
        section.setPadding(dp(15), dp(12), dp(15), dp(12));
        section.setBackground(surface(R.color.desk_surface, 20, true));
        LinearLayout.LayoutParams space = new LinearLayout.LayoutParams(-1, -2);
        space.bottomMargin = dp(9);
        parent.addView(section, space);
        return section;
    }

    LinearLayout row(LinearLayout parent) {
        LinearLayout row = new LinearLayout(context);
        row.setOrientation(LinearLayout.HORIZONTAL);
        parent.addView(row, new LinearLayout.LayoutParams(-1, -2));
        return row;
    }

    void shareRow(LinearLayout row, Button button) {
        LinearLayout.LayoutParams space = new LinearLayout.LayoutParams(0, -2, 1);
        space.setMargins(dp(2), dp(4), dp(2), dp(4));
        row.addView(button, space);
    }

    static String time(long epochMillis) {
        return epochMillis == 0 ? "—" : TIME.format(Instant.ofEpochMilli(epochMillis));
    }

    static String time(String value) {
        try { return TIME.format(Instant.parse(value)); }
        catch (RuntimeException error) { return value.isEmpty() ? "—" : value.replace('T', ' '); }
    }

    private static String km(int value) { return NumberFormat.getIntegerInstance(Locale.KOREA).format(value) + " km"; }
    static String copy(JSONObject bag, String key) { return bag.isNull(key) ? "" : bag.optString(key, ""); }

    // 목록마다 원본 발송 상태와 주기 판정을 그대로 보여 준다. 실측·추정 주행거리는
    // 한 카드에 각각 표시해 계기판에서 읽은 숫자와 예측을 혼동하지 않게 한다.
    void list(LinearLayout host, String section, JSONObject report, Review review, Consumer<JSONObject> work) {
        JSONArray rows = report.optJSONArray("rows");
        if (rows == null || rows.length() == 0) {
            String empty = "jobs".equals(section) ? "이 상태에 해당하는 정비 작업이 없습니다." :
                    "maintenance".equals(section) ? "PC에 등록된 정비 주기가 없습니다." :
                    "schedules".equals(section) ? "설정된 주기 문자가 없습니다." : "표시할 문자가 없습니다.";
            card(host).addView(label(empty, 15, false));
            return;
        }
        for (int i = 0; i < rows.length(); i++) {
            JSONObject item = rows.optJSONObject(i);
            if (item == null) continue;
            LinearLayout entry = card(host);
            switch (section) {
                case "jobs":
                    repair(entry, item);
                    String stage = copy(item, "stage");
                    if ("received".equals(stage) || "working".equals(stage)) {
                        boolean start = "received".equals(stage);
                        entry.addView(action(start ? "정비 시작" : "정비 완료", start ? R.drawable.ms_build : R.drawable.ms_check_circle,
                                true, () -> work.accept(item)));
                    }
                    break;
                case "maintenance": maintenance(entry, item); break;
                case "schedules": schedule(entry, item); break;
                default: sms(entry, item, review);
            }
        }
    }

    // PC의 작업 상태와 시각을 네이티브 카드에 표시한다. 접수 시간이 비어 있는
    // 옛 장부는 날짜만 표시해, 자정에 접수한 작업처럼 보이지 않게 한다.
    private void repair(LinearLayout entry, JSONObject item) {
        entry.addView(label(copy(item, "title"), 17, true));
        String plate = copy(item, "plate");
        entry.addView(label(copy(item, "model") + (plate.isEmpty() ? "" : " · " + plate), 14, false));
        String stage = copy(item, "stage");
        String state;
        switch (stage) {
            case "working": state = "정비 중"; break;
            case "done": state = "정비 완료"; break;
            case "cancelled": state = "취소"; break;
            default: state = "접수";
        }
        TextView badge = label(state, 14, true);
        badge.setTextColor(color("cancelled".equals(stage) ? R.color.desk_warning :
                "received".equals(stage) ? R.color.desk_muted : R.color.desk_primary));
        entry.addView(badge);
        String arrival = copy(item, "arrivalTime");
        entry.addView(label("접수 " + copy(item, "date") + (arrival.isEmpty() ? "" : " " + arrival), 14, false));
        if (!item.isNull("startedAt")) entry.addView(label("시작 " + time(copy(item, "startedAt")), 14, false));
        if (!item.isNull("completedAt")) entry.addView(label("완료 " + time(copy(item, "completedAt")), 14, false));
        if (!item.isNull("startSms")) entry.addView(label("시작 문자 · " + smsState(copy(item, "startSms")), 13, false));
        if (!item.isNull("completeSms")) entry.addView(label("완료 문자 · " + smsState(copy(item, "completeSms")), 13, false));
    }

    private void maintenance(LinearLayout entry, JSONObject item) {
        entry.addView(label(copy(item, "label"), 17, true));
        String plate = copy(item, "plate");
        entry.addView(label(copy(item, "model") + (plate.isEmpty() ? "" : " · " + plate), 14, false));
        String state = item.optString("status");
        String status;
        switch (state) {
            case "due": status = "교체 기준 도래"; break;
            case "soon": status = "교체 임박"; break;
            case "check": status = "기록 확인 필요"; break;
            case "insufficient": status = "주행 기록 부족"; break;
            case "paused": status = "관리 중지"; break;
            default: status = "관리 중";
        }
        TextView badge = label(status, 14, true);
        badge.setTextColor(color("due".equals(state) ? R.color.desk_warning : R.color.desk_primary));
        entry.addView(badge);
        String interval = item.isNull("intervalKm") ? "" : km(item.optInt("intervalKm")) + "마다";
        if (!item.isNull("intervalDays")) interval += (interval.isEmpty() ? "" : " / ") + item.optInt("intervalDays") + "일마다";
        if (!interval.isEmpty()) entry.addView(label(interval, 15, false));
        if (!item.isNull("target")) {
            String distance = "기준 " + km(item.optInt("target"));
            if (!item.isNull("remaining")) {
                int remaining = item.optInt("remaining");
                distance += remaining < 0 ? " · " + km(-remaining) + " 초과" : " · " + km(remaining) + " 남음";
                if ("estimated".equals(item.optString("distanceBasis"))) distance += " (추정)";
            }
            entry.addView(label(distance, 14, false));
        }
        String mileage = item.isNull("measured") ? "" : "실측 " + km(item.optInt("measured"));
        if (!item.isNull("estimated")) mileage += (mileage.isEmpty() ? "" : " · ") + "추정 " + km(item.optInt("estimated"));
        if (!mileage.isEmpty()) entry.addView(label(mileage, 14, false));
        if (!item.isNull("dueDate")) entry.addView(label("다음 기준일 " + time(copy(item, "dueDate")), 14, false));
        entry.addView(label("마지막 교체 " + time(copy(item, "baselineAt")), 13, false));
    }

    private void schedule(LinearLayout entry, JSONObject item) {
        String last = item.optString("lastDigits");
        entry.addView(label(copy(item, "name") + (last.isEmpty() ? "" : " · " + last), 17, true));
        String cadence = item.optInt("intervalDays") + "일마다";
        entry.addView(label(cadence + (item.optBoolean("enabled") ?
                " · 다음 " + time(copy(item, "nextAt")) : " · 중지"), 14, false));
        entry.addView(label(copy(item, "message"), 15, false));
    }

    private void sms(LinearLayout entry, JSONObject item, Review review) {
        String kind = "manual".equals(item.optString("kind")) ? "사장 요청 문자" :
                "test".equals(item.optString("kind")) ? "연결 테스트" :
                "job".equals(item.optString("kind")) ?
                        ("start".equals(item.optString("event")) ? "정비 시작" : "정비 완료") : "주기 문자";
        String name = copy(item, "name");
        entry.addView(label(kind + (name.isEmpty() ? "" : " · " + name), 17, true));
        String state = item.optString("state");
        entry.addView(label(smsState(state) + " · " + time(copy(item, item.has("dueAt") ? "dueAt" : "updatedAt")), 14, false));
        entry.addView(label(copy(item, "number"), 14, false));
        if (item.has("message")) entry.addView(label(copy(item, "message"), 15, false));
        if ("review".equals(state)) {
            LinearLayout controls = row(entry);
            shareRow(controls, action("발송 승인", R.drawable.ms_check_circle, true, () -> review.confirm(item, true)));
            shareRow(controls, action("건너뛰기", R.drawable.ms_skip_next, false, () -> review.confirm(item, false)));
        }
    }

    private static String smsState(String state) {
        switch (state) {
            case "review": return "승인 대기";
            case "approved": return "승인됨";
            case "sent": return "휴대폰 발송 확인";
            case "sending": return "휴대폰 발송 중";
            case "pending": return "처리 중";
            case "failed": return "실패";
            case "unknown": return "결과 확인 필요";
            case "skipped": return "건너뜀";
            case "accepted": return "발송 서비스 접수";
            case "manual": return "직접 발송 기록";
            case "void": return "발송 취소";
            default: return "발송 대기";
        }
    }
}
