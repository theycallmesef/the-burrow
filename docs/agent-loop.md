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

`claimed`, `pr-open`, `needs-human`, `idea` are created on first run if missing.

```
ready-for-agent → claimed → pr-open → closed (PR merge, `Closes #n`)
                     ├─ failure → needs-human (+ ready-for-agent restored)
                     └─ release → ready-for-agent
```

Eligible = open, `ready-for-agent`, none of `claimed` / `pr-open` / `needs-human` / `idea`, of the run's kind, **not a parent spec** (has sub-issues), every native `blocked_by` closed, no open PR already closing it (`issue-<n>-…` head, or body `Closes|Fixes|Resolves #n`; logged `done elsewhere`). Bugs first, then lowest number.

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
| `claim-issue.sh <n>` | Lock + labels + comment. Exit 0 claimed · 1 already claimed · 2 usage · 4 infra (lock rolled back) |
| `release-issue.sh <n> [reason] [--needs-human]` | Delete `claim/<n>`, drop `claimed`, add `ready-for-agent` (+ `needs-human`), comment. Idempotent |
| `run.sh [bug\|feature\|both]` | One iteration: preflight, reap stale claims, pick, claim, worktree, 3 stages, verify, label |
| `status.sh` (or `loop.sh --status`) | Read-only: is a loop running on this host, each `claimed` issue with its `claim/<n>` run id, age and PR, orphan claim branches, `needs-human` issues |
| `loop.sh [--kind K] [--max N] [--once-empty]` | Repeat `run.sh`. `--max N` stops after N issues worked (default 10); `--once-empty` exits on an empty queue; stops after 3 failures in a row; retries an infra failure (exit 4) after 60s then 120s, stops on the third in a row. One per host (`flock`) |

Env: `AGENT_REPO` (default `theycallmesef/the-burrow`), `AGENT_STALE_SECS` (21600), `AGENT_STAGE_SECS` (per-stage budget, 3600; stage 1 gets 2×), `AGENT_RESUME_MAX` (3, 0 = never resume), `AGENT_LOOP_SLEEP_SECS` (600), `AGENT_GH_SECS` (90, per `gh` call), `AGENT_INFRA_RETRY_SECS` (60, first wait after an infra failure; doubles).

| Script | Exit codes |
| --- | --- |
| `run.sh` | 0 shipped · 1 issue failed (released, `needs-human`) · 2 bad args/env · 3 nothing ready · 4 infra failure · 130 interrupted |
| `loop.sh` | 0 `--max` / `--once-empty` · 1 three failures in a row · 2 bad args, no `flock`/`pkill` · 4 three infra failures in a row · 130 interrupted · else `run.sh`'s code (2 stops instead of retrying) |

Exit 4 is not an issue failure: no `needs-human`. Preflight failures touch nothing.

Every script sources `net.sh`, which bounds network calls: git over ssh (`ConnectTimeout` + keepalives) and https (low-speed abort), and each `gh` call (`AGENT_GH_SECS`, default 90). A dead connection fails in about a minute instead of hanging forever; `loop.sh` then waits and retries (see `AGENT_INFRA_RETRY_SECS`). An infra failure after the claim leaves the issue `claimed` until the stale reaper (`AGENT_STALE_SECS`) frees it.

## What a run does

1. Preflight: tools on `PATH`, `gh api repos/<repo>`, `git fetch origin main`, labels exist.
2. Reap stale claims (`claim/<n>` older than 6h, no open PR → released).
3. Pick, claim (lost race or done elsewhere → next candidate).
4. Worktree `.claude/worktrees/agent-<run-id>`, branch `issue-<n>-<slug>` off `origin/main` (a taken name gets a timestamp suffix; never overwrites).
5. **Stage 1** `/implement <n>` + gates → `AGENT-RESULT: implemented #<n>`. Verified: commits ahead of `origin/main`.
6. **Stage 2** `/health-review`: fix every blocker, cheap nits, re-run gates, review text to `review.md` → `AGENT-RESULT: reviewed #<n>`.
7. **Stage 3** `/ship-it` with headless overrides (PR on the fork against `main`, `Closes #n`, `## Security review`, `### Unresolved`) → `AGENT-RESULT: shipped #<n> PR#<number>`. Verified: an open PR with the work branch as head, `main` as base, and that number.
8. Success: `claimed` → `pr-open`, PR link commented, worktree removed, `claim/<n>` deleted. Unresolved findings in the PR body also add `needs-human`.
9. Failure: work branch pushed to origin if it has commits (never forced), claim released with `needs-human`, comment with failing stage, branch, last 50 log lines. No retry; the loop moves on.

**Result line.** A `claude -p` session cannot set its exit code, so each stage ends with an `AGENT-RESULT:` line, read from the last `result` event in the stage log. Never trusted alone: each stage is verified. `skipped <reason>` fails the issue; an unreadable line fails it; no line on a clean exit resumes the session (`--resume`) with a nudge, up to `AGENT_RESUME_MAX` times sharing the stage budget. Stages use `--permission-mode auto` under `timeout -k 10`.

## Stop

Ctrl-C the loop, or `kill <loop pid>`. SIGTERM is forwarded to `run.sh`, then to the stage's `claude`; an interrupted run pushes its branch (if it has commits) and removes its worktree but leaves `claimed` + `claim/<n>`: release by hand, or the reaper does after 6h. Not stopped: anything a session detached into its own process group; check `podman ps` after an interrupt.

## Logs

`.scratch/agent-runs/<n>-<run-id>/` (gitignored): `implement.jsonl`, `review.jsonl`, `ship.jsonl` (stream-json; resumes append), `review.md`, `run.log`.

## `needs-human`

1. Read the failure comment, then the run folder. The work is on the branch the comment names (`git fetch origin <branch>`).
2. Fix by hand: `claim-issue.sh <n>`, do the work, PR with `Closes #n`, drop `needs-human` yourself. Or fix the cause and drop `needs-human` in GitHub; the failed run already restored `ready-for-agent`.
3. PR with `### Unresolved` findings: review, fix or accept, then drop `needs-human`.

A re-run starts fresh from `origin/main` on a new branch name; delete the old one with `git push origin --delete <branch>`.
