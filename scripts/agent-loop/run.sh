#!/usr/bin/env sh
# One iteration of the agent loop: pick the next ready GitHub issue on the fork, claim it,
# work it in its own worktree through three fresh headless `claude -p` sessions
# (1 /implement, 2 /health-review + fixes, 3 /ship-it), verify each stage itself, label.
#   run.sh [bug|feature|both]      (default both: bugs first, then lowest number)
# Env: AGENT_REPO (default theycallmesef/the-burrow), AGENT_STALE_SECS (21600),
#      AGENT_STAGE_SECS (per-stage budget, default 3600; stage 1 gets 2x), AGENT_RESUME_MAX (3).
# Exit 0 shipped · 1 issue failed (released, needs-human) · 2 bad args/env · 3 nothing ready
#      · 4 infra failure (missing tool, origin or gh) · 130 interrupted.
# Docs: docs/agent-loop.md
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/net.sh"
repo="${AGENT_REPO:-theycallmesef/the-burrow}"
base=main
kind="${1:-both}"
[ $# -le 1 ] || { echo "usage: run.sh [bug|feature|both]" >&2; exit 2; }
case "$kind" in bug | feature | both) ;; *) echo "run: kind must be bug, feature or both, got '$kind'" >&2; exit 2 ;; esac

posint() { # <name> <value>
  case "$2" in '' | *[!0-9]*) echo "run: $1 must be whole seconds, got '$2'" >&2; exit 2 ;; esac
  case "$2" in *[1-9]*) ;; *) echo "run: $1 must be positive, got '$2'" >&2; exit 2 ;; esac
}
stale_secs="${AGENT_STALE_SECS:-21600}"
stage_secs="${AGENT_STAGE_SECS:-3600}"
resume_max="${AGENT_RESUME_MAX:-3}"
posint AGENT_STALE_SECS "$stale_secs"
posint AGENT_STAGE_SECS "$stage_secs"
case "$resume_max" in '' | *[!0-9]*) echo "run: AGENT_RESUME_MAX must be a whole number, got '$resume_max'" >&2; exit 2 ;; esac
stale_secs=$((stale_secs + 0))
stage_secs=$((stage_secs + 0))
resume_max=$((resume_max + 0))

run_id="$(date -u +%Y%m%dT%H%M%SZ)-$$"
root="$(git rev-parse --show-toplevel)"
common_dir="$(git rev-parse --path-format=absolute --git-common-dir)"
runs_root="$(dirname "$common_dir")/.scratch/agent-runs"
run_dir=''
wt=''
branch=''
n=''
drop_branch=no
stage_pid=''
work_note=''

log() {
  if [ -n "$run_dir" ]; then printf '%s run: %s\n' "$(date -u +%H:%M:%S)" "$*" >>"$run_dir/run.log"; fi
  printf 'run: %s\n' "$*" >&2
}

# --- Exit paths -----------------------------------------------------------
on_signal() {
  trap '' INT TERM
  if [ -n "$stage_pid" ]; then
    kill -TERM "$stage_pid" 2>/dev/null || true
    kill -TERM -- "-$stage_pid" 2>/dev/null || true
    wait "$stage_pid" 2>/dev/null || true
  fi
  push_work || true
  echo "run: interrupted" >&2
  exit 130
}
trap on_signal INT TERM

# Every exit path removes the worktree (and the local branch once pushed or empty).
on_exit() { # <status>
  trap '' INT TERM
  if [ -n "$wt" ] && [ -d "$wt" ]; then
    git worktree remove --force "$wt" >>"${run_dir:-/dev/null}/run.log" 2>&1 || true
  fi
  if [ "$drop_branch" = yes ] && [ -n "$branch" ]; then
    git branch -q -D "$branch" >/dev/null 2>&1 || true
  fi
  exit "$1"
}
trap 'on_exit $?' EXIT

# Push the worktree's HEAD to origin as the work branch if it has commits ahead of origin/main.
# Never forced; capped at 120s. Sets $work_note for the release comment.
push_work() {
  work_note=''
  [ -n "$wt" ] && [ -d "$wt" ] || return 0
  head_ref="$(git -C "$wt" symbolic-ref -q HEAD 2>/dev/null)" || head_ref=''
  ahead="$(git -C "$wt" rev-list --count "origin/$base..HEAD" 2>/dev/null)" || ahead=''
  case "$ahead" in
    0)
      [ "$head_ref" != "refs/heads/$branch" ] || drop_branch=yes
      work_note="No commits on \`$branch\`; nothing pushed." ;;
    *[!0-9]* | '')
      work_note="Could not count commits on \`$branch\`; not pushed." ;;
    *)
      if timeout -k 5 120 git -C "$wt" push -q origin "HEAD:refs/heads/$branch" >>"$run_dir/run.log" 2>&1; then
        [ "$head_ref" != "refs/heads/$branch" ] || drop_branch=yes
        work_note="Work branch (pushed to origin): \`$branch\`."
      else
        work_note="Push of \`$branch\` failed; branch kept in the local checkout."
      fi ;;
  esac
  log "$work_note"
}

die_infra() {
  log "infra failure: $1"
  push_work || true
  exit 4
}

# Fail the issue: push the work, release with needs-human, comment stage + reason + log tail.
fail_issue() { # <stage> <reason> <stage log>
  log "FAIL $1: $2"
  push_work || true
  tail_log="$(tail -n 50 "$run_dir/run.log" 2>/dev/null || true)"
  body="Run \`$run_id\` failed at stage \`$1\`: $2

$work_note

Last 50 log lines:
\`\`\`
$tail_log
\`\`\`"
  trap '' INT TERM
  sh "$here/release-issue.sh" "$n" "$body" --needs-human >/dev/null 2>&1 || log "release of #$n failed; fix labels by hand"
  exit 1
}

# --- Preflight ------------------------------------------------------------
for tool in claude git jq gh timeout podman; do
  # Without net.sh's gh function, which `command -v` would accept in place of the binary.
  (unset -f gh; command -v "$tool" >/dev/null 2>&1) || die_infra "needs $tool on PATH"
done
gh api "repos/$repo" >/dev/null 2>&1 || die_infra "cannot reach repos/$repo with gh"
git fetch -q origin "$base" || die_infra "cannot fetch origin/$base"
mkdir -p "$runs_root"
for l in claimed pr-open needs-human idea; do
  gh label create "$l" --repo "$repo" --color BFD4F2 >/dev/null 2>&1 || true
done

# --- Stale reaper ---------------------------------------------------------
# A claim/<n> branch whose tip is older than $stale_secs with no open PR for #n is released.
open_prs="$(gh pr list --repo "$repo" --state open --limit 200 --json number,headRefName,baseRefName,body,url)" ||
  die_infra "cannot list pull requests"
closing_prs() { # <n>: numbers of open PRs that close #<n> (issue-<n>- head, or Closes/Fixes/Resolves #<n>)
  printf '%s' "$open_prs" | jq -r --arg p "issue-$1-" --arg re "(closes|fixes|resolves) #$1([^0-9]|$)" \
    '.[] | select((.headRefName | startswith($p)) or ((.body // "") | test($re; "i"))) | .number'
}
git fetch -q origin '+refs/heads/claim/*:refs/remotes/origin/claim/*' 2>/dev/null || true
now="$(date +%s)"
git for-each-ref --format='%(refname:strip=3) %(committerdate:unix)' refs/remotes/origin/claim/ |
  while read -r ref ts; do
    cn="${ref#claim/}"
    case "$cn" in '' | *[!0-9]*) continue ;; esac
    [ $((now - ts)) -ge "$stale_secs" ] || continue
    [ -z "$(closing_prs "$cn")" ] || continue
    log "releasing stale claim #$cn"
    sh "$here/release-issue.sh" "$cn" "stale claim (older than ${stale_secs}s, no open PR)" >/dev/null 2>&1 ||
      log "kept stale claim #$cn: release failed"
  done

# --- Selection ------------------------------------------------------------
# Eligible: open, ready-for-agent, none of claimed/pr-open/needs-human/idea, of the run's kind,
# not a parent spec (has sub-issues), every native blocked_by closed, no open PR already closing it.
candidates="$(gh issue list --repo "$repo" --label ready-for-agent --state open --limit 200 --json number,labels)" ||
  die_infra "cannot list issues"
order="$(printf '%s' "$candidates" | jq -r --arg kind "$kind" '
  [.[] | {number, bug: any(.labels[]; .name == "bug"), skip: any(.labels[]; .name | IN("claimed","pr-open","needs-human","idea"))}
   | select(.skip | not)
   | select($kind == "both" or ($kind == "bug" and .bug) or ($kind == "feature" and (.bug | not)))]
  | sort_by([(if .bug then 0 else 1 end), .number]) | .[].number')"

n=''
for c in $order; do
  subs="$(gh api "repos/$repo/issues/$c" --jq '.sub_issues_summary.total // 0')" || die_infra "cannot read #$c"
  if [ "$subs" -gt 0 ]; then log "skip #$c: parent spec with sub-issues"; continue; fi
  open_blockers="$(gh api "repos/$repo/issues/$c/dependencies/blocked_by" --jq '[.[] | select(.state == "open")] | length')" ||
    die_infra "cannot read blockers of #$c"
  if [ "$open_blockers" -gt 0 ]; then log "skip #$c: $open_blockers open blocker(s)"; continue; fi
  elsewhere="$(closing_prs "$c" | head -n 1)"
  if [ -n "$elsewhere" ]; then log "done elsewhere: #$c PR #$elsewhere"; continue; fi

  title="$(gh issue view "$c" --repo "$repo" --json title --jq .title)" || die_infra "cannot read #$c"
  slug="$(printf '%s' "$title" | tr '[:upper:]' '[:lower:]' | sed 's/[^a-z0-9]\{1,\}/-/g; s/^-//; s/-$//' | cut -c1-40 | sed 's/-$//')"
  branch="issue-$c-${slug:-work}"
  if git show-ref --verify --quiet "refs/heads/$branch" || git ls-remote --exit-code --heads origin "$branch" >/dev/null 2>&1; then
    branch="$branch-$(date -u +%Y%m%d%H%M%S)"
  fi
  rc=0
  AGENT_RUN_ID="$run_id" AGENT_WORK_BRANCH="$branch" sh "$here/claim-issue.sh" "$c" >/dev/null || rc=$?
  case "$rc" in
    0) n="$c"; break ;;
    1) log "lost claim race for #$c"; branch=''; continue ;;
    *) branch=''; die_infra "claim of #$c failed (exit $rc)" ;;
  esac
done
[ -n "$n" ] || { log "nothing ready ($kind)"; exit 3; }

run_dir="$runs_root/$n-$run_id"
mkdir -p "$run_dir"
log "picked #$n ($title), branch $branch"

wt="$root/.claude/worktrees/agent-$run_id"
mkdir -p "$root/.claude/worktrees"
git worktree add -q -b "$branch" "$wt" "origin/$base" >>"$run_dir/run.log" 2>&1 || fail_issue worktree "git worktree add failed" "$run_dir/run.log"

# --- Stage plumbing -------------------------------------------------------
# One fresh headless session per stage, capped by `timeout`; prompt on stdin, stream-json appended
# to <jsonl>. Runs in the background and waits so a signal reaches on_signal mid-stage.
run_stage() { # <secs> <jsonl> <prompt> [claude args...]
  secs="$1"; out="$2"; prompt="$3"
  shift 3
  stage_limit="$secs"
  stage_start="$(date +%s)"
  printf '%s\n' "$prompt" | (cd "$wt" && exec env AGENT_RUN_ID="$run_id" timeout -k 10 "$secs" claude -p --permission-mode auto --output-format stream-json --verbose "$@") >>"$out" 2>>"$run_dir/run.log" &
  stage_pid=$!
  stage_rc=0
  wait "$stage_pid" || stage_rc=$?
  stage_pid=''
  stage_elapsed=$(($(date +%s) - stage_start))
  return "$stage_rc"
}

check_stage() { # <stage> <rc> <secs> <log> [what]
  case "$2" in
    0) ;;
    124) fail_issue "$1" "timeout after $3s${5:+ $5}" "$4" ;;
    137)
      if [ "$stage_elapsed" -ge "$stage_limit" ]; then fail_issue "$1" "timeout after $3s${5:+ $5}" "$4"; fi
      fail_issue "$1" "claude killed (exit 137) after ${stage_elapsed}s${5:+ $5}" "$4" ;;
    *) fail_issue "$1" "claude exited $2${5:+ $5}" "$4" ;;
  esac
}

# Last non-empty line of the last result event in a stage log, whitespace-trimmed.
result_line() { # <jsonl>
  jq -Rnr '[inputs | (try fromjson catch null) | objects | select(.type == "result")] | last | .result // ""' "$1" |
    awk 'NF { l = $0 } END { gsub(/^[ \t\r]+|[ \t\r]+$/, "", l); print l }'
}

# Run a stage until its log ends with an AGENT-RESULT line; a clean exit without one resumes the
# session with <nudge>, up to $resume_max times, all sharing the stage budget.
run_until_result() { # <stage> <secs> <jsonl> <prompt> <nudge>
  stage_resumes=0
  stage_left="$2"
  run_stage "$stage_left" "$3" "$4" || :
  stage_what=''
  while :; do
    stage_left=$((stage_left - stage_elapsed))
    stage_result="$(result_line "$3")"
    case "$stage_result" in 'AGENT-RESULT: skipped '?*) return 0 ;; esac
    check_stage "$1" "$stage_rc" "$2" "$3" "$stage_what"
    case "$stage_result" in AGENT-RESULT:*) return 0 ;; esac
    [ "$stage_resumes" -lt "$resume_max" ] || fail_issue "$1" "no result line after $stage_resumes resumes" "$3"
    [ "$stage_left" -gt 0 ] || fail_issue "$1" "timeout after $2s before resume $((stage_resumes + 1))" "$3"
    stage_sid="$(jq -Rr 'try fromjson catch empty | objects | .session_id // empty' "$3" | tail -n 1)"
    [ -n "$stage_sid" ] || fail_issue "$1" "no result line and no session to resume" "$3"
    stage_resumes=$((stage_resumes + 1))
    stage_what="on resume $stage_resumes"
    log "stage $1: no result line; resuming $stage_sid ($stage_resumes/$resume_max, ${stage_left}s left)"
    run_stage "$stage_left" "$3" "$5" --resume "$stage_sid" || :
  done
}

# Check $stage_result against the success line <prefix> (plus digits with `number`).
expect_result() { # <stage> <jsonl> <prefix> [number]
  unreadable="unreadable result line: $stage_result"
  case "$stage_result" in
    'AGENT-RESULT: skipped '?*) fail_issue "$1" "agent skipped: ${stage_result#AGENT-RESULT: skipped }" "$2" ;;
    "$3"*) result_tail="${stage_result#"$3"}" ;;
    *) fail_issue "$1" "$unreadable" "$2" ;;
  esac
  if [ -n "${4:-}" ]; then
    case "$result_tail" in '' | *[!0-9]*) fail_issue "$1" "$unreadable" "$2" ;; esac
  elif [ -n "$result_tail" ]; then
    fail_issue "$1" "$unreadable" "$2"
  fi
}

# Facts every headless session needs: its own memory dir is not loaded in a worktree.
env_note="Headless run in a git worktree of the-burrow: nobody answers questions; never ask one.
Bun is NOT installed on this host. Run every bun/bunx command in a container from the worktree root:
  podman run --rm -v \"\$PWD\":/app:Z -w /app docker.io/oven/bun:1 sh -c '<bun commands>'
(use it for bun test, bunx tsc --noEmit, bun run verify-custom, bun run build, and the seed/export gates).
The image has no git, so test/export-not-ignored.test.ts always fails there; check its git check-ignore probes on the host instead.
'bun run export' leaves export/ behind and that fails test/verify-custom.test.ts: delete export/ after running the gates.
gh defaults to upstream here: always pass --repo $repo. Issue #$n lives on $repo. Never push to or open PRs on upstream.
Branch is $branch, base is $base. Every commit message in this run ends with (#$n)."

result_trailer() { # <success line>
  printf 'End your final message with exactly one line, the last one:\n%s\nonce the stage is complete, or if you cannot finish:\nAGENT-RESULT: skipped <reason>' "$1"
}

# --- Stage 1: implement ---------------------------------------------------
s1_log="$run_dir/implement.jsonl"
log "stage 1: implement"
s1_trailer="$(result_trailer "AGENT-RESULT: implemented #$n")"
run_until_result implement "$((stage_secs * 2))" "$s1_log" "/implement $n

$env_note
Implement the issue, run the verification gates from AGENTS.md section 6 (in the container), and commit.
$s1_trailer" "Continue /implement $n from where you stopped, same headless instructions: finish, pass the gates, commit with (#$n).
$s1_trailer"
expect_result implement "$s1_log" "AGENT-RESULT: implemented #$n"
git fetch -q origin "$base" || die_infra "cannot fetch origin/$base"
ahead="$(git -C "$wt" rev-list --count "origin/$base..HEAD")"
[ "$ahead" -gt 0 ] || fail_issue implement "no commits ahead of origin/$base" "$s1_log"

# --- Stage 2: review ------------------------------------------------------
s2_log="$run_dir/review.jsonl"
log "stage 2: review"
s2_trailer="$(result_trailer "AGENT-RESULT: reviewed #$n")"
run_until_result review "$stage_secs" "$s2_log" "/health-review

$env_note
Review this branch's changes against origin/$base. Fix EVERY blocker and apply the optional nits that are cheap and safe; re-run the gates (in the container); commit the fixes. Save the full review text to $run_dir/review.md. List anything you cannot fix in review.md under '### Unresolved'.
$s2_trailer" "Continue /health-review from where you stopped, same headless instructions: fix blockers, re-run gates, commit with (#$n), save the review to $run_dir/review.md.
$s2_trailer"
expect_result review "$s2_log" "AGENT-RESULT: reviewed #$n"

# --- Stage 3: ship --------------------------------------------------------
s3_log="$run_dir/ship.jsonl"
log "stage 3: ship"
s3_trailer="$(result_trailer "AGENT-RESULT: shipped #$n PR#<number>")"
run_until_result ship "$stage_secs" "$s3_log" "/ship-it

$env_note
Headless overrides (these win over any interactive step in the skill):
- Open the PR against $base on $repo from $branch; body says 'Closes #$n' (and 'Refs #<parent>' if the issue names a Parent).
- Fix security-review findings instead of pausing, then re-run the gates.
- Put a '## Security review' section in the PR body: each finding, its fix and commit; or 'Clean'. List findings you cannot safely fix under '### Unresolved'.
- Apply proposed architecture-doc edits without pausing and mention them in the PR body.
- List every modified existing test in the PR body with the reason.
- The security-review report is not your final answer: keep going through commits, push and PR. You are done only when the PR is open.
$s3_trailer" "Continue /ship-it from where you stopped, same headless overrides: commit, push $branch to origin and open the PR against $base on $repo. You are done only when the PR is open.
$s3_trailer"
expect_result ship "$s3_log" "AGENT-RESULT: shipped #$n PR#" number

head_prs="$(gh pr list --repo "$repo" --state open --head "$branch" --json number,baseRefName,url,body)" || die_infra "cannot list pull requests"
[ "$(printf '%s' "$head_prs" | jq length)" -gt 0 ] || fail_issue ship "no open PR with head $branch" "$s3_log"
pr="$(printf '%s' "$head_prs" | jq -c --arg b "$base" '[.[] | select(.baseRefName == $b)][0] // empty')"
if [ -z "$pr" ]; then
  wrong="$(printf '%s' "$head_prs" | jq -r '.[0] | "#\(.number) targets \(.baseRefName)"')"
  fail_issue ship "open PR $wrong, not $base" "$s3_log"
fi
pr_number="$(printf '%s' "$pr" | jq -r '.number')"
[ "$result_tail" -eq "$pr_number" ] || fail_issue ship "result line says PR#$result_tail, open PR is #$pr_number" "$s3_log"
pr_url="$(printf '%s' "$pr" | jq -r '.url')"

# An '### Unresolved' section with any entry besides a "none"/"no …"/"n/a" line needs a human.
unresolved="$(printf '%s' "$pr" | jq -r '.body // ""' | awk '
  /^### Unresolved/ { in_sec = 1; next }
  in_sec && /^#/ { in_sec = 0 }
  in_sec && NF && tolower($0) !~ /^[ \t*-]*((none|n\/a|no (unresolved|findings|issues))[a-z .]*)?\.?[ \t]*$/ { found = 1 }
  END { print found ? "yes" : "no" }')"

# --- Success --------------------------------------------------------------
gh issue edit "$n" --repo "$repo" --add-label pr-open --remove-label claimed >/dev/null || die_infra "cannot relabel #$n pr-open"
if [ "$unresolved" = yes ]; then
  gh issue edit "$n" --repo "$repo" --add-label needs-human >/dev/null || die_infra "cannot label #$n needs-human"
  log "PR has unresolved findings: needs-human"
fi
gh issue comment "$n" --repo "$repo" --body "PR opened by run \`$run_id\`: $pr_url" >/dev/null || die_infra "cannot comment on #$n"
git push -q origin --delete "claim/$n" || log "could not delete claim/$n"
log "done: #$n -> $pr_url"
