---
title: "Git, Nix, and Bazel for Prompts: Treating Prompts and Traces as a Hermetic Build Graph"
date: 2026-12-08
tags:
  - advent-of-harnesses
---

*The Advent of Harnesses — **Part 3 of 7** (Dec 8)*
*1. [Plan 9 & One Tool](./one-tool-everything-is-a-file) · 2. [Verbosity Is About Trust](./verbosity-is-about-trust) · 3. **Git, Nix, and Bazel for Prompts** · 4. [Context as Virtual Memory](./context-as-virtual-memory) · 5. [An Agent Is a Session](./an-agent-is-a-session) · 6. [Self-Evolving Agents](./self-evolving-agents-without-vibes) · 7. [What Comes After the Harness?](./what-comes-after-the-harness) · Bonus: [Formal Verification](./formally-verifying-an-agent-runtime)*

---

At the end of [Part 2](./verbosity-is-about-trust), we compressed a 40-step coding turn down to one receipt line:

```console
✓ 7 steps · 3 files edited · 9 commands passed · 14s · /show 12 for details
```

That only works if `/show 12` tells the literal truth about what the model saw. A human edits files on disk and forgets how they got there. For an LLM, the compiled prompt *is* its entire working state.

Most agent harnesses store runs like this: a mutable `messages = []` list in memory. As the loop runs, strings and dicts get appended, truncated, summarized, or overwritten in place. When a tool call crashes mid-flight, a cleanup pass mutates SQLite to delete the orphan. For observability, `logger.debug()` calls get scattered across ten modules, dumping serialized copies of the whole transcript to JSONL or a trace dashboard on every step.

When that breaks—silent KV-cache misses, eval scripts drifting from production, logs disagreeing with what went over the wire—the usual fix is to buy a better tracing dashboard. That treats the symptom. Agent harnesses today are still running in the pre-Git, pre-Nix era of software engineering.

---

## The Two Revolutions Agent Harnesses Skipped

Software engineering ran into this mess twice and fixed it both times by banning in-place mutation and ambient state.

1. **Before Git, teams mutated source trees in place.** People edited files on live servers, copied tarballs, or kept fragile patch logs and hoped their backup matched production. Git flipped the model: every snapshot is an immutable, content-addressed Merkle DAG. History never mutates, identical files across commits share one blob, and branching is just moving pointers (`Ref`s) over immutable nodes.
2. **Before Nix and Bazel, builds were ambient-state `Makefile`s.** A build script read whatever happened to sit in `PATH`, `/usr/lib`, environment variables, and the system clock. You couldn't reproduce yesterday's build, prove a cache hit before running the compiler, or trace which input produced which binary. Nix and Bazel made every build step a pure, hermetic derivation: declare every input and parameter upfront, hash the tuple, and emit an immutable artifact.

Most coding agent harnesses are still doing the old versions of both:

* A mutable `messages = []` list that splices compactions in place and deletes crashed rows from SQLite is editing files on a live FTP server.
* Prompt assembly that calls `Date.now()`, reads `os.getcwd()`, iterates unsorted maps, and logs side effects along the way is a 1998 `Makefile`.

For `ansi`'s data layer, we ran the same experiment as Plan 9 in Part 1: treat prompts, traces, and compactions the way Git, Nix, and Bazel treat source trees and build graphs. The result is an immutable, content-addressed BLAKE3 Merkle DAG (`spec/substrate-v0.md`) driven by a pure, hermetic prompt compiler (`crates/agent/src/prompt.rs`).

Here is how that model works, what falls out of it, and the two places where "just `sha256(json)`" breaks on day one.

---

## Pillar 1: The Git Half — Three Primitives and Free Structural Sharing

Instead of inventing ten bespoke tables for "prompts," "messages," "tool outputs," "compactions," and "artifacts," `substrate-v0` borrows Git's object graph and Nix's build graph, reducing everything to **three primitives**:

1. **`Object`** — an immutable node in a Merkle DAG, with four identity-bearing fields:
   * `kind`: domain role (`system_prompt`, `tool_descriptor_set`, `tool_result`, `compacted_context`, `prompt`, `assistant_message`, ...)
   * `schema`: schema identifier (`ansi.prompt_component.v2`, `ansi.prompt.v2`, ...)
   * `data`: JSON object payload
   * `links`: **ordered** array of `b3:...` addresses pointing to other objects (order is identity-bearing)
2. **`Derivation`** — borrowing Nix's term deliberately — a first-class, content-addressed **provenance edge**, with four identity-bearing fields:
   * `producer`: what operation produced the output (`PromptBuilder`, `PromptStructuralTrim:v1`, `AgentCompaction:v1`, ...)
   * `output_id`: the `b3:...` address of the produced `Object`
   * `input_ids`: ordered array of input `Object` addresses
   * `params`: stable producer parameters (`max_tokens`, `selected_model`, `thinking`, `temperature`, ...)
3. **`Ref`** — a mutable named pointer (`name → object_id`) updated strictly by **compare-and-swap** (`expected_current → new_id`). Immutable values never change; only refs move.

Look at how a single model call maps onto those immutable primitives:

```mermaid
flowchart BT
    Sys["Object: system_prompt\nb3:1a04..."]
    Tools["Object: tool_descriptor_set\nb3:2b9c..."]
    Raw["Object: tool_result (raw 18 KB)\nb3:7e41..."]
    Stub["Object: compacted_context (stub)\nb3:c908..."]
    Obj["Object: user_message\nb3:5f11..."]
    Prompt["Object: prompt (ansi.prompt.v2)\nb3:f3a2...\ndata.payload_address = b3:99ab..."]
    Reply["Object: assistant_message\nb3:d40e..."]

    Raw -. "Derivation\nproducer: PromptStructuralTrim:v1" .-> Stub
    Sys --> Prompt
    Tools --> Prompt
    Stub --> Prompt
    Obj --> Prompt
    Prompt -. "Derivation\nproducer: PromptBuilder\nparams: {model, thinking, max_tokens}" .-> Prompt
    Prompt --> Reply
```

Notice what a `prompt` object stores in `crates/agent/src/prompt.rs`:

* Its `links` array **is** the exact ordered sequence of `PromptComponent` addresses.
* Its `data` commits to `payload_address = content_address(canonical_json(request_payload))` — the exact wire payload sent to the model.
* And a `Derivation` from `PromptBuilder` binds `input_ids = component_object_ids` and `params = {max_tokens, selected_model, thinking, temperature, timeline_tail_limit}` to `output_id = prompt_object_id`.

Nothing is glued together by timestamps or fragile row indices. Every artifact carries its full structural and causal ancestry in its hash.

### Structural Sharing, Decoupled Storage, and Free Branching

Recording every prepared prompt in full sounds expensive. On step 40 of a debugging session, the prompt can reach 80 KB; naive request logging writes ~1.6 MB of repeated history across those 40 steps.

With content-addressed components, Git-style structural sharing happens automatically:

* Step 1 mints `system_prompt` (`b3:1a04...`), `tool_descriptor_set` (`b3:2b9c...`), and `user_message` (`b3:5f11...`).
* Step 2 reuses those exact three `b3:` objects and adds only the new `assistant_message` and `tool_result` leaves, plus a tiny 400-byte `prompt` root listing the updated `links`.
* Step 40 adds only step 39's leaf exchange and a tiny `prompt` root.
* Even across *different sessions* in the same project, identical `system_prompt`s, `tool_descriptor_set`s, and `SKILL.md` resources collapse to a single stored object.
* **Branching and Best-of-N are free:** forking a session at step 6 into five parallel trajectories — comparing two models or A/B-testing two compaction passes — shares 100% of steps 1–6 in the Merkle DAG with zero deep-copying of mutable conversation arrays and zero cross-contamination between branches.

The exact same separation carries into the append-only event log (`spec/journal-v0.md`):

```text
chain_value = [
  0,                # format version
  id,               # e.g. evt_...
  type,             # e.g. ansi.model_call.completed
  source,           # e.g. agent:coder
  payload_address,  # plain BLAKE3 of canonical_json(payload)
  idempotency_key,
  caused_by,
  session_id,
  run_id,
  turn_id,
  timestamp_ms,
  previous_address  # genesis = null; otherwise prior entry's b3: hash
]
```

Notice that `journal-v0` commits to **`payload_address`** rather than re-embedding raw payloads inside the chain hash. That cleanly separates *logical identity* from *physical storage*: a backend can keep small payloads inline in SQLite, spill huge tool outputs to a content-addressed `BlobStore` (`Fanout2` directory layout with atomic tempfile+rename writes and hash-verified reads), or compress/archive them — and the journal's hash chain stays byte-for-byte identical.

![[blog/img/advent-03a-git-for-prompts.png]]
*Fig 3A — Each step commits a new `prompt` root by BLAKE3 hash while pointing at the exact same immutable `system_prompt` and `tool_descriptor_set` nodes, adding only two small leaf nodes per step instead of duplicating an 80 KB transcript.*

> **[VIDEO PLACEHOLDER — Clip 2A (existing `E05-EverythingIsRecorded`): "Inspecting the Prompt Merkle Graph" (~35s)]**
> - **Shot 1:** Run a 4-step `ansi` turn.
> - **Shot 2:** Run `ansi sessions show --last --turn 1 --request` and inspect the `prompt_object_id` and `component_object_ids` across steps 1→4, highlighting that `system_prompt` and `tool_descriptor_set` keep the exact same `b3:...` address on every step.
> - **Shot 3:** Run `ansi journal export | head` to show the verifiable BLAKE3 hash chain.

---

## Pillar 2: The Nix & Bazel Half — Prompt Construction as a Pure Compiler

A Merkle DAG is only half the story. The other half is **how you produce nodes in that DAG** — and this is where the biggest architectural payoff actually lives.

In most harnesses, prompt assembly is an imperative soup of side effects: mutate a `messages` array in place, call `Date.now()` for today's date, read `os.getcwd()`, run ad-hoc regexes to clean up crashed tool calls, splice in a summarizer, and serialize straight into whichever provider SDK you happened to import. Once ambient state and mutation leak into prompt assembly, you cannot reason about, test, cache-verify, or replay what the model saw.

In `ansi-agent`, prompt construction is structured literally like a **pure, four-stage compiler** (`crates/agent/src/prompt.rs`):

```mermaid
flowchart LR
    In["Immutable Inputs\nPromptInput + PromptEnvironment\n(cwd, calendar_date)"]
    FE["1. Frontend & Repair\ntimeline.rs + system.rs\n(slice boundaries, repair\nunanswered tool calls)"]
    IR["2. Typed IR\nVec<PromptComponent>\n(each hashed to b3:...)"]
    Opt["3. IR Passes\ncompaction.rs\n(StructuralTrim, DropOldest,\nAgentCompaction + Derivations)"]
    Out["4. Backend Lowering\nModelInput → OpenAI /\nAnthropic / Codex wire format"]

    In --> FE --> IR --> Opt --> Out
```

Not a single line touches disk, SQLite, environment variables, or the system clock. Just like a hermetic **Nix** derivation or **Bazel** action, every environmental input has to be declared upfront — even the day of the week (`"Today is 2026-11-25 (Wednesday)."`) is computed purely via calendar arithmetic in `system.rs` from an explicit `PromptEnvironment { working_directory, calendar_date }` value:

```rust
let environment = PromptEnvironment {
    working_directory: "/workspace/ansi".to_owned(),
    calendar_date: "2026-11-25".to_owned(),
};

let prompt: PromptBuild = build_prompt(&input, &environment)?;
```

Compare what changes the instant prompt assembly becomes a pure compiler instead of a mutable buffer:

| Concern | Mutable Message Buffer (Today) | Hermetic Prompt Compiler (`ansi`) |
|---|---|---|
| **KV-cache stability** | Silent cache busts from timestamps or unsorted dicts | Provable prefix equality via `component_object_ids[0..k]` |
| **Re-running evals / demos** | Pay full token cost on every step every time | Nix/Bazel exact-match memoization via `Domain::ModelAttempt` |
| **Crash mid-tool-call** | Mutate DB rows to delete orphaned calls | Never edit history; repair pass runs cleanly on compile |
| **Compaction & safety checks** | Ad-hoc string surgery on wire payloads | Typed IR passes + pre-flight authority/secret lints |
| **Multiple providers** | Duplicate history & compaction glue per SDK | Compile once to neutral IR, lower to OpenAI/Anthropic/Codex |
| **Observability / logging** | Scattered `logger` calls that drift from wire bytes | `TraceBatch` is a return value; logs structurally cannot lie |
| **Evals & fine-tuning** | Prompt drift between prod and offline pipelines | Prod, evals, counterfactual diffs, and datasets run the same compiler |
| **Branching / Best-of-N** | Deep-copy mutable conversation arrays | Fork at step *k* sharing 100% of steps 1..*k* in the DAG |

Three payoffs in particular changed how we actually build and test `ansi` day to day:

### 1. Provable KV-Cache Prefix Stability & Nix-Style Build Caching

In 2026, prompt-cache hit rates are the difference between a snappy, affordable 40-step agent and an unusable one (cached input tokens are often 5–10× cheaper and dramatically faster). Yet harnesses constantly bust their own caches by accident — a timestamp with seconds in the system prompt, an unsorted `HashMap` of tool schemas, or a dynamic header injected near the top.

With a pure compiler emitting `component_object_ids`, **prefix stability becomes a cheap mathematical check before sending a single byte over HTTP**:

```text
step 4: [b3:1a04, b3:2b9c, b3:5f11, b3:7e41, b3:8b19]
step 5: [b3:1a04, b3:2b9c, b3:5f11, b3:7e41, b3:8b19, b3:9d20, b3:a44c]
         └──────────── identical b3: prefix ───────────┘  (CACHE HIT GUARANTEED)

# Now edit 1 line in AGENT.md — index 0 flips immediately:
step 5': [b3:88f1, b3:2b9c, b3:5f11, ...]
          ^^^^^^^  PREFIX INVALIDATED AT INDEX 0 (caught before HTTP!)
```

If `step_n.component_object_ids[0..k] == step_{n-1}.component_object_ids[0..k]`, you know *at compile time* that the prefix is byte-for-byte identical — and a microsecond unit test catches accidental cache busts before a PR ever merges.

And because `build_prompt` is hermetic and every model invocation hashes its full input tuple (prompt, model, thinking, schema mode, skill digests via `Domain::ModelAttempt`), you get **Nix/Bazel exact-match memoization** across entire multi-step runs: re-running a 15-step eval or demo where only step 12 changed replays steps 1–11 in 0 ms and \$0, and invalidates automatically the instant one character in a system prompt or `SKILL.md` changes.

> **[VIDEO PLACEHOLDER — Clip 2B (`12_prompt_diff_and_cache`): "`git diff` for Prompt Caches" (~30s)]**
> - **Shot 1:** Print colorized `component_object_ids` side-by-side for step 3 vs. step 4 — identical `b3:` prefix lit up in green (`[CACHE HIT PREFIX]`), 2 new leaf hashes in blue.
> - **Shot 2:** Edit one word in `AGENT.md`, recompile offline, and watch index 0 flip red (`[PREFIX INVALIDATED]`) in <1 ms without spending a single token.

### 2. Crash Recovery & Compaction Without History Surgery

When a process dies halfway through a tool call, your log has an `assistant` message with `tool_calls: [...]` and no matching `tool` response. Most harnesses handle this by mutating their database — running fragile cleanup queries to delete or patch the half-finished row, destroying forensic evidence of the crash.

A pure compiler never edits history. Instead, the frontend pass (`timeline.rs`) deterministically repairs the projection every time it compiles:

```text
# Raw journal-v0 (UNTOUCHED — full forensics preserved):
cursor 41: ansi.model_call.completed  (tool_calls: [call_7: "cargo test"])
cursor 42: <host crashed — no tool_result committed!>
cursor 43: session.message.requested  ("Continue where you left off")

# Compiled ModelInput on `ansi --continue` (repaired purely in timeline.rs):
- Unanswered call_7 is cleanly closed/repaired before lowering to provider JSON.
- Provider never sees a 400 "missing tool_result for call_7".
- Original crash event stays intact in SQLite for `ansi sessions show` and `ansi learn`.
```

`from_message_boundary` also steps past any orphaned `tool_result` at a tail-slice boundary, keeping the raw crash intact for `ansi sessions show` and `ansi learn` ([Part 6](./self-evolving-agents-without-vibes)).

The same compiler discipline carries straight into IR optimization (`compaction.rs`):
* **Pair-safe, lossless compaction:** `StructuralTrim`, `DropOldest`, and agent-authored compaction ([Part 4](./context-as-virtual-memory)) operate on typed `PromptComponent`s rather than raw provider JSON — automatically dropping paired `tool` results when an `assistant` call is dropped (`is_result_for_calls`) and emitting an `AddressedDerivation` (`PromptStructuralTrim:v1`) back to the exact raw `source_object_id`.
* **Trust-boundary static analysis:** Because every component carries an explicit authority class (`system`, `tool_definition`, `user`, `reference`, `tool_result`), static passes can enforce prompt-injection invariants (untrusted tool output can never cross into a higher-authority slot) or catch hard token-budget overflows *before* paying for a provider 400 error.

### 3. Zero Skew: Logging as a Return Value

In most harnesses, observability is bolted on after the fact: `logger.debug()` calls scattered across ten modules — one logging before skills were injected, another logging *before* compaction (losing what the model actually saw) or *after* compaction (losing what was dropped). Meanwhile, offline eval scripts and fine-tuning pipelines re-implement prompt assembly slightly differently from production, quietly introducing training–serving skew.

With a pure prompt compiler, **the trace is simply a return value**. `build_prompt` returns `PromptBuild { model_input, prompt_object_id, objects, derivations }` in one atomic value:

* **Logs structurally cannot lie:** the exact bytes lowered into `model_input` are the exact bytes hashed into `prompt_object_id` and persisted in `TraceBatch`. The journal event records a single 67-character pointer (`"prompt_object_id": "b3:f3a2..."`) instead of duplicating 80 KB on every step.
* **Write once, lower to any provider:** history repair, tail slicing, compaction, pinning, and trace addressing compile to a single provider-neutral `ModelInput`, then lower in thin transport adapters to OpenAI Chat Completions, Anthropic Messages (with cache breakpoints and thinking blocks), or Codex Responses.
* **Zero training–serving skew:** because `crates/agent` has zero host, SQLite, or HTTP dependencies, production, offline evals, RL/SFT dataset export, and counterfactual recompilation (*"take yesterday's session, swap `AGENT.md`, and diff two short arrays of `b3:` hashes offline"*) all execute the exact same compiler — and every gnarly edge case runs in microsecond unit tests pinned by a single `prompt_object_id`.

---

## Where "Just `sha256(json)`" Breaks on Day One

Content-addressed prompts sound clean on paper. Once we implemented `substrate-v0` in both Rust and Python, two serialization and hashing traps showed up immediately.

### Trap 1: Domain Confusion & Multiple Hash Spellings

If you just hash JSON strings with plain `sha256`, two completely different concepts that happen to serialize to the same bytes collide into one ID — and permissive hex parsers let `"B3:AB..."` and `"b3:ab..."` break string equality in subtle ways.

`substrate-v0` closes both explicitly (`crates/substrate/src/domain.rs`, `hash.rs`):

1. **Strict single spelling (proved with Kani):** Every address is `"b3:"` followed by **exactly 64 lowercase hexadecimal characters** — no uppercase, no truncation, no alternate prefix. Four Kani CBMC proofs (`crates/substrate/src/hash/proofs.rs`) formally verify that every hash has *one and only one* valid spelling, so string equality equals cryptographic equality.
2. **Plain BLAKE3 for raw bytes; BLAKE3 `derive_key` for structured identities:**
   * Raw content (files, blobs, raw JSON payload bytes) uses **undomained BLAKE3**: `content_address(bytes) = "b3:" + hex(BLAKE3(bytes))`. Equal bytes share one address across every tool.
   * Structured values use **BLAKE3 derive-key mode** with frozen, non-overlapping context strings:

| Domain | Frozen BLAKE3 `derive_key` context |
|---|---|
| `Object` | `ansi 2026-09 cas object` |
| `Derivation` | `ansi 2026-09 cas derivation` |
| `Chain` (journal entries & handles) | `ansi 2026-09 cas chain` |
| `Effect` | `ansi 2026-08 external effect` |
| `ModelAttempt` | `ansi 2026-08 model attempt v2` |
| `ModelOutput` | `ansi 2026-08 model output` |
| `ContextTransform` | `ansi 2026-08 context transform` |
| `ConversationChain` | `ansi 2026-09 conversation chain` |
| `SkillManifest` / `SkillCatalog` | `ansi 2026-08 skill manifest v1` / `... catalog v1` |

Because every context string is frozen in one central spec, an `Object` can never collide with a `Derivation`, a `Journal` chain link, or a `SkillManifest` — and semantic runtime IDs (`evt_`, `qi_`, `att_`, `run_`) are kept strictly separate and never parsed as `b3:` addresses.

### Trap 2: Rust Says `1e-5`, Python Says `1e-05`

The first time you write a Python evaluation script to inspect a Rust runtime's content-addressed store, you hit an ugly reality: **JSON has no single byte representation.**

* Does `1.0` serialize as `1` (JavaScript / some serializers) or `1.0` (Python)?
* What happens to `-0.0`?
* Does `0.00001` serialize as `1e-5` (Rust's default float formatter) or `1e-05` (Python's `json.dumps`)?
* Are object keys sorted by UTF-16 code units (JavaScript) or Unicode code points (Python / Rust)?
* Are non-ASCII characters emitted as raw UTF-8 (`"café ✓"`) or `\u00e9` escapes?
* What about integers larger than 2^53, or `NaN` / `Infinity`?

If Rust hashes `1e-5` and Python hashes `1e-05`, your "portable Merkle DAG" shatters on day one.

So `spec/substrate-v0.md` pins one exact canonical profile — defined by Python's `json.dumps(..., ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)` — and locks both Python and Rust to the **exact same conformance vectors** (`spec/vectors/substrate/encoding.json` and `b3-addresses.json`):

```json
{
  "name": "unicode-leaf",
  "object": {
    "kind": "example.unicode",
    "schema": "ansi.example.v1",
    "data": {
      "message": "héllo ✓",
      "nested": { "empty": [], "present": null },
      "numbers": [1.0, 0.1, 1e+30, -0.0, 1e-05, -9223372036854775808, 18446744073709551615]
    },
    "links": []
  },
  "canonical_utf8": "{\"data\":{\"message\":\"héllo ✓\",\"nested\":{\"empty\":[],\"present\":null},\"numbers\":[1.0,0.1,1e+30,-0.0,1e-05,-9223372036854775808,18446744073709551615]},\"kind\":\"example.unicode\",\"links\":[],\"schema\":\"ansi.example.v1\"}",
  "address": "b3:996709db7714d06a1f6d8284a17363110245916f87d4364b0215d3b9eb6a3e0d"
}
```

Every integer outside `i64 ∪ u64` and every non-finite float (`NaN`, `±Inf`) is rejected *before* hashing, and non-object payloads stored as `Object`s sit alone under a reserved `$value` key so `data` always stays map-shaped.

It is ~150 lines of boring serializer code — and it is the difference between *"we have hashes in our logs"* and *"any tool in any language can independently verify and traverse our entire agent trace graph."*

---

## Where the Metaphor Bends

Treating prompts as a strict Merkle DAG isn't free. Three trade-offs show up quickly:

1. **Provider wire formats are messier than provider-neutral objects.** `PromptBuild` produces a clean, provider-neutral `ModelInput` and `request_payload`, but Anthropic Messages, OpenAI Chat Completions, and Codex Responses each translate fields slightly differently on the wire (prompt-caching breakpoints, Anthropic thinking blocks, reasoning phases). You have to keep track of which hash represents the provider-neutral prompt (`prompt_object_id`) vs. the exact provider HTTP bytes (`Domain::ProviderPayload`).
2. **Garbage collection vs. immutability.** Append-only Merkle stores never forget, which is great for debugging, replay, and datasets, and eventually requires a reachability-based GC policy once you run thousands of sessions with multi-megabyte tool dumps.
3. **Strictness carries a UX tax.** Rejecting `NaN`, arbitrary bigints, or uppercase hex hashes catches bugs early, but every boundary touching untrusted model or external-tool JSON has to normalize or reject non-canonical inputs before minting an object.

---

## Takeaway

Git didn't win because of its CLI, and Nix and Bazel didn't change builds because of their config syntax. They won because immutable content-addressed objects plus hermetic derivations made every workflow above them composable, cacheable, and verifiable:

| Classic Computing Idea | Modern Agent Friction | What Changed in `ansi` |
|---|---|---|
| **Git Merkle DAG (`Object` + `Ref`)** | Mutable `messages = []`, 1.6 MB duplicated logs, deep-copied branches. | Automatic structural sharing across 40 steps, decoupled `BlobStore`, free Best-of-N branching. |
| **Nix & Bazel hermetic builds (`Derivation` + pure compiler)** | Silent KV-cache busts, SQLite crash surgery, prod vs. eval prompt skew, lying logs. | Pure 4-stage `build_prompt` → provable prefix hits, compile-time crash repair, `TraceBatch` as return value. |
| **Canonical hashing & domains (BLAKE3 + conformance vectors)** | Hash collisions across types and `1e-5` vs. `1e-05` drift between Rust and Python. | Kani-proved `b3:` spelling, frozen `derive_key` contexts, byte-identical cross-language vectors. |

Once every prompt component has a stable `b3:` address and every compaction is a lossless `Derivation`, we don't have to keep this graph hidden inside the host.

In [**Part 4: Context as Virtual Memory**](./context-as-virtual-memory), we combine [Part 1's 9P filesystem](./one-tool-everything-is-a-file) with this content-addressed prompt graph and mount `/context/` inside the VM so the agent can inspect, pin, compact, and page back its own working memory.
