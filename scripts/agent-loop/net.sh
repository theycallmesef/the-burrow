# Sourced by the agent-loop scripts: bound every network call so a dead connection fails
# instead of hanging the loop. Without this, a wedged `git fetch` over ssh waits forever.
# ssh: give up connecting after 15s, and drop a link silent for 60s (4 missed 15s keepalives).
# https (git): abort a transfer under 1 KB/s for 60s.
# gh: each call killed after AGENT_GH_SECS (default 90); a killed call exits 124, a failure.
# Idempotent: a child script that sources it again keeps the options once.
case "${GIT_SSH_COMMAND:-}" in
  *ServerAliveInterval*) ;;
  *) GIT_SSH_COMMAND="${GIT_SSH_COMMAND:-ssh} -o ConnectTimeout=15 -o ServerAliveInterval=15 -o ServerAliveCountMax=4" ;;
esac
export GIT_SSH_COMMAND
export GIT_HTTP_LOW_SPEED_LIMIT="${GIT_HTTP_LOW_SPEED_LIMIT:-1000}"
export GIT_HTTP_LOW_SPEED_TIME="${GIT_HTTP_LOW_SPEED_TIME:-60}"

gh() { timeout -k 5 "${AGENT_GH_SECS:-90}" gh "$@"; }
