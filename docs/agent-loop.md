# Agent loop

Unattended work loop over GitHub issues on the fork (`theycallmesef/the-burrow`). Shell scripts in `scripts/agent-loop/`; each stage runs in a fresh headless `claude -p` session, so context never accumulates. Ported from the GameTrail / CougarDesk loops: GitHub + `gh` instead of Gitea + `tea`, base `main`, three stages.

Needs `gh`, `jq`, `git`, `claude`, `podman`, `timeout` (coreutils), `flock` (util-linux), `pkill` (procps) on `PATH`; run from the repo checkout. Bun is not on the host: stages run every bun command in `docker.io/oven/bun:1` (the prompt tells them how).

## Label lifecycle

| Label | Meaning |
| --- | --- |
| `ready-for-agent` | Triaged, safe for an agent to pick (`/to-tickets` adds it) |
| `claimed` | Someone (agent or human) is working it; `claim/<n>` exists on origin |
| `pr-open` | PR open, waiting on human review |
| `needs-human` | Agent failed, or the PR has unresolved findings |
| `idea` | Parked; never picked |
| `bug` | `--kind bug` picks only these, `--kind feature` skips them, `both` (default) takes them first |
| `stacked` | On a **PR**: built on another open PR's branch; unstack before merging ([Stacked PRs](#stacked-prs)) |

`claimed`, `pr-open`, `needs-human`, `idea`, `stacked` are created on first run if missing.

```
ready-for-agent → claimed → pr-open → closed (PR merge, `Closes #n`)
                     ├─ failure → needs-human (+ ready-for-agent restored)
                     └─ release → ready-for-agent
```

Eligible = open, `ready-for-agent`, none of `claimed` / `pr-open` / `needs-human` / `idea`, of the run's kind, **not a parent spec** (has sub-issues), every native `blocked_by` closed **or** exactly one open, in this repository, whose issue has exactly one open loop PR (head `issue-<blocker>-…` on the fork, body `Closes|Fixes|Resolves #<blocker>`, branch fetchable; the run then [stacks](#stacked-prs) on it), no open PR already closing it (`issue-<n>-…` head, or body `Closes|Fixes|Resolves #n`; logged `done elsewhere`). Bugs first, then lowest number.

## Claim protocol

The lock is a `claim/<n>` branch pushed to origin (a unique empty commit on `main`, so the push is a real race and its commit time is the claim time). Ref creation is atomic: of two simultaneous claimants one push is rejected; only the winner touches GitHub.

```sh
scripts/agent-loop/claim-issue.sh <n>                       # before working an issue by hand
scripts/agent-loop/release-issue.sh <n> "reason"            # hand it back
scripts/agent-loop/release-issue.sh <n> "reason" --needs-human
```

Hand-claimed PRs should say `Closes #n` so the stale reaper sees them.

## Scripts

| Script | Use |
| --- | --- |
| `claim-issue.sh <n>` | Lock + labels + comment. Exit 0 claimed · 1 already claimed (`claim/<n>` exists) · 2 usage · 4 infra (push failed with git's error, or lock rolled back) |
| `release-issue.sh <n> [reason] [--needs-human]` | Delete `claim/<n>`, drop `claimed`, add `ready-for-agent` (+ `needs-human`), comment. Idempotent |
| `run.sh [bug\|feature\|both]` | One iteration: preflight, reap stale claims, pick, claim, worktree, 3 stages, verify, label |
| `status.sh` (or `loop.sh --status`) | Read-only: is a loop running on this host, each `claimed` issue with its `claim/<n>` run id, age and PR, orphan claim branches, `needs-human` issues |
| `loop.sh [--kind K] [--max N] [--once-empty]` | Repeat `run.sh`. `--max N` stops after N issues worked (default 10); `--once-empty` exits on an empty queue; stops after 3 failures in a row; retries an infra failure (exit 4) after 60s then 120s, stops on the third in a row. One per host (`flock`) |

Env: `AGENT_REPO` (default `theycallmesef/the-burrow`), `AGENT_STALE_SECS` (21600), `AGENT_STAGE_SECS` (per-stage budget, 3600; stage 1 gets 2×), `AGENT_RESUME_MAX` (3, 0 = never resume), `AGENT_LOOP_SLEEP_SECS` (600), `AGENT_GH_SECS` (90, per `gh` call), `AGENT_INFRA_RETRY_SECS` (60, first wait after an infra failure; doubles), `AGENT_KOIN_SEEDS` (20, seeds for `test/koin-property.test.ts` in the stages' containers; below 150 the test skips its every-case-reached checks, CI runs 150).

| Script | Exit codes |
| --- | --- |
| `run.sh` | 0 shipped · 1 issue failed (released, `needs-human`) · 2 bad args/env · 3 nothing ready · 4 infra failure, or any status not listed here · 130 interrupted |
| `loop.sh` | 0 `--max` / `--once-empty` · 1 three failures in a row · 2 bad args, no `flock`/`pkill` · 4 three infra failures in a row · 130 interrupted · else `run.sh`'s code (2 stops instead of retrying) |

Exit 4 is not an issue failure: no `needs-human`. Preflight failures touch nothing.

A status not listed for `run.sh` means a command failed unguarded: `run.sh` exits 4 and logs the original status in `run.log` (only on stderr before an issue is picked). Not caught: a command that itself exits 1, 2 or 3, and a failure in the few setup lines before the exit trap is set.

Every script sources `net.sh`, which bounds network calls: git over ssh (`ConnectTimeout` + keepalives) and https (low-speed abort), and each `gh` call (`AGENT_GH_SECS`, default 90). A dead connection fails in about a minute instead of hanging forever; `loop.sh` then waits and retries (see `AGENT_INFRA_RETRY_SECS`). An infra failure after the claim leaves the issue `claimed` until the stale reaper (`AGENT_STALE_SECS`) frees it.

## What a run does

1. Preflight: tools on `PATH`, `gh api repos/<repo>`, `git fetch origin main`, labels exist.
2. Reap stale claims (`claim/<n>` older than 6h, no open PR → released; a failed release logs `release-issue.sh`'s exit status and error, also to `.scratch/agent-runs/release-failures.log`; the issue may be half released, so check `claim/<n>` and its labels by hand).
3. Pick, claim (lost race or done elsewhere → next candidate).
4. Worktree `.claude/worktrees/agent-<run-id>`, branch `issue-<n>-<slug>` off `origin/main`, or off the parent PR's branch when stacked (a taken name gets a timestamp suffix; never overwrites). The start commit is fixed for the run: "ahead", the review diff and the failed-run push count only commits after it.
5. **Stage 1** `/implement <n>` + gates, with only the touched test files (the full suite takes 5-9 min and runs once, in stage 3) → `AGENT-RESULT: implemented #<n>`. Verified: commits ahead of the start commit.
6. **Stage 2** `/health-review`: fix every blocker, cheap nits, re-run gates (touched test files only), review text to `review.md` → `AGENT-RESULT: reviewed #<n>`.
7. **Stage 3** `/ship-it` with headless overrides (the issue's one full `bun test` run, PR on the fork against `main`, or the parent's branch when stacked, `Closes #n`, `## Security review`, `### Unresolved`) → `AGENT-RESULT: shipped #<n> PR#<number>`. Verified: an open PR with the work branch as head, `main` (or the parent's branch) as base, and that number. A stacked PR also gets its markers set by the script and read back, and the pushed branch must still contain the start commit; a failure there fails the issue (`needs-human`), since the PR is already open.
8. Success: `claimed` → `pr-open`, PR link commented, worktree removed, `claim/<n>` deleted. Unresolved findings in the PR body also add `needs-human`.
9. Failure: work branch pushed to origin if it has commits (never forced), claim released with `needs-human`, comment with failing stage, branch, last 50 log lines. No retry; the loop moves on.

**Result line.** A `claude -p` session cannot set its exit code, so each stage ends with an `AGENT-RESULT:` line, read from the last `result` event in the stage log. Never trusted alone: each stage is verified. `skipped <reason>` fails the issue; an unreadable line fails it; no line on a clean exit resumes the session (`--resume`) with a nudge, up to `AGENT_RESUME_MAX` times sharing the stage budget. Exit 1 with a `success` result and an `AGENT-RESULT:` line counts as finished (claude marks a session `is_error` when a call was refused, e.g. auto mode gave no verdict); the run log says so. Stages use `--permission-mode auto` under `timeout -k 10`.

## Stacked PRs

When an issue's only open blocker already has an open loop PR, the run does not wait for that PR to merge: it branches from the PR's head branch and opens its own PR against that branch. Two or more open blockers, or a blocker with no PR (or more than one), still wait. A stack can grow: C stacks on B while B is itself stacked on A.

A stacked PR carries three markers, set by `run.sh` after `/ship-it` and checked before the run counts as shipped:

- it is a **draft**, so it cannot be merged by hand;
- it has the `stacked` label;
- its body's first line is exactly `Stacked on #<parent> (<parent branch> at <sha>).`, with the branch and sha in backticks (the script rewrites a wrong one). The sha is where this branch started; the unstack needs it. The work branch also records the parent branch in `git config branch.<branch>.agentStackBase` while it exists locally, as a note for whoever unstacks; the run itself does not read it.

`Closes #n` only fires on a merge into `main`, so the issue stays open until the PR is unstacked and merged.

**Unstack (by hand, after the parent merges):**

```sh
git fetch origin main <branch>
git switch <branch>
git rebase --onto origin/main <sha from the header> <branch>   # drops the parent's commits
git push --force-with-lease origin <branch>
gh pr edit <pr> --repo theycallmesef/the-burrow --base main --remove-label stacked
gh pr ready <pr> --repo theycallmesef/the-burrow
```

Then delete the `Stacked on` line from the PR body. GitHub retargets the base to `main` on its own only when the parent branch is deleted on merge; the rebase is needed either way. Use the header's sha, not the parent's latest head: commits the parent got after this branch started are not on this branch. A child of the PR you just unstacked stays on its parent's branch until that one merges too.

## Stop

Ctrl-C the loop, close its terminal (SIGHUP), or `kill <loop pid>`; all three are the same interrupt. SIGTERM is forwarded to `run.sh`, then to the stage's `claude`; an interrupted run pushes its branch (if it has commits) and removes its worktree but leaves `claimed` + `claim/<n>`: release by hand, or the reaper does after 6h. Not stopped: anything a session detached into its own process group; check `podman ps` after an interrupt.

## Logs

`.scratch/agent-runs/<n>-<run-id>/` (gitignored): `implement.jsonl`, `review.jsonl`, `ship.jsonl` (stream-json; resumes append), `review.md`, `run.log`. `.scratch/agent-runs/release-failures.log`: every failed `release-issue.sh` call (time, run id, exit status, error).

## `needs-human`

1. Read the failure comment, then the run folder. The work is on the branch the comment names (`git fetch origin <branch>`).
2. Fix by hand: `claim-issue.sh <n>`, do the work, PR with `Closes #n`, drop `needs-human` yourself. Or fix the cause and drop `needs-human` in GitHub; the failed run already restored `ready-for-agent`.
3. PR with `### Unresolved` findings: review, fix or accept, then drop `needs-human`.

A re-run starts fresh from `origin/main` on a new branch name; delete the old one with `git push origin --delete <branch>`.
