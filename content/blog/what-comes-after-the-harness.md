---
title: "What Comes After the Harness? Eight Futures Unlocked by Treating Agents Like an Operating System"
date: 2026-12-22
tags:
  - advent-of-harnesses
---

*The Advent of Harnesses — **Part 7 of 7** (Dec 22)*
*1. [Plan 9 & One Tool](./one-tool-everything-is-a-file) · 2. [Verbosity Is About Trust](./verbosity-is-about-trust) · 3. [Git, Nix, and Bazel for Prompts](./git-nix-bazel-for-prompts) · 4. [Context as Virtual Memory](./context-as-virtual-memory) · 5. [An Agent Is a Session](./an-agent-is-a-session) · 6. [Self-Evolving Agents](./self-evolving-agents-without-vibes) · 7. **What Comes After the Harness?** · Bonus: [Formal Verification](./formally-verifying-an-agent-runtime)*

---

Parts 1 through 6 bent the core primitives of an operating system around a text-native, finite-RAM LLM, staying strictly inside what `ansi` actually runs (or directly specs) today: a Plan 9 `9P2000.L` namespace, a quiet CLI with live VM shell handoff, a content-addressed Merkle DAG (`substrate-v0`) with a pure prompt compiler, agent-driven virtual memory (`/context/ctl`), durable actor sessions with transactional outboxes, and offline profile-guided self-evolution (`ansi learn`).

This final post looks further ahead.

Most agent engineering today still treats the harness like an app—a chat sidebar wrapped around a provider SDK loop. When you design an app, every new capability needs another bolted-on subsystem, another plugin API, and another integration.

Operating systems work differently. When Unix processes, virtual memory, Plan 9 namespaces, and Git's Merkle DAG landed, nobody designed every downstream application on day one. Compilers, live debuggers, global binary caches, distributed filesystems, and CI pipelines fell out naturally because the underlying primitives composed.

Once the OS primitives from Parts 1–6 are in place, eight longer-term capabilities stop requiring greenfield rewrites and become the next obvious step. They fall into three parts: what happens **inside one agent's mind**, what happens **across machines and humans**, and what happens when you **close the loop back to model weights, decoding, and cryptographic proofs**.

---

## Act I — Inside the Mind: Code, Caches, Memory, and Time

### 1. From Offline PGO to a Live Tracing JIT Compiler

In [Part 6](./self-evolving-agents-without-vibes), `ansi learn` gave us offline, human-reviewed Profile-Guided Optimization: mine deterministic friction from `journal-v0`, forge `bin/` scripts and `hooks/`, and let the model invoke those faster tools on future runs. Yet the LLM still wakes up to drive the outer loop every single time.

Today we pay a trillion-parameter neural network on every invocation to re-solve operational workflows it has already solved five hundred times before. That is like running Python in an unoptimized interpreter forever when the hot loop never changes.

Push Part 6's tool forging one step further — adding **runtime deoptimization traps** — and the agent harness turns into a **tracing JIT compiler (PyPy / V8) for real-world work**:

```mermaid
flowchart LR
    Run1["Runs 1–5 (Interpreted)\nFrontier LLM explores via bash\nSlow · Expensive · Stochastic"] -->|"ansi learn detects\nrecurring journal trace"| Compile["JIT Compilation\nCrystallize into bin/ script\n+ pre-finish invariants"]
    Compile --> Fast["Runs 6–10,000 (Compiled)\nDeterministic script runs in 10 ms\n$0.00 · Zero LLM calls"]
    Fast -->|"Invariant fails /\nnovel edge case"| Trap["Deoptimization Trap\nWake frontier LLM with\nexact failing trace"]
    Trap -->|"Handle exception &\npatch compiled artifact"| Fast
```

* **Runs 1–5 (interpreted mode):** A frontier model explores via `bash`, discovers weird API quirks and edge cases, and solves the task.
* **JIT compilation:** `ansi learn` spots the recurring hot trace in `journal-v0` and compiles the entire solved path down into a deterministic executable under `agents/<slug>/bin/` plus hard `hooks/` assertions.
* **Runs 6–10,000 (compiled mode):** The deterministic binary runs in 10 milliseconds for \$0.00 — **zero LLM calls**.
* **Deoptimization trap:** The *only* time the frontier model wakes up is when an invariant breaks on a genuinely novel edge case. It diagnoses the exact failing trace, patches the compiled artifact, and goes back to sleep.

The model stops being the *runtime* for repetitive work and becomes the **compiler and exception handler** for software that writes, hardens, and maintains itself.

### 2. A Global Nix Binary Cache for Machine Understanding

Right now, if ten thousand developers run coding agents against `tokio 1.44`, `React 20`, or a Postgres 17 → 18 migration, all ten thousand agents independently burn 80,000 tokens grepping the same docs, reading the same source trees, and rediscovering the same deprecation traps.

Nix solved the identical problem for software builds with `cache.nixos.org`: once derivations are hermetic and content-addressed, **nobody ever compiles the same dependency twice.**

With [Part 3's `substrate-v0`](./git-nix-bazel-for-prompts), prompt components, distilled architecture maps, and verified `SKILL.md` bundles are already **content-addressed `b3:` Merkle subtrees** with cryptographic `Derivation` provenance back to the exact upstream source tree hash.

Imagine mounting **signed, pre-compiled context packages** straight into a session's namespace:

```bash
# Mount a pre-compiled, cryptographically verified map of tokio 1.44 in 5 ms
# instead of burning 80k tokens grepping vendor/:
context mount b3:9a1f... --as /context/imports/tokio-1.44
```

A global binary cache for machine understanding — where open-source maintainers ship a verified `b3:` context package alongside every crate or npm release, and an agent verifies its `Derivation` back to the exact lockfile hash before trusting a single token of it.

### 3. Heterogeneous Models & Zero-Copy Shared Virtual Memory

Today, "multi-agent" mostly means a slow, lossy game of telephone: Agent A compresses its brain into a paragraph of English, passes a string to Agent B, and half the nuance evaporates — or Agent B wastes twenty turns re-reading the same files from scratch.

Look at what happens when context is a **provider-neutral, content-addressed virtual memory space** (`/context/` + `b3:` objects from [Parts 3 & 4](./context-as-virtual-memory)):

1. **Zero-copy context sharing between subagents:** When a parent spawns a child via `/agents/new`, it doesn't copy 10 KB of prose into the child's objective string. It mounts specific **read-only `b3:` context slices** directly into the child's namespace — capability-scoped, zero-copy, exact provenance — and plugs the child's returned `b3:` summary straight into its own `/context/ctl`.
2. **One session as a heterogeneous computer (CPU + GPU + MMU):** You stop thinking of "an agent" as one monolithic model:
   * A slow, frontier reasoning model acts as the **kernel** — setting architecture and pinning hard invariants into `/context/pins.json`.
   * A tiny, dirt-cheap local 8B model runs continuously as the **MMU / garbage collector** — compacting dead-end logs through `/context/ctl` and prefetching relevant `/context/objects/` before the main model even asks.
   * A fast specialist model runs tight inner-loop code edits.
   * Deterministic Rust verifiers gate every transition.

![[blog/img/advent-07a-heterogeneous-models.png]]
*Fig 7A — Frontier Kernel, Fast Code ALU, Local 8B MMU, and deterministic Rust Hooks sharing one content-addressed `b3:` Merkle RAM with zero lossy prose handoffs between models.*

### 4. `yesterday` for Cognition & "Git for Mind States"

Every engineer has watched an agent sink fifteen steps and 20,000 tokens into a wrong hypothesis before finally realizing *"wait — the bug isn't in the parser at all, it's in the escape table."*

In today's harnesses, the agent has no way to undo its own cognitive detour. Those 20,000 tokens of dead-end reasoning sit inside its context window forever, poisoning attention and inflating every remaining turn.

Plan 9 pioneered filesystem time travel — pairing immutable, content-addressed archival blocks (`Venti`, predating Git) with snapshot trees (`Fossil`) and a tiny shell tool called `yesterday` that diffed any file against the past. Combine $O(1)$ `FORK_EVENT`s (`ansi.session.forked`), immutable `journal-v0` history, and `/context/ctl`, and you get **`yesterday` for cognition — where the model itself decides to roll back**:

```bash
# Step 7: before testing a risky refactor hypothesis, note the clean component boundary.
# Step 14: hypothesis A hits a wall. The model triggers a cognitive rollback itself:
context rollback --to b3:step6_state \
  --lesson "Ruled out Hypothesis A: lexer is UTF-8 safe; delimiter escape table drops trailing backslash."
```

On step 15, the model wakes up at the pristine step-6 memory state **plus one 20-token scar recording what failed** — zero dead-end clutter, zero broken files, while the abandoned steps 7–14 stay intact in the Merkle DAG for forensics and `ansi learn`. That turns **tree search and backtracking into a shell primitive the model itself drives.**

Push the same primitive across humans and you get **Git for Cognition.** When you spend thirty minutes debugging a nasty production outage with an agent and hit a wall, you don't paste a three-sentence summary into Slack. You hand your teammate `session@b3:7c2e...`. They **fork your exact session at step 18** — with every pinned file, compacted summary, and lazily fetchable `b3:` tool output intact — explore a parallel branch, and merge their verified `b3:` findings back into your `/context/ctl`.

---

## Act II — Across Machines and Humans: Dissolving the Chat Box

### 5. Plan 9 Finally Wins, 35 Years Late (`import`, `cpu`, and `upas/fs`)

In [Part 1](./one-tool-everything-is-a-file), we saw how `ansi` borrows Plan 9's core bets — synthetic files over `9P2000.L`, private capability namespaces, and `import`-style remote mounting — so a `bash`-only agent can call host-brokered tools without a single extra tool schema.

Now push Plan 9's original distributed applications all the way across machines and SaaS boundaries, paired with [Part 3's](./git-nix-bazel-for-prompts) content-addressed `b3:` store:

* **Federated `import` + zero-redundancy sync:** A session on your laptop mounts a home GPU workstation's `/tools/cuda/` or delegates a child to a cloud microVM through `/agents/new` using the exact same `call` and `cat` commands as local tools. Because every artifact is content-addressed (`b3:`), cross-machine sync ships only the missing blobs — turning your laptop, home server, CI cluster, and SaaS adapters into **one federated personal operating system** rather than somebody else's cloud walled garden.
* **Reverse-mounting with `cpu` (the opposite of `ssh`):** When you `ssh` into a remote server, you leave your local files, screen, and credentials behind. Plan 9's `cpu` command flipped that around: it ran compute on a beefy remote CPU server while **exporting your local terminal's namespace *back* into the remote machine**. For agents, that means offloading a heavy subagent to a cloud microVM while reverse-mounting your laptop's `/workspace` and local `factotum`-style tool leases into it — the cloud agent edits your live repo and invokes your authenticated tools without your repository or secrets ever leaving your machine.
* **Graduating from RPC-in-files to `upas/fs` (true SaaS filesystems):** In Part 1, `/tools/linear/list_issues/call` is still RPC wearing a file costume (write JSON, read JSON). Plan 9's `upas/fs` went further: it mounted your entire email inbox as `/mail/fs/mbox/1/{from, subject, body}`, so searching mail was `grep` and summarizing threads was `awk`. Push SaaS adapters there, and Linear, Slack, GitHub, and Gmail mount directly as live synthetic trees (`/linear/issues/ENG-142/{title, status, comments}`, `/mail/inbox/`) where `rg`, `sed`, `diff`, and `git` operate natively across external state.

![[blog/img/advent-07b-federated-9p.png]]
*Fig 7B — One unified `/` namespace on a MacBook transparently mounting local `/workspace/`, a home GPU box's `/tools/cuda/`, and a cloud cluster's `/agents/remote-ci/` over 9P while every credential stays pinned to its home host.*

### 6. Beyond the Chat Box: Rob Pike's Acme for Human–Agent Co-Editing

Almost every coding agent UI today uses the same split-screen: a 1990s IRC chat sidebar bolted next to a monolithic editor. Humans and agents pass paragraphs of prose back and forth across a glass wall, and every IDE (VS Code, Cursor, Zed, JetBrains) has to maintain its own proprietary agent plugin stack.

Plan 9 offered a different model for how humans and programs can share a live workspace: **Rob Pike's Acme** (1994), built on two ideas:
1. **Every line of text is executable.** There was no wall between "document," "UI," and "shell." Middle-clicking any word, command, or pipeline anywhere in any window executed it in place; right-clicking opened or plumbed it.
2. **The editor itself was a 9P fileserver (`/mnt/acme/<winid>/{body, tag, ctl, event, addr}`).** Because any external program could read what the human was looking at, subscribe to `event`, and write straight into a window over 9P, Acme never needed Emacs Lisp, Vimscript, or a plugin SDK. You extended the workspace in *any* language by reading and writing files.

Now combine [Part 1's "One Door" 9P runtime](./one-tool-everything-is-a-file) and [Part 2's co-driven shell](./verbosity-is-about-trust) with Acme's file-backed canvas:

```text
/mnt/workspace/
├── win/1/
│   ├── tag             # /workspace/lexer.rs  Put  Undo  cargo test -p lexer
│   ├── body            # Live buffer co-edited by human and agent
│   ├── event           # Stream of clicks, executions, and edits
│   └── ctl             # dirty / clean / show / dot=addr
├── win/2/
│   └── body            # Executable plan: middle-click (or agent-run) any line
└── plumb/send          # Route failures, stack traces, or PR links to the right agent
```

Look at what disappears when the workspace itself speaks 9P:
* **No chat sidebar separate from the work.** You and the agent co-edit the same living plan, diff, or scratch buffer. Highlight a failing test command in a note and run it in place; the agent sees the exact output land in an adjacent pane and patches the buffer beside you.
* **Zero IDE plugin lock-in.** Any terminal, editor, or browser canvas that mounts the session's 9P namespace becomes a first-class collaborative surface — and background subagents, linters, or `plumber`-style event routers ([Part 5](./an-agent-is-a-session)) attach to `/win/*/event` over the exact same protocol.

Just as `9P` dissolved the boundary between local and remote tools, an Acme-style workspace dissolves the boundary between *"chatting with an agent"* and *"working alongside one."*

---

## Act III — Closing the Loop: Weights, Decoding, and Proofs

### 7. Closing the Harness ↔ Weights Loop

There is a mismatch at the center of agent engineering today: frontier models are RL-trained inside opaque, proprietary lab harnesses, and nobody trains models specifically to operate virtual memory, inspect their own prompt pins, or decide when to self-rollback.

Because `ansi` compiles prompts with a **100% pure function** and seals every `(prompt_object_id, assistant_message_object_id, derivation_graph, friction_outcome)` tuple in `journal-v0` ([Part 3](./git-nix-bazel-for-prompts)), **zero training–serving skew** is built into the substrate:

* Every production session, every `ansi learn` rejection, and every model-driven rollback automatically produces an exact, canonical, deduplicated RL or preference trace.
* You can fine-tune small, fast local models specifically on *your* harness primitives — teaching an 8B or 30B model **when to call `context compact`, when to page bytes back with `context show`, when to roll back a dead-end branch, and when to crystallize a repeated pipeline into `/agent/bin`**.

The harness stops being a passive wrapper trying to compensate for model quirks; **the harness and the weights co-evolve over the exact same Merkle DAG.**

### 8. Making Illegal Shell Actions Unrepresentable & Proof-Carrying Autonomy

Look closely at where enforcement lived across Parts 1 through 6: zero-network VMs, non-listable 9P namespaces, `WriteScope`, and `pre-command` hooks. All of those are **runtime trapping** — the OS equivalent of memory protection and assertions. They catch a forbidden command *after* the model generates it, giving you **"will not"** (provided the hook catches it and you don't burn retries on prompt-injected commands).

Programming languages discovered a stronger level of safety decades ago: **static type systems and capability typing — making illegal states unrepresentable** before a single instruction ever executes.

And notice what [Part 1](./one-tool-everything-is-a-file) accidentally unlocked for that idea: because `ansi` collapsed every file read, `/tools/` call, `/events/publish`, and `/context/ctl` command into **one `bash` tool**, the agent's entire action surface speaks one shell grammar. Define deterministic policies over shell operations — which binaries, paths, flags, and arguments are allowed under the current state — and compile those policies directly **into the decoding loop**:

* **From *"will not"* to *"cannot"*:** Disallowed shell operations are masked out at the token level while the model generates. A forbidden command cannot even be expressed — zero wasted retry loops, zero prompt-injected escapes through valid-looking flags.
* **Counterfactual policy replay:** Paired with [Part 3's `substrate-v0`](./git-nix-bazel-for-prompts), you can replay yesterday's exact `b3:` session offline against a stricter policy to see deterministically what would have been allowed or blocked — without trusting a second probabilistic model to judge the first.
* **Proof-carrying autonomy:** Pair decoding-level enforcement with `journal-v0`'s tamper-evident BLAKE3 hash chain — sealing every compiled prompt (`b3:`), every pinned policy, every passing `pre-finish` hook, every `unsafe_to_retry` side effect, and every human sign-off — and you get an aviation **black-box flight recorder**. A production merge queue, deployment controller, or financial API no longer has to take *"trust us, we logged JSON spans to Datadog"* on faith; it verifies a compact cryptographic `Derivation` chain proving the policy held before letting the action execute.

Unlike the rest of this post, that decoding control layer isn't five years out — it is what we are already building in production at **dottxt** with **`dotctrl`**, compiling policy-as-code directly over agent and shell operations inside decoding with deterministic audit and counterfactual replay.

---

## What Better OS Primitives Still Don't Solve

Architecture does not solve everything. Even if all eight of these ideas shipped tomorrow, three hard problems sit outside the harness:

1. **Specification gaming:** An agent can obey every compiled shell policy and pass every `pre-finish` hook and unit test while still missing what you actually wanted. Enforcing *"cannot"* shifts the problem from *"will the model behave?"* to *"did we specify the right policy?"*—and writing the right policy is still a human engineering problem.
2. **Taste and problem selection:** Operating systems can execute, cache, verify, and audit decisions at 100× scale, but they cannot tell you which product, architecture, or abstraction is worth building.
3. **The human review bottleneck:** When fleets of self-compiling, time-traveling agents produce ten times more plausible diffs than a team can read, the scarce resource stops being tokens and becomes human judgment.

Every operating system was shaped by its user: teletypes gave us Unix, mice gave us the desktop, and a text-native user with finite working RAM may finally give Plan 9 its moment. The point of `ansi`—and of *The Advent of Harnesses*—was never that Plan 9, `gdb -p`, Git, Nix, virtual memory, Erlang, PGO, and TLA+ create AGI. It was to strip away the accidental complexity of modern agent harnesses using forty years of systems primitives, so that whatever models can do next, the operating system underneath them actually holds.

`ansi` is our lab for exploring that OS-shaped foundation; **`dotctrl`** is how we are bringing the hardest part of it—deterministic, policy-compiled control over shell and agent actions—to production teams at dottxt today.

*(To see how we proved `ansi`'s runtime holds under crashes, laptop sleeps, and malformed 9P frames, read the [**Bonus Deep Dive: Formally Verifying Our Agent Runtime With TLA+ and Kani**](./formally-verifying-an-agent-runtime).)*
