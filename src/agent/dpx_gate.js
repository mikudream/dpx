'use strict';
/*
 * composer-service 门控：只在当前 DPX 请求的短租约内，放行同一 HWC
 * display 的指定 config。进入与退出时均校验，任何失效都保留原返回值。
 */
(function () {
  const P = '[dpx-gate] ';
  const GATE_LIB = 'libsdmclient.so';
  const GATE_SYM = '_ZN3sdm10SDMDisplay19IsModeSwitchAllowedEj';
  const GATE_FP  = '3f2303d5ff8301d1fd7b01a9fa6702a9f85f03a9f65704a9f44f05a9fd430091';
  const FEAT_LIB = 'libsdmdal.so';
  const FEAT_SYM = '_ZN3sdm11HWDeviceDRM23GetFeatureSupportStatusENS_9HWFeatureEPj';
  const FEAT_FP  = '3f2303d5fd7bbca9f70b00f9f65702a9f44f03a9fd030091e24504b416220014';
  const HWC_OFF  = 0x60;
  const MAX_LEASE_SECONDS = 120;
  const POLL_MS = 100;
  const NATIVE_OPTIONS = { scheduling: 'exclusive' };
  const keyCache = new Map();
  const retired = new Set();
  let value, getter, setter;
  let timer = null;
  let stopToken = '';
  let stopped = false;
  let currentSeq = '';

  function key(name) {
    if (!keyCache.has(name)) keyCache.set(name, Memory.allocUtf8String(name));
    return keyCache.get(name);
  }

  function prop(name) {
    const size = getter(key(name), value);
    return size > 0 ? value.readUtf8String(size) || '' : '';
  }

  function log(message, details) {
    console.log(P + message + ' ' + JSON.stringify(details || {}));
  }

  function detachHooks() {
    try {
      Interceptor.detachAll();
    } finally {
      Interceptor.flush();
    }
  }

  function checkStop() {
    if (stopped) return true;
    if (!stopToken) stopToken = prop('debug.dpx.stop');
    if (!stopToken) return false;
    stopped = true;
    retired.clear();
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    try {
      detachHooks();
      // The vendor composer SELinux domain may reject property writes.
      // Its private injector log also carries an acknowledgement after detach.
      log('STOPPED', { token: stopToken });
      const status = setter(key('debug.dpx.gate_stopped'), Memory.allocUtf8String(stopToken));
      if (status !== 0) log('property acknowledgement unavailable', { status });
    } catch (error) {
      log('STOP_ERROR', { token: stopToken, error: String(error) });
    }
    return true;
  }

  function fp(address, expected) {
    const bytes = new Uint8Array(address.readByteArray(expected.length / 2));
    let actual = '';
    for (const byte of bytes) actual += ('0' + byte.toString(16)).slice(-2);
    return actual === expected;
  }

  function observeSeq() {
    const seq = prop('debug.dpx.seq');
    if (seq !== currentSeq) {
      retired.add(currentSeq);
      currentSeq = seq;
    }
    if (prop('debug.dpx.enabled') !== '1' || seq === prop('debug.dpx.result_seq')) retired.add(seq);
    return seq;
  }

  function lease() {
    if (checkStop()) return null;
    const seq = observeSeq();
    if (!/^[A-Za-z0-9_.:-]{1,91}$/.test(seq) || retired.has(seq) || prop('debug.oah.action') !== 'apply' ||
        seq !== prop('debug.oah.seq') || seq !== prop('debug.oah.mg_seq')) return null;

    const hwc = prop('debug.oah.hwc');
    const rawConfig = prop('debug.oah.cfg');
    const rawUntil = prop('debug.oah.mg_until');
    if (!/^[1-9]\d{0,19}$/.test(hwc) || hwc !== prop('debug.oah.mg_hwc') ||
        hwc !== prop('debug.dpx.hwc') || !/^(0|[1-9]\d{0,9})$/.test(rawConfig) ||
        rawConfig !== prop('debug.dpx.cfg') || !/^[1-9]\d{0,15}$/.test(rawUntil)) return null;
    const cfg = Number(rawConfig);
    const until = Number(rawUntil);
    const now = Date.now() / 1000;
    if (cfg > 0xffffffff || !Number.isSafeInteger(until) || until <= now ||
        until - now > MAX_LEASE_SECONDS) return null;
    // seq 是发布标记；最后复核 stop、禁用、完成及租约，排除采样中的明显变化。
    if (checkStop() || observeSeq() !== seq || retired.has(seq) || prop('debug.oah.action') !== 'apply' ||
        seq !== prop('debug.oah.seq') || seq !== prop('debug.oah.mg_seq') ||
        hwc !== prop('debug.oah.hwc') || hwc !== prop('debug.oah.mg_hwc') || hwc !== prop('debug.dpx.hwc') ||
        rawConfig !== prop('debug.oah.cfg') || rawConfig !== prop('debug.dpx.cfg') ||
        rawUntil !== prop('debug.oah.mg_until') || until <= Date.now() / 1000) return null;
    return { seq, hwc, cfg, until };
  }

  function sameLease(left, right) {
    return right && left.seq === right.seq && left.hwc === right.hwc &&
      left.cfg === right.cfg && left.until === right.until;
  }

  try {
    getter = new NativeFunction(Module.getGlobalExportByName('__system_property_get'), 'int', ['pointer', 'pointer'], NATIVE_OPTIONS);
    setter = new NativeFunction(Module.getGlobalExportByName('__system_property_set'), 'int', ['pointer', 'pointer'], NATIVE_OPTIONS);
    value = Memory.alloc(256);
    if (checkStop()) return;
    currentSeq = prop('debug.dpx.seq');
    retired.add(currentSeq);
    retired.add(prop('debug.dpx.result_seq'));

    const gate = Process.getModuleByName(GATE_LIB).getExportByName(GATE_SYM);
    if (!fp(gate, GATE_FP)) throw new Error('gate fingerprint mismatch');
    let featureFingerprintMatches = false;
    try {
      const feat = Process.getModuleByName(FEAT_LIB).getExportByName(FEAT_SYM);
      featureFingerprintMatches = fp(feat, FEAT_FP);
    } catch (error) {
      // 原有可选诊断指纹，不用于放行或修改返回值。
    }

    Interceptor.attach(gate, {
      onEnter(args) {
        this.dpxLease = null;
        try {
          const current = lease();
          if (!current || (args[1].toInt32() >>> 0) !== current.cfg || args[0].isNull()) return;
          if (args[0].add(HWC_OFF).readU64().toString() !== current.hwc) return;
          this.dpxLease = current;
        } catch (error) {
          log('lease check failed', { error: String(error) });
        }
      },
      onLeave(retval) {
        if (stopped || !this.dpxLease) return;
        try {
          if (!sameLease(this.dpxLease, lease())) return;
          const original = retval.toInt32();
          if ((original & 1) === 1) return;
          retval.replace(1);
          log('OVERRIDE', { seq: this.dpxLease.seq, cfg: this.dpxLease.cfg, from: original });
        } catch (error) {
          log('lease recheck failed', { error: String(error) });
        } finally {
          this.dpxLease = null;
        }
      }
    });
    Interceptor.flush();
    if (checkStop()) return;
    timer = setInterval(function () {
      try {
        if (!checkStop()) observeSeq();
      } catch (error) { log('property poll failed', { error: String(error) }); }
    }, POLL_MS);
    log('READY', { pid: Process.id, gate: GATE_LIB, feat: featureFingerprintMatches });
  } catch (error) {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    try { detachHooks(); } catch (cleanupError) { log('cleanup failed', { error: String(cleanupError) }); }
    log('INIT_ERROR', { error: String(error) });
    // 指纹不通过时不装钩，仍响应控制端的回收请求。
    if (getter && setter && value) {
      timer = setInterval(function () {
        try { checkStop(); } catch (stopError) { log('stop check failed', { error: String(stopError) }); }
      }, POLL_MS);
    }
  }
})();
