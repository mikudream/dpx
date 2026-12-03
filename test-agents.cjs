'use strict';

// Run with Node.js; no work is performed on a device.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const DPX = 'debug.dpx.';
const OAH = 'debug.oah.';
const GATE = '_ZN3sdm10SDMDisplay19IsModeSwitchAllowedEj';
const GATE_FP = '3f2303d5ff8301d1fd7b01a9fa6702a9f85f03a9f65704a9f44f05a9fd430091';
const FEAT_FP = '3f2303d5fd7bbca9f70b00f9f65702a9f44f03a9fd030091e24504b416220014';
const MAIN = { threadId: 100 };

function pointer() {
  const data = new Map();
  function at(offset) {
    return {
      add: n => at(offset + n),
      isNull: () => false,
      equals(other) { return this === other; },
      writeS64: n => data.set(offset, n),
      writeU8: n => data.set(offset, n),
      writeU32: n => data.set(offset, n),
      readU32: () => data.get(offset),
      readS64: () => ({ toNumber: () => data.get(offset) }),
      writeString: s => data.set(offset, s),
      readUtf8String: () => data.get(offset)
    };
  }
  return at(0);
}

function boot(kind, { missingSymbol, wrongFingerprint } = {}) {
  const props = { [DPX + 'seq']: 'old', [DPX + 'enabled']: '1' };
  const calls = [], logs = [];
  const hooks = new Map();
  let timer, now = 100000, actualCfg = 4;
  function address(symbol) {
    if (missingSymbol && symbol.includes(missingSymbol)) return null;
    return {
      symbol,
      readByteArray: () => Uint8Array.from(Buffer.from(
        wrongFingerprint ? '00'.repeat(32) : symbol === GATE ? GATE_FP : FEAT_FP, 'hex'
      )).buffer
    };
  }

  const frida = {
    Module: { getGlobalExportByName: address },
    Process: {
      id: MAIN.threadId,
      getModuleByName: () => ({
        findExportByName: address,
        getExportByName(symbol) {
          const result = address(symbol);
          if (!result) throw new Error('missing ' + symbol);
          return result;
        }
      })
    },
    Memory: { alloc: pointer, allocUtf8String: s => s },
    NativeFunction: function ({ symbol }) {
      if (symbol === '__system_property_get') return (name, buf) => {
        const value = props[name] || '';
        buf.writeString(value);
        return value.length;
      };
      if (symbol === '__system_property_set') return (name, value) => {
        props[name] = value;
        calls.push(name);
        return 0;
      };
      if (symbol === 'clock_gettime') return (_, ts) => {
        ts.writeS64(100);
        ts.add(8).writeS64(50);
        return 0;
      };
      if (symbol.includes('setActiveConfig')) return () => { calls.push('set'); return 0; };
      if (symbol.includes('setActiveMode')) return () => { calls.push('dmc'); };
      if (symbol.includes('getActiveConfig')) return (_, __, result) => {
        calls.push('get');
        result.writeU32(actualCfg);
        return 0;
      };
      throw new Error('unexpected mock native: ' + symbol);
    },
    Interceptor: {
      attach: ({ symbol }, hook) => hooks.set(symbol, hook),
      detachAll: () => { calls.push('detach'); hooks.clear(); },
      flush: () => { calls.push('flush'); }
    },
    setInterval: fn => { timer = fn; return 1; },
    clearInterval: () => { timer = null; },
    Date: { now: () => now },
    uint64: BigInt,
    int64: BigInt,
    console: { log: line => logs.push(line) }
  };
  const filename = path.join(__dirname, 'src', 'agent', `dpx_${kind}.js`);
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), frida, { filename });
  return {
    props, calls, logs, hooks,
    hook: part => [...hooks].find(([symbol]) => symbol.includes(part))[1],
    poll: (elapsed = 0) => { now += elapsed; timer?.(); },
    hasTimer: () => Boolean(timer),
    setActual: cfg => { actualCfg = cfg; }
  };
}

function request(agent, seq, overrides) {
  const params = { seq, phys: '18446744073709551615', hwc: '2', cfg: '4', sfmode: '0',
    w: '1920', h: '1080', hz: '59.94', ...overrides };
  for (const [key, value] of Object.entries(params)) agent.props[DPX + key] = value;
}

function grant(agent, seq) {
  request(agent, seq);
  const lease = { seq, mg_seq: seq, hwc: '2', mg_hwc: '2', cfg: '4', mg_until: '120', action: 'apply' };
  for (const [key, value] of Object.entries(lease)) agent.props[OAH + key] = value;
}

function stop(agent, kind, run = () => agent.poll()) {
  agent.props[DPX + 'stop'] = 'stop-token';
  run();
  assert(!agent.hasTimer());
  assert.equal(agent.hooks.size, 0);
  assert.deepEqual(agent.calls.slice(-3), ['detach', 'flush', `${DPX}${kind}_stopped`]);
  assert.equal(agent.props[`${DPX}${kind}_stopped`], 'stop-token');
}

function bindComposerObjects(agent) {
  agent.hook('getActiveConfig').onEnter([pointer()]);
  agent.hook('getActiveMode').onEnter.call(MAIN, [pointer()]);
  return agent.hook('6commit');
}

test('composer switches only on main commit, verifies HWC, syncs DMC, and publishes result last', () => {
  const agent = boot('composer');
  const commit = bindComposerObjects(agent);
  request(agent, 'old');
  agent.poll();
  commit.onEnter.call(MAIN);
  assert(!agent.calls.includes('set'));
  request(agent, 'first');
  agent.poll();
  assert(!agent.calls.includes('set'));
  commit.onEnter.call({ threadId: 101 });
  commit.onLeave.call({ threadId: 101 });
  assert(!agent.calls.includes('set'));
  commit.onEnter.call(MAIN);
  assert.equal(agent.calls.at(-1), 'set');
  assert(!agent.props[DPX + 'result_seq']);
  agent.setActual(3);
  commit.onLeave.call(MAIN);
  assert(!agent.calls.includes('dmc'));
  assert(!agent.props[DPX + 'active_cfg']);
  agent.setActual(4);
  commit.onEnter.call(MAIN);
  commit.onLeave.call(MAIN);
  assert.deepEqual(agent.calls.slice(-5), ['get', 'dmc', DPX + 'active_cfg', DPX + 'state', DPX + 'result_seq']);
  assert.equal(agent.props[DPX + 'active_cfg'], '4');
  assert.equal(agent.props[DPX + 'state'], 'ok 1920x1080@59.94 cfg=4');
  assert.equal(agent.props[DPX + 'result_seq'], 'first');
  request(agent, 'second');
  agent.poll();
  agent.poll(8100);
  assert.equal(agent.props[DPX + 'state'], 'err timeout_commit');
  assert.equal(agent.props[DPX + 'result_seq'], 'second');
  request(agent, 'first');
  agent.poll();
  commit.onEnter.call(MAIN);
  assert.equal(agent.calls.filter(x => x === 'set').length, 1);
});

test('composer rejects disabled or malformed requests and clears pending requests on stop', () => {
  const agent = boot('composer');
  const commit = bindComposerObjects(agent);
  request(agent, 'disabled');
  agent.props[DPX + 'enabled'] = '0';
  agent.poll();
  agent.props[DPX + 'enabled'] = '1';
  agent.poll();
  commit.onEnter.call(MAIN);
  assert(!agent.calls.includes('set'));
  request(agent, 'overflow', { hwc: '18446744073709551616' });
  agent.poll();
  assert.equal(agent.props[DPX + 'state'], 'err invalid_request');
  assert.equal(agent.props[DPX + 'result_seq'], 'overflow');
  request(agent, 'pending');
  agent.poll();
  stop(agent, 'composer');
  commit.onEnter.call(MAIN);
  assert(!agent.calls.includes('set'));
  assert.equal(agent.props[DPX + 'result_seq'], 'overflow');
});

test('composer reports readback timeout without syncing DMC or retrying the native set', () => {
  const agent = boot('composer');
  const commit = bindComposerObjects(agent);
  request(agent, 'readback');
  agent.poll();
  commit.onEnter.call(MAIN);
  agent.setActual(3);
  commit.onLeave.call(MAIN);
  agent.poll(8100);
  assert.deepEqual(agent.calls.filter(x => ['set', 'get', 'dmc'].includes(x)), ['set', 'get']);
  assert.equal(agent.props[DPX + 'state'], 'err timeout_active_cfg_mismatch');
  assert.equal(agent.props[DPX + 'result_seq'], 'readback');
  assert(!agent.props[DPX + 'active_cfg']);
});

test('gate requires matching HWC, config and a live unchanged lease at return', () => {
  const agent = boot('gate');
  const hook = agent.hook(GATE);
  function enter(config, hwc = '2') {
    const ctx = {};
    hook.onEnter.call(ctx, [{ isNull: () => false, add: () => ({ readU64: () => hwc }) }, { toInt32: () => config }]);
    return ctx;
  }
  function leave(ctx) {
    let result = 0;
    hook.onLeave.call(ctx, { toInt32: () => result, replace: value => { result = value; } });
    return result;
  }
  grant(agent, 'old');
  assert.equal(leave(enter(4)), 0);
  grant(agent, 'first');
  assert.equal(leave(enter(3)), 0);
  assert.equal(leave(enter(4, '7')), 0);
  assert.equal(leave(enter(4)), 1);
  const changed = enter(4);
  agent.props[OAH + 'cfg'] = '5';
  assert.equal(leave(changed), 0);
  agent.props[OAH + 'cfg'] = '4';
  const disabled = enter(4);
  agent.props[DPX + 'enabled'] = '0';
  assert.equal(leave(disabled), 0);
  agent.props[DPX + 'enabled'] = '1';
  assert.equal(leave(enter(4)), 0);
  grant(agent, 'second');
  const expired = enter(4);
  agent.poll(20100);
  assert.equal(leave(expired), 0);
  grant(agent, 'first');
  agent.props[OAH + 'mg_until'] = '130';
  assert.equal(leave(enter(4)), 0);
  grant(agent, 'third');
  agent.props[OAH + 'mg_until'] = '130';
  const exiting = enter(4);
  stop(agent, 'gate', () => assert.equal(leave(exiting), 0));
});

test('initialization failures do not announce READY and still acknowledge stop', () => {
  for (const [kind, options] of [
    ['composer', { missingSymbol: '6commit' }],
    ['composer', { missingSymbol: '13setActiveMode' }],
    ['gate', { wrongFingerprint: true }]
  ]) {
    const agent = boot(kind, options);
    assert(agent.logs.some(line => line.includes('INIT_ERROR')));
    assert(!agent.logs.some(line => line.includes('READY')));
    assert.equal(agent.hooks.size, 0);
    stop(agent, kind);
  }
});
