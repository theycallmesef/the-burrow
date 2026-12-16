#!/usr/bin/env sh
# Hand an issue back: delete claim/<n>, drop `claimed`, add `ready-for-agent`
# (and `needs-human` with --needs-human), comment the reason.
#   release-issue.sh <n> [reason] [--needs-human]
# Env: AGENT_REPO (default theycallmesef/the-burrow).
# Exit 0 released (idempotent on a missing claim) · 2 bad usage · other non-zero: origin or gh failed.
set -eu
. "$(cd "$(dirname "$0")" && pwd)/git-net.sh"
repo="${AGENT_REPO:-theycallmesef/the-burrow}"

usage() { echo "usage: release-issue.sh <issue number> [reason] [--needs-human]" >&2; exit 2; }

[ $# -ge 1 ] || usage
n="$1"
shift
case "$n" in '' | *[!0-9]*) usage ;; esac

reason=''
needs_human=no
for a in "$@"; do
  case "$a" in
    --needs-human) needs_human=yes ;;
    *) [ -z "$reason" ] || usage; reason="$a" ;;
  esac
done

# Delete first: if the label step fails, the next reaper pass sees no claim branch.
if git ls-remote --exit-code --heads origin "claim/$n" >/dev/null 2>&1; then
  git push -q origin --delete "claim/$n"
fi

if [ "$needs_human" = yes ]; then
  gh issue edit "$n" --repo "$repo" --remove-label claimed --add-label ready-for-agent --add-label needs-human >/dev/null
else
  gh issue edit "$n" --repo "$repo" --remove-label claimed --add-label ready-for-agent >/dev/null
fi
gh issue comment "$n" --repo "$repo" --body "Released${reason:+: $reason}" >/dev/null
echo "released #$n"
