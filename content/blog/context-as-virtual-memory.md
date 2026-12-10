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

The usual response is to tweak the summarizer prompt, raise the threshold, or wait for a larger context window. None of those fix the underlying data structure: treating the active prompt as the only copy of the session's state.

---

## Separate Working Memory from Storage

Today's agent harnesses conflate two things that should never be the same buffer: the **working set** sent to the model on the next call, and the **durable record** of what happened in the session. Because both live in one flat `messages[]` array (`messages.push(...)`, `messages = summarize(messages)`), freeing tokens means destroying state.

OS memory management offers useful vocabulary here, with one important twist. Hardware virtual memory hides paging behind a process's back so the program can pretend RAM is flat and infinite. For an LLM, hiding eviction behind the model's back is exactly what causes compaction amnesia—and swapping identical 4 KB pages isn't the same as compressing 10k tokens of dead-end exploration into a 45-token summary. An LLM actually benefits from *seeing* and steering its own working set, as long as three structural guarantees hold:

1. **Working memory is a view over an immutable backing store.** Evicting or summarizing a cold block in the active prompt never destroys its bytes; the original stays on disk under a stable address.
2. **Pinning is explicit (`mlock`).** Critical pages—system instructions, active constraints, a source file mid-edit—can be locked so neither the model nor an automatic fallback can evict them silently.
3. **Eviction is reversible.** If the model realizes ten steps later that its summary missed one compiler line, it doesn't guess or re-run a two-minute build—it reads that exact block back by address, or reverses the compaction.

This is where [Part 1](./one-tool-everything-is-a-file) and [Part 3](./git-nix-bazel-for-prompts) connect. In Part 3, every prompt became a pure, content-addressed Merkle view over an immutable journal: every system instruction, tool list, user turn, assistant step, tool output, and summary already has a stable `b3:...` content address, and every compaction is recorded as a lossless derivation edge. Put that immutable backing store behind Part 1's Plan 9 filesystem, and you get explicit virtual memory for an LLM:

> **Mount the agent's own working prompt inside its VM at `/context/`. The immutable journal is disk; the active prompt is RAM; `/context/` is a reversible page table; and `/context/objects/<b3:...>` is demand paging.**

| Dimension | Auto-Compaction Today | Virtual Memory Over 9P (`ansi`) |
|---|---|---|
| **Who decides what mattered** | Opaque harness heuristic fires behind the model's back | The agent (or a delegated compactor) chooses exact pages to keep or summarize |
| **Reversibility** | Destructive — dropped details are gone forever | **Lossless & reversible:** reading `/context/objects/<b3:...>` pages bytes back in; `/context/restore` undoes a compaction |
| **Protecting critical facts** | Hope the summarizer didn't drop a schema constraint | `/context/pin` (`mlock`) protects exact verbatim lines from fallback eviction |
| **Visibility into rules** | Hidden harness logic | `/context/pins` explicitly declares what the harness pins and why |
| **KV-cache behavior** | Unexpected prefix wipe at an arbitrary threshold | **Checkpoint compaction:** stay cache-hot during exploration, compact once at a phase boundary |

![[blog/img/advent-04a-virtual-memory.png]]
*Fig 4A — The active prompt window as RAM (with pinned pages and compact summaries), the page table mapping summary slots back to the original hashes they replaced, and the immutable journal + `/context/objects/` as backing store paged back on demand.*

---

## Step 1: Glass-Box Memory Over 9P (`/context/`)

Before letting an agent mutate its own working set, the first step is simply **making the page table visible**.

Inside Bash, the agent can read `/context/status` for a live table of every page currently occupying its prompt—its content address, approximate token size, pin status, and a one-line preview—and `/context/pins` to see which pages the harness refuses to evict and why: the system instructions, the tool definitions, any caller-supplied context, and the current user request. (Structured JSON snapshots sit beside them for scripts.)

Exposing pins as a readable file turns hidden harness heuristics into an explicit contract between kernel and process. Both views update right before each model call (and immediately after an accepted mutation), stay immutable for the lifetime of an open file handle, and never trigger a new prompt build on read. They are strictly session-local—no sibling session can browse another session's `/context/`.

---

## Step 2: Writable Page Tables and Demand Paging

Read-only introspection is useful for debugging. The real shift happens when the harness exposes writable page-table operations directly under `/context/`—`/context/compact`, `/context/restore`, `/context/pin`, and `/context/unpin` (backed by a control file)—alongside two backing directories: `/context/outputs/` for oversized command logs that spill automatically before ever bloating working RAM, and `/context/objects/<b3:...>` for immutable pages that have already entered the prompt.

Every read is a file and every page-table mutation is a normal command inside Bash—no extra tool definitions in the prompt, and no bespoke wrapper script.

### Walkthrough: Mid-Turn Self-Compaction & On-Demand Page-In

Suppose an agent has spent several `bash` calls exploring a codebase—grepping, reading large compiler dumps, testing two dead-end hypotheses—and finally isolated the root cause. Before starting the actual fix (steps 11–18), it cleans its own working set:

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

# 2. Pin the source-file read we still need verbatim (mlock)
/context/pin --object-id 8 --reason "Exact lexer.rs:120-210 lines for edit"

# 3. Page out the two noisy exploratory exchanges (indices 3..6) into one dense summary.
#    Works mid-turn on already-completed exchanges!
/context/compact --components 3..6 --summary \
  "Ruled out parser.rs. Only lexer.rs:148 fails on escaped quotes inside raw strings; 3 tests fail in lexer::tests::escaped_*"
```

On the **very next model call inside the same turn** (step 11):

* Those 10,500 tokens of dead-end exploration collapse into a single ~45-token summary page, linked by a lossless derivation edge back to the exact `b3:` objects it replaced.
* Index 8 (`lexer.rs`) is protected by an agent pin—so even if an automatic fallback trims long outputs or drops old history later, it will never touch the lines the agent asked to keep.
* **Not a single byte in the journal was erased.** Five steps later, if the agent realizes it needs the exact stderr line from that first failing test run, it handles the page fault cleanly with Unix tools:

```bash
# Demand page-in: pull just the failing test lines straight from cold storage
# without uncompacting the whole 6k blob
jq -r '.data.message.content' /context/objects/b3:8b19... | grep -A3 "FAILED"

# Or fully reverse the compaction if the summary missed too much
/context/restore --object-id b3:c908...
```

> **[VIDEO PLACEHOLDER — Clip 3A (`13_virtual_memory_paging`): "Virtual Memory for an LLM — Compact, Then Page Back In" (~50s, split-pane)]**
> - **Beat 1 (Compact):** Left pane shows an agent at step 8 running `cat /context/status`, pinning `lexer.rs` with `/context/pin`, and compacting steps 1–6 with `/context/compact`; right pane live token bar visibly drops from **18.4k → 3.1k tokens** entering step 9.
> - **Beat 2 (The page fault — proving reversibility):** At step 12, the agent realizes its summary omitted one exact compiler line number. Instead of re-running a 2-minute build or hallucinating, it runs `jq -r '.data.message.content' /context/objects/b3:8b19... | grep -A2 "error\[E0"` and pulls the exact 3 lines straight back out of cold storage.
> - **Beat 3 (Provenance):** Quick flash of `ansi show prompts --turn 1` displaying the Prompt Merkle DAG with the compacted summary node entering step 9.

### Free Bonus: The Subagent-Compactor Pattern

Because child sessions (`/sessions/`) and working memory (`/context/`) live in the same 9P namespace, you don't even have to force the main model to write its own summaries. An agent can delegate summarization to a clean, cheap worker subagent and feed its answer straight into `/context/compact`:

```bash
# Hand a worker subagent the cold page IDs, wait for its answer, and compact:
summary=$(cat "$compactor_child/result")
/context/compact --components 3..6 --summary "$summary"
```

No bespoke "compactor agent" subsystem in the harness—just Unix composition over 9P.

### Why Files Instead of Three More Tools?

You do not need Plan 9 to adopt this architecture. Any harness can separate working memory from an immutable backing store and expose `compact`, `pin`, and `read_object` as ordinary JSON tools.

What mounting it as files gives you for free is **partial demand paging**. A `read_object` tool dumps the entire 6,000-token evicted test log back into RAM. Over a filesystem, `jq` and `grep` pull the exact three failing lines out of `/context/objects/` while leaving the other 5,950 tokens on disk—and piping a worker subagent's summary straight into `/context/compact` takes two lines of shell instead of a dedicated compactor subsystem.

---

## Won't Mid-Turn Compaction Bust the KV Cache?

After [Part 3](./git-nix-bazel-for-prompts), the obvious objection is KV caching: we guaranteed provable prefix stability, so won't rewriting earlier pages mid-turn invalidate Anthropic or OpenAI prompt caches and cost more?

If you compact on every step, yes. That is the LLM equivalent of OS page thrashing, invalidating the prefix cache on every call. And because cached input reads are already discounted by 4–10× on Anthropic and OpenAI, a single uncached prefix rewrite is *not* free in dollar terms: rewriting 20k uncached tokens costs roughly as much as reading 200k cached tokens.

What works instead is **checkpoint compaction**—optimizing for attention quality, latency, and headroom rather than churning the cache on short bursts:

1. **Stay cache-hot during an exploratory burst.** Because Part 3's pure prompt compiler guarantees an identical `b3:` prefix on every append, exploration steps enjoy 95–99% cache hits while the agent greps, reads logs, and tests hypotheses.
2. **Compact once at a phase boundary (*root cause found → starting implementation*).** You pay **one** uncached prefix rewrite to collapse tens of thousands of tokens of dead-end exploration into a tight summary plus any pinned pages.
3. **Cruise cache-hot through implementation on a small, clean working set**—regaining >90% cache hits on the very next step while shedding context-rot distractions and staying well below the context ceiling.

![[blog/img/advent-04b-kv-cache-cost.png]]
*Fig 4B — Illustrative model across 25 steps: no compaction climbs linearly to 36k tokens; compacting every step thrashes the KV cache on every turn; checkpoint compaction at step 10 pays one rewrite and cruises cache-hot at ~5–8k tokens.*

### What Actually Happened on Terminal-Bench

To see whether models use this without being forced, we looked at a 59-task Terminal-Bench run using a frontier model where the harness had **no** automatic compaction threshold or warning—only a one-line mention of `/context/` in the system prompt and a passive per-step token meter.

On 8 of the longest, most exploration-heavy tasks, the model inspected its own context and compacted on its own initiative (passing 4 of them: `uefi-bootkit`, `formal-crypto`, `cad-model`, and `retro-console-soc`). Take **`uefi-bootkit`**, a 63-step firmware reverse-engineering task where the model unpacked a 5.7 MB UEFI image, extracted 109 modules, and debugged QEMU under GDB:

| Step | Context Size | Step Cache Hit | What Happened |
|---|---:|---:|---|
| 50 | 157,508 tok | 96.9% | Inspects `/context/status` after locating the bootkit mechanism |
| 51 | 158,170 tok | 99.5% | Writes a ~1.2k-token summary of offsets/scripts and compacts 96 pages |
| 52 | 20,659 tok | 0.0% | One uncached prefix rewrite—working set drops **7.7×** |
| 53 | 21,947 tok | 93.9% | Immediately cache-hot again; finishes patching and passes in 12 steps |

The same shape repeated on `formal-crypto` (66,370 tokens at 98.6% cache hit → compacted 28 pages → 7,575 tokens on step 17 → back to 95.5% cache hit while writing the solver) and `cad-model` (64,421 → 7,377 tokens).

Two observations from those traces were just as instructive as the wins:

* **The invariants earned their keep immediately.** In two runs (`sglang-qwen-burst` and a companion `live-database-cutover` run), the model passed an off-by-one range that split an assistant tool call from its result and hit the pair-integrity refusal. On `live-database-cutover`, rather than burning output tokens regenerating its 7.9 KB summary from scratch, the model paged its own rejected tool-call object back out of `/context/objects/`, extracted the summary string with Python, fixed the range by one index, and compacted from 77,821 down to 9,750 tokens.
* **The model compacted, but never pinned or restored.** Across all 59 tasks, it initiated compaction 12 times and called `pin` or `restore` zero times—preferring to fold critical details into a dense checkpoint summary and keep scratch files in `/tmp`. That matches what we'd expect when no automatic fallback is firing: pinning matters most once a harness combines agent-driven checkpoints with automatic background trimming.

---

## Kernel Protection: Four Page-Table Invariants

Giving a process write access to its own page table sounds reckless until you enforce the kernel protection rules. Four subtle invariants separate a real virtual memory layer from a fragile buffer hack:

1. **Kernel pages (harness pins) are inviolable.** An agent must never be able to compact away its own system instructions, its tool definitions, caller-provided reference context, or the user's current objective—and never unpin anything pinned by the harness. Any attempt is rejected atomically with zero partial effect.
2. **Provider message-pair integrity.** OpenAI Chat Completions, Anthropic Messages, and Codex Responses all reject malformed tool sequences—an assistant tool call missing one of its results, or an orphaned tool result. The page table refuses any compaction that splits a tool-call exchange, allowing either compacting the *whole* exchange (assistant call plus all matching results) or collapsing a single completed tool result into a valid stub for that same call—and always refuses compacting the currently **in-flight** `bash` call itself.
3. **Stable page identity across turn boundaries.** Inside a running turn, step 2 is live turn state; on turn 2, that exact same step is replayed from the journal as history. If a page's content hash depended on whether it was live or historical—or on its array position or JSON key ordering—a mid-turn compaction would work on step 4 of turn 1 and silently vanish on turn 2. Keeping ephemeral projection metadata out of the hash (and disambiguating identical repeated pages deterministically) means a page keeps the exact same `b3:` address across turn boundaries, restarts, and session forks.
4. **Address-space confinement on `/context/objects/`.** Content-addressed stores deduplicate across an entire database. If `/context/objects/` blindly served any hash in the store, Session A could probe for a known hash belonging to Session B. The directory is both non-listable *and* gated by a session-local allowlist of hashes that actually appeared in *this* session's own trace.

---

## Where the Metaphor Bends

Treating context as virtual memory has four real edges:

1. **`malloc`/`free` has a model-capability gradient.** Frontier models are good at recognizing that an 8,000-token grep dump was a dead end and summarizing it. Smaller models can waste turns checking `/context/status` or compacting too early. Keeping deterministic fallback passes—trimming oversized old tool outputs and dropping the oldest unpinned history, while respecting both harness and agent pins—lets you dial anywhere between manual and automatic paging.
2. **Chained compactions unwind tip-first.** If an agent compacts steps 1–4 into `b3:c1...`, and later compacts `b3:c1...` together with steps 5–8 into `b3:c2...`, you cannot restore `b3:c1...` out from underneath `b3:c2...`. `/context/restore` enforces tip-first unwinding so the overlay stack stays deterministic.
3. **Token counts are estimates until the provider replies.** Because the prompt snapshot is published *before* each HTTP call, `/context/` can only report deterministic token estimates—every provider tokenizes differently. Exact billed and cached token counts arrive only after the response returns, reported back in the per-step usage meter and the journal.
4. **The real eval is recovery, not token count.** Anyone can shrink a prompt by throwing bytes away. The real test of virtual memory for context is watching an agent compact slightly too aggressively on step 8, hit a snag on step 14, and pull one exact compiler line back from `/context/objects/` instead of re-running a two-minute build or guessing.

---

## Takeaway

Managing finite context breaks down when working memory and storage are the same mutable array. Separating the active prompt from its backing store, putting a reversible page table in between, and giving the agent explicit pinning and demand reads changes the failure mode:

| Virtual Memory Concept | Modern Agent Failure | What Changed in `ansi` |
|---|---|---|
| **RAM vs. backing store** | Destructive in-place `messages = summarize(messages)` causes compaction amnesia. | Active prompt is a pure view; the immutable journal and `/context/objects/` (plus `/context/outputs/` spill logs) never lose bytes. |
| **Page table + `mlock`** | Opaque heuristics drop critical constraints behind the model's back. | Explicit `/context/` page-table commands (`compact`, `pin`, `restore`) with inviolable harness pins and turn-invariant `b3:` addresses. |
| **Demand paging + avoiding thrash** | Re-running 2-minute builds or busting KV cache on every step. | Reading `/context/objects/<b3:...>` pages exact lines back in; checkpoint compaction stays cache-hot across phases. |

Once a harness combines Plan 9's virtual filesystem (Part 1) with a content-addressed prompt graph (Part 3), context management stops being a black-box heuristic—and becomes a first-class, reversible filesystem interface.

In [**Part 5: An Agent Is a Session, Not a Workflow Graph**](./an-agent-is-a-session), we zoom out from one session's working memory to the runtime scheduling *all* of them: unifying interactive terminals and event-driven background daemons without a workflow DAG.
