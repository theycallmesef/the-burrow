# Sourced by the agent-loop scripts: bound every git network call so a dead connection fails
# instead of hanging the loop. Without this, a wedged `git fetch` over ssh waits forever.
# ssh: give up connecting after 15s, and drop a link silent for 60s (4 missed 15s keepalives).
# https: abort a transfer under 1 KB/s for 60s.
# Idempotent: a child script that sources it again keeps the options once.
case "${GIT_SSH_COMMAND:-}" in
  *ServerAliveInterval*) ;;
  *) GIT_SSH_COMMAND="${GIT_SSH_COMMAND:-ssh} -o ConnectTimeout=15 -o ServerAliveInterval=15 -o ServerAliveCountMax=4" ;;
esac
export GIT_SSH_COMMAND
export GIT_HTTP_LOW_SPEED_LIMIT="${GIT_HTTP_LOW_SPEED_LIMIT:-1000}"
export GIT_HTTP_LOW_SPEED_TIME="${GIT_HTTP_LOW_SPEED_TIME:-60}"
