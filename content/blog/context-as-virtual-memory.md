---
title: "Context as Virtual Memory: Page Tables, Pinning, and Demand Paging for Agents"
date: 2026-12-10
tags:
  - advent-of-harnesses
---

*The Advent of Harnesses — **Part 4 of 7** (Dec 10)*
*1. [Plan 9 & One Tool](./one-tool-everything-is-a-file) · 2. [Verbosity Is About Trust](./verbosity-is-about-trust) · 3. [Git, Nix, and Bazel for Prompts](./git-nix-bazel-for-prompts) · 4. **Context as Virtual Memory** · 5. [An Agent Is a Session](./an-agent-is-a-session) · 6. [Self-Evolving Agents](./self-evolving-agents-without-vibes) · 7. [What Comes After the Harness?](./what-comes-after-the-harness) · Bonus: [Formal Verification](./formally-verifying-an-agent-runtime)*

---

Every operating system has to manage RAM around its user's limits. An LLM's working RAM is small, expensive, and easy to corrupt.

The most common failure mode in long-running coding agents today is **compaction amnesia**. You are forty tool calls into a refactor. The harness crosses its token threshold, runs a hidden summarizer behind the model's back, overwrites the message array in place, and hands back a two-paragraph summary. Two steps later, the model re-introduces a bug you ruled out on turn 3, forgets a schema constraint from turn 5, and has no way to see what was dropped or get it back.

Anthropic's harness notes gave the resulting behavior a name: *context anxiety*. Models rush or drift because context is a shrinking, opaque resource managed *to* them rather than *with* them.

The usual response is to tweak the summarizer prompt, raise the threshold, or wait for a larger context window. None of those fix the underlying data structure. Operating systems solved finite working memory sixty years ago, and they did not solve it by silently overwriting RAM in place.

---

## The 1961 Detour: How Operating Systems Solved Finite RAM

In the early 1960s, programmers hit the exact wall coding agents hit today: fast physical memory (RAM) was small, expensive, and fixed-size, while real programs needed more working state than fit in core at once. Before virtual memory, programmers used manual overlays—shuffling chunks of code and data in and out of a flat address space and hoping they didn't clobber something still needed.

Starting with the Manchester Atlas in 1961, through Multics and Unix, operating systems solved this with **virtual memory**, built on four ideas:

1. **Separate working memory (RAM) from durable backing store (disk).** Evicting a cold page from RAM does not destroy its bytes; they stay on disk under a stable address.
2. **An explicit page table.** Active memory is a projected view over backing store, not a flat mutable buffer.
3. **Explicit pinning (`mlock`).** Critical pages—kernel text, active locks, invariants—can be pinned so the pager can never evict them behind your back.
4. **Demand paging and cooperative hints (`madvise`).** A program can tell the OS which pages are cold. If it realizes ten minutes later that it needs one exact byte from an evicted page, it doesn't guess or recompute—it pages that block back in.

Most coding agent harnesses manage context like a 1960 machine without an MMU. The prompt is one flat mutable array (`messages.push(...)`, `messages = summarize(messages)`), with no backing store, no page table, no `mlock`, and no demand page-in.

This is where [Part 1](./one-tool-everything-is-a-file) and [Part 3](./git-nix-bazel-for-prompts) connect. In Part 3, every prompt became a pure, content-addressed Merkle view (`PromptBuild`) over an immutable journal: every `system_prompt`, `tool_descriptor_set`, `user_message`, `assistant_message`, `tool_result`, and `compacted_context` already has a stable `b3:...` BLAKE3 address, and every compaction is a lossless `Derivation` edge. Put that immutable backing store behind Part 1's Plan 9 filesystem, and you get virtual memory for an LLM:

> **Mount the agent's own prepared prompt inside its VM at `/context/`. The immutable journal is disk; the active prompt is RAM; `/context/ctl` (and the executable commands under `/context/`) is a reversible page table; and `/context/objects/<b3:...>` is demand paging.**

| Dimension | Auto-Compaction Today | Virtual Memory Over 9P (`ansi`) |
|---|---|---|
| **Who decides what mattered** | Opaque harness heuristic fires behind the model's back | The agent (or a delegated compactor) chooses exact components by index, range, or `b3:` address |
| **Reversibility** | Destructive — dropped details are gone forever | **Lossless & reversible:** reading `/context/objects/<b3:...>` pages bytes back in; `/context/restore` undoes compaction |
| **Protecting critical facts** | Hope the summarizer didn't drop a schema constraint | `/context/pin` (`mlock`) protects exact verbatim lines from fallback eviction |
| **Visibility into rules** | Hidden harness logic | `/context/pins` and `/context/pins.json` explicitly declare what the harness pins and why |
| **KV-cache behavior** | Unexpected prefix wipe at an arbitrary threshold | **Checkpoint compaction:** stay cache-hot during exploration, compact once at a phase boundary |

![[blog/img/advent-04a-virtual-memory.png]]
*Fig 4A — The active prompt window as RAM (with pinned pages and compact summaries), `/context/ctl` as the reversible page table (`AgentCompaction:v1`), and immutable `journal-v0` + `/context/objects/` as backing store paged back on demand.*

---

## Step 1: Glass-Box Memory Over 9P (`/context/`)

Before letting an agent mutate its own working set, the first step is simply **making the page table visible** (`crates/host/src/namespace/services/context.rs`).

Inside Bash, the agent can read tab-separated views (`/context/status`, `/context/pins`) or inspect the full structured JSON snapshots at any point:

```bash
# Quick overview of active prompt components, ~tokens, pins, and previews
cat /context/status

# What was actually sent on my last model call?
jq '{turn_id, prompt_object_id, components: [.components[] | {id: .object_id, kind, rep: .representation}]}' \
  /context/current.json

# Which components does the harness refuse to let go of, and why?
jq '.pins[] | {id: .component_object_id, by: .created_by, authority, reason}' \
  /context/pins.json
```

`/context/pins.json` turns hidden harness heuristics into an explicit contract between kernel and process (alongside top-level session, turn, and `prompt_object_id` metadata; when caller-supplied `project_context` is present, it appears as a fourth harness pin with `authority: "reference"`):

```json
{
  "schema": "ansi.context.pins.v1",
  "pins": [
    {
      "component_object_id": "b3:1a04...",
      "kind": "system_prompt",
      "created_by": "harness",
      "scope": "turn",
      "authority": "system",
      "reason": "Harness and agent instructions included on every call"
    },
    {
      "component_object_id": "b3:2b9c...",
      "kind": "tool_descriptor_set",
      "created_by": "harness",
      "scope": "turn",
      "authority": "tool_definition",
      "reason": "Available action interfaces included on every call"
    },
    {
      "component_object_id": "b3:5f11...",
      "kind": "user_message",
      "created_by": "harness",
      "scope": "turn",
      "authority": "user",
      "reason": "Current request retained throughout this turn"
    }
  ]
}
```

Both snapshots update right before each model call (and immediately after an accepted mutation) and stay immutable for the lifetime of an open file handle. Reading them never triggers a new prompt build, and they are strictly session-local — no sibling session can browse another session's `/context/`.

---

## Step 2: Writable Page Tables and Demand Paging (`/context/ctl`)

Read-only introspection is useful for debugging. The real shift happens when you add **one JSONL control file** (`/context/ctl`), **one non-listable backing-store directory** (`/context/objects/<b3:...>`), **automatic spill files** for oversized command output (`/context/outputs/`), and **direct executable 9P commands** (`/context/{compact,restore,pin,unpin}`) backed by `/context/ctl`. In `ansi-namespace-v1`, every read is a file and every mutation is an executable `0555` command — no standalone Bash+`jq` wrapper script needed:

```text
/context/
├── help                # How to inspect, compact, pin, and restore context
├── status              # Tab-separated summary: IDX, OBJECT_ID, KIND, ~TOK, PIN, PREVIEW
├── pins                # Tab-separated list of active harness and agent-authored pins
├── current.json        # Active RAM view: prompt ID, per-component ~tokens, active compactions
├── pins.json           # Kernel (harness) pins + agent-authored pins (mlock)
├── ctl                 # Raw JSONL page-table control file: compact | restore | pin | unpin
├── compact             # Executable command: --components <range|id> --summary "..."
├── restore             # Executable command: --object-id <b3:...>
├── pin                 # Executable command: --object-id <id> [--reason "..."]
├── unpin               # Executable command: --object-id <id>
├── outputs/<id>        # Spilled stdout/stderr logs when a command exceeds the 16K inline cap
└── objects/<b3:...>    # Backing store: non-listable, session-scoped read-only raw objects
```

Oversized Bash outputs above the 16K-character inline cap automatically spill to `/context/outputs/` so raw megabytes never bloat working RAM in the first place; `/context/objects/` holds the immutable content-addressed prompt components that did enter the prompt.

### Walkthrough: Mid-Turn Self-Compaction & On-Demand Page-In

Suppose an agent has spent several `bash` calls exploring a codebase — grepping, reading large compiler dumps, testing two dead-end hypotheses — and finally isolated the root cause. Before starting the actual fix (steps 11–18), it cleans its own working set:

```bash
# 1. Inspect what is occupying RAM right now
cat /context/status
# prompt: b3:f3a2...  est_tokens: 18420  compactions: 0
# IDX  OBJECT_ID   KIND                 ~TOK  PIN      PREVIEW
# 0    b3:1a04...  system_prompt         920  harness  ANSI environment...
# 1    b3:2b9c...  tool_descriptor_set   310  harness  full
# 2    b3:5f11...  user_message           84  harness  Fix escaped delimiter handling...
# 3    b3:7e40...  assistant_message      38  -        [tool_calls: bash]
# 4    b3:7e41...  tool_result          4282  -        rg -n "delim" src/ (210 matches)...
# 5    b3:8b18...  assistant_message      42  -        [tool_calls: bash]
# 6    b3:8b19...  tool_result          6138  -        cargo test -- --nocapture (failed...)
# 7    b3:9d1f...  assistant_message      36  -        [tool_calls: bash]
# 8    b3:9d20...  tool_result          1914  -        sed -n '120,210p' src/lexer.rs...

# 2. Pin the tool_result whose exact source lines we still need verbatim (mlock).
#    Accepts a 0-based index, a unique b3: prefix, or a full b3: object ID.
/context/pin --object-id 8 --reason "Exact lexer.rs:120-210 lines for edit"

# 3. Page out the two noisy exploratory exchanges (indices 3..6: both assistant
#    tool calls and their paired tool results) into one dense summary.
#    Works mid-turn on already-completed exchanges!
/context/compact --components 3..6 --summary \
  "Ruled out parser.rs. Only lexer.rs:148 fails on escaped quotes inside raw strings; 3 tests fail in lexer::tests::escaped_*"
# -> {"ok":true,"op":"compact","object_id":"b3:c908...","replaced":["b3:7e40...","b3:7e41...","b3:8b18...","b3:8b19..."]}
```

On the **very next model call inside the same turn** (step 11):

* Those 10,500 tokens of dead-end exploration collapse into a single ~45-token `compacted_context` component (`representation: "summary"`, linked by an `AgentCompaction:v1` substrate `Derivation` back to the exact replaced `b3:` objects).
* `b3:9d20...` (index 8) is protected by an agent pin — so even if automatic fallback `StructuralTrim` or `DropOldest` triggers later, it will never trim or evict the lines the agent asked to keep.
* **Not a single byte in the journal was erased.** Five steps later, if the agent realizes it needs the exact stderr line from that first failing test run, it handles the page fault cleanly with Unix tools:

```bash
# Demand page-in: pull just the failing test lines straight from cold storage
# without uncompacting the whole 6k blob (requires the full b3: object ID)
jq -r '.data.message.content' /context/objects/b3:8b19... | grep -A3 "FAILED"

# Or fully reverse the compaction by its derived b3: address (or unique prefix)
/context/restore --object-id b3:c908...
```

> **[VIDEO PLACEHOLDER — Clip 3A (`13_virtual_memory_paging`): "Virtual Memory for an LLM — Compact, Then Page Back In" (~50s, split-pane)]**
> - **Beat 1 (Compact):** Left pane shows an agent at step 8 running `cat /context/status`, pinning `lexer.rs` with `/context/pin`, and running `/context/compact --components ...` on steps 1–6; right pane live token bar visibly drops from **18.4k → 3.1k tokens** entering step 9.
> - **Beat 2 (The page fault — proving reversibility):** At step 12, the agent realizes its summary omitted one exact compiler line number. Instead of re-running a 2-minute build or hallucinating, it runs `jq -r '.data.message.content' /context/objects/b3:8b19... | grep -A2 "error\[E0"` and pulls the exact 3 lines straight back out of cold storage.
> - **Beat 3 (Provenance):** Quick flash of `ansi show prompts --turn 1` displaying the Prompt Merkle DAG with the derived `compacted_context` component entering step 9 (backed by its lossless `AgentCompaction:v1` derivation in SQLite).

### Free Bonus: The Subagent-Compactor Pattern

Because both `/sessions/` (where child subagents live via `/sessions/spawn`) and `/context/` live in the same 9P namespace, you don't even have to force the main model to write its own summaries. An agent can delegate summarization to a clean, cheap worker subagent and feed its result straight into `/context/compact`:

```bash
# Hand a worker subagent the cold component IDs, wait for its answer, and compact:
summary=$(cat "$compactor_child/result")
/context/compact --components 3..6 --summary "$summary"
```

No bespoke "compactor agent" subsystem in the harness — just Unix composition over 9P.

---

## Won't Mid-Turn Compaction Bust the KV Cache?

After [Part 3](./git-nix-bazel-for-prompts), the obvious objection is KV caching: we guaranteed provable prefix stability, so won't rewriting earlier components mid-turn invalidate Anthropic or OpenAI prompt caches and cost more?

If you compact on every step, yes. That is the LLM equivalent of OS page thrashing, invalidating the prefix cache on every call.

What works instead is **checkpoint compaction**:

1. **Stay 100% cache-hot during an exploratory burst (steps 1–10).** Because Part 3's pure prompt compiler guarantees an identical `b3:` prefix on every append, steps 2–10 enjoy maximum cache hits while the agent greps, reads logs, and tests hypotheses (~30k tokens accumulated).
2. **Compact once at the phase boundary (*root cause found → starting implementation*).** You pay **one** small prefix rewrite (~5k uncached tokens) to collapse 25k tokens of dead-end exploration into a 100-token summary plus one pinned source read.
3. **Run the next 15 implementation steps cache-hot at ~5k tokens instead of ~35k tokens** — saving roughly 6× input tokens and eliminating context-rot distractions from dead-end hypotheses.

![[blog/img/advent-04b-kv-cache-cost.png]]
*Fig 4B — Illustrative model across 25 steps: no compaction climbs linearly to 36k tokens; compacting every step thrashes the KV cache on every turn; checkpoint compaction at step 10 pays one rewrite and cruises cache-hot at ~5–8k tokens.*

---

## Kernel Protection: Four Page-Table Invariants

Giving a process write access to its own page table sounds reckless until you enforce the kernel protection rules (`crates/agent/src/prompt/compaction.rs`). Four subtle invariants separate a real virtual memory layer from a fragile buffer hack:

1. **Kernel pages (harness pins) are inviolable.** An agent must never be able to compact away its own system instructions, its tool descriptor set, caller-supplied `project_context`, or the user's current objective — and never unpin a `created_by: "harness"` pin. `/context/ctl` rejects any attempt atomically with `PermissionDenied` (and `/context/{compact,unpin}` exit `3` / `REFUSED`) with zero partial effect.
2. **Provider message-pair integrity.** OpenAI Chat Completions, Anthropic Messages, and Codex Responses all reject malformed tool sequences (an `assistant` message with `tool_calls` missing one of its `tool` responses, or an orphaned `tool` response). `/context/ctl` refuses any compaction that splits a tool-call exchange — allowing either compacting the *whole* exchange (`assistant` + all matching `tool` results) or compacting a single standalone `tool_result` into a valid `role: "tool"` stub carrying the same `tool_call_id` — and refuses compacting the currently **in-flight** `bash` call itself.
3. **Stable content identity across the turn boundary.** Inside a running turn, step 2 lives in `current_events` (`historical: false`). On turn 2, that exact same step is replayed from the journal in `timeline` (`historical: true`). If component hashing included ephemeral projection fields (`historical`, message `index`, `event_index`, or unsorted JSON keys), a mid-turn compaction would work on step 4 of turn 1 and silently vanish on turn 2! Instead, `PromptComponent` excludes `historical` and all ephemeral indices from its content-addressed object payload, sorts JSON keys canonically, and assigns identical repeated components a cross-turn-stable `occurrence` counter (`crates/agent/src/prompt.rs`). Because a component's `b3:` address itself stays identical across turn boundaries, `ContextCompaction` and `ContextPin` key purely on `b3:` `object_id`s — surviving turn boundaries, restarts, and session forks without a secondary fingerprint table.
4. **Address-space confinement on `/context/objects/<id>`.** Content-addressed stores deduplicate across an entire SQLite database. If `/context/objects/<id>` blindly served any hash in the substrate store, Session A could probe for a known hash belonging to Session B. `/context/objects/` is both non-listable *and* gated by a session-local allowlist of object IDs that actually appeared in *this* session's own trace.

---

## Where the Metaphor Bends

Treating context as virtual memory has four real edges:

1. **`malloc`/`free` has a model-capability gradient.** Frontier models are good at recognizing that an 8,000-token grep dump was a dead end and summarizing it. Smaller models can waste turns fiddling with `/context/status` or compacting too early. Keeping deterministic `StructuralTrim` and `DropOldest` as an automatic fallback—respecting both harness and agent pins—lets you dial anywhere between manual and automatic paging (and in the REPL, you can also trigger `/compact [FOCUS]` yourself).
2. **Chained compactions unwind tip-first.** If an agent compacts steps 1–4 into `b3:c1...`, and later compacts `b3:c1...` together with steps 5–8 into `b3:c2...`, you cannot restore `b3:c1...` out from underneath `b3:c2...`. `/context/restore` enforces tip-first unwinding so the overlay stack stays deterministic.
3. **Pre-call estimates vs. post-call meters.** Because `/context/current.json` is published *before* each HTTP call and never rewritten post-response, it reports deterministic per-component `estimated_tokens` and `tokens.estimated_input` while leaving `tokens.input` and `tokens.context_window` as `null` (`"input_source": "unavailable_before_response"`), since each provider tokenizes differently. Provider-reported input, cached, and output token counts arrive after the call in the one-line `[meter]` footer appended to tool results (which also begins hinting `/context/compact` at ≥60K context tokens) and in the journal's `model.call.completed` event.
4. **The real eval is recovery, not token count.** Anyone can shrink a prompt by throwing bytes away. The real test of `/context/ctl` is watching an agent compact slightly too aggressively on step 8, hit a snag on step 14, and pull one exact compiler line back from `/context/objects/b3:...` instead of re-running a two-minute build or guessing.

---

## Takeaway

Operating systems didn't solve finite RAM by silently overwriting random pages with lossy summaries. They separated working memory from backing store, put an explicit page table in between, and gave programs `mlock` and demand paging:

| Virtual Memory Concept | Modern Agent Failure | What Changed in `ansi` |
|---|---|---|
| **RAM vs. backing store** | Destructive in-place `messages = summarize(messages)` causes compaction amnesia. | Active prompt is a pure view; immutable `journal-v0` + `/context/objects/<b3:...>` (plus `/context/outputs/` spill files) never lose bytes. |
| **Page table + `mlock`** | Opaque heuristics drop critical constraints behind the model's back. | `/context/pins.json` + `/context/{compact,pin,restore,unpin}` (backed by `/context/ctl`) with inviolable harness pins and turn-invariant `b3:` addresses. |
| **Demand paging + avoiding thrash** | Re-running 2-minute builds or busting KV cache on every step. | Reading `/context/objects/<b3:...>` pages exact lines back in; checkpoint compaction stays cache-hot across phases. |

Once a harness combines Plan 9's virtual filesystem (Part 1) with a content-addressed prompt graph (Part 3), context management stops being a black-box heuristic — and becomes a first-class, reversible filesystem interface.

In [**Part 5: An Agent Is a Session, Not a Workflow Graph**](./an-agent-is-a-session), we zoom out from one session's working memory to the runtime scheduling *all* of them: unifying interactive terminals and event-driven background daemons without a workflow DAG.
