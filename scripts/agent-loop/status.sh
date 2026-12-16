#!/usr/bin/env sh
# Show what the agent loop holds: running loop, claimed issues, issues waiting on a human.
#   status.sh        (also: loop.sh --status)
# Env: AGENT_REPO (default theycallmesef/the-burrow).
# Read-only. Exit 0; 4 if gh or origin cannot be reached.
set -eu
. "$(cd "$(dirname "$0")" && pwd)/git-net.sh"
repo="${AGENT_REPO:-theycallmesef/the-burrow}"

common_dir="$(git rev-parse --path-format=absolute --git-common-dir)"
runs_root="$(dirname "$common_dir")/.scratch/agent-runs"

# Loop lock: held means a loop.sh is running on this host.
if [ -e "$runs_root/loop.lock" ] && command -v flock >/dev/null 2>&1; then
  if flock -n "$runs_root/loop.lock" true 2>/dev/null; then
    echo "loop: not running on this host"
  else
    echo "loop: RUNNING on this host"
  fi
else
  echo "loop: not running on this host"
fi

git fetch -q origin '+refs/heads/claim/*:refs/remotes/origin/claim/*' 2>/dev/null || true
now="$(date +%s)"

echo
echo "claimed:"
issues="$(gh issue list --repo "$repo" --label claimed --state open --limit 100 --json number,title)" ||
  { echo "status: cannot list issues with gh" >&2; exit 4; }
open_prs="$(gh pr list --repo "$repo" --state open --limit 200 --json number,headRefName,url)" || open_prs='[]'
count=0
for n in $(printf '%s' "$issues" | jq -r '.[].number'); do
  count=$((count + 1))
  title="$(printf '%s' "$issues" | jq -r --argjson n "$n" '.[] | select(.number == $n) | .title')"
  ref="refs/remotes/origin/claim/$n"
  if git show-ref --verify --quiet "$ref"; then
    ts="$(git log -1 --format=%ct "$ref")"
    run="$(git log -1 --format=%s "$ref" | sed 's/^claim #[0-9]* run //')"
    age=$((now - ts))
    held="claim/$n, run $run, $((age / 3600))h$(((age % 3600) / 60))m ago"
  else
    held="no claim/$n branch (hand label? release it)"
  fi
  pr="$(printf '%s' "$open_prs" | jq -r --arg p "issue-$n-" '[.[] | select(.headRefName | startswith($p))][0].url // empty')"
  printf '  #%s %s\n    %s%s\n' "$n" "$title" "$held" "${pr:+; PR $pr}"
done
[ "$count" -gt 0 ] || echo "  none"

# Claim branches with no claimed label (a failed label step, or an interrupted run).
orphans=''
for r in $(git for-each-ref --format='%(refname:strip=3)' refs/remotes/origin/claim/); do
  cn="${r#claim/}"
  printf '%s' "$issues" | jq -e --argjson n "${cn:-0}" 'any(.[]; .number == $n)' >/dev/null 2>&1 || orphans="$orphans $r"
done
[ -z "$orphans" ] || { echo; echo "claim branches without a claimed issue:$orphans"; }

echo
echo "needs-human:"
nh="$(gh issue list --repo "$repo" --label needs-human --state open --limit 100 --json number,title --jq '.[] | "  #\(.number) \(.title)"')" || nh=''
[ -n "$nh" ] && echo "$nh" || echo "  none"
