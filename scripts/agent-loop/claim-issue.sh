#!/usr/bin/env sh
# Take the lock on an issue: push claim/<n> to origin, then label + comment.
#   claim-issue.sh <n>
# Env: AGENT_REPO (default theycallmesef/the-burrow), AGENT_RUN_ID, AGENT_WORK_BRANCH.
# Exit 0 claimed · 1 already claimed (claim/<n> exists; GitHub untouched) · 2 bad usage
#      · 4 infra failure (push failed, or lock rolled back); git/gh errors go to stderr.
# Run it before working an issue by hand, or the loop may pick it up.
set -eu
. "$(cd "$(dirname "$0")" && pwd)/net.sh"
repo="${AGENT_REPO:-theycallmesef/the-burrow}"
base=main
run_id="${AGENT_RUN_ID:-manual-$(date -u +%Y%m%dT%H%M%SZ)}"

case "${1:-}" in '' | *[!0-9]*) echo "usage: claim-issue.sh <issue number>" >&2; exit 2 ;; esac
[ $# -eq 1 ] || { echo "usage: claim-issue.sh <issue number>" >&2; exit 2; }
n="$1"

git fetch -q origin "$base" || { echo "claim: cannot fetch origin/$base" >&2; exit 4; }
tip="$(git rev-parse "origin/$base")"
# A unique commit per claim: its sha never matches an existing claim/<n> (so the push is a real
# race, not a no-op), and its commit time is the claim time the stale reaper reads.
note="claim #$n run $run_id"
claim_commit="$(git commit-tree "$tip^{tree}" -p "$tip" -m "$note")"

# Ref creation is atomic: of two simultaneous claimants one push is rejected. Any other push
# failure (ssh, auth, network) is infra, not a claim: check that claim/<n> really exists.
if ! push_err="$(git push -q origin "$claim_commit:refs/heads/claim/$n" 2>&1)"; then
  rc=0
  git ls-remote --exit-code --heads origin "claim/$n" >/dev/null 2>&1 || rc=$?
  if [ "$rc" -eq 0 ]; then
    echo "claim: #$n already claimed (claim/$n exists)" >&2
    exit 1
  fi
  echo "claim: push of claim/$n failed: $(printf '%s' "$push_err" | tail -n 3 | tr '\n' ' ')" >&2
  exit 4
fi

rollback() {
  git push -q origin --delete "claim/$n" 2>/dev/null || true
  echo "claim: $1; lock rolled back" >&2
  exit 4
}

gh issue edit "$n" --repo "$repo" --add-label claimed --remove-label ready-for-agent >/dev/null ||
  rollback "cannot relabel #$n"
gh issue comment "$n" --repo "$repo" --body "Claimed by run \`$run_id\`${AGENT_WORK_BRANCH:+, work branch \`$AGENT_WORK_BRANCH\`}." >/dev/null ||
  rollback "cannot comment on #$n"
echo "claimed #$n"
