/*
 * Updraft core - the shared brain.
 *
 * This file is byte-identical in the Windows build and the Android build.
 * It has no DOM, no network and no platform calls: it turns a spoken or typed
 * sentence in Arabic or English into a plan of steps, and explains the plan
 * back to the user. The shell (Go on Windows, Java on Android) only executes.
 *
 * License: MIT
 */
(function (root, factory) {
  var core = factory();
  if (typeof module === 'object' && module.exports) module.exports = core;
  root.UpdraftCore = core;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var VERSION = '0.1.0';

  /* ------------------------------------------------------------------ */
  /* Text normalisation                                                  */
  /* ------------------------------------------------------------------ */

  var AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
  var FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

  function normalize(input) {
    if (!input) return '';
    var s = String(input);

    // Arabic-Indic and Persian digits -> ASCII digits.
    s = s.replace(/[٠-٩]/g, function (d) { return String(AR_DIGITS.indexOf(d)); });
    s = s.replace(/[۰-۹]/g, function (d) { return String(FA_DIGITS.indexOf(d)); });

    // Tashkeel, tatweel and Arabic punctuation.
    s = s.replace(/[\u064B-\u065F\u0670\u0640]/g, '');
    s = s.replace(/\u061F/g, '?').replace(/\u060C/g, ',').replace(/\u061B/g, ';');

    // Letter variants that people type interchangeably.
    s = s.replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي');

    // Collapse whitespace and drop surrounding punctuation.
    s = s.replace(/[«»"'“”]/g, ' ').replace(/\s+/g, ' ').trim();
    return s;
  }

  function lower(s) { return normalize(s).toLowerCase(); }

  function detectLang(raw) {
    var s = String(raw || '');
    if (/[\u0600-\u06FF]/.test(s)) return 'ar';
    return 'en';
  }

  /* ------------------------------------------------------------------ */
  /* Known places                                                        */
  /* ------------------------------------------------------------------ */

  // A name people say -> a URL. Keep it short and obviously useful.
  var SITES = [
    { names: ['youtube', 'يوتيوب', 'يوتیوب', 'يوتوب'], url: 'https://www.youtube.com' },
    { names: ['google', 'جوجل', 'جووجل'], url: 'https://www.google.com' },
    { names: ['github', 'جيت هاب', 'جيتهاب', 'جيت هب'], url: 'https://github.com' },
    { names: ['gmail', 'جيميل', 'الجيميل', 'ايميل', 'الايميل'], url: 'https://mail.google.com' },
    { names: ['whatsapp web', 'واتس ويب', 'واتساب ويب', 'واتس اب ويب'], url: 'https://web.whatsapp.com' },
    { names: ['whatsapp', 'واتساب', 'واتس اب', 'واتس'], url: 'https://web.whatsapp.com' },
    { names: ['telegram web', 'تليجرام ويب'], url: 'https://web.telegram.org' },
    { names: ['telegram', 'تليجرام', 'تلجرام', 'تليغرام'], url: 'https://web.telegram.org' },
    { names: ['facebook', 'فيسبوك', 'فيس بوك'], url: 'https://www.facebook.com' },
    { names: ['instagram', 'انستجرام', 'انستقرام', 'انستا'], url: 'https://www.instagram.com' },
    { names: ['twitter', 'تويتر', 'x'], url: 'https://x.com' },
    { names: ['tiktok', 'تيك توك', 'تيكتوك'], url: 'https://www.tiktok.com' },
    { names: ['netflix', 'نتفليكس'], url: 'https://www.netflix.com' },
    { names: ['spotify', 'سبوتيفاي', 'سبوتيفى'], url: 'https://open.spotify.com' },
    { names: ['chatgpt', 'شات جي بي تي', 'شاتجيبيتي'], url: 'https://chatgpt.com' },
    { names: ['maps', 'خرايط', 'خرائط', 'جوجل ماب', 'جوجل مابس'], url: 'https://maps.google.com' },
    { names: ['wikipedia', 'ويكيبيديا'], url: 'https://ar.wikipedia.org' },
    { names: ['amazon', 'امازون'], url: 'https://www.amazon.com' },
    { names: ['linkedin', 'لينكد ان', 'لينكدان'], url: 'https://www.linkedin.com' },
    { names: ['drive', 'جوجل درايف', 'درايف'], url: 'https://drive.google.com' },
    { names: ['calendar', 'kalender', 'التقويم', 'جوجل كالندر', 'كالندر'], url: 'https://calendar.google.com' },
    { names: ['translate', 'ترجمه', 'جوجل ترانسليت'], url: 'https://translate.google.com' }
  ];

  function bareName(s) { return lower(s).replace(/^ال/, '').replace(/\s+/g, ' ').trim(); }

  function findSite(name) {
    var n = bareName(name);
    for (var i = 0; i < SITES.length; i++) {
      for (var j = 0; j < SITES[i].names.length; j++) {
        if (n === bareName(SITES[i].names[j])) return SITES[i];
      }
    }
    return null;
  }

  function looksLikeUrl(text) {
    var s = text.trim().replace(/^["']|["']$/g, '');
    if (/^(https?|mailto|tel):/i.test(s)) return s;
    // A bare domain with a real-looking TLD, e.g. example.com/path
    if (/^[a-z0-9][a-z0-9-]*(\.[a-z0-9-]+)+(\/\S*)?$/i.test(s) && /\.[a-z]{2,}/i.test(s)) {
      return 'https://' + s;
    }
    return null;
  }

  /* ------------------------------------------------------------------ */
  /* Keys                                                               */
  /* ------------------------------------------------------------------ */

  var KEY_ALIASES = {
    'enter': 'Enter', 'return': 'Enter', 'انتر': 'Enter', 'انترو': 'Enter', 'ادخال': 'Enter',
    'space': 'Space', 'مسافه': 'Space', 'مسافة': 'Space',
    'tab': 'Tab', 'تاب': 'Tab',
    'escape': 'Escape', 'esc': 'Escape', 'اسكيب': 'Escape', 'خروج': 'Escape', 'الغاء': 'Escape',
    'backspace': 'Backspace', 'باك': 'Backspace', 'مسح': 'Backspace',
    'delete': 'Delete', 'دليت': 'Delete', 'حذف': 'Delete',
    'up': 'Up', 'فوق': 'Up', 'لاعلى': 'Up',
    'down': 'Down', 'تحت': 'Down', 'لتحت': 'Down',
    'left': 'Left', 'شمال': 'Left', 'يسار': 'Left',
    'right': 'Right', 'يمين': 'Right',
    'home': 'Home', 'end': 'End',
    'ctrl': 'Ctrl', 'control': 'Ctrl', 'كنترول': 'Ctrl', 'كونترول': 'Ctrl', 'كترل': 'Ctrl',
    'shift': 'Shift', 'شيفت': 'Shift',
    'alt': 'Alt', 'الت': 'Alt',
    'win': 'Win', 'windows': 'Win', 'ويندوز': 'Win',
    'f1': 'F1', 'f2': 'F2', 'f3': 'F3', 'f4': 'F4', 'f5': 'F5', 'f6': 'F6',
    'f7': 'F7', 'f8': 'F8', 'f9': 'F9', 'f10': 'F10', 'f11': 'F11', 'f12': 'F12'
  };

  function parseKeys(raw) {
    var parts = normalize(raw).replace(/\+/g, ' ').split(/[\s,]+/).filter(Boolean);
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i].toLowerCase();
      var k = KEY_ALIASES[p];
      if (!k && p.length === 1) k = p.toUpperCase();
      if (!k) return null;
      out.push(k);
    }
    return out.length ? out : null;
  }

  /* ------------------------------------------------------------------ */
  /* Plans                                                              */
  /* ------------------------------------------------------------------ */

  function step(action, args, label) {
    return { action: action, args: args || {}, label: label || '' };
  }

  function ok(lang, intent, steps, opts) {
    opts = opts || {};
    return {
      ok: true,
      lang: lang,
      intent: intent,
      steps: steps,
      needsConfirm: !!opts.needsConfirm,
      reason: opts.reason || ''
    };
  }

  function fail(lang, code) {
    return { ok: false, lang: lang, code: code, steps: [], needsConfirm: false };
  }

  // Risky actions ask first. Same rule on both platforms.
  var RISKY = { call: true, whatsapp: true };

  function stripQuotes(s) {
    return String(s || '').trim().replace(/^["'«»]+/, '').replace(/["'«»]+$/, '').trim();
  }

  /* ------------------------------------------------------------------ */
  /* The parser                                                          */
  /* ------------------------------------------------------------------ */

  // Ordered rules. Each rule gets the normalised, lowercased text plus the
  // original, and returns a plan or null.
  var RULES = [
    // --- help / stop -------------------------------------------------
    function help(t, raw, lang) {
      if (/^(help|what can you do|commands|المساعده|مساعده|بتعرف تعمل ايه|بتعمل ايه|ايه اللي تعرفه|الاوامر)$/.test(t)) {
        return ok(lang, 'help', [step('help', {}, lang === 'ar' ? 'اعرض الأوامر' : 'Show commands')]);
      }
      return null;
    },
    function stop(t, raw, lang) {
      if (/^(stop|halt|abort|قف|توقف|اسكت|بس|كفايه|خلص)$/.test(t)) {
        return ok(lang, 'stop', [step('stop', {}, lang === 'ar' ? 'إيقاف' : 'Stop')]);
      }
      return null;
    },

    // --- whatsapp (risky, drafts only) --------------------------------
    function whatsapp(t, raw, lang) {
      // "ابعت واتساب لـ 01012345678 تمام" / "send whatsapp to +20... hi"
      var m = raw.match(/^\s*(?:ابعت|أبعت|ارسل|أرسل|send)\s+(?:رسالة\s+|رساله\s+)?(?:واتساب|واتس اب|واتس|whatsapp)\s*(?:لـ|ل|إلى|الي|to)?\s*([\s\S]*)$/i);
      if (!m) return null;
      var rest = m[1].trim();
      var num = rest.match(/(\+?\d[\d\s\-]{6,})/);
      if (!num) return fail(lang, 'need_number');
      var number = num[1].replace(/[\s\-]/g, '');
      var text = stripQuotes(rest.replace(num[0], ''));
      return ok(lang, 'whatsapp', [
        step('whatsapp', { number: number, text: text },
          (lang === 'ar' ? 'افتح واتساب على ' + number : 'Open WhatsApp for ' + number) +
          (text ? (lang === 'ar' ? ' برسالة جاهزة (مش هيتبعت لوحده)' : ' with a draft (never sent for you)') : ''))
      ], { needsConfirm: true, reason: lang === 'ar' ? 'هيفتح المحادثة ويسيب الرسالة جاهزة، مش هيبعت لوحده' : 'It opens the chat with the message ready. It never sends by itself' });
    },

    // --- call ---------------------------------------------------------
    function call(t, raw, lang) {
      var m = t.match(/^(?:كلم|اتصل|call|dial)\s*(?:ب|على|with|to)?\s*(.*)$/);
      if (!m) return null;
      var digits = m[1].replace(/[^\d+]/g, '');
      if (digits.length < 5) return fail(lang, 'need_number');
      return ok(lang, 'call', [
        step('call', { number: digits }, lang === 'ar' ? 'افتح لوحة الاتصال بـ ' + digits : 'Open the dialer with ' + digits)
      ], { needsConfirm: true, reason: lang === 'ar' ? 'هيفتح لوحة الاتصال، مش هيتصل لوحده' : 'Opens the dialer. It does not place the call' });
    },

    // --- search -------------------------------------------------------
    function search(t, raw, lang) {
      var q = null;
      var m;
      // Read the query from the raw text so the user's own letters survive.
      if ((m = raw.match(/^\s*(?:دوّر|دور|ابحث|بحث|ابحثلي|فتش)\s*(?:على|علي|عن|لي|ليا|من)?\s*([\s\S]*)$/i))) q = m[1];
      else if ((m = raw.match(/^\s*(?:search|look up|google|find)\s*(?:for)?\s*([\s\S]*)$/i))) q = m[1];
      if (q === null) return null;
      q = stripQuotes(q);
      if (!q) return fail(lang, 'need_query');
      return ok(lang, 'web_search', [
        step('web_search', { query: q }, lang === 'ar' ? 'ابحث على جوجل عن: ' + q : 'Search Google for: ' + q)
      ]);
    },

    // --- youtube ------------------------------------------------------
    function youtube(t, raw, lang) {
      var m;
      if ((m = raw.match(/^\s*(?:شغل|شغّل|play)\s+([\s\S]*?)\s*(?:على|علي|في|on)\s*(?:يوتيوب|youtube)\s*$/i))) {
        var q = stripQuotes(m[1]);
        if (!q) return null;
        return ok(lang, 'youtube_search', [
          step('youtube_search', { query: q }, lang === 'ar' ? 'ابحث على يوتيوب عن: ' + q : 'Search YouTube for: ' + q)
        ]);
      }
      if ((m = raw.match(/^\s*(?:يوتيوب|youtube)\s+(?:عن\s+)?([\s\S]+)$/i))) {
        var q2 = stripQuotes(m[1]);
        if (!q2) return null;
        return ok(lang, 'youtube_search', [
          step('youtube_search', { query: q2 }, lang === 'ar' ? 'ابحث على يوتيوب عن: ' + q2 : 'Search YouTube for: ' + q2)
        ]);
      }
      return null;
    },

    // --- screenshot ---------------------------------------------------
    function screenshot(t, raw, lang) {
      if (/^(?:خد|اخد|التقط|صور)\s*(?:لي)?\s*(?:سكرين شوت|سكرينشوت|سكرين|صوره للشاشه|صورة للشاشة)$/.test(t) ||
          /^(?:screenshot|take a screenshot|capture the screen|screen shot)$/.test(t)) {
        return ok(lang, 'screenshot', [step('screenshot', {}, lang === 'ar' ? 'صوّر الشاشة واحفظها' : 'Capture the screen')]);
      }
      return null;
    },

    // --- scroll -------------------------------------------------------
    function scroll(t, raw, lang) {
      if (/^(?:(?:انزل|نزل)(?:\s+تحت)?|تحت|scroll down|page down)\s*(?:شويه|شوية|a bit|a little)?$/.test(t)) {
        return ok(lang, 'scroll', [step('scroll', { dy: -3 }, lang === 'ar' ? 'انزل تحت' : 'Scroll down')]);
      }
      if (/^(?:(?:اطلع|فوق)(?:\s+فوق)?|scroll up|page up)\s*(?:شويه|شوية|a bit|a little)?$/.test(t)) {
        return ok(lang, 'scroll', [step('scroll', { dy: 3 }, lang === 'ar' ? 'اطلع فوق' : 'Scroll up')]);
      }
      return null;
    },

    // --- navigation ---------------------------------------------------
    function nav(t, raw, lang) {
      if (/^(?:ارجع|رجوع|back|go back)$/.test(t)) return ok(lang, 'back', [step('back', {}, lang === 'ar' ? 'ارجع' : 'Back')]);
      if (/^(?:الرئيسيه|الشاشه الرئيسيه|home|go home)$/.test(t)) return ok(lang, 'home', [step('home', {}, lang === 'ar' ? 'الشاشة الرئيسية' : 'Home screen')]);
      return null;
    },

    // --- read screen / tap text (Android) -----------------------------
    function readScreen(t, raw, lang) {
      if (/^(?:اقرا|اقرأ|read)\s*(?:لي)?\s*(?:الشاشه|screen)$/.test(t) ||
          /^(?:ايه اللي علي الشاشه|whats on (?:the )?screen)$/.test(t)) {
        return ok(lang, 'read_screen', [step('read_screen', {}, lang === 'ar' ? 'اقرأ اللي على الشاشة' : 'Read the screen')]);
      }
      return null;
    },
    function tapText(t, raw, lang) {
      var m = t.match(/^(?:دوس|اضغط|click|tap)\s*(?:علي|على|on)?\s+(.+)$/);
      if (!m) return null;
      var target = stripQuotes(m[1]);
      if (!target) return null;
      // "دوس انتر" or "دوس كنترول + C" is a key press, not a tap on a label.
      if (parseKeys(target)) return null;
      return ok(lang, 'tap_text', [step('tap_text', { text: target }, lang === 'ar' ? 'دوس على: ' + target : 'Tap: ' + target)]);
    },

    // --- press keys ---------------------------------------------------
    function press(t, raw, lang) {
      var m = t.match(/^(?:دوس|اضغط|press|hit|اضرب)\s*(?:علي|على|on)?\s+(.+)$/);
      if (!m) return null;
      var keys = parseKeys(m[1]);
      if (!keys) return null;
      return ok(lang, 'press_key', [step('press_key', { keys: keys }, lang === 'ar' ? 'دوس ' + keys.join('+') : 'Press ' + keys.join('+'))]);
    },

    // --- type ---------------------------------------------------------
    function typeText(t, raw, lang) {
      // Use the raw text so the case and punctuation survive.
      if (/^(?:اكتب|اكتبلي|type|write)$/.test(t)) return fail(lang, 'need_text');
      var m = raw.match(/^\s*(?:اكتب|اكتبلي|اكتب لى|type|write)\s*(?:لي|لى)?\s*:?\s*([\s\S]+)$/i);
      if (!m) return null;
      // Keep the user's letters and punctuation, but say "8" for "٨".
      var text = stripQuotes(m[1])
        .replace(/[٠-٩]/g, function (d) { return String(AR_DIGITS.indexOf(d)); })
        .replace(/[۰-۹]/g, function (d) { return String(FA_DIGITS.indexOf(d)); });
      if (!text) return fail(lang, 'need_text');
      return ok(lang, 'type_text', [step('type_text', { text: text }, lang === 'ar' ? 'اكتب: ' + text : 'Type: ' + text)]);
    },

    // --- open ---------------------------------------------------------
    function open(t, raw, lang) {
      var m = raw.match(/^\s*(?:افتح|افتحلي|افتح لى|شغل|open|launch|start)\s*(?:تطبيق|برنامج|app|the)?\s*:?\s*([\s\S]+)$/i);
      if (!m) return null;
      var target = stripQuotes(m[1]);
      if (!target) return fail(lang, 'need_target');

      var url = looksLikeUrl(target);
      if (url) {
        return ok(lang, 'open_url', [step('open_url', { url: url }, lang === 'ar' ? 'افتح ' + url : 'Open ' + url)]);
      }
      var site = findSite(target);
      if (site) {
        return ok(lang, 'open_url', [step('open_url', { url: site.url }, lang === 'ar' ? 'افتح ' + target : 'Open ' + target)]);
      }
      return ok(lang, 'open_app', [step('open_app', { name: target }, lang === 'ar' ? 'افتح تطبيق: ' + target : 'Open app: ' + target)]);
    }
  ];

  function parse(input, options) {
    options = options || {};
    var lang = detectLang(input);
    if (!input || !String(input).trim()) return fail(lang, 'empty');
    var t = lower(input);
    for (var i = 0; i < RULES.length; i++) {
      var plan = RULES[i](t, input, lang);
      if (plan) {
        if (plan.ok && options.capabilities) {
          for (var k = 0; k < plan.steps.length; k++) {
            var a = plan.steps[k].action;
            if (options.capabilities.indexOf(a) === -1) {
              plan.ok = false;
              plan.code = 'unsupported:' + a;
              plan.steps = [];
              break;
            }
          }
        }
        return plan;
      }
    }
    return fail(lang, 'unknown');
  }

  /* ------------------------------------------------------------------ */
  /* Messages                                                           */
  /* ------------------------------------------------------------------ */

  var MESSAGES = {
    empty: { ar: 'اكتب أمر الأول.', en: 'Type a command first.' },
    unknown: { ar: 'مش فاهم الأمر ده لسه. جرّب «مساعدة» تشوف اللي بعرفه.', en: 'I do not know that one yet. Try "help".' },
    need_number: { ar: 'محتاج رقم. مثال: كلم 01012345678', en: 'I need a number, e.g. call 01012345678' },
    need_query: { ar: 'محتاج كلمة أبحث عنها.', en: 'I need something to search for.' },
    need_text: { ar: 'محتاج النص اللي أكتبه.', en: 'I need the text to type.' },
    need_target: { ar: 'محتاج اسم التطبيق أو اللينك.', en: 'I need an app name or a link.' }
  };

  function message(code, lang) {
    if (code && code.indexOf('unsupported:') === 0) {
      var a = code.split(':')[1];
      return lang === 'ar'
        ? 'الأمر ده مش متاح على الجهاز ده (' + a + ').'
        : 'That action is not available on this device (' + a + ').';
    }
    var m = MESSAGES[code] || MESSAGES.unknown;
    return m[lang] || m.en;
  }

  /* ------------------------------------------------------------------ */
  /* Explain a plan in words (used by the UI preview and by tests)      */
  /* ------------------------------------------------------------------ */

  function describe(plan) {
    if (!plan || !plan.ok) return [];
    var lang = plan.lang;
    return plan.steps.map(function (s) {
      switch (s.action) {
        case 'open_url': return lang === 'ar' ? 'فتح اللينك: ' + s.args.url : 'Open: ' + s.args.url;
        case 'open_app': return lang === 'ar' ? 'فتح التطبيق: ' + s.args.name : 'Open app: ' + s.args.name;
        case 'web_search': return lang === 'ar' ? 'بحث جوجل عن: ' + s.args.query : 'Google: ' + s.args.query;
        case 'youtube_search': return lang === 'ar' ? 'بحث يوتيوب عن: ' + s.args.query : 'YouTube: ' + s.args.query;
        case 'type_text': return lang === 'ar' ? 'كتابة: ' + s.args.text : 'Type: ' + s.args.text;
        case 'press_key': return lang === 'ar' ? 'ضغط: ' + s.args.keys.join('+') : 'Press: ' + s.args.keys.join('+');
        case 'screenshot': return lang === 'ar' ? 'تصوير الشاشة' : 'Screenshot';
        case 'scroll': return s.args.dy < 0 ? (lang === 'ar' ? 'نزول لتحت' : 'Scroll down') : (lang === 'ar' ? 'طلوع لفوق' : 'Scroll up');
        case 'back': return lang === 'ar' ? 'رجوع' : 'Back';
        case 'home': return lang === 'ar' ? 'الشاشة الرئيسية' : 'Home';
        case 'call': return lang === 'ar' ? 'فتح الاتصال بـ ' + s.args.number : 'Dial ' + s.args.number;
        case 'whatsapp': return lang === 'ar' ? 'واتساب لـ ' + s.args.number : 'WhatsApp ' + s.args.number;
        case 'tap_text': return lang === 'ar' ? 'ضغط على: ' + s.args.text : 'Tap: ' + s.args.text;
        case 'read_screen': return lang === 'ar' ? 'قراءة الشاشة' : 'Read screen';
        case 'stop': return lang === 'ar' ? 'إيقاف' : 'Stop';
        case 'help': return lang === 'ar' ? 'عرض الأوامر' : 'Show commands';
        default: return s.label || s.action;
      }
    });
  }

  var EXAMPLES = {
    ar: ['افتح يوتيوب', 'دوّر على الطقس في اسكندرية', 'اكتب: تمام، هكون هناك ٨', 'خد سكرين شوت', 'شغل أغنية فيروز على يوتيوب'],
    en: ['open github', 'search for train times', 'type: on my way', 'screenshot', 'scroll down']
  };

  return {
    VERSION: VERSION,
    parse: parse,
    normalize: normalize,
    describe: describe,
    message: message,
    detectLang: detectLang,
    examples: EXAMPLES,
    actions: ['open_url', 'open_app', 'web_search', 'youtube_search', 'type_text', 'press_key',
      'screenshot', 'scroll', 'back', 'home', 'call', 'whatsapp', 'tap_text', 'read_screen', 'stop', 'help'],
    risky: RISKY
  };
});
