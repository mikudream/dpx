// Run with: node test-web.cjs (no dependencies or device required).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, 'src/webroot/index.html'), 'utf8');
const script = new vm.Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
assert.ok(!html.includes('innerHTML'));
assert.match(html, /prefers-color-scheme:dark/);
assert.match(html, /role="log" aria-live="polite"/);
assert.equal((html.match(/<details /g) || []).length, 2);
const els = {}, timers = new Map(), calls = [], toasts = [];
function el() {
  return {
    children: [], attrs: {}, disabled: false,
    classList: {toggle() {}, remove() {}, add() {}},
    set textContent(t) { this.text = String(t); this.children = []; },
    get textContent() { return (this.text || '') + this.children.map(x => x.textContent).join(''); },
    append(...items) { this.children.push(...items); },
    appendChild(item) { this.children.push(item); return item; },
    setAttribute(k, v) { this.attrs[k] = v; },
    focus() { this.focused = true; },
    querySelectorAll(selector) {
      const all = this.children.flatMap(x => [x, ...x.querySelectorAll('*')]);
      if (selector === '*') return all;
      if (selector === '[aria-pressed="true"]') return all.filter(x => x.attrs['aria-pressed'] === 'true');
      const wanted = selector.split(',').map(s => s.trim().replace(/^\./, ''));
      return all.filter(x => wanted.includes(x.className));
    },
    querySelector(s) { return this.querySelectorAll(s)[0]; }
  };
}
const sandbox = {
  document: {
    getElementById: id => els[id] ||= el(), createElement: el, body: el(),
    querySelectorAll: s => els.list ? els.list.querySelectorAll(s) : []
  },
  setTimeout(fn, ms) { assert.equal(ms, 90000); const id = {}; timers.set(id, fn); return id; },
  clearTimeout(id) { timers.delete(id); },
  window: { ksu: {
    exec(cmd, opts, cb) {
      assert.ok(cmd.startsWith('sh /data/adb/modules/dpx/'));
      assert.equal(opts, '{}'); calls.push({cmd, cb});
    },
    toast(t) { toasts.push(t); }
  } }
};
const finish = (i, errno = 0, stdout = '', stderr = '') => {
  assert.equal(typeof sandbox.window[calls[i].cb], 'function');
  sandbox.window[calls[i].cb](errno, stdout, stderr);
};
const next = () => new Promise(resolve => setImmediate(resolve));
const modes = (hold = false, current = true) => '#LINK 4 5400 17280 600 576 24\n#CURRENT <svg>\n#HOLD ' + (hold ? 'on' : 'off') + '\n#MODE 1920 1080 120 297000 24 1 ' + (current ? '1' : '0') + '\n#MODE 1280 720 60 74250 24 1 0\n#MODE 1 2 3 4 32 1 0';
function loadAt(i, {state = 'auto 1 0', noDisplay = false, hold = false, current = true, paceError = false} = {}) {
  assert.equal(calls.length, i + 4, 'four concurrent read-only queries');
  assert.match(calls[i].cmd, /bin\/modes.sh$/);
  assert.match(calls[i + 1].cmd, /bin\/diag.sh$/);
  assert.match(calls[i + 2].cmd, /dpxctl.sh selfcheck$/);
  assert.match(calls[i + 3].cmd, /pace120.sh ui-state$/);
  finish(i, noDisplay ? 1 : 0, noDisplay ? '#ERROR <img src=x>\n#ERROR no_display' : modes(hold, current));
  finish(i + 1, noDisplay ? 1 : 0, noDisplay ? '#ERROR no_display' : '#LINK 4 540000 17280 720000 576000\n#DOCK 600000\n#LIMIT 扩展坞HDMI 600000');
  finish(i + 2, 0, 'DRM <img src=x>\nSF readout');
  finish(i + 3, paceError ? 1 : 0, paceError ? '' : '#PACE120 ' + state, paceError ? 'read failed' : '');
}
async function reload(options) {
  const i = calls.length, p = els.reload.onclick(); loadAt(i, options); await p;
}
async function paceOperation(value, result, options) {
  const i = calls.length, p = els['pace-' + value].onclick();
  assert.match(calls[i].cmd, new RegExp('dpxctl\\.sh pace120 ' + value + '$'));
  assert.ok(els['pace-on'].disabled && els['pace-off'].disabled);
  assert.ok(els['pace-pref-on'].disabled && els['pace-pref-off'].disabled);
  await els['pace-on'].onclick(); await els['pace-off'].onclick();
  await els['pace-pref-on'].onclick(); await els['pace-pref-off'].onclick();
  assert.equal(calls.length, i + 1, 'busy rejects duplicate commands');
  finish(i, ...result); await next(); loadAt(i + 1, options); await p;
}
async function preferenceOperation(value, options, result = [0, 'saved', '']) {
  const i = calls.length, p = els['pace-pref-' + value].onclick();
  assert.match(calls[i].cmd, new RegExp('dpxctl\\.sh pace120 preference ' + value + '$'));
  for (const id of ['pace-on', 'pace-off', 'pace-pref-on', 'pace-pref-off']) {
    assert.ok(els[id].disabled, id + ' disabled while busy');
    await els[id].onclick();
  }
  assert.equal(calls.length, i + 1, 'busy rejects all pace commands');
  finish(i, ...result); await next(); loadAt(i + 1, options); await p;
}
(async () => {
  script.runInNewContext(sandbox);
  assert.ok(els.reload.disabled);
  await els.reload.onclick(); assert.equal(calls.length, 4);
  loadAt(0, {noDisplay: true, state: 'unknown 0 1'}); await next();
  assert.match(els.info.textContent, /未检测到外接显示器/);
  assert.equal(els.cnt.textContent, '-');
  assert.match(els.real.textContent, /SF readout/);
  assert.ok(els['pace-on'].disabled);
  assert.equal(els['pace-off'].disabled, false, 'unknown + owned permits cleanup without screen');
  assert.equal(calls.length, 4, 'never automatically enables');
  await paceOperation('off', [0, '已清理记录', ''], {noDisplay: true, state: 'auto 0 0'});
  assert.ok(els['pace-off'].disabled);
  await reload({});
  assert.equal(els.cnt.textContent, '2 个可用');
  assert.match(els.info.textContent, /<svg>/);
  assert.match(els.verdict.textContent, /配置假设/);
  assert.match(els.apply.textContent, /启动保持/);
  assert.equal(els.apply.disabled, false, 'current mode can start holding');
  const i = calls.length, applying = els.apply.onclick();
  assert.match(calls[i].cmd, /action.sh 1920 1080 120 24$/);
  finish(i, 0, 'holding'); await next(); loadAt(i + 1, {hold: true}); await applying;
  assert.ok(els.apply.disabled, 'already holding current mode is disabled');
  await paceOperation('on', [0, 'enabled', ''], {hold: true, state: 'on 0 1'});
  assert.match(els['pace-off'].textContent, /撤销/);
  await paceOperation('off', [1, '', 'off failed'], {hold: true, state: 'unknown 0 1'});
  assert.match(els.out.textContent, /退出码 1/);
  assert.match(toasts.at(-1), /失败/);
  assert.match(els['pace-off'].textContent, /清理模块记录/);
  for (const state of ['other 1 0', 'unknown 1 0', 'on 1 0', 'auto 0 0']) {
    await reload({state});
    assert.ok(els['pace-on'].disabled, state);
    const n = calls.length; await els['pace-on'].onclick(); assert.equal(calls.length, n);
  }
  await reload({state: 'other 0 1', noDisplay: true});
  assert.equal(els['pace-off'].disabled, false);
  await paceOperation('off', [0, '只清理模块记录', ''], {state: 'other 0 0', noDisplay: true});
  assert.match(els['pace-state'].textContent, /其他覆盖/);
  await reload({state: 'unknown 0 0 0 0', noDisplay: true});
  assert.match(els['pace-pref'].textContent, /偏好：关闭/);
  assert.equal(els['pace-pref-on'].disabled, false, 'readable unknown permits disconnected preference save');
  await preferenceOperation('on', {state: 'auto 0 0 1 0', noDisplay: true});
  assert.match(els['pace-pref'].textContent, /偏好：开启/);
  assert.match(els['pace-state'].textContent, /请先进入外屏保持/);
  await reload({state: 'unknown 0 0 1 0', noDisplay: true});
  assert.equal(els['pace-pref-off'].disabled, false, 'unknown actual state permits disabling saved preference');
  await preferenceOperation('off', {state: 'auto 0 0 0 0', noDisplay: true});
  assert.match(els['pace-pref'].textContent, /偏好：关闭/);
  await reload({state: 'auto 1 0 0 0', hold: true});
  await preferenceOperation('on', {state: 'on 0 1 1 0', hold: true});
  assert.match(els['pace-state'].textContent, /实际状态：DPX 绕行已启用/);
  assert.match(els['pace-pref'].textContent, /偏好：开启/);
  assert.match(els['pace-off'].textContent, /暂停本次保持/);
  await paceOperation('off', [0, 'paused', ''], {state: 'auto 1 0 1 1', hold: true});
  assert.match(els['pace-pref'].textContent, /开启.*本次保持已暂停/);
  assert.match(els['pace-state'].textContent, /自动调度/);
  assert.equal(els['pace-off'].disabled, false, 'preference and ready allow pause without owned record');
  await paceOperation('off', [0, 'still paused', ''], {state: 'auto 1 0 1 1', hold: true});
  await preferenceOperation('on', {state: 'on 0 1 1 0', hold: true});
  assert.doesNotMatch(els['pace-pref'].textContent, /已暂停/);
  await reload({state: 'auto 1 0', hold: true});
  assert.match(els['pace-pref'].textContent, /偏好：关闭/, 'legacy three fields default preference off');
  assert.doesNotMatch(els['pace-pref'].textContent, /已暂停/);
  assert.match(els['pace-pref'].textContent, /旧版后端不支持修改/);
  assert.ok(els['pace-pref-on'].disabled && els['pace-pref-off'].disabled);
  const legacyCalls = calls.length;
  await els['pace-pref-on'].onclick(); await els['pace-pref-off'].onclick();
  assert.equal(calls.length, legacyCalls, 'legacy backend rejects new preference commands');
  for (const options of [{paceError: true}, {state: 'nonsense 1 1'}, {state: 'auto 1 0 1'}, {state: 'auto 1 0 2 0'}]) {
    await reload(options);
    assert.match(els['pace-state'].textContent, /读取失败.*状态未知/);
    assert.match(els['pace-pref'].textContent, /读取失败/);
    const n = calls.length;
    for (const id of ['pace-on', 'pace-off', 'pace-pref-on', 'pace-pref-off']) {
      assert.ok(els[id].disabled);
      await els[id].onclick();
    }
    assert.equal(calls.length, n, 'failed reads forbid mutations');
  }
  await reload({});
  const modeButtons = els.list.querySelectorAll('.mode-button');
  modeButtons[1].onclick(); assert.match(els.apply.textContent, /1280/);
  await reload({}); assert.match(els.apply.textContent, /1280/, 'refresh preserves available selection');
  await reload({noDisplay: true});
  assert.ok(els.apply.disabled); assert.equal(els.cnt.textContent, '-');
  assert.match(els.list.textContent, /没有装得下的模式/);
  const selfIndex = calls.length, self = els.selfcheck.onclick();
  finish(selfIndex, 0, 'DRM <img src=x>\nSF'); await self;
  assert.equal(els.out.textContent, 'DRM <img src=x>\nSF');
  await reload({hold: true, state: 'on 0 1 1 0'});
  const stopIndex = calls.length, stop = els.stop.onclick();
  assert.match(calls[stopIndex].cmd, /action.sh stop$/);
  finish(stopIndex, 1, '✓ 切换成功', 'failed'); await next(); loadAt(stopIndex + 1, {}); await stop;
  assert.match(els.out.textContent, /退出码 1/);
  async function failedAction(id, options, thrown = false) {
    await reload({hold: true, state: 'on 0 1 1 0'});
    if (id === 'apply') els.list.querySelectorAll('.mode-button')[1].onclick();
    const index = calls.length, toastCount = toasts.length;
    const originalExec = sandbox.window.ksu.exec;
    if (thrown) sandbox.window.ksu.exec = (...args) => {
      originalExec(...args);
      throw new Error('bridge exploded');
    };
    const pending = els[id].onclick();
    sandbox.window.ksu.exec = originalExec;
    assert.equal(calls.length, index + 1);
    assert.match(calls[index].cmd, id === 'stop' ? /action.sh stop$/ : /action.sh 1280 720 60 24$/);
    if (!thrown) for (const fn of [...timers.values()]) fn();
    await next();
    assert.equal(calls.length, index + 5, 'mutation callback failure automatically starts four read-only queries');
    assert.match(els.out.textContent, thrown ? /bridge exploded/ : /90 秒.*命令可能仍在运行/);
    assert.equal(toasts.length, toastCount, 'unknown mutation result never reports success');
    for (const key of ['reload', 'stop', 'apply', 'selfcheck', 'pace-on', 'pace-off', 'pace-pref-on', 'pace-pref-off']) {
      assert.ok(els[key].disabled, key + ' busy during recovery');
      await els[key].onclick();
    }
    assert.equal(calls.length, index + 5, 'pending refresh blocks duplicate actions');
    assert.equal(els.list.querySelectorAll('.mode-button').length, 0, 'old modes removed immediately');
    if (options) {
      loadAt(index + 1, options);
    } else {
      for (const fn of [...timers.values()]) fn();
    }
    await pending;
    assert.equal(calls.length, index + 5, 'read timeouts never repeat automatic refresh');
    assert.match(els.out.textContent, thrown ? /bridge exploded/ : /90 秒.*命令可能仍在运行/, 'original command error preserved');
    assert.equal(els.reload.disabled, false);
    if (!options) {
      assert.match(els.info.textContent, /状态未知.*90 秒/);
      assert.match(els['pace-state'].textContent, /读取失败.*状态未知/);
      assert.equal(els.stop.disabled, false, 'stop remains available as an unconditional recovery operation');
      for (const key of ['apply', 'pace-on', 'pace-off', 'pace-pref-on', 'pace-pref-off']) {
        assert.ok(els[key].disabled, key + ' disabled after failed recovery');
        await els[key].onclick();
      }
      assert.equal(calls.length, index + 5, 'unknown state guards reject mutation handlers');
    }
  }
  await failedAction('stop');
  await failedAction('stop', {hold: false, state: 'auto 0 0 0 0'});
  assert.match(els.info.textContent, /未保持/);
  assert.match(els.apply.textContent, /启动保持/);
  assert.equal(els.apply.disabled, false);
  assert.ok(els['pace-on'].disabled && els['pace-off'].disabled, 'actual stopped state replaces old owned pace');
  await failedAction('stop', {hold: true, state: 'on 0 1 1 0'});
  assert.match(els.info.textContent, /保持中/);
  assert.ok(els.apply.disabled, 'actual still-holding state remains reflected');
  assert.equal(els['pace-off'].disabled, false);
  await failedAction('apply');
  await failedAction('apply', {hold: false, state: 'auto 1 0 0 0'});
  assert.match(els.info.textContent, /未保持/);
  assert.match(els.apply.textContent, /切换参数.*1280/, 'recovery preserves available selection');
  assert.equal(els.apply.disabled, false, 'recovered hold-off state allows applying selected mode');
  assert.match(els.list.textContent, /1920 × 1080.*1080P.*120Hz● 当前/, 'recovery reflects actual current mode');
  assert.equal(els['pace-on'].disabled, false);
  await failedAction('stop', undefined, true);
  await failedAction('apply', {hold: true, state: 'on 0 1 1 0'}, true);
  await reload({state: 'auto 1 0 1 0'});
  const timeoutIndex = calls.length, pending = els['pace-on'].onclick();
  for (const fn of [...timers.values()]) fn(); await next();
  assert.equal(calls.length, timeoutIndex + 5, 'pace callback failure uses same one-shot recovery');
  assert.ok(els['pace-off'].disabled && els.reload.disabled);
  for (const fn of [...timers.values()]) fn(); await pending;
  assert.match(els.out.textContent, /90 秒/);
  assert.match(els['pace-state'].textContent, /未知/);
  assert.ok(els['pace-on'].disabled && els['pace-off'].disabled);
  assert.ok(els['pace-pref-on'].disabled && els['pace-pref-off'].disabled);
  assert.equal(els.reload.disabled, false);
  assert.equal(calls.length, timeoutIndex + 5, 'pace recovery read timeout never loops');
  // Grouped bit-depth tabs, out-of-budget chip, and <720p collapse alignment
  const groupedPayload = [
    '#LINK 4 5400 17280 600 576 24 resolution',
    '#CURRENT 2560x1440@120Hz 24',
    '#HOLD off',
    '#MODE 2560 1440 144 580070 30 0 0',
    '#MODE 2560 1440 120 497760 24 1 1',
    '#MODE 2560 1440 60 241500 24 1 0',
    '#MODE 800 600 60 40000 24 1 0'
  ].join('\n');
  const gi = calls.length, gp = els.reload.onclick();
  finish(gi, 0, groupedPayload);
  finish(gi + 1, 0, '#LINK 4 540000 17280 720000 576000\n#LIMIT 显示器EDID 580070');
  finish(gi + 2, 0, 'ok');
  finish(gi + 3, 0, '#PACE120 auto 0 0 1 0');
  await gp;
  assert.equal(els.cnt.textContent, '3 个可用');
  const tabs = els.list.querySelectorAll('.tab-btn');
  assert.equal(tabs.length, 3, '8-bit, 10-bit and all-depth tabs shown');
  assert.match(els.list.textContent, /2560 × 1440.*2K QHD/);
  assert.doesNotMatch(els.list.textContent, /800 × 600/, 'legacy <720p collapsed by default');
  const legacyBtn = els.list.querySelectorAll('.legacy-toggle')[0];
  assert.equal(legacyBtn.attrs['aria-expanded'], 'false');
  legacyBtn.onclick();
  assert.match(els.list.textContent, /800 × 600/);
  assert.equal(els.list.querySelectorAll('.legacy-toggle')[0].attrs['aria-expanded'], 'true');
  els.list.querySelectorAll('.tab-btn')[1].onclick();
  assert.match(els.list.textContent, /30bpp 色彩深度.*144Hz超预算/);
  assert.equal(els.list.querySelectorAll('.mode-over')[0].disabled, true);
  assert.equal(els.list.querySelectorAll('.mode-button').length, 0);
  assert.equal(timers.size, 0);
  assert.equal(Object.keys(sandbox.window).filter(k => k.startsWith('dpx_cb_')).length, 0);
  console.log('PASS: 4-way reads; grouped NativeDesk mode list/tabs/over-budget/legacy collapse; pace/preferences and legacy guards; selection and safe text; stop/apply timeout and thrown callback one-shot recovery; pending busy guards; failed recovery unknown/disabled; successful recovery actual state; original errors preserved; no retry loops; callback cleanup.');
})().catch(e => { console.error(e); process.exitCode = 1; });
