'use strict';
/*
 * SurfaceFlinger 切换器。控制端先写参数，最后发布新 seq；只有
 * enabled=1 时才接单。state / active_cfg 先写，result_seq 最后发布。
 * 定时器只处理属性与超时，所有 HWC/DMC 调用均在主线程 commit 内。
 */
(function () {
  const P = '[dpx-composer] ';
  const PREFIX = 'debug.dpx.';
  const POLL_MS = 100;
  const REQUEST_TIMEOUT_MS = 8000;
  const U64_MAX = '18446744073709551615';
  const U32_MAX = 0xffffffff;
  const I32_MAX = 0x7fffffff;
  const MAX_DIMENSION = 99999;
  const MAX_HZ = 1000;
  const NATIVE_OPTIONS = { scheduling: 'exclusive' };
  const keys = new Map();
  const seen = new Set();
  const fn = {};
  let getProperty, setProperty, propertyValue, clockGetTime;
  let composer = null;
  let dmc = null;
  let pending = null;
  let timer = null;
  let inNativeStep = false;
  let stopToken = '';
  let stopAcknowledged = false;

  function log(message, details) {
    console.log(P + message + ' ' + JSON.stringify(details || {}));
  }

  function key(name) {
    if (!keys.has(name)) keys.set(name, Memory.allocUtf8String(PREFIX + name));
    return keys.get(name);
  }

  function get(name) {
    const size = getProperty(key(name), propertyValue);
    return size > 0 ? propertyValue.readUtf8String(size) || '' : '';
  }

  function put(name, value) {
    try {
      const status = setProperty(key(name), Memory.allocUtf8String(String(value)));
      if (status === 0) return true;
      log('property write failed', { name, status });
    } catch (error) {
      log('property write failed', { name, error: String(error) });
    }
    return false;
  }

  function detachHooks() {
    try {
      Interceptor.detachAll();
    } finally {
      Interceptor.flush();
    }
  }

  function finishStop() {
    if (inNativeStep || stopAcknowledged) return;
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    pending = composer = dmc = null;
    seen.clear();
    try {
      detachHooks();
      stopAcknowledged = put('composer_stopped', stopToken);
      log('STOPPED', { token: stopToken, acknowledged: stopAcknowledged });
    } catch (error) {
      log('STOP_ERROR', { token: stopToken, error: String(error) });
    }
  }

  function checkStop() {
    if (!stopToken) stopToken = get('stop');
    if (!stopToken) return false;
    finishStop();
    return true;
  }

  function bind() {
    const sf = Process.getModuleByName('libsurfaceflinger.so');
    const set = sf.getExportByName('_ZN7android4Hwc212AidlComposer30setActiveConfigWithConstraintsEmjRKNS_8hardware8graphics8composer4V2_415IComposerClient28VsyncPeriodChangeConstraintsEPNS5_25VsyncPeriodChangeTimelineE');
    const get = sf.getExportByName('_ZN7android4Hwc212AidlComposer15getActiveConfigEmPj');
    const setMode = sf.getExportByName('_ZN7android7display21DisplayModeController13setActiveModeENS_17PhysicalDisplayIdENS_13DisplayModeIdENS_3FpsES4_');
    const commit = sf.getExportByName('_ZN7android14SurfaceFlinger6commitENS_17PhysicalDisplayIdERKNS_3ftl8SmallMapIS1_PKNS_9scheduler11FrameTargetELm3ENSt3__18equal_toIS1_EEEE');
    const dmcSymbols = [
      '_ZNK7android7display21DisplayModeController13getActiveModeENS_17PhysicalDisplayIdE',
      '_ZNK7android7display21DisplayModeController14getDesiredModeENS_17PhysicalDisplayIdE',
      '_ZNK7android7display21DisplayModeController14selectorPtrForENS_17PhysicalDisplayIdE',
      '_ZNK7android7display21DisplayModeController16isModeSetPendingENS_17PhysicalDisplayIdE'
    ];
    const dmcAddresses = dmcSymbols.map(symbol => sf.findExportByName(symbol)).filter(Boolean);
    if (dmcAddresses.length === 0) throw new Error('no DMC capture symbol');

    fn.set = new NativeFunction(set, 'int', ['pointer', 'uint64', 'uint', 'pointer', 'pointer']);
    fn.get = new NativeFunction(get, 'int', ['pointer', 'uint64', 'pointer']);
    fn.setMode = new NativeFunction(setMode, 'void', ['pointer', 'uint64', 'int', ['float', 'int64'], ['float', 'int64']]);

    function captureComposer(args) {
      if (!stopToken && !args[0].isNull()) composer = args[0];
    }
    // getActiveConfig 是必要绑定，其余捕获点只是为了尽早取得 this。
    Interceptor.attach(get, { onEnter: captureComposer });
    for (const symbol of [
      '_ZN7android4Hwc212AidlComposer14presentDisplayEmPi',
      '_ZN7android4Hwc212AidlComposer24presentOrValidateDisplayEmliPjS2_PiS2_',
      '_ZN7android4Hwc212AidlComposer15executeCommandsEm',
      '_ZN7android4Hwc212AidlComposer15validateDisplayEmliPjS2_',
      '_ZN7android4Hwc212AidlComposer12setPowerModeEmNS_8hardware8graphics8composer4V2_215IComposerClient9PowerModeE'
    ]) {
      const address = sf.findExportByName(symbol);
      if (address) Interceptor.attach(address, { onEnter: captureComposer });
    }
    for (const address of dmcAddresses) {
      Interceptor.attach(address, {
        onEnter(args) {
          if (!stopToken && this.threadId === Process.id && !args[0].isNull()) dmc = args[0];
        }
      });
    }
    Interceptor.attach(commit, {
      onEnter() {
        if (this.threadId === Process.id) applyOnCommit();
      },
      onLeave() {
        if (this.threadId === Process.id) syncOnCommit();
      }
    });
    Interceptor.flush();
  }

  function positiveU64(value) {
    if (!/^[1-9]\d{0,19}$/.test(value)) return false;
    return value.length < U64_MAX.length || value <= U64_MAX;
  }

  function unsigned(value, max, min = 0) {
    if (!/^(0|[1-9]\d{0,9})$/.test(value)) return null;
    const number = Number(value);
    return number >= min && number <= max ? number : null;
  }

  function readRequest(seq) {
    const phys = get('phys');
    const hwc = get('hwc');
    const cfg = unsigned(get('cfg'), U32_MAX);
    const sfmode = unsigned(get('sfmode'), I32_MAX);
    const w = unsigned(get('w'), MAX_DIMENSION, 1);
    const h = unsigned(get('h'), MAX_DIMENSION, 1);
    const rawHz = get('hz');
    const hz = /^\d+(?:\.\d+)?$/.test(rawHz) ? Number(rawHz) : NaN;
    const period = Math.round(1e9 / hz);
    if (!positiveU64(phys) || !positiveU64(hwc) || cfg === null || sfmode === null ||
        w === null || h === null || !Number.isFinite(hz) || hz <= 0 || hz > MAX_HZ ||
        !Number.isSafeInteger(period) || period <= 0) return null;
    return { seq, phys, hwc, cfg, sfmode, w, h, hz, period, deadline: Date.now() + REQUEST_TIMEOUT_MS,
      phase: 'apply', lastWait: 'commit', composer: null, dmc: null };
  }

  function report(seq, state) {
    // result_seq 是完成标记：控制端必须匹配本次 seq 才可消费 state。
    if (put('state', state)) put('result_seq', seq);
    log('result', { seq, state });
  }

  function fail(request, reason) {
    if (pending !== request) return;
    pending = null;
    report(request.seq, 'err ' + reason);
  }

  function canContinue(request) {
    if (checkStop() || pending !== request) return false;
    if (get('enabled') !== '1') {
      fail(request, 'disabled');
      return false;
    }
    if (get('seq') !== request.seq) {
      fail(request, 'superseded');
      return false;
    }
    if (Date.now() >= request.deadline) {
      fail(request, 'timeout_' + request.lastWait);
      return false;
    }
    return true;
  }

  function nowNs() {
    const ts = Memory.alloc(16);
    if (clockGetTime(1, ts) !== 0) throw new Error('CLOCK_MONOTONIC failed');
    return ts.readS64().toNumber() * 1e9 + ts.add(8).readS64().toNumber();
  }

  function runNativeStep(phase, callback) {
    const request = pending;
    if (inNativeStep || !request || request.phase !== phase) return;
    inNativeStep = true;
    try {
      if (canContinue(request)) callback(request);
    } catch (error) {
      log('commit step failed', { seq: request.seq, phase, error: String(error) });
      if (!checkStop()) fail(request, phase + '_exception');
    } finally {
      inNativeStep = false;
      if (stopToken) finishStop();
    }
  }

  function applyOnCommit() {
    runNativeStep('apply', request => {
      // 没有 DMC 时不先切 HWC，避免因未捕获对象而留下不同步状态。
      if (!composer || !dmc) {
        request.lastWait = !composer ? 'no_composer' : 'no_dmc';
        return;
      }
      request.composer = composer;
      request.dmc = dmc;
      const constraints = Memory.alloc(16);
      constraints.writeS64(nowNs());
      constraints.add(8).writeU8(0);
      const timeline = Memory.alloc(24);
      const status = fn.set(request.composer, uint64(request.hwc), request.cfg, constraints, timeline);
      if (!canContinue(request)) return;
      if (status !== 0) return fail(request, 'set_status_' + status);
      request.phase = 'sync';
      request.lastWait = 'commit_sync';
    });
  }

  function syncOnCommit() {
    runNativeStep('sync', request => {
      if (!composer || !composer.equals(request.composer) || !dmc || !dmc.equals(request.dmc)) {
        return fail(request, 'binding_changed');
      }
      const actual = Memory.alloc(4);
      const status = fn.get(request.composer, uint64(request.hwc), actual);
      if (!canContinue(request)) return;
      if (status !== 0) return fail(request, 'get_status_' + status);
      if (actual.readU32() !== request.cfg) {
        // HWC 可能尚未完成切换；保持原 DMC 状态，等下一次 commit 再核验。
        request.lastWait = 'active_cfg_mismatch';
        return;
      }
      const fps = [request.hz, int64(request.period)];
      fn.setMode(request.dmc, uint64(request.phys), request.sfmode, fps, fps);
      if (!canContinue(request)) return;
      if (!put('active_cfg', request.cfg)) return fail(request, 'active_cfg_write');
      pending = null;
      report(request.seq, `ok ${request.w}x${request.h}@${request.hz} cfg=${request.cfg}`);
    });
  }

  function poll() {
    try {
      if (checkStop() || inNativeStep) return;
      if (pending) canContinue(pending);
      const seq = get('seq');
      if (!seq || seen.has(seq)) return;
      if (get('enabled') !== '1') {
        seen.add(seq);
        return;
      }
      const request = readRequest(seq);
      // 控制端按“参数 -> seq”发布；若采样期间发生发布，下次重新采样。
      if (checkStop() || get('seq') !== seq) return;
      seen.add(seq);
      if (get('enabled') !== '1') return;
      if (!/^[A-Za-z0-9_.:-]{1,91}$/.test(seq) || !request) {
        report(seq, 'err invalid_request');
        return;
      }
      pending = request;
      log('queued', { seq, cfg: request.cfg });
    } catch (error) {
      log('poll failed', { error: String(error) });
    }
  }

  try {
    getProperty = new NativeFunction(Module.getGlobalExportByName('__system_property_get'), 'int', ['pointer', 'pointer'], NATIVE_OPTIONS);
    setProperty = new NativeFunction(Module.getGlobalExportByName('__system_property_set'), 'int', ['pointer', 'pointer'], NATIVE_OPTIONS);
    propertyValue = Memory.alloc(256);
    if (checkStop()) return;
    // 启动前留下的请求及结果不是本轮指令，重新注入也不能补做它们。
    seen.add(get('seq'));
    seen.add(get('result_seq'));
    clockGetTime = new NativeFunction(Module.getGlobalExportByName('clock_gettime'), 'int', ['int', 'pointer'], NATIVE_OPTIONS);
    bind();
    if (checkStop()) return;
    timer = setInterval(poll, POLL_MS);
    log('READY', { pid: Process.id });
  } catch (error) {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    pending = composer = dmc = null;
    try { detachHooks(); } catch (cleanupError) { log('cleanup failed', { error: String(cleanupError) }); }
    log('INIT_ERROR', { error: String(error) });
    // 控制端即使遇到 INIT_ERROR，也需要收到摘钩确认才能回收宿主。
    if (getProperty && setProperty && propertyValue) {
      timer = setInterval(function () {
        try { checkStop(); } catch (stopError) { log('stop check failed', { error: String(stopError) }); }
      }, POLL_MS);
    }
  }
})();
