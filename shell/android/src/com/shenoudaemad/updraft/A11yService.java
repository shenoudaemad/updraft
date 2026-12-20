package com.shenoudaemad.updraft;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.graphics.Bitmap;
import android.os.Build;
import android.os.Bundle;
import android.util.DisplayMetrics;
import android.view.Display;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;

/**
 * The part Freefall has no answer for: on Android this service lets Updraft
 * read what is on the screen, tap a control by its label, and type into the
 * app you are already in. Nothing leaves the phone.
 */
public class A11yService extends AccessibilityService {

    public static final int GLOBAL_BACK = GLOBAL_ACTION_BACK;
    public static final int GLOBAL_HOME = GLOBAL_ACTION_HOME;

    private static A11yService instance;
    private String lastPackage = "";

    public static A11yService get() { return instance; }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
        AccessibilityServiceInfo info = getServiceInfo();
        if (info != null) {
            info.eventTypes = AccessibilityEvent.TYPES_ALL_MASK;
            info.feedbackType = AccessibilityServiceInfo.FEEDBACK_GENERIC;
            info.flags |= AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS;
            setServiceInfo(info);
        }
    }

    @Override
    public void onDestroy() {
        instance = null;
        super.onDestroy();
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event != null && event.getPackageName() != null) {
            lastPackage = event.getPackageName().toString();
        }
    }

    @Override
    public void onInterrupt() {}

    public String currentPackage() { return lastPackage; }

    /* --------------------------- acting --------------------------- */

    public boolean tapText(String target) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        List<AccessibilityNodeInfo> hits = root.findAccessibilityNodeInfosByText(target);
        if (hits == null || hits.isEmpty()) {
            hits = byContentDescription(root, target);
        }
        if (hits == null || hits.isEmpty()) return false;
        for (AccessibilityNodeInfo node : hits) {
            AccessibilityNodeInfo clickable = node;
            while (clickable != null && !clickable.isClickable()) {
                clickable = clickable.getParent();
            }
            if (clickable != null && clickable.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                return true;
            }
        }
        return false;
    }

    private List<AccessibilityNodeInfo> byContentDescription(AccessibilityNodeInfo root, String target) {
        List<AccessibilityNodeInfo> out = new ArrayList<>();
        ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
        queue.add(root);
        String want = target.toLowerCase();
        while (!queue.isEmpty() && out.size() < 20) {
            AccessibilityNodeInfo n = queue.poll();
            if (n == null) continue;
            CharSequence desc = n.getContentDescription();
            if (desc != null && desc.toString().toLowerCase().contains(want)) out.add(n);
            for (int i = 0; i < n.getChildCount(); i++) {
                AccessibilityNodeInfo c = n.getChild(i);
                if (c != null) queue.add(c);
            }
        }
        return out;
    }

    public boolean typeText(String text) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        AccessibilityNodeInfo focus = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        if (focus == null) return false;
        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text);
        return focus.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
    }

    public boolean clickFocused() {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        AccessibilityNodeInfo focus = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        if (focus == null) return false;
        AccessibilityNodeInfo clickable = focus;
        while (clickable != null && !clickable.isClickable()) clickable = clickable.getParent();
        if (clickable != null) return clickable.performAction(AccessibilityNodeInfo.ACTION_CLICK);
        return focus.performAction(AccessibilityNodeInfo.ACTION_CLICK);
    }

    public boolean scroll(boolean forward) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        return root.performAction(forward
                ? AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
                : AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD);
    }

    public void global(int action) { performGlobalAction(action); }

    /* --------------------------- reading --------------------------- */

    public String readScreen() {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return "";
        StringBuilder out = new StringBuilder();
        ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
        queue.add(root);
        int guard = 0;
        while (!queue.isEmpty() && guard++ < 400) {
            AccessibilityNodeInfo n = queue.poll();
            if (n == null) continue;
            CharSequence text = n.getText();
            CharSequence desc = n.getContentDescription();
            String line = text != null && text.length() > 0 ? text.toString()
                    : (desc != null && desc.length() > 0 ? desc.toString() : null);
            if (line != null) {
                String trimmed = line.trim();
                if (!trimmed.isEmpty() && out.indexOf(trimmed) < 0) {
                    if (out.length() > 0) out.append('\n');
                    out.append(trimmed);
                }
            }
            for (int i = 0; i < n.getChildCount(); i++) {
                AccessibilityNodeInfo c = n.getChild(i);
                if (c != null) queue.add(c);
            }
        }
        return out.toString();
    }

    public JSONObject screenshot() {
        JSONObject reply = new JSONObject();
        try {
            if (Build.VERSION.SDK_INT < 30) {
                reply.put("ok", false);
                reply.put("detail", "needs Android 11 or newer");
                return reply;
            }
            final String[] path = new String[1];
            takeScreenshot(Display.DEFAULT_DISPLAY, getMainExecutor(), new TakeScreenshotCallback() {
                @Override
                public void onSuccess(ScreenshotResult result) {
                    try {
                        Bitmap bmp = Bitmap.wrapHardwareBuffer(result.getHardwareBuffer(), result.getColorSpace());
                        File dir = new File(getExternalFilesDir(null), "screenshots");
                        dir.mkdirs();
                        File file = new File(dir, "updraft-" + System.currentTimeMillis() + ".png");
                        FileOutputStream out = new FileOutputStream(file);
                        bmp.compress(Bitmap.CompressFormat.PNG, 100, out);
                        out.close();
                        path[0] = file.getAbsolutePath();
                    } catch (Exception e) {
                        path[0] = null;
                    }
                }

                @Override
                public void onFailure(int errorCode) { path[0] = null; }
            });
            Thread.sleep(700);
            reply.put("ok", path[0] != null);
            reply.put("detail", path[0] != null ? path[0] : "screenshot failed");
        } catch (Exception e) {
            try {
                reply.put("ok", false);
                reply.put("detail", "screenshot failed: " + e);
            } catch (Exception ignored) {}
        }
        return reply;
    }
}
