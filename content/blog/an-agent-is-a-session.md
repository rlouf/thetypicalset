---
title: "An Agent Is a Session, Not a Workflow Graph"
date: 2026-12-15
tags:
  - advent-of-harnesses
---

*The Advent of Harnesses — **Part 5 of 7** (Dec 15)*
*1. [Plan 9 & One Tool](./one-tool-everything-is-a-file) · 2. [Verbosity Is About Trust](./verbosity-is-about-trust) · 3. [Git, Nix, and Bazel for Prompts](./git-nix-bazel-for-prompts) · 4. [Context as Virtual Memory](./context-as-virtual-memory) · 5. **An Agent Is a Session** · 6. [Self-Evolving Agents](./self-evolving-agents-without-vibes) · 7. [What Comes After the Harness?](./what-comes-after-the-harness) · Bonus: [Formal Verification](./formally-verifying-an-agent-runtime)*

---

The agent ecosystem is split down the middle.

On one side are **interactive coding harnesses** (Claude Code, Codex CLI, OpenCode, Pi). They work well in a terminal, keep conversational state, and let you steer turn by turn, but they have no event router, no durable waits, no exclusion locks, and no safe way to handle webhooks or cron jobs at 3am.

On the other side are **agent workflow orchestrators** (LangGraph, Temporal wrappers, n8n). They handle webhooks, retries, and background queues, but force you to pre-wire control flow into static DAGs and seal the agent behind worker nodes where you can't `attach` in your terminal to unstick its shell.

Teams end up building every agent twice: once to use interactively, and a second time to run in the background. Wrapping an LLM inside a static workflow DAG is backwards—you use a model when you cannot pre-wire control flow, and then you force it into a flowchart. And in an OS where the LLM is the user, an agent shouldn't sit idle holding a worker slot and an exclusion lock while waiting twenty minutes for CI, any more than a Unix process should spin-lock the CPU while waiting for disk.

Telecom engineers solved this forty years ago without drawing a single DAG.

---

## The 1986 Detour: What Erlang/OTP Understood About Long-Lived Work

In the mid-1980s, Ericsson engineers (Joe Armstrong, Robert Virding, and Mike Williams) built telecom switches handling hundreds of thousands of concurrent phone calls. Every call had an unpredictable lifecycle: active for ten seconds, parked on hold for twenty minutes, transferred, surviving hardware faults—while operators still attached a live shell (`erl -remsh`) to inspect or nudge a running switch without rebooting it.

Enterprise software later tried to model long-running work with static visual flowcharts (BPEL, BPMN, ESB DAGs), which broke whenever reality drifted from the diagram. Erlang bet on three different primitives:

1. **Isolated, long-lived actors with mailboxes.** State stays inside the actor; external triggers and human commands are just ordered messages.
2. **Selective `receive` yields without blocking the machine.** Waiting ten minutes for a reply suspends the actor cleanly, releasing the CPU so other actors keep running, and resumes the same state when the matching message arrives or a timeout fires.
3. **Supervision and live inspection beat static flowcharts.** Instead of hardcoding every branch upfront, you put isolation boundaries around each actor, recover cleanly from crashes, and let humans attach to any live process on demand.

Agents add one wrinkle telecom switches didn't have: an agent edits files on disk and triggers external side effects—Slack messages, GitHub comments, emails—that cannot be rolled back after a crash. Pairing Erlang's actor model with a **transactional outbox** and **explicit delivery semantics** covers both.

That is the premise at the top of `ansi`'s README: **an agent is a session.** Once a human typing `ansi '...'` and a GitHub webhook firing at 3am are just two messages landing in the same durable actor's mailbox (backed by one SQLite WAL runtime, `ansi-dispatch`), the split between interactive CLI and background daemon disappears:

| Capability | Interactive CLI (Claude Code / Pi) | Workflow Orchestrator (LangGraph / Temporal) | Durable Session (`ansi`) |
|---|---|---|---|
| **Interactive terminal steering** | Great | Painful or nonexistent | Native (`ansi`, `ansi attach`, `ansi send`) |
| **Live shell takeover** | Local host only | Impossible — sealed behind worker nodes | [`ansi attach --shell`](./verbosity-is-about-trust) on *any* background or webhook session |
| **Webhooks, cron & routing** | Bolt-on shell scripts | First-class | First-class (`adapter-v0` + declaration-order router) |
| **Long waits (hours / restarts)** | Blocks a process (`sleep`) | Durable timers across split graph nodes | Single-line `/events/wait` suspends slot + locks, resumes same session |
| **Control flow** | Dynamic (model decides) | Pre-wired rigid DAG | Dynamic (model decides) inside durable actor boundaries |
| **External side-effect safety** | Ad-hoc retries | Custom activity wrappers | Transactional outbox + explicit `unsafe_to_retry` dead-lettering |

---

## One Runtime, Three Priority Lanes — And a 25-Line Agent

In `ansi`, whether a turn starts because:
1. You typed `cargo test 2>&1 | ansi 'Fix the parser'` in your terminal,
2. A Sunday-night cron fired (`agent.map.scheduled`),
3. A GitHub webhook arrived over `adapter-v0` (`github.check_run.failed`), or
4. Another session wrote a line to `/agents/new`,

…it enters the **exact same durable pipeline**:

```mermaid
flowchart LR
    Human["Human CLI / REPL / ACP"] --> Journal
    Cron["Cron Scheduler\n(agent.slug.scheduled)"] --> Journal
    Webhook["External Adapters\n(adapter-v0 stdio NDJSON)"] --> Journal

    Journal["SQLite journal-v0\n(append-only BLAKE3 chain)"] --> Router["Declaration-Order Router\n+ Session Templates"]

    Router --> Lane1["Interactive Lane\n(2 reserved slots)"]
    Router --> Lane2["Subagent Lane\n(8 slots; waiting parents yield!)"]
    Router --> Lane3["Background Lane\n(4 slots for events & cron)"]
```

Three scheduling details make that unification actually feel right in daily use:

* **Lane isolation:** Human prompts have reserved execution slots served strictly ahead of scheduled and webhook work. Running `ansi serve` for a fleet of background agents never makes your interactive `ansi 'Explain this diff'` wait behind a batch job.
* **Waiting parents yield:** When a parent agent spawns children and blocks on `cat /agents/<child>/turns/1/answer`, it releases its execution slot so delegation trees cannot deadlock a bounded worker pool.
* **`erl -remsh` for webhook agents:** Because a background agent is just a session in the journal, you can inspect it (`ansi sessions show`), steer it (`ansi send`), or step straight into its live VM Bash with [`ansi attach --shell`](./verbosity-is-about-trust) — try attaching a live terminal to a running Temporal worker node, fixing a snag in ten seconds, and handing it back with `Ctrl-]`.

And defining an event-driven agent doesn't take a Python graph class — it's a 25-line Markdown file under `agents/` with strict YAML frontmatter (compiled deterministically by `crates/manifest`):

```markdown
---
name: Release Triage
description: Investigates CI failures on PRs, patches scoped files, and waits for re-run.
accepts:
  - github.check_run.failed
publishes:
  - slack.notify
session: "pr-{{ event.payload.pr_number }}"
locks:
  - "repo:{{ event.payload.repo }}"
writes:
  - "src/**"
  - "tests/**"
landing:
  policy: branch
  branch: "agent/fix-pr-{{ event.payload.pr_number }}"
retry:
  max_attempts: 2
---
Investigate the failing check `{{ event.payload.check_name }}` on PR #{{ event.payload.pr_number }}.
Read `/events/trigger.json` for full details.
```

Look closely at what that 18-line header gives you with zero orchestration glue:

* **Actor addressing (`session: "pr-{{ event.payload.pr_number }}"`):** Multiple failure events on PR #42 automatically route into the *same* conversational session (serialized in order, sharing memory of what was already tried), while PR #43 runs concurrently in its own session.
* **Exclusion locks (`locks:`):** Acquired all-or-nothing in the same SQLite `IMMEDIATE` transaction that claims the queue item.
* **Scoped landing (`writes:` + `landing:`):** The runtime isolates edits in a copy-on-write staged workspace, validates that the agent *only* touched `src/**` or `tests/**`, and exports the result onto branch `agent/fix-pr-42`.

> **[VIDEO PLACEHOLDER — Clip 4-Intro (existing `E06-Background` + `E08-AgentsAreMarkdownFiles`): "Agents as Markdown Files Running in the Background" (~35s)]**
> - Quick walkthrough showing `agents/` Markdown declarations loaded by `ansi serve`, spawning alongside an interactive terminal session without starving human turns.

---

## Following `pr-42` Through Three Distributed-Systems Traps

Routing an event into a session is the easy part. Follow our `pr-42` agent through one realistic 2am CI failure, and three classic distributed-systems traps immediately jump out to break any naive queue-plus-loop runtime.

### Trap 1: Blocking While Waiting (`sleep 600` Starves the Pool)

Suppose `pr-42` pushes a patch and wants to **wait for CI to finish** — maybe ten minutes from now, maybe after a host restart — before notifying Slack.

In a naive harness, the agent either runs `sleep 600` inside Bash (burning a worker slot and holding the `repo:` lock the entire time!) or you have to slice the agent into two disconnected workflow DAG nodes.

In `ansi`, `/events/wait` is Erlang's selective `receive` made durable. Inside Bash, the agent writes one JSON line:

```bash
# Inspect the event that triggered this turn
jq . /events/trigger.json

# Stage a durable wait for CI completion (with a 30-minute deadline)
cat <<'EOF' > /events/wait
{"type":"github.check_run.completed","fields":{"pr_number":42},"deadline":"2026-11-25T20:00:00Z"}
EOF
```

When the turn finishes, Dispatch atomically:
1. Records the durable wait in SQLite and transitions `pr-42` from `running` to `waiting`.
2. **Releases the execution slot AND suspends the session's exclusion locks** (`repo:...`), so `pr-43` can work while CI runs.
3. Later — even across a full `ansi stop` / `ansi serve` restart — when a matching `github.check_run.completed` event arrives (or the deadline expires), Dispatch consumes the wait and enqueues `pr-42`'s continuation **in the same transaction**, reacquiring all exclusion locks all-or-nothing before resuming the exact same session.
4. And if a human sends a direct steering turn (`ansi send pr-42 'Never mind, revert that'`) while it is waiting, the direct turn **atomically cancels the active wait** so the human is never outraced by a stale timeout.

![[blog/img/advent-05a-lock-suspension.png]]
*Fig 5A — Staging `/events/wait` transitions `pr-42` from `running` to `waiting` and releases both its worker slot and `repo:ansi`, letting `pr-43` finish across a host restart before `github.check_run.completed` wakes `pr-42` and reacquires the lock.*

> **[VIDEO PLACEHOLDER — Clip 4A (`14_durable_wait_and_takeover`): "Durable Wait, Host Restart & Live Shell Takeover" (~45s, split-pane)]**
> - **Left pane:** `ansi serve` running; synthetic `github.check_run.failed` triggers session `pr-42`, which stages `/events/wait` and transitions `running → waiting` (releasing its slot and lock).
> - **Right pane:** Run `ansi stop && ansi serve` (full restart!), then ingest matching `github.check_run.completed` → session `pr-42` wakes up in the exact same conversation.
> - **Payoff beat:** Operator runs `ansi attach --shell pr-42` to inspect a file inside the webhook-triggered agent's live VM Bash, then presses `Ctrl-]` to hand it back.

### Trap 2: Ghost Notifications When Workspace Landing Fails

Now imagine a quieter, uglier failure mode that haunts almost every event-driven agent:

1. `pr-42` finishes editing code.
2. On its final step, it publishes a `slack.notify` event: *"Fixed the bug on branch `agent/fix-pr-42`!"*
3. Two seconds later, workspace landing fails — either because the agent accidentally touched `Cargo.lock` (outside its `writes:` glob) or hit a 3-way merge conflict on `base`.
4. Result: **Slack gets a ghost notification claiming a fix landed when nothing landed.**

Because `/events/publish` and `/events/wait` are [Part 1's 9P control files](./one-tool-everything-is-a-file) backed by `EventsView` (`crates/host/src/namespace/services/events.rs`), `ansi` closes this gap with the **transactional outbox pattern coupled to workspace landing**:

```mermaid
sequenceDiagram
    participant Bash as Agent Bash (VM)
    participant EV as /events/ (9P View)
    participant Stage as Staged Workspace / WriteScope
    participant Disp as ansi-dispatch (SQLite)

    Bash->>EV: write /events/publish {"type":"slack.notify",...}
    EV-->>Bash: validated against schema & staged in memory (NOT published yet!)
    Note over Bash: Turn completes
    Stage->>Stage: Validate WriteScope + land changeset
    alt Landing succeeds
        Disp->>Disp: Single SQLite tx: attempt.completed + commit staged publish/wait + queue_item.completed
    else WriteScope violation or merge conflict
        EV->>EV: clear_staged() — drop all staged events & waits!
        Disp->>Disp: Record runtime.delivery.conflicted (zero ghost events)
    end
```

Staged proposals are validated *immediately* when written (checking `publishes:` grants, Draft 2020-12 JSON Schemas in `/events/schemas/`, RFC 3339 timestamps, and preventing delegated child sessions from firing top-level events), stay inspectable via `cat /events/pending`, and **commit atomically only if both the turn and workspace landing succeed**. If landing fails, the staged events vanish with the rejected diff.

> **[VIDEO PLACEHOLDER — Clip 4B (`15_no_ghost_slack`): "Zero Ghost Notifications" (~40s, split-pane)]**
> - **Left pane:** Agent edits a forbidden file (`Cargo.lock`, outside `writes: ["src/**"]`) *and* stages `/events/publish` for Slack; landing rejects with `OutOfScope` and records `runtime.delivery.conflicted`.
> - **Right pane:** Live tail of `examples/adapters/webhook-ts/index.ts` showing **0 outbound messages delivered** — proving staged egress vanished cleanly with the rejected edit.

### Trap 3: Crashing After an Irreversible Side Effect (`adapter-v0`)

Code edits can be staged and rolled back. External side effects — Slack, GitHub, email, Stripe — live in a harsher world: **you cannot un-send an email.**

`ansi`'s `adapter-v0` protocol (`spec/adapter-v0.md`) keeps integrations radically simple — any executable in any language (Python, TypeScript, Rust, or POSIX `sh`) speaking newline-delimited JSON on `stdin`/`stdout`, paired with an optional host `[webhooks]` HTTP router that forwards raw base64 request bodies so adapters can verify HMAC signatures byte-for-byte while secrets stay strictly on the host:

```toml
[webhooks]
bind = "127.0.0.1:8787"
route_prefix = "/adapters"

[[adapters]]
id = "github"
command = ["uvx", "ansi-adapter-github"]
env = ["GITHUB_TOKEN", "GITHUB_WEBHOOK_SECRET"]
```

Before accepting traffic, the host runs `<command> --describe` and forces every outbound operation to declare one of four **honest delivery semantics**:

| Semantics | Meaning | What Dispatch does after a crash mid-delivery |
|---|---|---|
| `idempotent_with_key` | Upstream API honors our deterministic `idempotency_key` | Safe to retry with the same key |
| `connector_deduplicated` | Adapter maintains its own dedup ledger | Safe to retry |
| `at_least_once` | Duplicate delivery is acceptable (e.g., cache invalidation) | Safe to retry |
| **`unsafe_to_retry`** | Non-idempotent side effect (e.g., raw SMTP send, legacy POST) | Survives projection rebuild as `started`/`ambiguous` and **dead-letters rather than double-firing** |

Every external effect moves through the durable lifecycle `planned → started → completed | failed | ambiguous`. If the runtime crashes *after* `started` on an `unsafe_to_retry` effect, the restarted host refuses to guess and dead-letters it for human inspection rather than emailing a customer twice.

---

## Even Then, TLA+ Caught a Laptop-Sleep Deadlock

Even with priority lanes, lock-suspending waits, a transactional outbox, and honest side-effect semantics inside one SQLite database, unifying interactive turns, background routes, exclusion locks, durable waits, lease expiry, and cancellation in one state machine is easy to get wrong under crashes.

When we wrote a TLA+ specification of `ansi-dispatch` (`tests/verification/tla/Dispatch.tla`, exploring up to 3.9M states), TLC caught three concurrency bugs unit tests never hit. The clearest one was a **laptop-sleep deadlock**:

1. A laptop sleeps past the 60-second lease deadline while a turn is running.
2. On wake, lease renewal fails and the host calls `cancel_queue_item` while the expired claim row still exists, so Dispatch records only a cancellation request.
3. Reconciliation then returns the item to `available`. Claiming skips `available` items with a cancellation request, while any unfinished `available` item blocks every later item in that session—stranding the session permanently while its abandoned attempt stayed `running`.

![[blog/img/advent-05b-sleep-deadlock.png]]
*Fig 5B — The 3-step trap state (`claimed` lease expired → `cancel_requested` → unclaimable `available + cancel_requested` blocking head-of-line session order) contrasted with atomic abandonment recovery via `recover_next_abandoned_attempt()`.*

Fixing it required explicit abandoned-attempt recovery (`recover_next_abandoned_attempt`), verified back under TLC with crashes, lease stalls, and cancellation races enabled together (for all five bugs TLA+ and Kani caught, see the [Bonus deep dive](./formally-verifying-an-agent-runtime)).

Event routing is the easy 20%; fenced leases, abandoned-attempt recovery, and cancellation races are the real 80%.

---

## Where the Metaphor Bends

Treating every agent as a durable SQLite session comes with four trade-offs:

1. **Single-node SQLite WAL has a ceiling.** One SQLite writer actor with no Redis, Kafka, or Temporal cluster stays simple for a laptop or single team server (handling thousands of sessions cleanly), but it is not a multi-region distributed broker ingesting 100,000 webhooks per second.
2. **Dynamic control flow trades away flowchart legibility.** When the model decides whether to stage `/events/wait` or `/events/publish`, there is no static DAG diagram to inspect before deployment. Safety moves to the boundary instead—strict `accepts:`, `publishes:`, `writes:` globs, and a lossless `journal-v0` trace.
3. **Per-session serialization means head-of-line blocking within one session.** By design, `pr-42` runs one turn at a time so it never races its own Bash process or context overlay. If one turn hangs (or drops into `Unowned` from Part 2), later events routed to `pr-42` queue behind it until it finishes or is cancelled.
4. **`unsafe_to_retry` is honest, not automatic.** Refusing to auto-retry a crashed non-idempotent side effect prevents silent double-sends, but an operator still has to inspect the dead-lettered `ambiguous` effect and decide whether to replay or drop it.

---

## Takeaway

You don't need a visual DAG builder to run event-driven agents, and you don't need to give up interactive terminal steering to make agents durable:

| Classic Distributed-Systems Idea | Modern Agent Friction | What Changed in `ansi` |
|---|---|---|
| **Erlang/OTP actors, selective `receive` & `remsh`** | Split between interactive CLIs and rigid workflow DAGs; `sleep` holds locks. | One session model for CLI, cron & webhooks; `/events/wait` yields slot + locks; `ansi attach --shell` on any live run. |
| **Transactional outbox + scoped landing** | Ghost Slack/PR notifications when code edits conflict or violate scope. | `/events/publish` stages in 9P memory and commits in the exact SQLite tx that lands `WriteScope`. |
| **Honest delivery semantics + formal lease recovery** | Silent double-emails after crashes; subtle sleep/cancellation deadlocks. | `adapter-v0` `unsafe_to_retry` dead-lettering + TLA+-verified `recover_next_abandoned_attempt`. |

Give every session an append-only journal, priority lanes, lock-suspending waits, a transactional outbox tied to workspace landing, and honest side-effect semantics — and "interactive CLI" and "autonomous daemon" collapse into the exact same runtime.

In [**Part 6: Self-Evolving Agents Without Vibes**](./self-evolving-agents-without-vibes), we close the loop: once every turn, crash, conflict, and human correction lives inside that durable journal, how should an agent **improve itself** without descending into vibes?
