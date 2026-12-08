---
title: "Git, Nix, and Bazel for Prompts"
date: 2026-12-08
tags:
  - advent-of-harnesses
---

*The Advent of Harnesses — **Part 3 of 7** (Dec 8) · Previous: [[blog/verbosity-is-about-trust|Verbosity Is About Trust]]*

---

Most agent harnesses store runs as a mutable `messages = []` list in memory. As the loop runs, strings and dicts get appended, truncated, summarized, or overwritten in place. When a tool call crashes mid-flight, a cleanup pass mutates SQLite to delete the orphan. For observability, `logger.debug()` dumps serialized copies of the whole transcript to JSONL or a trace dashboard on every step.

---

## What we can learn from git and build systems

Software engineering ran into this mess multiple times and fixed it by banning in-place mutation and ambient state.

1. **Before Git, teams mutated source trees in place.** People edited files on live servers, copied tarballs, or kept fragile patch logs and hoped their backup matched production. Git flipped the model: [[git-storage-survives-workflow-breaks|every snapshot is an immutable, content-addressed Merkle DAG]]. History never mutates, identical files across commits share one blob, and branching is just moving pointers (`Ref`s) over immutable nodes.
2. **Before Nix and Bazel, builds were ambient-state `Makefile`s.** A build script read whatever happened to sit in `PATH`, `/usr/lib`, environment variables, and the system clock. You couldn't reproduce yesterday's build, prove a cache hit before running the compiler, or trace which input produced which binary. Nix and Bazel made every build step a pure, hermetic derivation: declare every input and parameter upfront, hash the tuple, and emit an immutable artifact.

Most coding agent harnesses are still doing the old versions of both:

* A mutable `messages = []` list that splices compactions in place and deletes crashed rows from SQLite is editing files on a live FTP server.
* Prompt assembly calls `Date.now()`, reads `os.getcwd()`, iterates unsorted maps, and logs side effects along the way. 1998 `Makefile` style.

For `ansi`'s data layer, we ran an experiment: treat prompts, traces, and compactions the way Git, Nix, and Bazel treat source trees and build graphs. The result is an immutable, content-addressed Merkle DAG driven by a prompt compiler.

Here is how that model works and what it gets you.

---

## I - Git and Nix

Instead of inventing ten bespoke tables for "prompts," "messages," "tool outputs," "compactions," and "artifacts," we borrow Git's object graph, reducing everything to three primitives:

1. **`Object`**: an immutable node in a Merkle DAG, with four fields that determine the identity:
   * `kind`: domain role (`system_prompt`, `tool_descriptor_set`, `tool_result`, `compacted_context`, `prompt`, `assistant_message`, ...)
   * `schema`: schema identifier (`ansi.prompt_component.v2`, `ansi.prompt.v2`, ...)
   * `data`: JSON object payload
   * `links`: **ordered** array of `b3:...` addresses pointing to other objects (the order matters)
2. **`Derivation`**: borrowing Nix's term deliberately. A first-class, content-addressed provenance edge, with four fields:
   * `producer`: what operation produced the output (`PromptBuilder`, `PromptStructuralTrim:v1`, `AgentCompaction:v1`, ...)
   * `output_id`: the `b3:...` address of the produced `Object`
   * `input_ids`: ordered array of input `Object` addresses
   * `params`: stable producer parameters (`max_tokens`, `selected_model`, `thinking`, `temperature`, ...)
3. **`Ref`**: a mutable named pointer (`name → object_id`) updated strictly by compare-and-swap (`expected_current → new_id`). Only refs move, values never change.

Look at how a single model call maps onto those immutable primitives:

```mermaid
flowchart BT
    Sys["Object: system_prompt\nb3:1a04..."]
    Tools["Object: tool_descriptor_set\nb3:2b9c..."]
    Raw["Object: tool_result (raw 18 KB)\nb3:7e41..."]
    Stub["Object: compacted_context (stub)\nb3:c908..."]
    Obj["Object: user_message\nb3:5f11..."]
    Prompt["Object: prompt (ansi.prompt.v2)\nb3:f3a2...\ndata.payload_address = b3:99ab..."]
    Build("Derivation: PromptBuilder\nparams: {model, thinking, max_tokens}")
    Reply["Object: assistant_message\nb3:d40e..."]

    Raw -. "Derivation\nproducer: PromptStructuralTrim:v1" .-> Stub
    Sys --> Build
    Tools --> Build
    Stub --> Build
    Obj --> Build
    Build -.-> Prompt
    Prompt --> Reply
```

Notice what a `prompt` object stores in `crates/agent/src/prompt.rs`:

* Its `links` array **is** the exact ordered sequence of `PromptComponent` addresses.
* Its `data` commits to `payload_address = content_address(canonical_json(request_payload))`. This is the exact wire payload sent to the model.
* And a `Derivation` from `PromptBuilder` binds `input_ids = component_object_ids` and `params = {max_tokens, selected_model, thinking, temperature, timeline_tail_limit}` to `output_id = prompt_object_id`.

Every artifact carries its full structural and causal ancestry in its hash.

### Structural Sharing, Decoupled Storage, and Free Branching

Recording every prepared prompt in full sounds expensive. On step 40 of a debugging session, the prompt can reach 80 KB; naive request logging writes ~1.6 MB of repeated history across those 40 steps.

With content-addressed components, Git-style structural sharing happens automatically:

* Step 1 mints `system_prompt` (`b3:1a04...`), `tool_descriptor_set` (`b3:2b9c...`), and `user_message` (`b3:5f11...`).
* Step 2 reuses those exact three `b3:` objects and adds only the new `assistant_message` and `tool_result` leaves, plus a tiny 400-byte `prompt` root listing the updated `links`.
* Step 40 adds only step 39's leaf exchange and a tiny `prompt` root.
* Even across *different sessions* in the same project, identical `system_prompt`s, `tool_descriptor_set`s, and `SKILL.md` resources collapse to a single stored object.
* **Branching and Best-of-N are free:** forking a session at step 6 into five parallel trajectories (for instance to compare two models or A/B-test two compaction algorithms) shares 100% of steps 1–6 in the Merkle DAG with zero deep-copying of conversation arrays and zero cross-contamination between branches.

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

Notice that `journal-v0` commits to **`payload_address`** rather than re-embedding raw payloads inside the chain hash. That cleanly separates *logical identity* from *physical storage*: a backend can keep small payloads inline in SQLite, spill huge tool outputs to a content-addressed `BlobStore` (`Fanout2` directory layout with atomic tempfile+rename writes and hash-verified reads), or compress/archive them and the journal's hash chain stays identical.

![[blog/img/advent-03a-git-for-prompts.png]]

*Fig 3A — Each step commits a new `prompt` root by BLAKE3 hash while pointing at the exact same immutable `system_prompt` and `tool_descriptor_set` nodes, adding only two small leaf nodes per step instead of duplicating an 80 KB transcript.*

![[blog/img/advent-03a-prompt-merkle-graph.mp4]]

---

## II - Constructing prompts as compilation

The other half of the story is about how you produce nodes in that DAG. And this is where the biggest architectural payoff actually lives.

In most harnesses, prompt assembly is a soup of side effects. It is hard to reason about, test, cache-verify, or replay what the model saw. In `ansi`, prompt construction is structured like a four-stage compiler (`crates/agent/src/prompt.rs`):

```mermaid
flowchart LR
    In["Immutable Inputs\nPromptInput + PromptEnvironment\n(cwd, calendar_date)"]
    FE["1. Frontend & Repair\ntimeline.rs + system.rs\n(slice boundaries, repair\nunanswered tool calls)"]
    IR["2. Typed IR\nVec<PromptComponent>\n(each hashed to b3:...)"]
    Opt["3. IR Passes\ncompaction.rs\n(StructuralTrim, DropOldest,\nAgentCompaction + Derivations)"]
    Out["4. Backend Lowering\nModelInput → OpenAI /\nAnthropic / Codex wire format"]

    In --> FE --> IR --> Opt --> Out
```

Just like a **Nix** derivation or **Bazel** action, every environmental input has to be declared upfront. Even the day of the week (`"Today is 2026-11-25 (Wednesday)."`) is computed from an explicit `PromptEnvironment { working_directory, calendar_date }` value:

```rust
let environment = PromptEnvironment {
    working_directory: "/workspace/ansi".to_owned(),
    calendar_date: "2026-11-25".to_owned(),
};

let prompt: PromptBuild = build_prompt(&input, &environment)?;
```

Here are the three payoffs that changed how we actually build and test `ansi` day to day:

### 1. Provable KV-Cache Prefix Stability & Nix-Style Build Caching

In 2026, prompt-cache hit rates make the difference between a cheap agent and an unusable one (cached input tokens are often 5–10× cheaper and dramatically faster). Yet harnesses can accidentally bust their own caches.

With a compiler, [[security-boundary-is-kv-cache-boundary|prefix stability]] becomes a cheap mathematical check before sending a single byte over HTTP:

```text
step 4: [b3:1a04, b3:2b9c, b3:5f11, b3:7e41, b3:8b19]
step 5: [b3:1a04, b3:2b9c, b3:5f11, b3:7e41, b3:8b19, b3:9d20, b3:a44c]
         └──────────── identical b3: prefix ───────────┘  (CACHE HIT GUARANTEED)

# Now edit 1 line in AGENT.md — index 0 flips immediately:
step 5': [b3:88f1, b3:2b9c, b3:5f11, ...]
          ^^^^^^^  PREFIX INVALIDATED AT INDEX 0 (caught before HTTP!)
```

If `step_n.component_object_ids[0..k] == step_{n-1}.component_object_ids[0..k]`, you know at compile time that the prefix is identical.

And because `build_prompt` is hermetic and every model invocation hashes its full input tuple (prompt, model, thinking, schema mode, skill digests via `Domain::ModelAttempt`), you get something like **Nix/Bazel exact-match memoization** across entire multi-step runs: re-running a 15-step eval or demo where only step 12 changed replays steps 1–11 in 0 ms and $0, and invalidates automatically the instant one character in a system prompt or `SKILL.md` changes.

![[blog/img/advent-03b-prompt-diff-cache.mp4]]

### 2. Crash Recovery & Compaction Without History Surgery

When a process dies halfway through a tool call, your log has an `assistant` message with `tool_calls: [...]` and no matching `tool` response. Harnesses handle this by mutating their database.

A pure compiler never edits history, however. Instead, the frontend pass deterministically repairs the projection every time it compiles:

```text
# Raw journal-v0 (UNTOUCHED — full forensics preserved):
cursor 41: ansi.model_call.completed  (tool_calls: [call_7: "cargo test"])
cursor 42: <host crashed — no tool_result committed!>
cursor 43: session.message.requested  ("Continue where you left off")

# Compiled ModelInput on `ansi --continue` (repaired purely in timeline.rs):
- Unanswered call_7 is cleanly closed/repaired before lowering to provider JSON.
- Provider never sees a 400 "missing tool_result for call_7".
- Original crash event stays intact in SQLite for `ansi show` and `ansi learn`.
```

The same compiler discipline carries straight into IR optimization, which allows lossless compaction. `StructuralTrim`, `DropOldest`, and agent-authored compaction (next post) operate on typed `PromptComponent`s rather than raw provider JSON, automatically dropping paired `tool` results when an `assistant` call is dropped (`is_result_for_calls`) and emitting an `AddressedDerivation` (`PromptStructuralTrim:v1`) back to the exact raw `source_object_id`.

### 3. The trace is a single value

With a pure prompt compiler, [[session-traces-artifact|the trace is simply a return value]]. `build_prompt` returns `PromptBuild { model_input, prompt_object_id, objects, derivations }` in one atomic value:

* **Logs cannot lie:** the exact bytes lowered into `model_input` are the exact bytes hashed into `prompt_object_id` and persisted in `TraceBatch`. The journal event records a single 67-character pointer (`"prompt_object_id": "b3:f3a2..."`), so logs structurally cannot drift from what went on the wire.
* **Write once, lower to any provider:** history repair, tail slicing, compaction, pinning, and trace addressing compile once to a provider-neutral `ModelInput`, leaving only thin transport adapters for OpenAI, Anthropic, and Codex.
* **Zero training-serving skew:** because `crates/agent` has zero host, SQLite, or HTTP dependencies, production, offline evals, RL/SFT dataset export, and counterfactual recompilation (*"take yesterday's session, swap `AGENT.md`, and diff two short arrays of `b3:` hashes offline"*) all execute the exact same compiler — and every gnarly edge case runs in microsecond unit tests pinned by a single `prompt_object_id`.

---

## Limitations

Treating prompts as a strict Merkle DAG isn't free. Two trade-offs show up quickly:

1. **Provider wire formats are messier than provider-neutral objects.** `PromptBuild` produces a clean, provider-neutral `ModelInput` and `request_payload`, but Anthropic Messages, OpenAI Chat Completions, and Codex Responses each translate fields slightly differently on the wire (prompt-caching breakpoints, Anthropic thinking blocks, reasoning phases). You have to keep track of which hash represents the provider-neutral prompt (`prompt_object_id`) vs. the exact provider HTTP bytes (`Domain::ProviderPayload`).
2. **Garbage collection vs. immutability.** Append-only Merkle stores never forget, which is great for debugging, replay, audit, and datasets, but eventually requires a reachability-based GC policy once you run thousands of sessions.

---

## Takeaway

Every hard debugging session with an agent starts by separating two questions: *did the model fail despite a good prompt, or did it fail because the prompt was wrong?*

When prompt assembly is an imperative loop mutating `messages = []` in place, you can never cleanly tell them apart. You reconstruct what the model probably saw from logs that drift from the wire, blame the model when the bug was in truncation or caching, and bolt on observability dashboards to cope with a data model that throws away its own history.

Borrowing Git's object graph and Nix's hermetic derivations removes the harness from the list of suspects. A transcript tells you what the model said; a content-addressed prompt graph tells you what you did to make it say that. Once every prompt is an immutable value built by a pure compiler, KV-cache checks, crash recovery, eval parity, and branching stop being separate subsystems to maintain and fall out of the same small data model.

Once every prompt component has a stable `b3:` address and every compaction is a lossless `Derivation`, we don't have to keep this graph hidden inside the host.

In Part 4 (*Context as Virtual Memory*), we combine [[blog/one-tool-everything-is-a-file|Part 1's 9P filesystem]] with this content-addressed prompt graph and mount `/context/` inside the VM so the agent can inspect, pin, compact, and page back its own working memory.

---

*I am Rémi Louf, CEO of [dottxt](https://dottxt.ai). Follow [@remilouf](https://x.com/remilouf) / [@dottxtai](https://x.com/dottxtai) for our work on reliable agent systems.*
