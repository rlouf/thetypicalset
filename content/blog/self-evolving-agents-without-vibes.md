---
title: "Self-Evolving Agents Without Vibes: Turning Durable Friction into Staged Code Changes"
date: 2026-12-17
tags:
  - advent-of-harnesses
---

*The Advent of Harnesses — **Part 6 of 7** (Dec 17)*
*1. [Plan 9 & One Tool](./one-tool-everything-is-a-file) · 2. [Verbosity Is About Trust](./verbosity-is-about-trust) · 3. [Git, Nix, and Bazel for Prompts](./git-nix-bazel-for-prompts) · 4. [Context as Virtual Memory](./context-as-virtual-memory) · 5. [An Agent Is a Session](./an-agent-is-a-session) · 6. **Self-Evolving Agents** · 7. [What Comes After the Harness?](./what-comes-after-the-harness) · Bonus: [Formal Verification](./formally-verifying-an-agent-runtime)*

---

When a programmer repeats the same workflow on Unix, they don't tape another sticky note to their monitor. They write a script in `~/bin` or a git pre-commit hook. An LLM user needs the same progression.

Yet every few weeks, someone ships a "self-improving agent" loop: grab yesterday's chat transcripts, dump them into a reflection prompt, and let the LLM append new rules straight into `CLAUDE.md` or a memory file. It looks good on day one. By week three, you have a 14,000-token pile of superstitious bullets ("ALWAYS double-check line endings before running `sed`", "NEVER forget to run format twice"), broken frontmatter, contradictory rules from one-off edge cases, and no way to tell which failure caused rule #47.

The usual fix is to patch the reflection prompt—add a deduplication pass, prune old bullets, summarize the rules once a week. That leaves the underlying mistake intact. Operations teams already lived through this failure mode with human runbooks, and compiler engineers solved the deeper version decades ago.

---

## Superstitious Wikis vs. Profile-Guided Optimization

Anyone who has operated production software recognizes the **superstitious wiki**: after every outage, someone appends a bold warning to a 40-page doc ("ALWAYS verify `Cargo.lock` before merging", "NEVER run raw `cargo test` in CI"). Six months later, nobody reads the doc, half the rules contradict each other, and the same outage happens again.

Vibes-based `CLAUDE.md` loops automate the superstitious wiki.

Production engineering—and **Profile-Guided Optimization (PGO)** in compilers—do the opposite:

1. **Profile deterministically first.** A compiler doesn't ask an LLM to read 40,000 lines of logs and guess what felt slow. It collects cheap, deterministic runtime counters from actual executions first.
2. **Lower hot paths from prose into code.** If a mistake happens once, you add a note to the runbook. If it happens repeatedly, you turn the runbook into code: a CLI script that does the right thing by default, or a pre-commit check that makes the mistake impossible.
3. **Ship every upgrade like a CI-gated pull request.** You don't live-edit production in place. You stage the change in isolation, run static linters, review the diff, and keep a record of rejected PRs so nobody opens the same rejected proposal next week.

That is the design behind `ansi learn` (`crates/learn/src/`, `src/cli/learn.rs`). Most recurring agent friction shouldn't be fixed in the prompt at all. Instead, you push recurring failures down a four-rung ladder from prose into deterministic scripts and hooks:

![[blog/img/advent-06a-learning-ladder.png]]
*Fig 6A — The 4-rung learning ladder from soft guidance (`AGENT.md`) and on-demand playbooks (`skills/`) down to forged executables (`bin/`) and deterministic exit-code invariants (`hooks/`).*

1. **`AGENT.md`** — soft guidance (best for repository conventions and intent, strictly bounded against bloat).
2. **`skills/`** — on-demand playbooks (loaded only when needed, keeping the base prompt lean).
3. **`bin/`** — **tool forging**: compiling a recurring multi-pipe command or truncated test invocation into a crisp, deterministic executable mounted read-only at `/agent/bin` and prepended to `PATH`.
4. **`hooks/` (`pre-command`, `post-command`, `pre-finish`)** — **deterministic guardrails**: turning a repeated mistake (like forgetting `cargo clippy` or editing generated files) into an exit-code check that *cannot* be forgotten under context pressure.

In other words, `ansi learn` is **offline, human-reviewed Profile-Guided Optimization for agents**:

> **Mine deterministic friction from the journal with zero LLM calls. Mount past failures as read-only evidence over 9P. Treat self-modification as a scoped, statically linted, steerable code change — and compile recurring failures into `bin/` scripts and `hooks/` instead of bloating the prompt.**

| Dimension | Typical `CLAUDE.md` Loop | `ansi learn` (Offline PGO) |
|---|---|---|
| **Primary unit of learning** | Appending more prose rules to `CLAUDE.md` | **Code first:** forging `bin/` scripts & `hooks/`, plus lean `AGENT.md` / `skills/` edits |
| **Signal extraction** | Dump 40k lines of raw chat transcripts into an LLM | **Zero-LLM deterministic friction index** mined from SQLite since cursor watermark |
| **Safety & scope** | Overwrites prompt files in place (no rollback, silent bloat) | Isolated CoW `StagedWorkspace` + `WriteScope` + static validator (8k/32k caps, `chmod +x`, `shellcheck`) |
| **Human loop** | Take-it-or-leave-it diff or blind auto-commit | Live steerable session — review unified diff, type feedback, `--apply` or `--branch` |
| **Rejected ideas** | Groundhog-day nagging: re-proposes the same rule next week | **Negative memory:** `learn-*-discarded-*` sessions recorded in the journal |

```mermaid
flowchart LR
    J["SQLite journal-v0\n(since cursor watermark)"] -->|"Zero LLM calls"| FE["Deterministic Friction\nExtractor (friction.rs)"]
    FE -->|"/agent/evidence\n(read-only 9P mount)"| LS["Real Steerable ansi Session\n(bash + jq)"]
    Target["agents/<slug>/\n(AGENT.md, skills/, hooks/, bin/)"] -->|"StagedWorkspace + WriteScope"| LS
    LS --> Val["Static CI Validator\n(manifest, char caps, shellcheck)"]
    Val --> Review["Human Review & Inline Steering\n[apply | discard | steer]"]
    Review -->|"3-way merge or Git branch"| Target
    Review -->|"discarded outcome recorded"| J
```

Let's walk through all four stages in action.

---

## Stage 1: Deterministic Profiling First (Zero LLM Calls)

Before spending a single model token, `ansi learn` opens the runtime SQLite journal read-only and scans sessions since a persisted per-`(workspace, agent)` **cursor watermark** (`ansi.learn-watermarks.json`).

Instead of asking an LLM *"hey, did anything feel weird in these 40,000 lines of logs?"*, a deterministic Rust classifier (`crates/learn/src/friction.rs`) mines **six concrete, event-grounded friction signals**:

| Signal (`FrictionKind`) | What it actually detects in `journal-v0` |
|---|---|
| `mechanical_failure` | Turn abort, `MaxModelCalls`, command timeout, or a `pre-finish` hook rejecting an answer |
| `delivery_failure` | Isolated workspace write-scope violation (`OutOfScope`), 3-way merge conflict, or delivery abort |
| `tool_retry` | Failed tool call, blocked `pre-command` hook, or non-zero shell exit code |
| `output_truncation` | Command `stdout` or `stderr` hit the truncation cap (strong hint for a filtering `bin/` helper) |
| `user_correction` | Follow-up user turn after a finished model reply — explicitly filtering out pure acknowledgements (`ok`, `thanks`, `lgtm`, `looks good`, `done`) |
| `recurring_command` | Normalized shell command prefix repeated across runs — a prime candidate for **forging a `bin/` helper script** |

You can run the profiler completely offline with `--dry-run`:

```console
$ ansi learn --dry-run
Target agent: coder (/Users/dev/project)
Sessions: 4, friction signals: 9, highest cursor: 1482
  [delivery_failure]   session=sess_9a1 cursor=1204: delivery conflicted on [Cargo.lock]
  [mechanical_failure] session=sess_9a1 cursor=1210: pre-finish hook rejected answer (attempt 1)
  [output_truncation]  session=sess_b42 cursor=1311: command output truncated: cargo test --workspace
  [tool_retry]         session=sess_b42 cursor=1318: shell command exited 101: rg --type rust-nightly ...
  [user_correction]    session=sess_c07 cursor=1402: follow-up user turn #2: Don't edit generated snapshots directly...
  [recurring_command]  session=sess_c07 cursor=1465: repeated command (7x): jq -r '.packages[] | ...'
```

Every item carries a `session_id`, an `event_id`, a journal `cursor`, and a bounded snippet. Zero hallucinations before the learning session even starts.

To be clear: these six signals are a **zero-token, high-recall candidate index**, not an automated judge. A failing `cargo test` might be healthy TDD, and a second user turn might be a brand-new feature request rather than a correction — which is why Stage 2 mounts the cited raw session traces right beside `friction.json` so the learning session verifies context before proposing a single line.

---

## Stage 2: Mount Evidence as Read-Only 9P Files, Not Prompt Soup

Next, `ansi learn` materializes `friction.json` and the cited raw session logs (`sessions/<id>.jsonl`) as a **read-only 9P directory** at `/agent/evidence`:

```text
/agent/evidence/
├── friction.json
└── sessions/
    ├── sess_9a1.jsonl
    ├── sess_b42.jsonl
    └── sess_c07.jsonl
```

Notice how cleanly this reuses [Part 1](./one-tool-everything-is-a-file) and [Part 4](./context-as-virtual-memory):

* Raw transcripts are **never stuffed into a giant reflection prompt**.
* The learning session is an ordinary `ansi` session with the exact same single `bash` tool. It reads the compact friction profile first, then uses `jq` and `rg` over `/agent/evidence/sessions/*.jsonl` to inspect *only* the exact failures it needs to verify.

---

## Stage 3: Ship Self-Upgrades Like a CI-Gated Pull Request

One practical snag with agent self-modification is that an agent's definition often lives outside any Git repository — for example, your personal default agent in `~/.ansi/agents/default/`.

`ansi learn` therefore runs the learning session inside an isolated Copy-on-Write `StagedWorkspace` (over either the repository root or `~/.ansi`, automatically excluding runtime state like `ansi.sqlite` and `models.toml`) locked down with a strict **`WriteScope`** so it can *only* touch the target agent's own assets:

* `agents/<slug>/AGENT.md` (instructions & grouped YAML options)
* `agents/<slug>/skills/<name>/SKILL.md` (private skills)
* `agents/<slug>/hooks/{pre-command,post-command,pre-finish}` (deterministic lifecycle hooks)
* `agents/<slug>/bin/<helper>` (executable helpers mounted read-only at `/agent/bin`)

Before showing a diff to the human — or landing non-interactively via `--apply` or `--branch` — a deterministic static CI validator (`crates/learn/src/validate.rs`) enforces hard invariants:

* **Manifest & skill parsing:** Every modified `AGENT.md` and `SKILL.md` must parse cleanly through `ansi-manifest` with zero unknown frontmatter keys (and never leave both `agents/<slug>.md` and `agents/<slug>/AGENT.md` side by side).
* **Anti-bloat caps:** Hard guardrails on `AGENT.md` instruction length (**warning at 8,000 chars**, **blocking error at 32,000 chars**) plus a 500-line diff advisory cap so one run can't silently turn a lean agent into a novel.
* **Executable & script hygiene:** Staged symlinks are rejected outright; every forged `bin/` helper and `hooks/` script must carry `chmod +x`, a `#!` shebang, and pass **`shellcheck`** when it is a POSIX shell script.
* **Live testing & steering:** The learning session is instructed to test every new script directly in Bash against sample evidence before finishing — and if you want changes at review time, you steer the *same* live session against the *same* CoW stage.

### Walkthrough: Forging a Tool and Steering the PR Inline

```console
$ ansi learn --agent coder
# ... learning agent inspects /agent/evidence/friction.json and sessions/sess_b42.jsonl ...

--- Proposed changes for agent `coder` (/Users/dev/project) ---
Cited sessions: sess_9a1, sess_b42, sess_c07
Touched files: agents/coder/AGENT.md, agents/coder/bin/test-failures, agents/coder/hooks/pre-command

diff --git a/agents/coder/bin/test-failures b/agents/coder/bin/test-failures
new file mode 100755
--- /dev/null
+++ b/agents/coder/bin/test-failures
@@ -0,0 +1,4 @@
+#!/usr/bin/env bash
+# Summarizes cargo test failures without triggering output truncation.
+set -euo pipefail
+cargo test --workspace -- --quiet 2>&1 | grep -E '^(test .* FAILED|failures:|error\[)' || true

diff --git a/agents/coder/AGENT.md b/agents/coder/AGENT.md
@@ -12,0 +13,2 @@
+- Use `test-failures` instead of raw `cargo test --workspace` to avoid truncated output.
+- Never edit generated snapshot files directly; regenerate them with `cargo insta review`.

Action [a=apply, d=discard, or type steering feedback]: Drop the pre-command hook, keep the bin helper and AGENT.md note
# ... runs turn 2 in the SAME learning session against the SAME CoW stage ...

--- Proposed changes for agent `coder` (/Users/dev/project) ---
Touched files: agents/coder/AGENT.md, agents/coder/bin/test-failures
Action [a=apply, d=discard, or type steering feedback]: a

Applied 2 file(s) to /Users/dev/project (agent `coder`):
  - agents/coder/AGENT.md
  - agents/coder/bin/test-failures
```

> **[VIDEO PLACEHOLDER — Clip 5A (`16_learn_forges_a_tool`): "From Truncated Failure to Forged Tool" (~55s)]**
> - **Shot 1:** Run `ansi learn --dry-run` showing `[output_truncation]` and `[recurring_command]` mined straight from `ansi.sqlite` in 50 ms with **0 tokens spent**.
> - **Shot 2:** Run `ansi learn --agent coder`, showing the agent reading `/agent/evidence/friction.json` and forging a 4-line executable `agents/coder/bin/test-failures` script + a 2-line `AGENT.md` update.
> - **Shot 3:** Type one line of inline steering feedback at the review prompt, watch the diff tighten cleanly, and press `a` to land via 3-way merge.
> - **Shot 4 (the payoff):** Run a fresh `ansi --agent coder 'Fix the parser test'` turn and watch it call `test-failures` directly from `/agent/bin` — zero output truncation, crisp 4-line summary.

---

## Stage 4: Negative Memory (Remembering Rejected PRs)

Periodic self-improvement loops have a recurring failure mode: the system proposes a change, you reject it because you intentionally don't want that guardrail, and next week it proposes the same diff again.

Because every `ansi learn` run is itself an ordinary durable session in `journal-v0`, `ansi` simply renames completed learning sessions by outcome:

* `learn-<slug>-applied-<id>`
* `learn-<slug>-discarded-<id>`
* `learn-<slug>-invalid-<id>`

On future runs, the friction extractor both **excludes `learn-*` sessions from being mined as target friction** (preventing recursive self-feedback loops) and embeds prior outcomes right inside `/agent/evidence/friction.json`:

```json
"prior_learn_sessions": [
  {
    "session_id": "learn-coder-discarded-4f9a1c02",
    "outcome": "discarded",
    "summary": "Proposed pre-command hook blocking `cargo test --workspace`; user rejected to keep ad-hoc runs allowed."
  },
  {
    "session_id": "learn-coder-applied-8b2d7e11",
    "outcome": "applied",
    "summary": "Added bin/test-failures helper and 2-line AGENT.md note."
  }
]
```

The learning agent gets **negative memory** for free: it sees which PRs were already closed as "won't fix" and stops re-proposing them.

---

## Where the Metaphor Bends

Offline PGO for agents comes with four rough edges:

1. **Mechanical friction isn't always a bug.** A failing `cargo test` might be normal TDD, not thrashing; a follow-up user turn might be a new feature request, not a correction. Mechanical signals give zero-token recall, but separating real friction from normal exploration still depends on the learning session reading `/agent/evidence/sessions/*.jsonl`.
2. **Static validation isn't empirical lift.** Today `ansi learn` checks syntax, `shellcheck`, scope, and instruction size—not whether the upgrade reduced friction next week. The next step (using [Part 3's content-addressed revisions](./git-nix-bazel-for-prompts)) is comparing friction rates before and after a pinned `ProjectRevision` `b3:` hash in the journal: did `coder@b3:91af...` actually have fewer `tool_retry` and `output_truncation` events than `coder@b3:44c0...`?
3. **Forged scripts are code you now own.** Lowering prose into `bin/` scripts removes token waste and stochastic mistakes, but a brittle shell wrapper around a moving CLI can rot faster than a two-line note in `AGENT.md` if you forge tools for one-off tasks too eagerly.
4. **Offline PGO still runs the LLM on every turn.** Even after forging `bin/test-failures`, the model still drives the outer loop on future runs—it just calls the faster script and hits deterministic `hooks/`.

---

## Takeaway: Why This Needed Zero New Primitives

We didn't have to build a separate "self-evolution framework." Every mechanism in `ansi learn` fell straight out of Parts 1–5 composing together:

| Classic Engineering Idea | Vibes-Based `CLAUDE.md` Loop | What Emerged in `ansi` (From Parts 1–5) |
|---|---|---|
| **Deterministic profiling (PGO)** | Dump 40k raw log lines into an LLM reflection prompt. | Zero-LLM friction index from `journal-v0` (Part 3) mounted read-only at `/agent/evidence` over 9P (Part 1). |
| **Lower runbooks into code** | 14,000-token superstitious prompt bloat. | Hard 8k/32k char caps (Part 4's finite-RAM discipline) pushing hot paths into `skills/`, `/agent/bin`, and `hooks/`. |
| **CI-gated PRs + closed-PR memory** | Live-editing prompt files; groundhog-day re-proposals. | Steerable `ansi` session + CoW `StagedWorkspace` (Part 5) + `shellcheck` validator + `learn-*-discarded-*` negative memory. |

Stepping back across all six posts of *The Advent of Harnesses*, `ansi` wasn't trying to invent a brand-new AI paradigm. It was a systems experiment in the opposite direction:

1. **Interface ([Part 1](./one-tool-everything-is-a-file)):** Give the model one tool (`bash`) and put the harness behind Plan 9 (`9P2000.L`).
2. **Human-in-the-Loop ([Part 2](./verbosity-is-about-trust)):** Kill the scrolling diff TUI, compress the CLI, and replace modal approval fatigue with zero-network microVMs and live PTY handoff (`ansi attach --shell`).
3. **Data Model ([Part 3](./git-nix-bazel-for-prompts)):** Borrow Git, Nix, and Bazel — treat prompts, traces, and derivations as a content-addressed BLAKE3 build graph compiled by a pure function.
4. **Working Memory ([Part 4](./context-as-virtual-memory)):** Expose that Merkle graph at `/context/ctl` so the agent itself can inspect, pin, compact, and page back its own virtual memory.
5. **Concurrency & Events ([Part 5](./an-agent-is-a-session)):** Borrow Erlang/OTP and transactional outboxes — unify interactive terminals and event-driven daemons into one durable session runtime without a DAG.
6. **Evolution (Part 6):** Close the loop with offline PGO — mining deterministic friction from the journal and compiling recurring LLM failures into scoped, linted scripts and hooks.

Models will keep getting smarter every six months. Good operating-system primitives outlast every model generation.

Right now, `ansi learn` is still offline, human-reviewed PGO: the LLM still wakes up on every turn and calls the scripts it forged. In [**Part 7: What Comes After the Harness?**](./what-comes-after-the-harness), we look at what happens when you add **deoptimization traps** so the LLM becomes a live tracing JIT compiler, alongside seven other capabilities that follow from treating agents like an operating system.
