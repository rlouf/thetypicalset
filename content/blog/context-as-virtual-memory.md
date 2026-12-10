---
title: "Context as Virtual Memory: Page Tables, Pinning, and Demand Paging for Agents"
date: 2026-12-11
tags:
  - advent-of-harnesses
---

*The Advent of Harnesses — **Part 4 of 7** (Dec 11)*
*1. [Plan 9 & One Tool](./one-tool-everything-is-a-file) · 2. [Verbosity Is About Trust](./verbosity-is-about-trust) · 3. [Git, Nix, and Bazel for Prompts](./git-nix-bazel-for-prompts) · 4. **Context as Virtual Memory***

---

An LLM's working RAM is small, expensive, and easy to corrupt.

A common failure mode in long-running coding agents today is compaction amnesia. Something along those lines happens: the harness crosses its token threshold forty tool calls into a refactor, runs a summarizer, overwrites the message array in place, and hands back a two-paragraph summary. Two steps later, the model re-introduces a bug that was ruled out earlier and has no way to see what was dropped or get it back.

Anthropic's harness notes gave the resulting behavior a name: *context anxiety*. Models rush or drift because context is a shrinking, opaque resource managed *to* them rather than *with* them.

The usual response is to tweak the summarizer prompt, raise the threshold, or wait for a larger context window. None of those fix the underlying data structure: treating the active prompt as the only copy of the session's state.

---

## Separate Working Memory from Storage

We conflate two things that should never be the same buffer: the working set sent to the model on the next call, and the durable record of what happened in the session. Because both live in one flat `messages[]` array (`messages.push(...)`, `messages = summarize(messages)`), freeing tokens means destroying state.

OS memory management offers useful vocabulary here, although the two are not quite equivalent. Hardware virtual memory can hide paging behind a process's back because swapping 4 KB pages to disk is bit-for-bit lossless. Compressing 10k tokens of exploration into a 45-token summary is not, and making it behind the model's back is what causes compaction amnesia. An LLM is better off *seeing* and steering its own working set, as long as three structural guarantees hold:

1. **Working memory is a view over an immutable backing store.** Evicting or summarizing a cold block in the active prompt never destroys it; the original stays on disk under a stable address.
2. **Pinning is explicit (`mlock`).** Critical pages like system instructions, active constraints, a source file mid-edit can be locked so neither the model nor an automatic fallback can evict them silently.
3. **Eviction is reversible.** If the model realizes ten steps later that its summary missed one compiler line, it can read that exact block back by address, or reverse the compaction.

This is where [Part 1](./one-tool-everything-is-a-file) and [Part 3](./git-nix-bazel-for-prompts) connect. In Part 3, every prompt became a pure, content-addressed view over an immutable journal: every system instruction, tool list, user turn, assistant step, tool output, and summary already has a stable content address, and every compaction is recorded as a derivation edge. Put that immutable backing store behind Part 1's Plan 9 filesystem, and you get explicit virtual memory for an LLM.

You can mount the agent's own working prompt inside its VM at `/context/`. The immutable journal is disk; the active prompt is RAM; `/context/` is a reversible page table; and `/context/objects/<b3:...>` is demand paging.

---

## I - Glass-Box Memory Over 9P (`/context/`)

Before letting an agent mutate its own working set, the first step is simply making the page table visible.

Inside Bash, the agent can read `/context/status` for a live table of every page currently occupying its prompt and `/context/pins` to see which pages the harness refuses to evict and why: the system instructions, the tool definitions, any caller-supplied context, and the current user request.

Both views update right before each model call (and immediately after an accepted mutation), stay immutable for the lifetime of an open file handle, and never trigger a new prompt build on read. They are strictly local: no sibling session can browse another session's `/context/`.

---

## II - Writable Page Tables and Demand Paging

Read-only introspection is useful for debugging. But we can go further: the harness can expose writable page-table operations directly under `/context/`: `/context/compact`, `/context/restore`, `/context/pin`, and `/context/unpin` alongside two backing directories: `/context/outputs/` for oversized command logs that spill automatically before ever bloating working RAM, and `/context/objects/<b3:...>` for immutable pages that have already entered the prompt.

Every read is a file and every page-table mutation is a normal command inside Bash.

### Walkthrough: Mid-Turn Self-Compaction & On-Demand Page-In

Let's walk through a real compaction example (recorded live in the video below).

An agent has spent three `bash` calls diagnosing an escaped-quote bug—grepping `src/parser.rs`, running a noisy failing `./test.sh` trace, and reading `src/lexer.rs`—and isolated the root cause. Before applying the fix, it cleans its own working set:

```sh
# 1. Inspect what is occupying RAM right now (hashes truncated for display)
cat /context/status
# est_tokens: 8361  compactions: 0
# IDX  OBJECT_ID    KIND                 ~TOK  PIN      PREVIEW
# 0    b3:ed8fce5b  system_prompt         463  harness  You are a coding agent running inside...
# 1    b3:c396f0ce  tool_descriptor_set    96  harness  full
# 2    b3:3fd57e2b  user_message           17  harness  Diagnose the escaped-quote failure in...
# 3    b3:3502e696  assistant_message      44  -        [tool_calls: bash]
# 4    b3:36f1203c  tool_result          4043  -        $ grep -n 'delim' src/parser.rs exit 0
# 5    b3:fdde36d4  assistant_message      39  -        [tool_calls: bash]
# 6    b3:397d5502  tool_result          3422  -        $ ./test.sh exit 1 stdout: running 4 t
# 7    b3:230a2b0f  assistant_message      41  -        [tool_calls: bash]
# 8    b3:3a3ab041  tool_result           196  -        $ nl -ba src/lexer.rs exit 0 stdout:

# 2. Pin the source-file read we still need verbatim (mlock)
/context/pin --object-id 8 --reason "lexer.rs for edit"

# 3. Page out the two noisy exploratory exchanges (indices 3..6) into one dense summary.
#    Works mid-turn on already-completed exchanges!
/context/compact --components 3..6 --summary \
  "Ruled out parser.rs; lexer.rs:10 fails on quotes"
```

On the **very next model call inside the same turn**:

* Those 7,548 tokens of dead-end exploration collapse into a single 110-token summary page (`b3:a70d4fc1...`), dropping the working prompt **9.1×** from 8,361 to 923 tokens—linked by an edge back to the exact four `b3:` objects it replaced.
* `src/lexer.rs` (`b3:3a3ab041...`, now at index 5) is protected by an `agent` pin so even if an automatic fallback trims long outputs or drops old history later, it will never touch the lines the agent asked to keep.
* Not a single byte in the journal was erased. Later, if the agent needs the exact failing assertion from `./test.sh` (`b3:397d5502...`), it handles the page fault cleanly with Unix tools:

```sh
# Demand page-in: pull just the failing test lines straight from cold storage
# without uncompacting the whole 3.4k-token log
OBJ=$(jq -r '.compactions[0].replaced_object_ids[3]' /context/current.json)
jq -r '.data.message.content' "/context/objects/$OBJ" | grep -A3 'FAILED:'
# FAILED: lexer::tests::escaped_quote_in_raw_string
#   src/lexer.rs:10: assertion failed: left == right
#   left:  Err("expected closing '\"', found EOF")
#   right: Ok("hello \"world\"")

# Or fully reverse the compaction if the summary missed too much
/context/restore --object-id b3:a70d4fc1...
```

![[blog/img/advent-04a-virtual-memory-paging.mp4]]

### Free Bonus: The Subagent-Compactor Pattern

Because child sessions (`/sessions/`) and working memory (`/context/`) live in the same 9P namespace, you don't even have to force the main model to write its own summaries. An agent can delegate summarization to a clean, cheap worker subagent and feed its answer straight into `/context/compact`:

```sh
# Hand a worker subagent the cold page IDs, wait for its answer, and compact:
summary=$(cat "$compactor_child/result")
/context/compact --components 3..6 --summary "$summary"
```

No bespoke "compactor agent" subsystem in the harness—just Unix composition over 9P.

### Why Files Instead of Three More Tools?

You do not need Plan 9 to adopt this architecture. Any harness can separate working memory from an immutable backing store and expose `compact`, `pin`, and `read_object` as ordinary JSON tools.

What mounting it as files gives you for free is **partial demand paging**. A `read_object` tool dumps the entire 3,400-token evicted test log back into RAM. Over a filesystem, `jq` and `grep` pull the exact four failing lines out of `/context/objects/` while leaving the other ~3,350 tokens on disk—and piping a worker subagent's summary straight into `/context/compact` takes two lines of shell instead of a dedicated compactor subsystem.

---

## Won't Mid-Turn Compaction Bust the KV Cache?

After [Part 3](./git-nix-bazel-for-prompts), the obvious objection is KV caching: we guaranteed provable prefix stability, so won't rewriting earlier pages mid-turn invalidate Anthropic or OpenAI prompt caches and cost more?

If you compact on every step, yes. That is the LLM equivalent of OS page thrashing, invalidating the prefix cache on every call. And because cached input reads are already discounted by 4–10× on Anthropic and OpenAI, a single uncached prefix rewrite is *not* free in dollar terms: rewriting 20k uncached tokens costs roughly as much as reading 200k cached tokens.

What works instead is **checkpoint compaction**—optimizing for attention quality, latency, and headroom rather than churning the cache on short bursts:

1. **Stay cache-hot during an exploratory burst.** Because Part 3's pure prompt compiler guarantees an identical `b3:` prefix on every append, exploration steps enjoy 95–99% cache hits while the agent greps, reads logs, and tests hypotheses.
2. **Compact once at a phase boundary (*root cause found → starting implementation*).** You pay **one** uncached prefix rewrite to collapse tens of thousands of tokens of dead-end exploration into a tight summary plus any pinned pages.
3. **Cruise cache-hot through implementation on a small, clean working set**—regaining >90% cache hits on the very next step while shedding context-rot distractions and staying well below the context ceiling.

![[blog/img/advent-04b-checkpoint-compaction-diff.mp4]]

### What Actually Happened on Terminal-Bench

To see whether models use this without being forced, we looked at a 59-task Terminal-Bench run using a frontier model where the harness had **no** automatic compaction threshold or warning—only a one-line mention of `/context/` in the system prompt and a passive per-step token meter.

On 8 of the longest, most exploration-heavy tasks, the model inspected its own context and compacted on its own initiative (passing 4 of them: `uefi-bootkit`, `formal-crypto`, `cad-model`, and `retro-console-soc`). Take **`uefi-bootkit`**, a 63-step firmware reverse-engineering task where the model unpacked a 5.7 MB UEFI image, extracted 109 modules, and debugged QEMU under GDB:

| Step | Context Size | Step Cache Hit | What Happened |
|---|---:|---:|---|
| 50 | 157,508 tok | 96.9% | Inspects `/context/status` after locating the bootkit mechanism |
| 51 | 158,170 tok | 99.5% | Writes a ~1.2k-token summary of offsets/scripts and compacts 96 pages |
| 52 | 20,659 tok | 0.0% | One uncached prefix rewrite—working set drops **7.7×** |
| 53 | 21,947 tok | 93.9% | Immediately cache-hot again; finishes patching and passes in 12 steps |

![[blog/img/advent-04b-kv-cache-cost.png]]
*Fig 4B — Real 62-step Terminal-Bench trace (`uefi-bootkit`): active context climbs cache-hot (96.9%–99.5% hit) through step 51 (158.2k tokens), pays one uncached checkpoint rewrite at step 52 (20.7k tokens, a 7.7× drop across 96 compacted pages), and snaps back to 93.9%–98.3% cached prefix through completion.*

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
