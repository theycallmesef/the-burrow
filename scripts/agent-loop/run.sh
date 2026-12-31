#!/usr/bin/env sh
# One iteration of the agent loop: pick the next ready GitHub issue on the fork, claim it,
# work it in its own worktree through three fresh headless `claude -p` sessions
# (1 /implement, 2 /health-review + fixes, 3 /ship-it), verify each stage itself, label.
# An issue whose one open blocker has an open loop PR is stacked on that PR's branch (draft PR,
# `stacked` label, `Stacked on #<pr>` header); unstack it by hand after the parent merges.
#   run.sh [bug|feature|both]      (default both: bugs first, then lowest number)
# Env: AGENT_REPO (default theycallmesef/the-burrow), AGENT_STALE_SECS (21600),
#      AGENT_STAGE_SECS (per-stage budget, default 3600; stage 1 gets 2x), AGENT_RESUME_MAX (3),
#      AGENT_KOIN_SEEDS (koin-property seeds in the stages' containers, default 20; CI runs 150).
# Exit 0 shipped · 1 issue failed (released, needs-human) · 2 bad args/env · 3 nothing ready
#      · 4 infra failure (missing tool, origin or gh, or a command that failed with
#      an undocumented status, which is logged) · 130 interrupted.
# Docs: docs/agent-loop.md
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/net.sh"
repo="${AGENT_REPO:-theycallmesef/the-burrow}"
# owner/name only: it is spliced into a jq program below (gh --jq takes no --arg).
case "$repo" in
  */*/* | /* | */ | *[!A-Za-z0-9._/-]*) echo "run: AGENT_REPO must be owner/name, got '$repo'" >&2; exit 2 ;;
  */*) ;;
  *) echo "run: AGENT_REPO must be owner/name, got '$repo'" >&2; exit 2 ;;
esac
repo_lc="$(printf '%s' "$repo" | tr '[:upper:]' '[:lower:]')"
base=main
stack_on='' # the parent PR's head branch when this run stacks, else empty
stack_pr=''
stack_blocker='' # the one open blocker issue whose PR this run stacks on
run_base="$base" # what the work branch starts from and the PR targets
start=''         # the commit the work branch started at; "ahead" counts from here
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
koin_seeds="${AGENT_KOIN_SEEDS:-20}"
posint AGENT_STALE_SECS "$stale_secs"
posint AGENT_STAGE_SECS "$stage_secs"
posint AGENT_KOIN_SEEDS "$koin_seeds"
case "$resume_max" in '' | *[!0-9]*) echo "run: AGENT_RESUME_MAX must be a whole number, got '$resume_max'" >&2; exit 2 ;; esac
stale_secs=$((stale_secs + 0))
stage_secs=$((stage_secs + 0))
resume_max=$((resume_max + 0))

run_dir=''
wt=''
branch=''
n=''
drop_branch=no
stage_pid=''
work_note=''

log() {
  if [ -n "$run_dir" ]; then printf '%s run: %s\n' "$(date -u +%H:%M:%S)" "$*" >>"$run_dir/run.log"; fi
  printf 'run: %s\n' "$*" >&2 2>/dev/null || true # a closed terminal must not end the run
}

# release-issue.sh; on failure, its exit status and last 3 error lines (joined) are logged and
# appended to $runs_root/release-failures.log, which outlives the terminal (the reaper has no run.log).
release_issue() { # <n> <reason> [--needs-human]
  rel_rc=0
  rel_err="$(sh "$here/release-issue.sh" "$@" 2>&1 >/dev/null </dev/null)" || rel_rc=$? # stdin: the reaper reads a pipe
  [ "$rel_rc" -ne 0 ] || return 0
  rel_msg="release of #$1 failed (exit $rel_rc): $(printf '%s' "$rel_err" | tail -n 3 | tr '\n' ' ')"
  log "$rel_msg"
  printf '%s %s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$run_id" "$rel_msg" >>"$runs_root/release-failures.log" 2>/dev/null || true
  return 1
}

# --- Exit paths -----------------------------------------------------------
on_signal() {
  trap '' HUP INT TERM
  if [ -n "$stage_pid" ]; then
    kill -TERM "$stage_pid" 2>/dev/null || true
    kill -TERM -- "-$stage_pid" 2>/dev/null || true
    wait "$stage_pid" 2>/dev/null || true
  fi
  push_work || true
  log "interrupted"
  exit 130
}
trap on_signal HUP INT TERM

# Every exit path removes the worktree (and the local branch once pushed or empty).
# A status outside the documented ones (an unguarded command under `set -e`) becomes 4, so loop.sh
# retries instead of stopping. One that itself exits with a documented status passes as that status.
# Keep the list in step with the header and docs/agent-loop.md.
on_exit() { # <status>
  trap '' HUP INT TERM
  if [ -n "$wt" ] && [ -d "$wt" ]; then
    git worktree remove --force "$wt" >>"${run_dir:-/dev/null}/run.log" 2>&1 || true
  fi
  if [ "$drop_branch" = yes ] && [ -n "$branch" ]; then
    git branch -q -D "$branch" >/dev/null 2>&1 || true
  fi
  case "$1" in
    0 | 1 | 2 | 3 | 4 | 130) exit "$1" ;;
  esac
  log "infra failure: undocumented exit status $1; exiting 4" || true
  exit 4
}
trap 'on_exit $?' EXIT

# After the trap: a failure here must reach on_exit too.
run_id="$(date -u +%Y%m%dT%H%M%SZ)-$$"
root="$(git rev-parse --show-toplevel)"
common_dir="$(git rev-parse --path-format=absolute --git-common-dir)"
runs_root="$(dirname "$common_dir")/.scratch/agent-runs"

# Push the worktree's HEAD to origin as the work branch if it has commits of its own (ahead of
# $start). Never forced; capped at 120s. Sets $work_note for the release comment.
push_work() {
  work_note=''
  [ -n "$wt" ] && [ -d "$wt" ] && [ -n "$start" ] || return 0
  head_ref="$(git -C "$wt" symbolic-ref -q HEAD 2>/dev/null)" || head_ref=''
  ahead="$(git -C "$wt" rev-list --count "$start..HEAD" 2>/dev/null)" || ahead=''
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
  trap '' HUP INT TERM
  release_issue "$n" "$body" --needs-human || log "fix the labels of #$n by hand"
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
for l in claimed pr-open needs-human idea stacked; do
  gh label create "$l" --repo "$repo" --color BFD4F2 >/dev/null 2>&1 || true
done

# --- Stale reaper ---------------------------------------------------------
# A claim/<n> branch whose tip is older than $stale_secs with no open PR for #n is released.
open_prs="$(gh pr list --repo "$repo" --state open --limit 200 --json number,headRefName,baseRefName,body,url,isCrossRepository)" ||
  die_infra "cannot list pull requests"
# jq tests on one PR for issue $n: its head is a loop branch issue-<n>-…, its body closes #<n>.
PR_FOR_ISSUE='def loop_head: .headRefName | startswith("issue-\($n)-");
  def closes_issue: (.body // "") | test("(closes|fixes|resolves) #\($n)([^0-9]|$)"; "i");'
closing_prs() { # <n>: numbers of open PRs that close #<n> (issue-<n>- head, or Closes/Fixes/Resolves #<n>)
  printf '%s' "$open_prs" | jq -r --arg n "$1" "$PR_FOR_ISSUE"'
    .[] | select(loop_head or closes_issue) | .number'
}
# "<number> <head branch>" of the one open loop PR for #<n> (head issue-<n>-… on the fork itself,
# body Closes/Fixes/Resolves #<n>); empty when there is none or more than one.
stack_parent() { # <n>
  printf '%s' "$open_prs" | jq -r --arg n "$1" "$PR_FOR_ISSUE"'
    [.[] | select(loop_head and closes_issue and (.isCrossRepository | not))]
    | if length == 1 then "\(.[0].number) \(.[0].headRefName)" else empty end'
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
    release_issue "$cn" "stale claim (older than ${stale_secs}s, no open PR)" ||
      log "#$cn may be half released (claim/$cn or its labels): check by hand"
  done

# --- Selection ------------------------------------------------------------
# Eligible: open, ready-for-agent, none of claimed/pr-open/needs-human/idea, of the run's kind,
# not a parent spec (has sub-issues), no open PR already closing it, and every native blocked_by
# closed, or exactly one open with one open loop PR: then the run stacks on that PR's branch.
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
  elsewhere="$(closing_prs "$c" | head -n 1)"
  if [ -n "$elsewhere" ]; then log "done elsewhere: #$c PR #$elsewhere"; continue; fi
  # Open blockers as numbers; one in another repo reads 'foreign' (its number means nothing here).
  open_blockers="$(gh api "repos/$repo/issues/$c/dependencies/blocked_by" --jq '[.[] | select(.state == "open")
    | if (.repository_url | ascii_downcase | endswith("/repos/'"$repo_lc"'")) then (.number | tostring) else "foreign" end]
    | join(" ")')" || die_infra "cannot read blockers of #$c"
  stack_on=''
  stack_pr=''
  stack_blocker=''
  case "$open_blockers" in
    '') ;;
    *' '*) log "skip #$c: open blockers $open_blockers"; continue ;;
    *[!0-9]*) log "skip #$c: open blocker in another repository"; continue ;;
    *)
      parent="$(stack_parent "$open_blockers")" || die_infra "cannot match a loop PR for blocker #$open_blockers"
      if [ -z "$parent" ]; then log "skip #$c: blocker #$open_blockers has no single open loop PR to stack on"; continue; fi
      parent_pr="${parent%% *}"
      parent_head="${parent#* }"
      # Fetched before the claim: a parent that merged (branch deleted) since the PR list is a skip.
      if ! git fetch -q origin "+refs/heads/$parent_head:refs/remotes/origin/$parent_head"; then
        log "skip #$c: cannot fetch stack base $parent_head (PR #$parent_pr)"
        continue
      fi
      stack_blocker="$open_blockers"
      stack_pr="$parent_pr"
      stack_on="$parent_head" ;;
  esac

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
log "picked #$n ($title), branch $branch${stack_on:+, stacked on PR #$stack_pr ($stack_on)}"

[ -z "$stack_on" ] || run_base="$stack_on"
start="$(git rev-parse --verify --quiet "refs/remotes/origin/$run_base^{commit}")" || die_infra "cannot resolve origin/$run_base"
stack_header=''
[ -z "$stack_on" ] || stack_header="Stacked on #$stack_pr (\`$stack_on\` at \`$start\`)."

wt="$root/.claude/worktrees/agent-$run_id"
mkdir -p "$root/.claude/worktrees"
git worktree add -q -b "$branch" "$wt" "$start" >>"$run_dir/run.log" 2>&1 || fail_issue worktree "git worktree add failed" "$run_dir/run.log"
# Recorded for anyone unstacking by hand; `git branch -D` drops it with the branch.
[ -z "$stack_on" ] || git -C "$wt" config "branch.$branch.agentStackBase" "$stack_on" ||
  log "could not record branch.$branch.agentStackBase"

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

# Subtype (success, error_max_turns, ...) of the last result event in a stage log; empty if none.
result_subtype() { # <jsonl>
  jq -Rnr '[inputs | (try fromjson catch null) | objects | select(.type == "result")] | last | .subtype // ""' "$1"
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
    # claude exits 1 on a finished session it marked is_error (e.g. a subagent's call refused when
    # auto mode gave no verdict, #133's review). A success result ending in AGENT-RESULT is done.
    if [ "$stage_rc" -eq 1 ] && [ "$(result_subtype "$3")" = success ]; then
      case "$stage_result" in AGENT-RESULT:*)
        log "stage $1: claude exited 1 after a finished result; accepting it"
        return 0 ;;
      esac
    fi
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
  podman run --rm --memory=4g --memory-swap=4g -e KOIN_SEEDS=$koin_seeds -v \"\$PWD\":/app:Z -w /app docker.io/oven/bun:1 sh -c '<bun commands>'
Always pass -e KOIN_SEEDS=$koin_seeds: it cuts test/koin-property.test.ts from about 5 minutes to under a minute (CI runs the full count).
(use it for bun test, bunx tsc --noEmit, bun run verify-custom, bun run build, and the seed/export gates).
The image has no git, so test/export-not-ignored.test.ts always fails there; check its git check-ignore probes on the host instead.
'bun run export' leaves export/ behind and that fails test/verify-custom.test.ts: delete export/ after running the gates.
The full bun test suite takes 5-9 minutes, so it runs ONCE per issue, in the ship stage. Before ship, run the other gates (tsc, verify-custom, build, seed/export/restore-drill/roundtrip) and only the test files that cover what you changed: 'bun test <files>'. Never run the full suite outside ship, and never split it across containers.
A timing test that fails once under load is not proof of a break: re-run that one file before chasing it.
gh defaults to upstream here: always pass --repo $repo. Issue #$n lives on $repo. Never push to or open PRs on upstream.
Branch is $branch, base is $run_base. Every commit message in this run ends with (#$n)."
if [ -n "$stack_on" ]; then
  env_note="$env_note
This run is STACKED: #$n is blocked by #$stack_blocker, whose PR #$stack_pr is open but not merged. The branch starts from that PR's branch $stack_on at $start, so its code is already here. This change is only the commits in $start..HEAD. Never rebase onto or merge main, and never change $stack_on."
fi

result_trailer() { # <success line>
  printf 'End your final message with exactly one line, the last one:\n%s\nonce the stage is complete, or if you cannot finish:\nAGENT-RESULT: skipped <reason>' "$1"
}

# --- Stage 1: implement ---------------------------------------------------
s1_log="$run_dir/implement.jsonl"
log "stage 1: implement"
s1_trailer="$(result_trailer "AGENT-RESULT: implemented #$n")"
run_until_result implement "$((stage_secs * 2))" "$s1_log" "/implement $n

$env_note
Implement the issue, run the verification gates from AGENTS.md section 6 (in the container) with only the touched test files in place of the full bun test, and commit.
$s1_trailer" "Continue /implement $n from where you stopped, same headless instructions: finish, pass the gates (touched test files only, no full suite), commit with (#$n).
$s1_trailer"
expect_result implement "$s1_log" "AGENT-RESULT: implemented #$n"
ahead="$(git -C "$wt" rev-list --count "$start..HEAD")"
[ "$ahead" -gt 0 ] || fail_issue implement "no commits ahead of $run_base at $start" "$s1_log"

# --- Stage 2: review ------------------------------------------------------
s2_log="$run_dir/review.jsonl"
log "stage 2: review"
s2_trailer="$(result_trailer "AGENT-RESULT: reviewed #$n")"
run_until_result review "$stage_secs" "$s2_log" "/health-review

$env_note
Review this branch's own changes: $start..HEAD ($run_base at the run's start). Fix EVERY blocker and apply the optional nits that are cheap and safe; re-run the gates (in the container) with only the test files your fixes touch, no full suite; commit the fixes. Save the full review text to $run_dir/review.md. List anything you cannot fix in review.md under '### Unresolved'.
$s2_trailer" "Continue /health-review from where you stopped, same headless instructions: fix blockers, re-run gates (touched test files only), commit with (#$n), save the review to $run_dir/review.md.
$s2_trailer"
expect_result review "$s2_log" "AGENT-RESULT: reviewed #$n"

# --- Stage 3: ship --------------------------------------------------------
s3_log="$run_dir/ship.jsonl"
log "stage 3: ship"
s3_trailer="$(result_trailer "AGENT-RESULT: shipped #$n PR#<number>")"
stack_ship=''
[ -z "$stack_on" ] || stack_ship="
- Stacked PR: open it as a draft (gh pr create --draft) and make the first line of its body exactly: $stack_header
- This change is only the commits in $start..HEAD: run the security review, doc updates and PR description over that range, never over the diff against main (that includes the parent PR's work)."
run_until_result ship "$stage_secs" "$s3_log" "/ship-it

$env_note
Headless overrides (these win over any interactive step in the skill):
- Open the PR against $run_base on $repo from $branch; body says 'Closes #$n' (and 'Refs #<parent>' if the issue names a Parent).$stack_ship
- This is the one full bun test run of the issue: run the whole suite once (with tsc, verify-custom and build) before pushing. If something fails, fix it and re-run only the failing files, not the whole suite.
- Fix security-review findings instead of pausing, then re-run the gates (touched test files only).
- Put a '## Security review' section in the PR body: each finding, its fix and commit; or 'Clean'. List findings you cannot safely fix under '### Unresolved'.
- Apply proposed architecture-doc edits without pausing and mention them in the PR body.
- List every modified existing test in the PR body with the reason.
- The security-review report is not your final answer: keep going through commits, push and PR. You are done only when the PR is open.
$s3_trailer" "Continue /ship-it from where you stopped, same headless overrides: commit, push $branch to origin and open the PR against $run_base on $repo. You are done only when the PR is open.
$s3_trailer"
expect_result ship "$s3_log" "AGENT-RESULT: shipped #$n PR#" number

# A stacked PR must not merge by hand: set its markers (draft, `stacked` label, $stack_header as
# the body's first line), read all three back with the base, and check the pushed branch still
# holds $start (a rebase onto main would pass every marker yet revert the parent's work).
# The PR is open by now, so a failure here is the issue's (needs-human), not infra's.
# Reads $pr (replaced by the read-back, so later checks see the edited body), $pr_number,
# $stack_header, $stack_on, $start, $branch, $s3_log.
mark_stacked() {
  ms_body="$(printf '%s' "$pr" | jq -r '.body // ""')" || fail_issue ship "unreadable PR #$pr_number" "$s3_log"
  ms_first="$(printf '%s\n' "$ms_body" | head -n 1 | tr -d '\r')"
  if [ "$ms_first" != "$stack_header" ]; then
    # Drop every old header line wherever the agent put it, then the blank lines it leaves on top.
    ms_body="$(printf '%s\n' "$ms_body" | tr -d '\r' | sed '/^Stacked on #/d;/[^[:space:]]/,$!d')"
    gh pr edit "$pr_number" --repo "$repo" --body "$stack_header

$ms_body" >/dev/null || fail_issue ship "cannot set the stacked header on PR #$pr_number" "$s3_log"
  fi
  [ "$(printf '%s' "$pr" | jq -r '.isDraft')" = true ] ||
    gh pr ready "$pr_number" --repo "$repo" --undo >/dev/null || fail_issue ship "cannot make PR #$pr_number a draft" "$s3_log"
  gh pr edit "$pr_number" --repo "$repo" --add-label stacked >/dev/null || fail_issue ship "cannot label PR #$pr_number stacked" "$s3_log"
  pr="$(gh pr view "$pr_number" --repo "$repo" --json number,url,body,isDraft,labels,baseRefName)" ||
    fail_issue ship "cannot read back PR #$pr_number" "$s3_log"
  ms_ok="$(printf '%s' "$pr" | jq -r --arg b "$stack_on" --arg h "$stack_header" '
    .isDraft and any(.labels[]; .name == "stacked") and .baseRefName == $b
    and (((.body // "") | split("\n")[0] | sub("\r$"; "")) == $h)')" || ms_ok=unreadable
  [ "$ms_ok" = true ] || fail_issue ship "stacked PR #$pr_number lacks a marker (draft, stacked label, header) or its base moved" "$s3_log"
  git fetch -q origin "+refs/heads/$branch:refs/remotes/origin/$branch" || fail_issue ship "cannot fetch $branch" "$s3_log"
  git merge-base --is-ancestor "$start" "origin/$branch" ||
    fail_issue ship "pushed $branch no longer starts from $stack_on at $start (rebased?)" "$s3_log"
}

head_prs="$(gh pr list --repo "$repo" --state open --head "$branch" --json number,baseRefName,url,body,isDraft,labels)" || die_infra "cannot list pull requests"
[ "$(printf '%s' "$head_prs" | jq length)" -gt 0 ] || fail_issue ship "no open PR with head $branch" "$s3_log"
pr="$(printf '%s' "$head_prs" | jq -c --arg b "$run_base" '[.[] | select(.baseRefName == $b)][0] // empty')"
if [ -z "$pr" ]; then
  wrong="$(printf '%s' "$head_prs" | jq -r '.[0] | "#\(.number) targets \(.baseRefName)"')"
  fail_issue ship "open PR $wrong, not $run_base" "$s3_log"
fi
pr_number="$(printf '%s' "$pr" | jq -r '.number')"
[ "$result_tail" -eq "$pr_number" ] || fail_issue ship "result line says PR#$result_tail, open PR is #$pr_number" "$s3_log"

[ -z "$stack_on" ] || mark_stacked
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
gh issue comment "$n" --repo "$repo" --body "PR opened by run \`$run_id\`: $pr_url${stack_on:+ (stacked on #$stack_pr; unstack after it merges: docs/agent-loop.md)}" >/dev/null || die_infra "cannot comment on #$n"
git push -q origin --delete "claim/$n" || log "could not delete claim/$n"
log "done: #$n -> $pr_url"
