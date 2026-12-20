/* Updraft UI - shared by the Windows and Android shells. */
(function () {
  'use strict';

  var Core = window.UpdraftCore;
  var $ = function (id) { return document.getElementById(id); };

  var T = {
    ar: {
      dir: 'rtl', lang: 'ar',
      tagline: 'وكيل صوتي بيفهمك وبيتصرف على جهازك',
      placeholder: 'اكتب أمر…',
      run: 'نفّذ', plan: 'الخطة', nothing: 'لسه مفيش أوامر.',
      listening: 'بسمعك… اتكلم', thinking: 'بشتغل…',
      preview: 'معاينة', done: 'تم', failed: 'فشل', canceled: 'اتلغى',
      confirmYes: 'نفّذ', confirmNo: 'إلغاء',
      foot: 'يعمل بدون مفتاح API · مفيش حاجة بتطلع من جهازك',
      demo: 'وضع المعاينة (من غير تنفيذ)',
      win: 'ويندوز', and: 'أندرويد', web: 'معاينة',
      unsupported: 'الأمر ده مش مدعوم على الجهاز ده',
      voiceNo: 'الصوت مش متاح هنا، اكتب الأمر',
      hint: 'مثال: افتح يوتيوب • دوّر على الطقس • اكتب: جاي بعد ساعة'
    },
    en: {
      dir: 'ltr', lang: 'en',
      tagline: 'A voice agent that understands you and acts on your device',
      placeholder: 'Type a command…',
      run: 'Run', plan: 'Plan', nothing: 'No commands yet.',
      listening: 'Listening… speak', thinking: 'Working…',
      preview: 'preview', done: 'done', failed: 'failed', canceled: 'cancelled',
      confirmYes: 'Run it', confirmNo: 'Cancel',
      foot: 'No API key · nothing leaves your device',
      demo: 'Preview mode (nothing is executed)',
      win: 'Windows', and: 'Android', web: 'preview',
      unsupported: 'That action is not supported on this device',
      voiceNo: 'Voice is not available here, type instead',
      hint: 'Try: open youtube · search for train times · type: on my way'
    }
  };

  var state = {
    lang: 'ar',
    platform: 'web',
    caps: [],
    native: null,       // 'android' | 'http' | null
    pending: null,
    busy: false,
    history: []
  };

  function t(key) { return T[state.lang][key]; }

  /* ---------------- platform detection ---------------- */

  function boot() {
    if (window.UpdraftNative) {
      state.native = 'android';
      state.platform = 'android';
      try { state.caps = JSON.parse(window.UpdraftNative.capabilities()); } catch (e) { state.caps = Core.actions; }
      ready();
      return;
    }
    fetch('/api/info', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (info) {
        state.native = 'http';
        state.platform = info.platform || 'windows';
        state.caps = info.capabilities || Core.actions;
        ready();
      })
      .catch(function () {
        state.native = null;
        state.platform = 'web';
        state.caps = Core.actions;
        ready();
      });
  }

  function ready() {
    var label = state.platform === 'android' ? t('and') : state.platform === 'windows' ? t('win') : t('web');
    var p = $('platform');
    p.textContent = label;
    p.className = 'pill' + (state.native ? ' live' : '');
    $('foot').textContent = t('foot');
    $('tagline').textContent = t('tagline');
    $('hint').textContent = t('hint');
    $('cmd').placeholder = t('placeholder');
    $('run').textContent = t('run');
    $('cmd').focus();
  }

  /* ---------------- language ---------------- */

  function setLang(lang) {
    state.lang = lang;
    var app = $('app');
    app.dir = T[lang].dir;
    app.lang = lang;
    $('langbtn').textContent = lang === 'ar' ? 'EN' : 'ع';
    $('foot').textContent = t('foot');
    $('tagline').textContent = t('tagline');
    $('hint').textContent = t('hint');
    $('cmd').placeholder = t('placeholder');
    $('run').textContent = t('run');
    $('clear').textContent = lang === 'ar' ? 'مسح' : 'Clear';
    $('empty').textContent = t('nothing');
    $('pvtitle').textContent = t('plan');
    $('yes').textContent = t('confirmYes');
    $('no').textContent = t('confirmNo');
    renderChips();
    renderLog();
  }

  /* ---------------- execution ---------------- */

  function execStep(step) {
    return new Promise(function (resolve) {
      try {
        if (state.native === 'android') {
          var raw = window.UpdraftNative.exec(JSON.stringify(step));
          resolve(JSON.parse(raw || '{"ok":false,"detail":"no reply"}'));
          return;
        }
        if (state.native === 'http') {
          fetch('/api/exec', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(step)
          }).then(function (r) { return r.json(); }).then(resolve)
            .catch(function (e) { resolve({ ok: false, detail: String(e) }); });
          return;
        }
        resolve({ ok: true, detail: 'preview: ' + step.action });
      } catch (e) {
        resolve({ ok: false, detail: String(e) });
      }
    });
  }

  function run(plan) {
    state.busy = true;
    $('run').disabled = true;
    var i = 0;
    var results = [];

    function next() {
      if (i >= plan.steps.length) {
        state.busy = false;
        $('run').disabled = false;
        hidePreview();
        addLog(plan, results);
        return;
      }
      var step = plan.steps[i++];
      execStep(step).then(function (res) {
        results.push({ step: step, res: res });
        next();
      });
    }
    next();
  }

  function submit(text) {
    var plan = Core.parse(text, { capabilities: state.caps });
    if (!plan.ok) {
      toast(Core.message(plan.code, state.lang));
      return;
    }
    if (plan.needsConfirm) {
      state.pending = plan;
      showPreview(plan, true);
      return;
    }
    run(plan);
  }

  /* ---------------- rendering ---------------- */

  function showPreview(plan, ask) {
    var lines = Core.describe(plan);
    $('pvintent').textContent = plan.intent;
    $('pvsteps').innerHTML = '';
    lines.forEach(function (line) {
      var li = document.createElement('li');
      li.textContent = line;
      $('pvsteps').appendChild(li);
    });
    $('pvreason').textContent = ask ? plan.reason : '';
    $('pvconfirm').className = ask ? 'confirm' : 'confirm hidden';
    $('preview').className = 'card';
  }

  function hidePreview() {
    $('preview').className = 'card hidden';
    state.pending = null;
  }

  function addLog(plan, results) {
    var entry = {
      at: new Date().toISOString(),
      text: plan.steps.map(function (s) { return s.label; }).join(' · '),
      ok: results.every(function (r) { return r.res.ok; }),
      detail: results.map(function (r) { return r.res.detail; }).filter(Boolean).join(' / ')
    };
    state.history.unshift(entry);
    state.history = state.history.slice(0, 30);
    try { localStorage.setItem('updraft.history', JSON.stringify(state.history)); } catch (e) {}
    renderLog();
  }

  function renderLog() {
    var ul = $('log');
    ul.innerHTML = '';
    $('empty').className = state.history.length ? 'muted hidden' : 'muted';
    state.history.forEach(function (h) {
      var li = document.createElement('li');
      var mark = document.createElement('span');
      mark.className = h.ok ? 'ok' : 'bad';
      mark.textContent = h.ok ? '✓' : '✕';
      var what = document.createElement('span');
      what.className = 'what';
      what.textContent = h.text + (h.ok ? '' : ' — ' + h.detail);
      var when = document.createElement('span');
      when.className = 'when';
      var d = new Date(h.at);
      when.textContent = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
      li.appendChild(mark);
      li.appendChild(what);
      li.appendChild(when);
      ul.appendChild(li);
    });
  }

  function renderChips() {
    var box = $('chips');
    box.innerHTML = '';
    Core.examples[state.lang].forEach(function (ex) {
      var b = document.createElement('button');
      b.textContent = ex;
      b.onclick = function () { $('cmd').value = ex; submit(ex); };
      box.appendChild(b);
    });
  }

  var toastTimer = null;
  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.className = 'toast';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = 'toast hidden'; }, 3200);
  }

  /* ---------------- voice ---------------- */

  var recog = null;
  var listening = false;

  function setListening(on) {
    listening = on;
    $('mic').className = on ? 'mic listening' : 'mic';
    if (on) toast(t('listening'));
  }

  function startVoice() {
    if (state.native === 'android') {
      setListening(true);
      window.UpdraftNative.startVoice(state.lang);
      return;
    }
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { toast(t('voiceNo')); return; }
    if (listening && recog) { recog.stop(); return; }
    recog = new SR();
    recog.lang = state.lang === 'ar' ? 'ar-EG' : 'en-US';
    recog.interimResults = false;
    recog.maxAlternatives = 1;
    recog.onresult = function (e) {
      var text = e.results[0][0].transcript;
      $('cmd').value = text;
      submit(text);
    };
    recog.onerror = function () { setListening(false); toast(t('voiceNo')); };
    recog.onend = function () { setListening(false); };
    setListening(true);
    recog.start();
  }

  // Called by the Android shell when speech recognition finishes.
  window.onUpdraftVoice = function (text, isFinal) {
    setListening(false);
    if (!isFinal) return;
    if (!text) { toast(t('voiceNo')); return; }
    $('cmd').value = text;
    submit(text);
  };

  /* ---------------- wiring ---------------- */

  $('run').onclick = function () {
    var v = $('cmd').value.trim();
    if (!v) { toast(t('nothing')); return; }
    submit(v);
    $('cmd').value = '';
  };
  $('cmd').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { $('run').click(); }
  });
  $('mic').onclick = startVoice;
  $('yes').onclick = function () {
    if (state.pending) { var p = state.pending; hidePreview(); run(p); }
  };
  $('no').onclick = function () { hidePreview(); toast(t('canceled')); };
  $('clear').onclick = function () {
    state.history = [];
    try { localStorage.removeItem('updraft.history'); } catch (e) {}
    renderLog();
  };
  $('langbtn').onclick = function () { setLang(state.lang === 'ar' ? 'en' : 'ar'); };

  try {
    var saved = JSON.parse(localStorage.getItem('updraft.history') || '[]');
    if (Array.isArray(saved)) state.history = saved;
  } catch (e) {}

  setLang('ar');
  renderLog();
  boot();

  // Deep link: index.html#cmd=افتح%20يوتيوب runs that command on open.
  if (location.hash.indexOf('#cmd=') === 0) {
    var preset = decodeURIComponent(location.hash.slice(5));
    if (preset) {
      $('cmd').value = preset;
      setTimeout(function () { $('run').click(); }, 350);
    }
  }
})();
