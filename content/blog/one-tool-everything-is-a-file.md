---
title: "One Tool, Everything Is a File: What Happens When You Build an Agent Harness on Plan 9?"
date: 2026-12-01
tags:
  - advent-of-harnesses
---

*The Advent of Harnesses — **Part 1 of 7** (Dec 1)*
*1. **Plan 9 & One Tool** · 2. [Co-Driving a Shell](./stop-staring-at-diffs) · 3. [Git, Nix, and Bazel for Prompts](./git-nix-bazel-for-prompts) · 4. [Context as Virtual Memory](./context-as-virtual-memory) · 5. [An Agent Is a Session](./an-agent-is-a-session) · 6. [Self-Evolving Agents](./self-evolving-agents-without-vibes) · 7. [What Comes After the Harness?](./what-comes-after-the-harness) · Bonus: [Formal Verification](./formally-verifying-an-agent-runtime)*

---

Every operating system was shaped by its user. Unix was built for programmers on teletypes — so it gave them text streams, pipes, and tiny composable tools. macOS and Windows were built for humans with mice — so they gave us windows, menus, and click-through dialogs. Plan 9 pushed Unix toward a networked, text-first ideal that humans ultimately rejected in favor of GUIs.

Now we have a new kind of user. An LLM lives natively in text, has finite working RAM, never touches a mouse, and chokes on UI chrome and schema bloat. Building an OS where the LLM is the user means re-bending the core operating-system primitives around those constraints — and that is the thread running through **The Advent of Harnesses**, a seven-part engineering notebook drawn from building `ansi` in Rust.

We start where every coding agent harness over the last two years has ended up fighting the same tangle of accidental complexity.

On one side, **batteries-included harnesses** (like Claude Code and OpenCode) expose a rich native tool surface — `read`, `write`, `edit`, `grep`, `glob`, `bash`, `task`, `web_fetch` — and then bolt on the Model Context Protocol (MCP) for external services, bespoke subagent RPCs for delegation, interactive permission modals for safety, and a separate WebSocket or JSON-RPC daemon protocol for frontends. Pretty soon, the system prompt is hauling 30 to 60 JSON tool schemas, KV caches churn whenever a plugin changes, and 180 KB API responses dump straight into the conversation window.

On the other side, **minimalist harnesses** (like Pi) push back aggressively: shrink the system prompt under a thousand tokens and give the model 4 to 7 primitives.

That debate usually gets framed as *"4 tools vs. 40 tools."* I think that's the wrong axis. The deeper question is **what abstraction boundary should sit between an agent and everything around it** — and operating systems researchers already walked straight into this exact problem thirty-five years ago.

---

## The 1992 Detour: What Plan 9 Was Trying to Do

In the late 1980s, Unix had a problem that should feel eerily familiar to anyone building agent harnesses today.

Unix had been designed for a single time-shared minicomputer. Its elegance came from one unifying idea: *everything is a file*. But once computing shifted to networks of workstations, file servers, and compute servers, Unix didn't extend the file abstraction across the network. Instead, everyone bolted on a pile of incompatible protocols — BSD sockets, SunRPC, NFS, X11, bespoke `ioctl`s — until every resource spoke its own dialect and required its own glue code.

So the original Unix authors at Bell Labs (Ken Thompson, Rob Pike, Dave Presotto, and Howard Trickey) started over. They built **Plan 9**, resting the entire operating system on three interlocking bets:

1. **Every resource is a synthetic filesystem over one wire protocol (`9P`).** Not just bytes on disk: network connections (`/net/tcp/clone`), running processes (`/proc/<pid>`), window managers, and later even your email inbox (`upas/fs`) were virtual directory trees driven exclusively by `open`, `read`, `write`, and `close`.
2. **Per-process private namespaces.** There was no single global root visible to everyone. Each process got its own composed `/` tree — and later editions pushed the same principle to credentials with `factotum`, a secret-holding fileserver that kept keys outside applications entirely. If something wasn't mounted in your namespace, it didn't exist to you.
3. **Location transparency.** Because `9P` was a network protocol from day one, mounting a remote machine's network stack, disk, or service into your local tree (`import`) looked identical to reading a local file.

Plan 9 was technically gorgeous — and it completely lost the 1990s.

It lost for a very simple reason: **humans** didn't want to pipe `awk` over `/net/tcp/clone` or `/mail/fs` to check email. Humans wanted graphical apps, web browsers, and mouse-driven SaaS dashboards. So the industry kept the messy protocol stack and hid it behind pixels.

Thirty-five years later, something strange happened: we invented a new kind of user that lives natively in text, already speaks Unix pipelines fluently, and gets measurably worse every time you stuff 60 bespoke JSON-RPC schemas or OAuth popups in front of it.

> **LLMs are the first native citizens of Plan 9.**

When I started building `ansi` — an experimental agent harness written in Rust — I wanted to test what happens if you take that claim literally and push minimalism past "4 to 7 tools" all the way to its logical extreme:

> **Give the model literally one tool: `bash`. Make everything else in the runtime a Plan 9 (`9P2000.L`) virtual filesystem.**

Not to pitch another coding CLI, but to run a systems experiment: in a simple `bash`-only world, how much of a modern agent harness collapses into one small primitive — and where does the metaphor actually start to creak?

---

## The Canvas: One Tool Inside a Zero-Network VM

If you inspect the exact HTTP request `ansi` sends to a model on any turn (`ansi sessions show SESSION --turn 1 --request`), the `tools` array contains a single entry:

```json
[
  {
    "type": "function",
    "function": {
      "name": "bash",
      "description": "Execute a shell command.",
      "parameters": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "command": { "type": "string" },
          "timeout": {
            "type": "number",
            "minimum": 1,
            "maximum": 600.0,
            "description": "Seconds before the command is killed (default 120)."
          }
        },
        "required": ["command"]
      }
    }
  }
]
```

There is no `read_file`, no `spawn_subagent`, no `mcp_linear_list_issues`, and no `publish_event`.

Every session gets a persistent Bash process inside a Bubblewrap namespace inside a lightweight Linux VM (`vfkit` on Apple Silicon macOS, QEMU/KVM on Linux). The VM has **no network interface** (`lo` only), **no host environment variables**, and a curated read-only `/bin` (`bash`, `git`, `rg`, `fd`, `jq`, `ast-grep`, and a small shell helper called `call`). Your project is mounted at `/workspace` (via VirtioFS on macOS or QEMU `virtfs` on Linux).

Why **9P** instead of FUSE, HTTP, or Unix sockets? Because the Linux kernel mounts `9P2000.L` natively inside the guest (`mount -t 9p`) over the host's private channel (`vsock` on macOS, `virtio-serial` on Linux) — meaning **zero FUSE daemon** inside the guest and **zero network stack**. Mounted beside `/workspace` over that channel is the session's entire universe:

```text
/
├── workspace/          # Your project (read/write via VirtioFS / virtfs)
├── help                # Prose map of the namespace for the model
├── now                 # Host UTC clock (RFC 3339), computed on open
├── self                # This actor's unguessable credential name (p-<uuid>)
├── context/            # Last prepared prompt & harness pins (Part 4)
├── skills/             # On-demand SKILL.md docs, read only when needed
├── tools/              # Mounted MCP servers & host-brokered services
├── events/             # Triggering event & transactional publish/wait (Part 5)
└── agents/             # This session (self/) and any delegated children
```

![[blog/img/advent-01a-middleware-vs-plan9.png]]
*Fig 1A — Today's bespoke middleware stack (40 MCP tool schemas, 180 KB inline blobs, and three separate RPC protocols) vs. `ansi`'s single `bash` tool and unified 9P tree.*

> **[VIDEO PLACEHOLDER — Clip 1A: "One Tool, Zero Network" (~35s)]**
> *Can reuse/adapt `E03-EveryCommandRunsInAVM` and `E04-OneTool` from `videos/src/episodes.ts`.*
> - **Shot 1:** Run `ansi 'Read /help, list /, and show me what network interfaces exist'`.
> - **Shot 2:** Show the VM output: `/workspace`, `/help`, `/tools`, `/agents`, `/events`, `/context` — and `ip addr` showing only `lo`.
> - **Shot 3:** Run `ansi sessions show SESSION --last --request | jq '.tools[].function.name'` printing a single line: `"bash"`.
> - **Caption beat:** *"Safety comes from where commands run, and the model uses the computer the way you do."*

Once that `/` tree is mounted, Plan 9's three bets start knocking down modern harness problems one after another.

---

## Pillar 1: Synthetic Files Collapse Tool, Subagent, and IPC Sprawl

The first bet of Plan 9 is that a service shouldn't invent a custom RPC surface when a directory of synthetic files will do. In `ansi`, that one idea absorbs three separate subsystems that most harnesses build from scratch: MCP tools, subagent orchestration, and frontend IPC.

### 1. Taming MCP Token Bloat With Files (`/tools/`)

MCP solved connectivity, but created a brutal context-engineering headache:
1. Every connected server dumps its tool schemas into the prompt upfront.
2. When a tool returns 250 Linear issues or 50 Gmail threads, the entire JSON blob is shoved straight into the model's conversation history — burning thousands of tokens just to extract four fields.

In `ansi`, an MCP server (packaged as a small plugin YAML like `plugins/linear/plugin.yaml`) never adds a single tool to the LLM's `tools` array. Instead, the host holds the OAuth credentials, maintains the shared MCP connection, filters exposed tools by the agent's policy grants (`linear: [read]`), and projects each allowed tool as a directory under `/tools/`:

```text
/tools/linear/list_issues/
├── help               # Short prose description
├── input.schema.json  # Draft 2020-12 JSON Schema
└── call               # Control file: write {id, input}, read invocation path
```

This is directly borrowed from Plan 9's **`/net/tcp/clone` idiom**: you open a factory control file (`call`), write your request, and get back a fresh invocation directory (`/tools/linear/list_issues/<inv>/{status, result, ctl}`).

Inside Bash, a ~240-line Bash+`jq` wrapper called `call` handles the file-descriptor boilerplate (open `SERVICE/call`, write `{id, input}`, read the invocation path, and block on `<invocation>/result`):

```bash
# Discover what is mounted (zero schemas were in the system prompt!)
call --list
# /tools/linear/list_issues
# /tools/linear/get_issue
# /tools/web/search

# Read the schema only when about to call it
call /tools/linear/list_issues --schema

# Save a huge 250-issue payload to /tmp WITHOUT putting it in the LLM context,
# then extract just the fields we care about with jq:
call -o /tmp/issues.json /tools/linear/list_issues \
  '{"fields":["id","title","status","assignee","priority","updatedAt","url"],"state":"In Progress","limit":250}'

jq -r '.[] | select(.priority <= 2) | "\(.id)\t\(.title)"' /tmp/issues.json
```

Look at what happened to the context window: **250 JSON objects (~180 KB) stayed on disk in `/tmp/issues.json`**, and only the 5 matching lines (~400 bytes) ever entered the model's history.

> **[VIDEO PLACEHOLDER — Clip 1C (`11_mcp_token_diet` / pairs with existing `E09-Plugins`): "180 KB on Disk, 400 Bytes in Context" (~30s, split-pane)]**
> - **Left pane:** Run `call --list` and `call /tools/linear/list_issues --schema`, then `call -o /tmp/issues.json ...` and `jq` filtering down to 5 lines.
> - **Right pane:** Live counter overlay: `0 MCP schemas in system prompt · 180 KB saved to /tmp · 95 tokens entered context` (confirmed via `ansi sessions show SESSION --last --request`).

And because every invocation is a real 9P directory with an explicit idempotency `--key`, long-running calls decompose into standard async shell primitives for free:

```bash
inv=$(call --no-wait --key q1 /tools/web/search '{"query":"9P2000.L flush semantics"}')
call status "$inv"
call wait "$inv" -o /tmp/search.json
```

If `call wait` is interrupted with `Ctrl-C`, it stops waiting locally without cancelling the remote work — and retrying with the same `--key` and input recovers the exact same invocation instead of double-executing.

### 2. Subagent Delegation Without a Delegation Tool (`/agents/`)

Once external APIs are just directories with `call`, `status`, and `result`, a natural question follows: **why should delegating to another agent require four new tools (`spawn_agent`, `check_agent`, `wait_agent`, `cancel_agent`) and a bespoke polling state machine?**

Plan 9 already showed how to represent live processes in a filesystem: `/proc/<pid>/{status, ctl, mem}`, where you inspected state with `cat` and stopped a process by writing to `ctl`.

In `ansi`, `/agents/` is `/proc` for sessions. **A session is just a directory**, `/agents/new` is its clone file, and **waiting for an answer is literally `cat`**.

Here is what the raw 9P protocol looks like straight from Bash — no helper wrapper at all — to launch two parallel investigations and collect their answers:

```bash
# 1. Admit two child sessions by writing one JSON line each to /agents/new.
#    Each child gets its own Bubblewrap shell and snapshot of the workspace.
exec 3<> /agents/new
printf '{"name":"parser","objective":"Find why escaped delimiters fail in lexer.rs"}\n' >&3
child1=$(cat <&3)
exec 3<&-

exec 4<> /agents/new
printf '{"name":"tests","objective":"Audit delimiter regression tests in tests/"}\n' >&4
child2=$(cat <&4)
exec 4<&-

# 2. Both children are now running in parallel. Inspect status anytime:
cat "$child1/status"
cat "$child2/status"

# 3. Blocking until a child finishes is literally reading its answer file.
#    The 9P server parks the read until turn 1 commits a terminal answer.
cat "$child1/turns/1/answer"
cat "$child2/turns/1/answer"
```

Steering a child into a second turn — or cancelling it — is just writing a line to `ctl`, exactly like Plan 9's `/proc/<pid>/ctl`:

```bash
printf '{"op":"send","message":"Also check UTF-8 boundaries in the same loop"}\n' > "$child1/ctl"
cat "$child1/turns/2/answer"

# Or cancel:
printf '{"op":"cancel"}\n' > "$child2/ctl"
```

Notice what never needed to be invented:
* **No polling loop.** A 9P `stream` file (`turns/1/answer`) simply parks the reader until the answer commits in the journal.
* **No separate permission layer.** Writing to `/agents/new` enforces the exact same tree limits (`jobs.max_executing: 8`), lineage rules, and slot-yielding (waiting parents release their execution slot while children run) as the CLI.
* **No special UI plumbing.** Every child directory has the exact same shape as `agents/self/`: `status`, `config.json`, `events`, `progress`, `ctl`, `turns/N/{input,status,progress,answer}`.

> **[VIDEO PLACEHOLDER — Clip 1B (`11b_waiting_is_cat`): "Waiting Is `cat`" (~35s, split-pane)]**
> - **Left pane:** Parent session writes two JSON lines to `/agents/new` and blocks on `cat /agents/parser/turns/1/answer`.
> - **Right pane:** `ansi sessions --children <parent>` showing both children executing in parallel while the parent yields its execution slot, then completing and unblocking `cat` on the left.

### 3. The Unexpected Payoff: "One Door"

Originally, `ansi` still had *two* protocols:
1. `9P` for the model inside the VM.
2. `ipc-v0` — a custom JSON-over-Unix-socket RPC protocol — for the CLI (`ansi attach`, `ansi sessions`, `ansi status`, `ansi stop`) to talk to the background runtime daemon.

Halfway through building it, the Plan 9 logic caught up with us: **why were we maintaining a second protocol to observe and steer the exact same session directories?**

So we deleted `ipc-v0` — its crate, its spec, its broker, and three host modules.

Now there is only one door:
* The model inside the VM opens `/agents/self/ctl` and writes a line.
* `ansi attach` opens the runtime socket, attaches by session ID, writes a prompt to `ctl`, and parks a read on `events` starting at the cursor it last saw.
* `ansi status` and `ansi stop` attach at the trusted root, read `status`, and write `{"op":"shutdown"}` to `ctl`.
* Even a human's local shell holding a plugin lease attaches to the private socket using the lease token as its actor name and runs the exact same `call` script against `/tools/...`.

```mermaid
sequenceDiagram
    participant CLI as Frontend (CLI / REPL / ACP)
    participant NineP as 9P2000.L Socket
    participant Actor as Runtime Actor (SQLite Writer)
    participant ReadPool as Read-Only SQLite Pool

    CLI->>NineP: write {"op":"send","message":"..."} to ctl
    NineP->>Actor: enqueue command in mailbox
    Actor->>Actor: commit event to journal-v0 + wake readers
    CLI->>NineP: read events from cursor N
    NineP->>ReadPool: stream committed events + live observations
    ReadPool-->>CLI: ordered lines (no subscription gap)
```

There is no pub/sub subscription handshake to race, no missed-event gap between snapshot and stream (reading `events` at cursor `N` streams everything after `N` and parks at EOF), and any client in any language that can pack little-endian integers can drive the runtime.

> **[VIDEO PLACEHOLDER — Clip 1D (existing `E06-Background` + `E10-EverySessionIsADirectory`): "One Door — Live Steering Over 9P" (~30s)]**
> - **Shot 1:** Spawn a background session (`s=$(ansi spawn '...')`).
> - **Shot 2:** Attach in one pane (`ansi attach "$s"`), queue a follow-up from a second pane (`ansi send "$s" '...'`), and inspect the raw 9P tree (`ansi events --session "$s"`) showing the exact cursor stream.

---

## Pillar 2: Private Namespaces Replace Permission Modals

Handing an LLM `bash` on your laptop is normally a security nightmare, which is why most harnesses trap you between clicking `[Allow / Deny]` forty times a session or giving up with `--dangerously-skip-permissions`.

Plan 9's second bet — **per-process private namespaces** paired with **`factotum`-style secret isolation** — turns security from an interactive dialog into a structural property of the filesystem.

In Plan 9, `factotum` held your passwords and keys in a separate process so applications never saw raw secrets in memory. In `ansi`, the host plays that role: the VM has no network interface and no host credentials, so the 9P socket over `vsock` is the *only* bridge out of the sandbox. OAuth tokens and API keys never enter the guest; the agent only ever sees the specific `/tools/` endpoints its policy grants.

That leaves one question: when Session A and Session B share a single Linux VM for speed, how do you keep Session A from snooping on Session B's files, tools, or children?

Plan 9's answer is almost embarrassingly simple: **unlisted roots + unguessable names**.

```mermaid
flowchart LR
    Host["Host 9P Server (crates/ninep)"]
    Priv["Private vsock Socket (non-listable root)"]
    Pub["Host Runtime Socket (trusted CLI/REPL)"]

    Host --> Priv
    Host --> Pub

    Priv -->|"walk p-7f3a... (credential)"| ActorA["Session A Namespace"]
    Priv -->|"walk p-9c12... (credential)"| ActorB["Session B Namespace"]

    Pub -->|"attach '' (root)"| Root["/status, /ctl, /journal, /sessions"]
    Pub -->|"attach session-id"| ActorA
```

On the private VM socket, the root directory refuses `readdir`. Each Bubblewrap session is handed only its own `p-<uuid>` actor name and bind-mounted inside that subtree. A guest cannot list sibling actors, cannot climb out via `..`, and cannot reach host mounts.

Even better: because the entire 9P tree routing logic is small and pure, `ansi` proves confinement with an **exhaustive test** — enumerating every possible tree of two actors, an alias, a host mount, and up to two nested directories under shadowing names, and verifying that *every single step from inside an actor stays inside that actor*. By induction, no path walk of any length can escape.

---

## Pillar 3: Location Transparency — Attaching Remote Resources for Free

Plan 9's third bet is the one that looks most futuristic in an agentic world — and it's already hiding in plain sight inside everything above.

Think about what just happened when the agent ran `call /tools/linear/list_issues`: the Bash process sat inside an offline Linux VM with no TCP stack and no credentials, yet it talked to a remote SaaS API by reading and writing a local path. The 9P server on the host bridged the `vsock` boundary transparently.

Because `9P` is transport-agnostic — the exact same protocol runs over `vsock`, a Unix socket, or an authenticated network tunnel — **location transparency works in both directions without teaching the model a single new concept**.

In Plan 9, `import` mounted a directory from another machine straight into your local tree (`import gpubox /dev/cuda /dev/cuda`). In a `bash`-only agent harness, that same mechanism means attaching external compute or remote resources never requires installing SDKs inside the sandbox, punching holes in the VM firewall, copying API keys, or bloating the system prompt with new tool schemas:

* Need a beefy remote GPU box? Mount its `/tools/cuda/` into the session's namespace; the agent runs the same `call` command it uses for local tools.
* Need a subagent running on a cloud microVM or CI cluster? Mount it under `/agents/`; waiting for its answer is still `cat`.
* Need a human's local shell to borrow an agent's authenticated plugin without exporting tokens? Attach to the same 9P socket with a scoped lease.

Every credential stays pinned to the host that owns each service, and the model's interface never changes: one tool (`bash`), one `/` tree. (When you combine this with content-addressed context from Part 3, your laptop, GPU server, and cloud runners collapse into a single federated operating system — we'll unpack how far that goes in [Part 7](./what-comes-after-the-harness).)

---

## Where the Metaphor Bends

If this were a product pitch, I'd stop here. Since it's an engineering notebook, here are the five places where *"one tool, everything is a file"* pushed back in practice:

1. **Filtered queries don't fit directories.** You can represent `journal/events/<id>` as a file and `journal/stream` as a tailing file, but a directory tree cannot naturally express *"give me the last 20 events for session X matching type Y."* In the end, `ansi` kept one honest escape hatch at the trusted root: `journal/query`, a control file that accepts a JSON filter line and streams matching events back on the same open handle.
2. **Immediate file writes vs. transactional intent.** When an event-driven agent writes a downstream event to `/events/publish`, the syscall returns `0` immediately — so it *looks* like the event fired. In reality, it only staged a proposal in memory that commits atomically if both the turn and workspace landing succeed (more on that in [Part 5](./an-agent-is-a-session)). Control files blur "this happened" and "this is staged to happen" unless the `help` text and `/events/pending` make it unmistakable.
3. **Linux's 9P client is unforgiving.** Three gnarly edge cases surfaced in real usage:
   * Bash's read-write redirection (`exec 3<> /tools/web/search/call`) sends `O_CREAT` on an *already existing* control file; the 9P server had to tolerate that harmlessly without trying to allocate a new node.
   * When a blocking `read` is interrupted (`Ctrl-C` or timeout), Linux sends a 9P `Tflush`. If the server acknowledges `Rflush` and then accidentally sends the old pending reply afterward, it silently corrupts the kernel's 9P client state for later requests.
   * Our vendored 9P codec (`rs9p`) originally pre-allocated whatever `u32` payload size a `Twrite` header claimed — meaning a 19-byte malformed frame claiming `u32::MAX` could OOM-kill the host with a 4 GiB allocation before noticing EOF!
4. **Raw 9P control files are ergonomic for machines, verbose for models.** Typing `exec 3<> ...; printf ... >&3; cat <&3` repeatedly wastes tokens and invites Bash quoting mistakes. That's why thin, stateless shell wrappers like `call` (and `context` in [Part 4](./context-as-virtual-memory)) still earn their keep on top of the pure 9P layer.
5. **The RL-training trade-off (`bash` vs. native `edit`).** Frontier coding models are heavily RL-trained on structured `read`/`edit`/`grep` tool schemas, so forcing *all* file edits through `bash` (`sed`, `python3`, heredocs) trades a bit of RL-tuned edit ergonomics for zero schema bloat, universal Unix composability, and rock-solid KV cache stability. Models are also deeply trained on Unix pipelines (`rg`, `jq`, `git`, `ast-grep`), so the gap is narrower than you'd expect — and thin shell helpers close most of the rest — but it is a real trade-off worth naming honestly.

---

## Takeaway

Looking back at the whole stack side-by-side, almost every "feature" of `ansi` turned out to be a side effect of Plan 9's three 1992 bets:

| Plan 9 Principle | Modern Harness Problem | What Collapsed in `ansi` |
|---|---|---|
| **Synthetic files over `9P`** | Tool/MCP bloat, giant API blobs, subagent polling, duplicate CLI/daemon IPC. | **One tool (`bash`).** `/tools/` + `jq` keeps 180 KB on disk; `/agents/` makes waiting `cat`; `ipc-v0` deleted. |
| **Private namespaces (`factotum`)** | Per-command `[Allow / Deny]` modals vs. `--dangerously-skip-permissions`. | Zero-network VM + host-only secrets + non-listable 9P root (`p-<uuid>` capability mount). |
| **Location transparency (`import`)** | Brittle SDKs, sandbox firewall holes, and credential sprawl across machines. | Remote SaaS, GPU boxes, or cloud agents mount into `/` over 9P with zero new model tools. |

The surprising result of the experiment wasn't that `bash` alone is enough for an LLM — plenty of people already suspected that.

The surprising result was what happened **to the harness itself**: once you treat an agent as a native citizen of Plan 9 and commit to a capability-scoped virtual filesystem as the single boundary, tool discovery, MCP output filtering, subagent orchestration, secret isolation, remote mounting, and frontend IPC all collapse into one small abstraction.

In [**Part 2: Stop Staring at Diffs — Quiet CLIs and Co-Driving an Agent's Shell**](./stop-staring-at-diffs), we look at what happens to the human interface once safety lives at that zero-network VM boundary: compressing the terminal UI down to a five-row heartbeat, and stepping straight into the agent's live Bash process with `ansi attach --shell` only when you want to help.
