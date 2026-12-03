#!/system/bin/sh
MODDIR=$(cd "${0%/*}/.." && pwd)
. "$MODDIR/common.sh"

# A kernel lock is released on exit and after crashes. Readers never create state.
lock_control() { flock -n 9 || { echo '操作进行中或文件锁不可用，请稍后重试'; return 75; }; }
injector_pids() {
  for p in $(pidof frida-inject); do
    args=$(timeout 1 cat "/proc/$p/cmdline" 2>/dev/null | tr '\000' '\n')
    [ -n "$args" ] || continue
    printf '%s\n' "$args" | grep -Fxq "$MODDIR/bin/frida-inject" || continue
    printf '%s\n' "$args" | grep -Fxq "$MODDIR/agent/$1" || continue
    echo "$p"
  done
}
stopped_ack() {
  [ "$(getprop debug.dpx.${1}_stopped)" = "$token" ] ||
    { [ "$1" = gate ] && grep -Fxq "[dpx-gate] STOPPED {\"token\":\"$token\"}" "$RUN/gate.log" 2>/dev/null; }
}
stop_engine() {
  setprop debug.dpx.enabled 0 || return 1
  setprop debug.oah.action '' || return 1
  setprop debug.oah.mg_until 0 || return 1
  setprop debug.dpx.seq '' || return 1
  token=$(getprop debug.dpx.stop)
  if [ -z "$token" ]; then
    token="stop$(date +%s)-$$"
    setprop debug.dpx.stop "$token" || return 1
  fi
  failed=0
  for kind in composer gate; do
    pids=$(injector_pids "dpx_$kind.js")
    [ -n "$pids" ] || continue
    i=0
    while [ "$i" -lt 30 ]; do
      stopped_ack "$kind" && break
      [ -n "$(injector_pids "dpx_$kind.js")" ] || break
      sleep 0.1
      i=$((i+1))
    done
    if ! stopped_ack "$kind" && [ -n "$(injector_pids "dpx_$kind.js")" ]; then
      log "✗ $kind 未确认摘钩，保留注入宿主，停止操作失败"
      failed=1
      continue
    fi
    for p in $(injector_pids "dpx_$kind.js"); do kill "$p" 2>/dev/null; done
    i=0
    while [ "$i" -lt 10 ] && [ -n "$(injector_pids "dpx_$kind.js")" ]; do
      sleep 0.1
      i=$((i+1))
    done
    [ -z "$(injector_pids "dpx_$kind.js")" ] || { log "✗ $kind 注入宿主未退出"; failed=1; }
  done
  [ "$failed" -eq 0 ]
}
restore_bpp() {
  [ -f "$RUN/original_bpp" ] || return 0
  saved=$(cat "$RUN/original_bpp")
  case "$saved" in 18|24|30|36|48)
    d=$(find_drm_dp)
    [ -n "$d" ] && printf '%s\n' "$saved" > "$d/max_bpp" && rm -f "$RUN/original_bpp"
    ;;
    *) return 1 ;;
  esac
}
cmd_stop() {
  touch "$RUN/stopping" || return 1
  stop_failed=0
  sh "$MODDIR/bin/pace120.sh" internal-off || { log '✗ 自动调度撤销失败'; stop_failed=1; }
  stop_engine || { log '✗ 注入引擎停止失败'; stop_failed=1; }
  restore_bpp || { log '✗ 无法恢复原始 max_bpp'; stop_failed=1; }
  # Keep hold/stopping and each helper's restoration marker on partial failure.
  # A later stop retries every independent cleanup, never killing unacked hosts.
  [ "$stop_failed" -eq 0 ] || return 1
  rm -f "$MODDIR/hold" "$RUN/hold.generation" "$RUN/stopping" "$RUN/auto_pace_paused" || return 1
  if [ "$(connector_status)" = disconnected ]; then update_desc 未连接; else update_desc 已停止; fi
  log '已停止（已摘钩）'
}
start_engine() {
  stop_engine || return 1
  SF=$(pidof surfaceflinger)
  CS=$(pidof vendor.qti.hardware.display.composer-service)
  case "$SF:$CS" in *' '*|:*|*:) log '✗ 显示服务 PID 不唯一或缺失'; return 1 ;; esac
  setprop debug.dpx.stop '' || return 1
  setprop debug.dpx.state '' || return 1
  setprop debug.dpx.result_seq '' || return 1
  chmod 755 "$MODDIR/bin/frida-inject"
  for kind in composer gate; do
    pid=$SF; [ "$kind" = gate ] && pid=$CS
    nohup sh "$MODDIR/bin/worker.sh" "$MODDIR/bin/frida-inject" -p "$pid" -s "$MODDIR/agent/dpx_$kind.js" > "$RUN/$kind.log" 2>&1 9>&- &
    i=0
    child=$!
    while [ "$i" -lt 15 ]; do
      kill -0 "$child" 2>/dev/null || { log "✗ $kind 注入宿主已退出"; return 1; }
      grep -q 'INIT_ERROR' "$RUN/$kind.log" && { log "✗ $kind 初始化失败"; return 1; }
      grep -q 'READY' "$RUN/$kind.log" && break
      sleep 1
      i=$((i+1))
    done
    grep -q 'READY' "$RUN/$kind.log" || { log "✗ $kind 未就绪"; return 1; }
  done
}
select_target() {
  cap=$1
  if [ -f "$MODDIR/fixed" ]; then
    set -- $(cat "$MODDIR/fixed")
    [ "$#" -eq 3 ] && valid_mode "$1" "$2" "$3" 24 || return 1
    printf '%s %s %s\n' "$1" "$2" "$3"
    return
  fi
  edid_modes "$D" | awk -v cap="$cap" -v pref="$(read_pref)" '
    $4<=cap {px=$1*$2; a=(pref=="refresh"?$3:px); b=(pref=="refresh"?px:$3)
      if(a>best || (a==best && b>second)) {best=a; second=b; w=$1; h=$2; hz=$3}}
    END {if(w) print w,h,hz}'
}
resolve_target() {
  PHYS=$(ext_phys)
  case "$PHYS" in ''|*[!0-9]*) log '✗ 需要唯一的外接物理显示器'; return 1 ;; esac
  HWC=$(timeout 5 dumpsys SurfaceFlinger --display-id | phys_hwc "$PHYS")
  case "$HWC" in ''|0|*[!0-9]*) log '✗ 外屏 HWC 映射无效'; return 1 ;; esac
  IDS=$(timeout 5 dumpsys SurfaceFlinger | sf_mode_ids "$PHYS" "${W}x${H}" "$HZ")
  set -- $IDS
  [ "$#" -eq 3 ] || { log '✗ 外屏 SF 模式不存在或映射不唯一'; return 1; }
  SFMODE=$1; CFG=$2; SF_HZ=$3
}
request_apply() {
  DS="dpx$(date +%s)-$$-$1"
  setprop debug.dpx.enabled 0 || return 1
  for pair in "phys:$PHYS" "hwc:$HWC" "cfg:$CFG" "sfmode:$SFMODE" "hz:$SF_HZ" "w:$W" "h:$H"; do
    setprop "debug.dpx.${pair%%:*}" "${pair#*:}" || return 1
  done
  setprop debug.dpx.state '' || return 1
  setprop debug.dpx.result_seq '' || return 1
  setprop debug.dpx.active_cfg '' || return 1
  setprop debug.oah.action apply || return 1
  setprop debug.oah.hwc "$HWC" || return 1
  setprop debug.oah.mg_hwc "$HWC" || return 1
  setprop debug.oah.cfg "$CFG" || return 1
  setprop debug.oah.mg_until "$(( $(date +%s) + 30 ))" || return 1
  setprop debug.oah.mg_seq "$DS" || return 1
  setprop debug.oah.seq "$DS" || return 1
  setprop debug.dpx.enabled 1 || return 1
  setprop debug.dpx.seq "$DS" || return 1
  i=0
  while [ "$i" -lt 24 ]; do
    sleep 0.5
    if [ "$(getprop debug.dpx.result_seq)" = "$DS" ]; then
      ST=$(getprop debug.dpx.state)
      case "$ST" in ok*) break ;; err*) log "✗ $ST"; return 1 ;; esac
    fi
    i=$((i+1))
  done
  [ "$(getprop debug.dpx.result_seq)" = "$DS" ] || { log '✗ 主线程执行超时'; return 1; }
  case "$(getprop debug.dpx.state)" in ok*) ;; *) return 1 ;; esac
  [ "$(getprop debug.dpx.active_cfg)" = "$CFG" ] || { log '✗ HWC config 未确认'; return 1; }
  i=0
  while [ "$i" -lt 6 ]; do
    ext_connected || return 1
    set -- $(read_stream "$D")
    if [ "$1" = "${W}x${H}@${HZ}Hz" ] && [ "$2" = "$BPP" ]; then
      log "✓ 切换成功 ${W}x${H}@${HZ}Hz ${BPP}bpp，HWC cfg=$CFG"
      return 0
    fi
    sleep 0.5
    i=$((i+1))
  done
  log "✗ 驱动状态未匹配目标，实际 $(read_stream "$D")"
  return 1
}
# A ready record is published only by the holder of watch.lock. PID start time
# prevents stale records and PID reuse from acknowledging a new generation.
watch_start() {
  watch_stat=$(cat "/proc/$1/stat" 2>/dev/null) || return 1
  printf '%s\n' "${watch_stat##*) }" | awk '{print $20}'
}
watch_ready() {
  [ -f "$RUN/watch.ready" ] || return 1
  set -- $(cat "$RUN/watch.ready")
  [ "$#" -eq 3 ] && [ "$3" = "$generation" ] || return 1
  case "$1:$2" in *[!0-9:]*|:*|*:) return 1 ;; esac
  kill -0 "$1" 2>/dev/null && [ "$(watch_start "$1")" = "$2" ] || return 1
  # Verify this process owns the actual lock, rather than treating every
  # flock error (including bad descriptors) as evidence of a healthy guard.
  [ "$(readlink "/proc/$1/fd/8")" = "$RUN/watch.lock" ] &&
    grep -Eq '^lock:.*FLOCK[[:space:]]+ADVISORY[[:space:]]+WRITE[[:space:]]' "/proc/$1/fdinfo/8"
}
ensure_watch() {
  generation=$(cat "$RUN/hold.generation") || return 1
  watch_ready && return 0
  setsid sh "$MODDIR/bin/worker.sh" "$MODDIR/bin/holdwatch.sh" > "$RUN/watch.log" 2>&1 8>&- 9>&- &
  watch_wait=0
  while [ "$watch_wait" -lt 120 ]; do
    watch_ready && return 0
    sleep 0.1
    watch_wait=$((watch_wait+1))
  done
  log '✗ 保持守护未确认接管当前目标'
  return 1
}
cmd_apply() {
  is_recover=0
  if [ "${1:-}" = recover ]; then
    is_recover=1
    [ -f "$MODDIR/hold" ] || return 2
    set -- $(cat "$MODDIR/hold")
  fi
  [ "$#" -eq 0 ] || { [ "$#" -ge 3 ] && [ "$#" -le 4 ] && valid_mode "$1" "$2" "$3" "${4:-24}"; } || { log '✗ 参数无效，格式 W H Hz [24|30]'; return 2; }
  ext_connected || { update_desc 未连接; log '✗ 未检测到外接显示器'; return 2; }
  [ ! -f "$RUN/stopping" ] || { log '✗ 需先完成停止操作'; return 4; }
  firmware_ok || { log '✗ 固件不匹配，需重新核验原生接口'; return 3; }
  D=$(find_drm_dp)
  [ -n "$D" ] || { log '✗ 无 drm_dp'; return 3; }
  budget=$(link_budget "$D") || { log '✗ 无有效链路速率或 lane 数'; return 3; }
  W=$1; H=$2; HZ=$3; BPP=${4:-24}
  set -- $budget
  raw=$4; [ "$BPP" = 30 ] && raw=$5
  cap=$(cap_clock "$raw" "$(phone_cap "$D")" "$(dock_cap)")
  if [ -z "$W" ]; then
    target=$(select_target "$cap") || return 3
    set -- $target; W=$1; H=$2; HZ=$3
  fi
  valid_mode "$W" "$H" "$HZ" "$BPP" || { log '✗ EDID 无可用模式'; return 3; }
  edid_modes "$D" | awk -v w="$W" -v h="$H" -v hz="$HZ" -v cap="$cap" '$1==w && $2==h && $3==hz && $4<=cap {ok=1} END {exit !ok}' || { log '✗ 目标超预算或 EDID 未提供'; return 3; }
  resolve_target || return 4
  sh "$MODDIR/bin/pace120.sh" internal-off || return 4
  if [ ! -f "$RUN/original_bpp" ]; then
    old=$(max_bpp "$D")
    case "$old" in 18|24|30|36|48) echo "$old" > "$RUN/original_bpp" ;; *) log '✗ 无法保存原始 max_bpp'; return 4 ;; esac
  fi
  rm -f "$MODDIR/hold"
  if ! printf '%s\n' "$BPP" > "$D/max_bpp" || ! start_engine || ! request_apply initial ||
     ! { printf '%s %s %s %s\n' "$W" "$H" "$HZ" "$BPP" > "$MODDIR/hold.tmp" &&
         printf '%s\n' "hold$(date +%s)-$$" > "$RUN/hold.generation.tmp" &&
         mv -f "$RUN/hold.generation.tmp" "$RUN/hold.generation" &&
         mv -f "$MODDIR/hold.tmp" "$MODDIR/hold"; }; then
    rm -f "$MODDIR/hold.tmp"
    cmd_stop || log '✗ 清理未完成，请再次执行 stop 或重启'
    update_desc 切换失败
    return 6
  fi
  # The gate is needed only for this request, not the whole hold interval.
  if ! setprop debug.oah.action '' || ! setprop debug.dpx.enabled 0 || ! ensure_watch; then
    cmd_stop || log '✗ 清理未完成，请再次执行 stop 或重启'
    update_desc 切换失败
    return 6
  fi
  # Recovery belongs to the existing hold, so preserves its manual pause.
  # Call the helper directly under FD 9; never recurse through the controller.
  [ "$is_recover" = 1 ] || rm -f "$RUN/auto_pace_paused"
  sh "$MODDIR/bin/pace120.sh" reconcile || log '⚠ 显示切换已成功；自动调度核验失败，稍后重试'
  update_desc "已保持 ${W}x${H}@${HZ}Hz ${BPP}bpp"
  log '已进入保持，显示器断开连续 30 秒后退出'
}
cmd_selfcheck() {
  echo "设备 $(getprop ro.product.device) / $(getprop ro.build.version.incremental)"
  echo "DP $(connector_status)"
  root=$(find_debugfs)
  echo 'DRM 当前驱动模式'
  if [ -n "$root" ]; then
    awk '/^crtc\[/ {crtc=$0} /^[[:space:]]*mode:/ && !/mode: ""/ {print crtc; print}' "$root/dri/0/state" 2>/dev/null
    echo "DP码流 $(read_stream "$root/drm_dp")"
  else echo 'debugfs 不可用'; fi
  echo 'SF 当前模式与策略上限'
  timeout 5 dumpsys SurfaceFlinger | awk '
    /^Display [0-9]+$/ {section=$0; enabled=!seen[section]++; next}
    /^[^[:space:]]/ {enabled=0}
    enabled && /^[[:space:]]+(connectionType=|renderRate=|activeMode=|displayManagerPolicy=)/ {print section " " $0}'
  echo '协议 HWC config 读回值（最近一次请求）'
  echo "cfg=$(getprop debug.dpx.active_cfg) seq=$(getprop debug.dpx.result_seq) state=$(getprop debug.dpx.state)"
  if [ -f "$MODDIR/hold" ]; then echo "保持目标 $(cat "$MODDIR/hold")"; else echo '保持关闭'; fi
  echo '策略与面板读数无法代表应用实际产帧率'
}

case "$1" in
  selfcheck|status) cmd_selfcheck ;;
  apply|recover|stop|toggle|pace120)
    # mksh closes descriptors opened by a standalone exec before child commands.
    # A descriptor inherited by a re-executed shell remains available to flock.
    if [ "$DPX_CONTROL_LOCK" != "$MODDIR" ]; then
      mkdir -p "$RUN" && chmod 700 "$RUN" || exit 1
      DPX_CONTROL_LOCK="$MODDIR" exec sh "$0" "$@" 9> "$RUN/control.lock"
    fi
    # Only the launch handshake consumes this marker; child controllers must
    # acquire a fresh lock rather than assume they received FD 9.
    unset DPX_CONTROL_LOCK
    lock_control || exit $?
    op=$1; shift
    case "$op" in
      stop) cmd_stop ;;
      pace120) sh "$MODDIR/bin/pace120.sh" "$@" ;;
      apply) cmd_apply "$@" ;;
      recover) cmd_apply recover ;;
      toggle) if [ -f "$MODDIR/hold" ]; then cmd_stop; else cmd_apply; fi ;;
    esac
    ;;
  *) echo 'usage dpxctl.sh apply [W H Hz BPP] | stop | status | selfcheck | pace120 on|off|status|reconcile|preference on|off'; exit 2 ;;
esac
