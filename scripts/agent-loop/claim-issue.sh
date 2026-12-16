#!/usr/bin/env sh
# Take the lock on an issue: push claim/<n> to origin, then label + comment.
#   claim-issue.sh <n>
# Env: AGENT_REPO (default theycallmesef/the-burrow), AGENT_RUN_ID, AGENT_WORK_BRANCH.
# Exit 0 claimed · 1 already claimed (GitHub untouched) · 2 bad usage · 4 infra failure (lock rolled back).
# Run it before working an issue by hand, or the loop may pick it up.
set -eu
. "$(cd "$(dirname "$0")" && pwd)/git-net.sh"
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

# Ref creation is atomic: of two simultaneous claimants one push is rejected.
if ! git push -q origin "$claim_commit:refs/heads/claim/$n" 2>/dev/null; then
  echo "claim: #$n already claimed (claim/$n exists)" >&2
  exit 1
fi

rollback() {
  git push -q origin --delete "claim/$n" 2>/dev/null || true
  echo "claim: $1; lock rolled back" >&2
  exit 4
}

gh issue edit "$n" --repo "$repo" --add-label claimed --remove-label ready-for-agent >/dev/null 2>&1 ||
  rollback "cannot relabel #$n"
gh issue comment "$n" --repo "$repo" --body "Claimed by run \`$run_id\`${AGENT_WORK_BRANCH:+, work branch \`$AGENT_WORK_BRANCH\`}." >/dev/null 2>&1 ||
  rollback "cannot comment on #$n"
echo "claimed #$n"
