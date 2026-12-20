package com.shenoudaemad.updraft;

import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * The bridge between the shared UI and the device.
 *
 * Every step the shared core plans arrives here as JSON and is answered with
 * {"ok":bool,"detail":"..."} - the same contract the Windows shell uses.
 */
public class Bridge {

    private final MainActivity activity;
    private final WebView web;

    Bridge(MainActivity activity, WebView web) {
        this.activity = activity;
        this.web = web;
    }

    @JavascriptInterface
    public String platform() { return "android"; }

    @JavascriptInterface
    public String capabilities() {
        return new JSONArray(Arrays.asList(
                "open_url", "open_app", "web_search", "youtube_search",
                "type_text", "press_key", "screenshot", "scroll", "back", "home",
                "call", "whatsapp", "tap_text", "read_screen", "help", "stop"
        )).toString();
    }

    @JavascriptInterface
    public void startVoice(String lang) { activity.startVoice(lang); }

    @JavascriptInterface
    public String exec(String json) {
        try {
            JSONObject step = new JSONObject(json);
            String action = step.optString("action");
            JSONObject args = step.optJSONObject("args");
            if (args == null) args = new JSONObject();
            return run(action, args).toString();
        } catch (Exception e) {
            return reply(false, "error: " + e).toString();
        }
    }

    private JSONObject run(String action, JSONObject args) {
        A11yService a11y = A11yService.get();
        switch (action) {
            case "open_url": {
                String url = args.optString("url");
                return startView(Uri.parse(url), "opened " + url);
            }
            case "web_search": {
                String q = args.optString("query");
                return startView(Uri.parse("https://www.google.com/search?q=" + Uri.encode(q)), "searched: " + q);
            }
            case "youtube_search": {
                String q = args.optString("query");
                return startView(Uri.parse("https://www.youtube.com/results?search_query=" + Uri.encode(q)), "youtube: " + q);
            }
            case "open_app": {
                String name = args.optString("name");
                String pkg = findPackage(name);
                if (pkg == null) return reply(false, "no app called " + name);
                Intent i = activity.getPackageManager().getLaunchIntentForPackage(pkg);
                if (i == null) return reply(false, "no launch screen for " + pkg);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(i);
                return reply(true, "opened " + pkg);
            }
            case "call": {
                Intent i = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + args.optString("number")));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(i);
                return reply(true, "dialer: " + args.optString("number"));
            }
            case "whatsapp": {
                String number = args.optString("number");
                String text = args.optString("text");
                String url = "https://wa.me/" + number.replaceAll("[^0-9+]", "")
                        + (text.isEmpty() ? "" : "?text=" + Uri.encode(text));
                return startView(Uri.parse(url), "WhatsApp draft ready - press send yourself");
            }
            case "tap_text": {
                if (a11y == null) return reply(false, "accessibility service is off");
                String target = args.optString("text");
                return a11y.tapText(target) ? reply(true, "tapped: " + target)
                        : reply(false, "no control called \"" + target + "\" on screen");
            }
            case "read_screen": {
                if (a11y == null) return reply(false, "accessibility service is off");
                String text = a11y.readScreen();
                return reply(true, text.isEmpty() ? "(nothing readable on screen)" : text);
            }
            case "type_text": {
                if (a11y == null) return reply(false, "accessibility service is off");
                String text = args.optString("text");
                return a11y.typeText(text) ? reply(true, "typed " + text.length() + " chars")
                        : reply(false, "no text field is focused");
            }
            case "press_key": {
                if (a11y == null) return reply(false, "accessibility service is off");
                JSONArray keys = args.optJSONArray("keys");
                String first = keys != null && keys.length() > 0 ? keys.optString(0).toLowerCase() : "";
                switch (first) {
                    case "enter": case "return":
                        return a11y.clickFocused() ? reply(true, "pressed Enter") : reply(false, "nothing focused");
                    case "escape": case "back":
                        a11y.global(A11yService.GLOBAL_BACK);
                        return reply(true, "back");
                    case "home":
                        a11y.global(A11yService.GLOBAL_HOME);
                        return reply(true, "home");
                    default:
                        return reply(false, "Android has no " + first + " key");
                }
            }
            case "scroll": {
                if (a11y == null) return reply(false, "accessibility service is off");
                boolean forward = args.optDouble("dy", -1) < 0;
                return a11y.scroll(forward) ? reply(true, forward ? "scrolled down" : "scrolled up")
                        : reply(false, "nothing to scroll here");
            }
            case "back": {
                if (a11y == null) return reply(false, "accessibility service is off");
                a11y.global(A11yService.GLOBAL_BACK);
                return reply(true, "back");
            }
            case "home": {
                if (a11y == null) return reply(false, "accessibility service is off");
                a11y.global(A11yService.GLOBAL_HOME);
                return reply(true, "home");
            }
            case "screenshot": {
                if (a11y == null) return reply(false, "accessibility service is off");
                if (Build.VERSION.SDK_INT < 30) return reply(false, "needs Android 11 or newer");
                return a11y.screenshot();
            }
            case "help":
            case "stop":
                return reply(true, "ok");
            default:
                return reply(false, "not supported on Android: " + action);
        }
    }

    private JSONObject startView(Uri uri, String okDetail) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, uri);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(i);
            return reply(true, okDetail);
        } catch (Exception e) {
            return reply(false, "could not open: " + e.getMessage());
        }
    }

    /** Find an installed app by its label or package name, in Arabic or English. */
    private String findPackage(String name) {
        String want = name.trim().toLowerCase();
        if (want.isEmpty()) return null;
        PackageManager pm = activity.getPackageManager();
        Intent main = new Intent(Intent.ACTION_MAIN, null);
        main.addCategory(Intent.CATEGORY_LAUNCHER);
        List<ResolveInfo> apps = pm.queryIntentActivities(main, 0);
        String partial = null;
        for (ResolveInfo ri : apps) {
            ApplicationInfo ai = ri.activityInfo.applicationInfo;
            String label = ai.loadLabel(pm).toString().toLowerCase();
            String pkg = ai.packageName.toLowerCase();
            if (label.equals(want) || pkg.equals(want)) return ai.packageName;
            if (label.startsWith(want) && partial == null) partial = ai.packageName;
            if (partial == null && (label.contains(want) || pkg.contains(want))) partial = ai.packageName;
        }
        return partial;
    }

    private JSONObject reply(boolean ok, String detail) {
        JSONObject o = new JSONObject();
        try {
            o.put("ok", ok);
            o.put("detail", detail);
        } catch (Exception ignored) {}
        return o;
    }
}
