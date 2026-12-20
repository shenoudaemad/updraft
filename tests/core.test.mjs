import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Core = require('../core/updraft-core.js');

function plan(text, caps) {
  return Core.parse(text, caps ? { capabilities: caps } : undefined);
}

test('normalisation folds Arabic letter variants and digits', () => {
  assert.equal(Core.normalize('إفتح  يوتيوب'), 'افتح يوتيوب');
  assert.equal(Core.normalize('اكتب ١٢٣'), 'اكتب 123');
  assert.equal(Core.normalize('مدرسة'), 'مدرسه');
});

test('language detection', () => {
  assert.equal(Core.detectLang('افتح يوتيوب'), 'ar');
  assert.equal(Core.detectLang('open youtube'), 'en');
});

const cases = [
  // --- opening things ------------------------------------------------
  ['افتح يوتيوب', 'open_url', { url: 'https://www.youtube.com' }],
  ['افتح جوجل', 'open_url', { url: 'https://www.google.com' }],
  ['افتح جيت هاب', 'open_url', { url: 'https://github.com' }],
  ['open youtube', 'open_url', { url: 'https://www.youtube.com' }],
  ['افتح example.com', 'open_url', { url: 'https://example.com' }],
  ['open https://news.ycombinator.com', 'open_url', { url: 'https://news.ycombinator.com' }],
  ['افتح الكالندر', 'open_url', { url: 'https://calendar.google.com' }],
  ['افتح كروم', 'open_app', { name: 'كروم' }],
  ['open notepad', 'open_app', { name: 'notepad' }],
  ['شغل السبوتيفاي', 'open_url', { url: 'https://open.spotify.com' }],

  // --- searching -----------------------------------------------------
  ['دوّر على الطقس في اسكندرية', 'web_search', { query: 'الطقس في اسكندرية' }],
  ['ابحث عن اسعار الذهب', 'web_search', { query: 'اسعار الذهب' }],
  ['search for train times', 'web_search', { query: 'train times' }],
  ['google cheap flights', 'web_search', { query: 'cheap flights' }],
  ['شغل أغنية فيروز على يوتيوب', 'youtube_search', { query: 'أغنية فيروز' }],
  ['youtube lofi beats', 'youtube_search', { query: 'lofi beats' }],

  // --- typing and keys ----------------------------------------------
  ['اكتب: تمام، هكون هناك ٨', 'type_text', { text: 'تمام، هكون هناك 8' }],
  ['type: on my way', 'type_text', { text: 'on my way' }],
  ['دوس انتر', 'press_key', { keys: ['Enter'] }],
  ['press ctrl+shift+t', 'press_key', { keys: ['Ctrl', 'Shift', 'T'] }],
  ['دوس كنترول + C', 'press_key', { keys: ['Ctrl', 'C'] }],
  ['اضغط esc', 'press_key', { keys: ['Escape'] }],

  // --- device --------------------------------------------------------
  ['خد سكرين شوت', 'screenshot', {}],
  ['screenshot', 'screenshot', {}],
  ['انزل تحت', 'scroll', { dy: -3 }],
  ['اطلع فوق', 'scroll', { dy: 3 }],
  ['ارجع', 'back', {}],
  ['help', 'help', {}],
  ['مساعدة', 'help', {}]
];

for (const [text, intent, args] of cases) {
  test(`parse: ${text}`, () => {
    const p = plan(text);
    assert.equal(p.ok, true, `expected a plan for "${text}"`);
    assert.equal(p.intent, intent);
    if (Object.keys(args).length) {
      for (const [k, v] of Object.entries(args)) {
        assert.deepEqual(p.steps[0].args[k], v, `${text} -> ${k}`);
      }
    }
  });
}

test('risky actions ask before they run', () => {
  const wa = plan('ابعت واتساب لـ 01012345678 أنا جاي بعد ساعة');
  assert.equal(wa.ok, true);
  assert.equal(wa.intent, 'whatsapp');
  assert.equal(wa.needsConfirm, true);
  assert.equal(wa.steps[0].args.number, '01012345678');
  assert.equal(wa.steps[0].args.text, 'أنا جاي بعد ساعة');

  const call = plan('كلم ٠١٠١٢٣٤٥٦٧٨');
  assert.equal(call.intent, 'call');
  assert.equal(call.needsConfirm, true);
  assert.equal(call.steps[0].args.number, '01012345678');

  assert.equal(plan('افتح يوتيوب').needsConfirm, false);
});

test('missing details are reported, not guessed', () => {
  assert.equal(plan('كلم').code, 'need_number');
  assert.equal(plan('ابعت واتساب لـ أحمد').code, 'need_number');
  assert.equal(plan('اكتب').code, 'need_text');
});

test('unknown input does not invent a plan', () => {
  const p = plan('اعمل لي قهوة');
  assert.equal(p.ok, false);
  assert.equal(p.code, 'unknown');
});

test('capabilities gate platform-only actions', () => {
  const win = ['open_url', 'open_app', 'web_search', 'youtube_search', 'type_text', 'press_key', 'screenshot', 'scroll', 'help'];
  const tap = plan('دوس على كلمة موافق', win);
  assert.equal(tap.ok, false);
  assert.equal(tap.code, 'unsupported:tap_text');

  const android = win.concat(['tap_text', 'read_screen', 'back', 'home', 'call', 'whatsapp']);
  assert.equal(plan('دوس على كلمة موافق', android).ok, true);
});

test('describe speaks the plan in the user language', () => {
  const p = plan('افتح يوتيوب');
  assert.deepEqual(Core.describe(p), ['فتح اللينك: https://www.youtube.com']);
  const e = plan('open github');
  assert.deepEqual(Core.describe(e), ['Open: https://github.com']);
});

test('empty input is rejected', () => {
  assert.equal(plan('   ').code, 'empty');
});
