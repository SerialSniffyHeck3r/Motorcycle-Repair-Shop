package kr.workshopdesk.sms;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import java.util.ArrayList;
import org.json.JSONException;
import org.json.JSONObject;

final class SmsJournal extends SQLiteOpenHelper {
    private static final long RESULT_TIMEOUT = 120_000;

    SmsJournal(Context context) { super(context, "sms-dispatch.db", null, 2); }

    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE sent (id TEXT PRIMARY KEY, expected INTEGER NOT NULL, started INTEGER NOT NULL, " +
                "state TEXT, code TEXT, reported INTEGER NOT NULL DEFAULT 0)");
        db.execSQL("CREATE TABLE parts (id TEXT NOT NULL, part INTEGER NOT NULL, code INTEGER NOT NULL, PRIMARY KEY(id,part))");
        indexPending(db);
    }

    @Override public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        if (oldVersion < 2) indexPending(db);
    }

    private static void indexPending(SQLiteDatabase db) {
        // 발송 ID는 장기간 중복 방지에 필요하지만 대기 조회에는 미처리 건만 필요하다.
        db.execSQL("CREATE INDEX sms_pending ON sent(started) WHERE state IS NULL");
        db.execSQL("CREATE INDEX sms_unreported ON sent(started) WHERE state IS NOT NULL AND reported = 0");
    }

    boolean hasPending() {
        try (Cursor rows = getReadableDatabase().rawQuery("SELECT 1 FROM sent WHERE state IS NULL LIMIT 1", null)) {
            return rows.moveToFirst();
        }
    }

    // 발송 API 호출 직전 디스크에 ID를 남긴다. SMS 요청과 디스크를 하나의 거래로
    // 묶을 수는 없으므로, 프로세스가 중간에 죽으면 재발송 대신 확인 필요로 남긴다.
    boolean reserve(String id, int expected) {
        ContentValues record = new ContentValues();
        record.put("id", id);
        record.put("expected", expected);
        record.put("started", System.currentTimeMillis());
        return getWritableDatabase().insertWithOnConflict("sent", null, record, SQLiteDatabase.CONFLICT_IGNORE) != -1;
    }

    void finish(String id, String state, String code) { finish(getWritableDatabase(), id, state, code); }

    private static void finish(SQLiteDatabase db, String id, String state, String code) {
        ContentValues values = new ContentValues();
        values.put("state", state);
        values.put("code", code);
        db.update("sent", values, "id = ? AND state IS NULL", new String[]{id});
    }

    // 분할 SMS는 중복 콜백을 무시하고 조각을 모두 확인한다. 일부 조각만 성공했으면
    // 본문 전체를 다시 보냈을 때 중복될 수 있으므로 확인 필요로 기록한다.
    void part(String id, int part, int code) {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            int expected;
            try (Cursor row = db.rawQuery("SELECT expected FROM sent WHERE id = ? AND state IS NULL", new String[]{id})) {
                if (!row.moveToFirst()) return;
                expected = row.getInt(0);
            }
            if (part < 0 || part >= expected) return;
            db.execSQL("INSERT OR IGNORE INTO parts(id,part,code) VALUES (?,?,?)", new Object[]{id, part, code});
            try (Cursor totals = db.rawQuery("SELECT COUNT(*), SUM(CASE WHEN code = -1 THEN 1 ELSE 0 END), " +
                    "MAX(CASE WHEN code <> -1 THEN code ELSE 0 END) FROM parts WHERE id = ?", new String[]{id})) {
                if (totals.moveToFirst() && totals.getInt(0) == expected) {
                    int successful = totals.getInt(1);
                    finish(db, id, successful == expected ? "sent" : successful == 0 ? "failed" : "unknown",
                            successful == expected ? "sms-sent" : successful == 0 ? "sms-error-" + totals.getInt(2) : "partial-sms");
                }
            }
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
    }

    ArrayList<JSONObject> unreported() throws JSONException {
        SQLiteDatabase db = getReadableDatabase();
        long cutoff = System.currentTimeMillis() - RESULT_TIMEOUT;
        try (Cursor due = db.rawQuery("SELECT 1 FROM sent WHERE state IS NULL AND started <= ? LIMIT 1", new String[]{Long.toString(cutoff)})) {
            if (due.moveToFirst()) getWritableDatabase().execSQL(
                    "UPDATE sent SET state = 'unknown', code = 'callback-timeout' WHERE state IS NULL AND started <= ?",
                    new Object[]{cutoff});
        }
        ArrayList<JSONObject> results = new ArrayList<>();
        try (Cursor rows = db.rawQuery("SELECT id, state, code FROM sent WHERE state IS NOT NULL AND reported = 0 " +
                "ORDER BY started LIMIT 25", null)) {
            while (rows.moveToNext()) results.add(new JSONObject().put("id", rows.getString(0))
                    .put("state", rows.getString(1)).put("code", rows.getString(2)));
        }
        return results;
    }

    void reported(String id) {
        getWritableDatabase().execSQL("UPDATE sent SET reported = 1 WHERE id = ?", new Object[]{id});
        getWritableDatabase().execSQL("DELETE FROM parts WHERE id = ?", new Object[]{id});
    }
}
