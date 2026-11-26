package kr.workshopdesk.sms;

import android.app.AlertDialog;
import android.text.InputFilter;
import android.text.InputType;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Spinner;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.function.Function;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class PhoneOperations {
    private final MainActivity activity;
    private final DeskCards ui;

    PhoneOperations(MainActivity activity, DeskCards ui) { this.activity = activity; this.ui = ui; }

    static JSONObject json(Object... pairs) {
        JSONObject result = new JSONObject();
        try {
            for (int index = 0; index < pairs.length; index += 2) result.put((String) pairs[index], pairs[index + 1]);
        } catch (JSONException error) { throw new IllegalArgumentException(error); }
        return result;
    }

    void intake() {
        lookup("접수 차량 선택", "모델, 차량번호, 고객 이름", "vehicles", row -> DeskCards.copy(row, "model") + " · " +
                DeskCards.copy(row, "plate") + " / " + DeskCards.copy(row, "customer"), this::intakeForm);
    }

    void job(JSONObject card) {
        activity.phoneRequest("work", json("action", "job", "jobId", card.optInt("id")), job -> {
            String stage = job.optString("stage");
            if (!stage.equals(card.optString("stage"))) {
                activity.operationDone("정비 상태가 바뀌었습니다. 목록을 다시 확인해 주세요.");
            } else if ("received".equals(stage)) startForm(job);
            else if ("working".equals(stage)) finishForm(job);
        }, activity::message);
    }

    void manual() {
        lookup("문자 수신자 선택", "이름 또는 번호", "recipients",
                row -> DeskCards.copy(row, "name") + " · " + DeskCards.copy(row, "phone"), this::manualForm);
    }

    private LinearLayout fields() {
        LinearLayout panel = new LinearLayout(activity);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(ui.dp(18), ui.dp(8), ui.dp(18), ui.dp(8));
        return panel;
    }

    private ScrollView scroll(LinearLayout content) {
        ScrollView result = new ScrollView(activity);
        result.addView(content);
        return result;
    }

    private EditText input(LinearLayout host, String hint, int max, int type) {
        EditText entry = new EditText(activity);
        entry.setHint(hint);
        entry.setInputType(type);
        entry.setFilters(new InputFilter[]{new InputFilter.LengthFilter(max)});
        host.addView(entry);
        return entry;
    }

    // 세 검색 화면은 같은 목록을 사용한다. 항목을 누른 다음 작업 입력을 열어,
    // 스크롤 중에 탭한 검색 결과가 곧바로 저장 요청으로 이어지지 않게 한다.
    private void lookup(String title, String hint, String action, Function<JSONObject, String> label, Consumer<JSONObject> choose) {
        LinearLayout panel = fields();
        EditText query = input(panel, hint, 80, InputType.TYPE_CLASS_TEXT);
        query.setSingleLine(true);
        query.setImeOptions(EditorInfo.IME_ACTION_SEARCH);
        LinearLayout results = new LinearLayout(activity);
        results.setOrientation(LinearLayout.VERTICAL);
        AlertDialog box = new AlertDialog.Builder(activity).setTitle(title).setView(scroll(panel))
                .setNegativeButton("닫기", null).create();
        Button search = ui.action("찾기", R.drawable.ms_search, true, () -> {});
        panel.addView(search);
        panel.addView(results);
        Runnable load = () -> {
            search.setEnabled(false);
            activity.phoneRequest("work", json("action", action, "query", query.getText().toString()), reply -> {
                if (!box.isShowing()) return;
                search.setEnabled(true);
                results.removeAllViews();
                JSONArray items = reply.optJSONArray("rows");
                if (items == null || items.length() == 0) results.addView(ui.label("검색 결과가 없습니다.", 14, false));
                for (int index = 0; items != null && index < items.length(); index++) {
                    JSONObject item = items.optJSONObject(index);
                    if (item == null) continue;
                    results.addView(ui.action(label.apply(item), R.drawable.ms_arrow_forward, false, () -> {
                        box.dismiss();
                        choose.accept(item);
                    }));
                }
            }, error -> { search.setEnabled(true); if (box.isShowing()) activity.message(error); });
        };
        search.setOnClickListener(v -> load.run());
        query.setOnEditorActionListener((view, id, event) -> {
            if (id != EditorInfo.IME_ACTION_SEARCH) return false;
            if (search.isEnabled()) load.run();
            return true;
        });
        box.show();
        load.run();
    }

    private void intakeForm(JSONObject vehicle) {
        String requestId = UUID.randomUUID().toString();
        LinearLayout panel = fields();
        panel.addView(ui.label(DeskCards.copy(vehicle, "model") + " · " + DeskCards.copy(vehicle, "plate"), 16, true));
        EditText title = input(panel, "작업명", 120, InputType.TYPE_CLASS_TEXT);
        EditText mileage = input(panel, "계기판 주행거리 km (선택)", 7, InputType.TYPE_CLASS_NUMBER);
        EditText note = input(panel, "비고 (선택)", 1500, InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        AlertDialog box = form("정비 접수", "접수 저장", panel);
        box.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            String task = title.getText().toString().trim();
            if (task.isEmpty()) { title.setError("작업명을 입력해 주세요."); return; }
            String distance = mileage.getText().toString();
            int kilometers = distance.isEmpty() ? -1 : number(distance);
            if (!distance.isEmpty() && kilometers < 0) { mileage.setError("주행거리를 확인해 주세요."); return; }
            JSONObject payload = json("action", "intake", "vehicleId", vehicle.optInt("id"), "title", task,
                    "note", note.getText().toString(), "requestId", requestId,
                    "odometer", kilometers < 0 ? JSONObject.NULL : kilometers);
            submit(box, "work", payload, "정비를 접수했습니다.");
        });
    }

    private void startForm(JSONObject job) {
        LinearLayout panel = fields();
        panel.addView(ui.label(DeskCards.copy(job, "title"), 16, true));
        String[] choices = {"", "shop", "customer", "none"};
        Spinner source = new Spinner(activity);
        ArrayAdapter<String> sources = new ArrayAdapter<>(activity, android.R.layout.simple_spinner_dropdown_item,
                new String[]{"부품 출처 선택", "매장 재고 사용", "고객 지참 부품", "부품 미사용"});
        source.setAdapter(sources);
        for (int index = 1; index < choices.length; index++) {
            if (choices[index].equals(job.optString("stockSource"))) source.setSelection(index);
        }
        panel.addView(source);
        LinearLayout stock = new LinearLayout(activity);
        stock.setOrientation(LinearLayout.VERTICAL);
        panel.addView(stock);
        LinearLayout selected = new LinearLayout(activity);
        selected.setOrientation(LinearLayout.VERTICAL);
        Map<Integer, JSONObject> picks = new LinkedHashMap<>();
        JSONArray planned = job.optJSONArray("items");
        for (int index = 0; planned != null && index < planned.length(); index++) {
            JSONObject item = planned.optJSONObject(index);
            if (item != null) picks.put(item.optInt("partId"), item);
        }
        Runnable refresh = () -> showPicks(selected, picks);
        stock.addView(ui.action("재고 부품 추가", R.drawable.ms_inventory_2, false, () -> lookup("재고 부품 선택", "이름, 코드, 분류", "parts",
                part -> part.optString("name") + " · 재고 " + part.optInt("stock"), part -> {
                    int id = part.optInt("id");
                    quantity(id, part, picks, refresh);
                })));
        stock.addView(selected);
        refresh.run();
        stock.setVisibility(source.getSelectedItemPosition() == 1 ? View.VISIBLE : View.GONE);
        source.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            public void onItemSelected(AdapterView<?> parent, View view, int index, long id) {
                stock.setVisibility(index == 1 ? View.VISIBLE : View.GONE);
            }
            public void onNothingSelected(AdapterView<?> parent) { stock.setVisibility(View.GONE); }
        });
        AlertDialog box = form("정비 시작", "정비 실행", panel);
        box.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            int index = source.getSelectedItemPosition();
            if (index <= 0 || (index == 1 && picks.isEmpty())) {
                activity.message("부품 출처와 사용할 매장 재고를 확인해 주세요.");
                return;
            }
            JSONArray items = new JSONArray();
            if (index == 1) for (JSONObject item : picks.values()) {
                items.put(json("partId", item.optInt("partId"), "quantity", item.optInt("quantity")));
            }
            submit(box, "work", json("action", "transition", "jobId", job.optInt("id"), "revision", job.optInt("revision"),
                    "stage", "working", "stockSource", choices[index], "confirmed", true, "items", items), "정비를 시작했습니다.");
        });
    }

    // 폰에서도 기존 PC 접수에 예약해 둔 부품을 이어서 쓴다. 수량은 화면 상태에만
    // 두고, 실행을 확정한 순간 서버가 최신 재고와 작업 번호를 한 번 더 확인한다.
    private void showPicks(LinearLayout host, Map<Integer, JSONObject> picks) {
        host.removeAllViews();
        for (JSONObject part : picks.values()) {
            LinearLayout row = ui.row(host);
            int id = part.optInt("partId");
            ui.shareRow(row, ui.action(part.optString("name") + " × " + part.optInt("quantity"), false,
                    () -> quantity(id, part, picks, () -> showPicks(host, picks))));
            row.addView(ui.iconButton("부품 삭제", R.drawable.ms_delete, () -> { picks.remove(id); showPicks(host, picks); }));
        }
    }

    private void quantity(int id, JSONObject part, Map<Integer, JSONObject> picks, Runnable refresh) {
        LinearLayout panel = fields();
        panel.addView(ui.label("현재 재고 " + part.optInt("stock") + " " + part.optString("unit"), 14, false));
        EditText amount = input(panel, "수량", 7, InputType.TYPE_CLASS_NUMBER);
        JSONObject saved = picks.get(id);
        amount.setText(saved == null ? "1" : saved.optString("quantity"));
        AlertDialog box = form(part.optString("name"), "수량 적용", panel);
        box.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            int value = number(amount.getText().toString());
            if (value < 1 || value > part.optInt("stock")) { amount.setError("현재 재고 이내의 수량을 입력해 주세요."); return; }
            picks.put(id, json("partId", id, "name", part.optString("name"), "unit", part.optString("unit"),
                    "stock", part.optInt("stock"), "quantity", value));
            box.dismiss();
            refresh.run();
        });
    }

    private void finishForm(JSONObject job) {
        AlertDialog box = new AlertDialog.Builder(activity).setTitle("정비 완료")
                .setMessage(DeskCards.copy(job, "title")).setNegativeButton("취소", null)
                .setPositiveButton("완료 저장", null).show();
        box.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v ->
                submit(box, "work", json("action", "transition", "jobId", job.optInt("id"),
                        "revision", job.optInt("revision"), "stage", "done"), "정비 완료를 저장했습니다."));
    }

    private void manualForm(JSONObject customer) {
        String requestId = UUID.randomUUID().toString();
        LinearLayout panel = fields();
        panel.addView(ui.label(DeskCards.copy(customer, "name") + " · " + DeskCards.copy(customer, "phone"), 16, true));
        panel.addView(ui.label("PC가 지정한 발송폰으로 보낼 문자입니다.", 14, false));
        EditText message = input(panel, "문자 내용", 660, InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        AlertDialog box = form("수동 문자", "발송 요청", panel);
        box.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            String body = message.getText().toString().trim();
            if (body.isEmpty()) { message.setError("문자 내용을 입력해 주세요."); return; }
            submit(box, "manual", json("customerId", customer.optInt("id"), "number", customer.optString("phone"),
                    "requestId", requestId, "message", body, "confirmed", true), "문자 발송을 요청했습니다.");
        });
    }

    private AlertDialog form(String title, String save, LinearLayout panel) {
        return new AlertDialog.Builder(activity).setTitle(title).setView(scroll(panel))
                .setNegativeButton("취소", null).setPositiveButton(save, null).show();
    }

    private void submit(AlertDialog box, String path, JSONObject body, String done) {
        Button save = box.getButton(AlertDialog.BUTTON_POSITIVE);
        save.setEnabled(false);
        activity.phoneRequest(path, body, reply -> {
            box.dismiss();
            activity.operationDone(done);
        }, error -> {
            if (box.isShowing()) save.setEnabled(true);
            activity.message(error);
        });
    }

    private static int number(String value) {
        try { return Integer.parseInt(value); }
        catch (NumberFormatException invalid) { return -1; }
    }
}
