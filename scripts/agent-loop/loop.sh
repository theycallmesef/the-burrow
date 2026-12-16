#!/usr/bin/env sh
# Work the ready queue unattended: run.sh over and over, one issue at a time.
#   loop.sh [--kind bug|feature|both] [--max N] [--once-empty]
#   loop.sh --status     show the running loop, claimed issues and needs-human (read-only)
# --kind K: passed to run.sh. bug = labelled `bug`, feature = not, both (default) = bugs first.
# --max N: stop after N issues were worked (shipped or failed; default 10).
# --once-empty: exit when nothing is ready. Otherwise an empty queue sleeps and retries.
# One loop per host: holds a flock on .scratch/agent-runs/loop.lock in the main checkout for its
# whole life; a second loop says so and waits.
# Exit 0: stopped by --max or --once-empty. Exit 1: 3 issues failed in a row (a shipped issue
# resets the count; an empty queue does not; wins over --max). Exit 2: bad args, or no flock/pkill.
# Exit 4: run.sh hit an infrastructure failure; stops, no spin. Exit 130: SIGINT/SIGTERM.
# Env: AGENT_LOOP_SLEEP_SECS (default 600) wait between empty-queue checks.
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
sleep_secs="${AGENT_LOOP_SLEEP_SECS:-600}"
case "$sleep_secs" in
  '' | *[!0-9]*) echo "loop: AGENT_LOOP_SLEEP_SECS must be whole seconds, got '$sleep_secs'" >&2; exit 2 ;;
esac

usage() { echo "usage: loop.sh [--kind bug|feature|both] [--max N] [--once-empty] | --status" >&2; exit 2; }

kind=both
max=10
once_empty=no
while [ $# -gt 0 ]; do
  case "$1" in
    --kind)
      [ $# -ge 2 ] || usage
      case "$2" in
        bug | feature | both) kind="$2" ;;
        *) echo "loop: --kind must be bug, feature or both, got '$2'" >&2; exit 2 ;;
      esac
      shift 2 ;;
    --max)
      [ $# -ge 2 ] || { echo "loop: --max needs a number" >&2; exit 2; }
      case "$2" in
        '' | *[!0-9]* | 0) echo "loop: --max needs a positive integer, got '$2'" >&2; exit 2 ;;
      esac
      max="$2"; shift 2 ;;
    --once-empty) once_empty=yes; shift ;;
    --status) [ $# -eq 1 ] || usage; exec sh "$here/status.sh" ;;
    *) usage ;;
  esac
done

max_fails=3

command -v flock >/dev/null 2>&1 || { echo "loop: needs flock (util-linux) on PATH" >&2; exit 2; }
command -v pkill >/dev/null 2>&1 || { echo "loop: needs pkill (procps) on PATH" >&2; exit 2; }

# The main checkout's log dir, so loops started from any worktree share one lock.
common_dir="$(git rev-parse --path-format=absolute --git-common-dir)"
lock_dir="$(dirname "$common_dir")/.scratch/agent-runs"
mkdir -p "$lock_dir"
lock="$lock_dir/loop.lock"
exec 9>"$lock"
if ! flock -n 9; then
  echo "loop: another loop is running (lock $lock); waiting for it to exit"
  flock 9
fi

# Children run in the background so a signal reaches on_signal at once; forward SIGTERM to the
# child and its own children (a hung gh/git would otherwise hold off run.sh's trap).
child=''
on_signal() {
  trap '' INT TERM
  if [ -n "$child" ]; then
    kill -TERM "$child" 2>/dev/null || true
    pkill -TERM -P "$child" 2>/dev/null || true
    wait "$child" 2>/dev/null || true
  fi
  echo "loop: interrupted; stopping" >&2
  exit 130
}
trap on_signal INT TERM

# Children don't inherit the lock fd: a leftover child must not keep the host locked.
run_child() {
  "$@" 9>&- &
  child=$!
  child_rc=0
  wait "$child" || child_rc=$?
  child=''
  return "$child_rc"
}

worked=0
fails=0
while :; do
  rc=0
  run_child sh "$here/run.sh" "$kind" || rc=$?
  case "$rc" in
    0 | 1)
      worked=$((worked + 1))
      if [ "$rc" = 0 ]; then
        fails=0
      else
        fails=$((fails + 1))
        if [ "$fails" -ge "$max_fails" ]; then
          echo "loop: $max_fails issues failed in a row; stopping" >&2
          exit 1
        fi
        echo "loop: issue failed ($fails in a row); continuing"
      fi
      if [ "$worked" -ge "$max" ]; then
        echo "loop: reached --max $max"
        exit 0
      fi ;;
    3)
      if [ "$once_empty" = yes ]; then
        echo "loop: queue empty"
        exit 0
      fi
      echo "loop: queue empty; sleeping ${sleep_secs}s"
      run_child sleep "$sleep_secs" ;;
    *)
      echo "loop: run.sh exited $rc; stopping" >&2
      exit "$rc" ;;
  esac
done
