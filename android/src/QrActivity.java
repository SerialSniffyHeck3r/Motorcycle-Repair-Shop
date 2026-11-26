package kr.workshopdesk.sms;

import android.app.Activity;
import android.content.Intent;
import android.graphics.ImageFormat;
import android.hardware.Camera;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.widget.LinearLayout;
import android.widget.TextView;
import com.google.zxing.BinaryBitmap;
import com.google.zxing.PlanarYUVLuminanceSource;
import com.google.zxing.ReaderException;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@SuppressWarnings("deprecation")
public final class QrActivity extends Activity implements SurfaceHolder.Callback {
    private final ExecutorService decode = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    private Camera camera;
    private TextView status;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        MainActivity.prepareWindow(this);
        DeskCards ui = new DeskCards(this);
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setBackgroundColor(ui.color(R.color.desk_surface));
        LinearLayout header = ui.row(panel);
        header.setGravity(android.view.Gravity.CENTER_VERTICAL);
        header.setPadding(ui.dp(16), ui.dp(4), ui.dp(16), ui.dp(4));
        status = ui.label("", 14, false);
        status.setText("PC의 매장폰 페어링 화면에 뜬 QR을 카메라에 맞춰 주세요.");
        header.addView(status, new LinearLayout.LayoutParams(0, -2, 1));
        header.addView(ui.iconButton("QR 스캔 닫기", R.drawable.ms_close, this::finish));
        SurfaceView preview = new SurfaceView(this);
        preview.getHolder().addCallback(this);
        panel.addView(preview, new LinearLayout.LayoutParams(-1, 0, 1));
        MainActivity.applyInsets(panel);
        setContentView(panel);
    }

    // 구형/신형 갤럭시에서 같은 스캐너를 사용한다. 미리보기 휘도만 ZXing에 넘기며
    // 이미지 파일을 저장하거나 네트워크로 보내지 않는다.
    @Override public void surfaceCreated(SurfaceHolder holder) {
        try {
            camera = Camera.open();
            Camera.Parameters parameters = camera.getParameters();
            parameters.setPreviewFormat(ImageFormat.NV21);
            if (parameters.getSupportedFocusModes().contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE)) {
                parameters.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE);
            }
            camera.setParameters(parameters);
            camera.setDisplayOrientation(90);
            camera.setPreviewDisplay(holder);
            camera.startPreview();
            nextFrame(camera);
        } catch (Exception error) {
            closeCamera();
            status.setText("카메라를 열 수 없습니다. 다른 카메라 앱을 닫고 다시 시도해 주세요.");
        }
    }

    private void nextFrame(Camera current) {
        if (camera != current || isFinishing()) return;
        current.setOneShotPreviewCallback((bytes, source) -> {
            if (camera != source || bytes == null) return;
            Camera.Size size = source.getParameters().getPreviewSize();
            decode.execute(() -> {
                try {
                    PlanarYUVLuminanceSource image = new PlanarYUVLuminanceSource(bytes, size.width, size.height,
                            0, 0, size.width, size.height, false);
                    String result = new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(image))).getText();
                    main.post(() -> {
                        if (camera != source || isFinishing()) return;
                        if (result.startsWith("WORKSHOP-SMS-1|")) {
                            setResult(RESULT_OK, new Intent().putExtra("qr", result));
                            finish();
                        } else {
                            status.setText("정비 데스크의 매장폰 연결 QR을 스캔해 주세요.");
                            main.postDelayed(() -> nextFrame(source), 300);
                        }
                    });
                } catch (ReaderException | IllegalArgumentException error) {
                    main.postDelayed(() -> nextFrame(source), 120);
                }
            });
        });
    }

    @Override public void surfaceChanged(SurfaceHolder holder, int format, int width, int height) {}
    @Override public void surfaceDestroyed(SurfaceHolder holder) { closeCamera(); }

    private void closeCamera() {
        if (camera == null) return;
        Camera closing = camera;
        camera = null;
        closing.setPreviewCallback(null);
        closing.release();
    }

    @Override protected void onDestroy() {
        closeCamera();
        main.removeCallbacksAndMessages(null);
        decode.shutdown();
        super.onDestroy();
    }
}
