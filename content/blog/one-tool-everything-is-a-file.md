---
title: "Everything Is a File: Building an Agent Harness on Plan 9"
date: 2026-12-01
tags:
  - advent-of-harnesses
---

*The Advent of Harnesses — **Part 1 of 7** (Dec 1) · Next: [[blog/verbosity-is-about-trust|Verbosity Is About Trust]]*

[[every-os-is-shaped-by-its-user|Every operating system was shaped by its user]]. Unix was built for programmers on teletypes, so it gave them text streams, pipes, and tiny composable tools. macOS and Windows were built for humans with mice, so they gave us windows, menus, and click-through dialogs.

Now we have a new kind of user. An LLM lives natively in text, has [[prompt-context-is-conditioning-set|finite working RAM]], never touches a mouse, and chokes on UI chrome and schema bloat. Building an OS where the LLM is the user means re-bending the core operating-system primitives around those constraints. That is the thread running through **The Advent of Harnesses**, a seven-part engineering notebook drawn from building [`ansi`](https://github.com/rlouf/ansi) in Rust. Today we're starting with tools!

*Note: updated to match current `ansi` ([`ansi-namespace-v1`](https://github.com/rlouf/ansi/blob/main/spec/namespace-v1.md)). The diagram and terminal recordings below were captured on [v0.1.0](https://github.com/rlouf/ansi/tree/v0.1.0), before `call` became direct executable commands and child sessions moved from `/agents/` to `/sessions/`.*

---

Coding agent harnesses have split into two camps.

On one side, **batteries-included harnesses** (like Claude Code and OpenCode) expose a rich native tool surface and then bolt on the Model Context Protocol (MCP) for external services, bespoke subagent RPCs for delegation, interactive permission modals for safety, and a separate WebSocket or JSON-RPC daemon protocol for frontends. Pretty soon, the system prompt is hauling 30 to 60 JSON tool schemas and 180 KB API responses dump straight into the conversation window.

On the other side, **minimalist harnesses** (like [Pi](https://pi.dev)) push back aggressively: shrink the system prompt under a thousand tokens and give the model a few primitives.

The growing number of tools, however, is only [[tool-sprawl-is-protocol-fragmentation|a symptom of a broader fragmentation]]: without a unified interface for how an agent interacts with the world around it, every new capability (external services, subagents, permissions, frontends) invents its own tool or protocol (much like [[agent-frameworks-rational-response|agent frameworks are rational responses to a blocking interface]]). Operating systems researchers ran into the same problem thirty-five years ago.

---

## Back to 1992: Plan 9

In the late 1980s, Unix had a problem that should feel eerily familiar to anyone building agent harnesses today.

Unix had been designed for a single time-shared minicomputer. Its elegance came from one unifying idea: *everything is a file*. But once computing shifted to networks of workstations, file servers, and compute servers, Unix didn't extend the file abstraction across the network. Instead, everyone bolted on a pile of incompatible protocols (BSD sockets, SunRPC, NFS, X11, bespoke `ioctl`s, etc.) until every resource spoke its own dialect and required its own glue code.

So the original Unix authors at Bell Labs (Ken Thompson, Rob Pike, Dave Presotto, and Howard Trickey) started over. They built **[Plan 9](https://9p.io/plan9/)**, resting the entire operating system on three interlocking ideas:

1. **Every resource is a synthetic filesystem over one wire protocol (`9P`).** Bytes on disk, of course, but also network connections (`/net/tcp/clone`), running processes (`/proc/<pid>`), window managers, and later even your email inbox (`upas/fs`) were virtual directory trees driven exclusively by `open`, `read`, `write`, and `close`.
2. **Per-process private namespaces.** There was no single global root visible to everyone. Each process got its own composed `/` tree and later editions pushed the same principle to credentials with `factotum`, a secret-holding fileserver that kept keys outside applications entirely. If something wasn't mounted in your namespace, it didn't exist to you.
3. **Location transparency.** Because `9P` was a network protocol from day one, mounting a remote machine's network stack, disk, or service into your local tree (`import`) looked identical to reading a local file.

Plan 9 was technically gorgeous, but as is often the case, the better technical solution did not win.

With hindsight, it probably lost for a simple reason: **humans** didn't want to pipe `awk` over `/net/tcp/clone` or `/mail/fs` to check email. Graphical apps and web browsers were taking over, and people got hooked on clicking around (Rob Pike actually tried to bridge that gap with [Acme](https://9p.io/sys/doc/acme/acme.html), a mouse-driven interface built entirely around text and 9P). There was no incentive to improve the foundations; the industry kept the messy protocol stack and hid it behind pixels.

All is not lost. Thirty-five years later we invented a new kind of user, the AI agent, that lives natively in text, already speaks Unix pipelines fluently, and gets measurably worse every time you stuff 60 bespoke JSON-RPC schemas or OAuth popups in front of it. I had the idea that LLMs have the potential to be very good Plan 9 citizens.

So when I started building [`ansi`](https://github.com/rlouf/ansi), an experimental agent harness written in Rust, I wanted to test what happens if you take that claim literally and push minimalism past "4 to 7 tools" all the way to its logical extreme:

> **Give the model literally one tool: `bash`. Make everything else in the runtime a Plan 9 (`9P2000.L`) virtual filesystem.**

I just wanted to run an experiment: in a simple `bash`-only world, how much of a modern agent harness collapses into one small primitive? Neither piece is unique on its own — bash-only agents are not new, and [`alan9`](https://github.com/thinksmart-systems/alan) also takes the Plan 9 thesis (*"Everything is a file. Even an agent."*) all the way. With `ansi`, I wanted to see what happens when you wire those ideas together through real `9P2000.L` inside a zero-network VM.

---

## One Tool Inside a Zero-Network VM

If you inspect the exact HTTP request `ansi` sends to a model on any turn (`ansi show request SESSION --turn 1`), the `tools` array contains a single entry:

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
            "maximum": 86400.0,
            "description": "Seconds before the command is killed (default 120)."
          }
        },
        "required": ["command"]
      }
    }
  }
]
```

Every session gets a persistent Bash process inside a Bubblewrap namespace inside a lightweight Linux micro-VM (`vfkit` on Apple Silicon macOS, QEMU/KVM on Linux). The VM has **no network interface**, **no host environment variables**, and a cached read-only OCI rootfs (defaulting to a `debian:trixie-slim` image with `bash`, `git`, `rg`, `fd`, `jq`, `python3`, and build tools, or any project toolchain configured in `ansi.toml`). Your project is mounted at `/workspace` (via VirtioFS on macOS or QEMU `virtfs` on Linux), with a persistent `/cache` for build artifacts.

Beside `/workspace` and `/cache`, the Linux kernel mounts `9P2000.L` natively inside the guest (`mount -t 9p`) over the host's private channel, projecting the session's entire universe into `/`:

```
/
├── workspace/          # Your project (read/write via VirtioFS / virtfs)
├── cache/              # Persistent build caches (Cargo, Go, pip, npm)
├── help                # Prose map of the namespace for the model
├── now                 # Host UTC clock (RFC 3339), refreshed on open
├── self                # This session's unguessable actor identity (p-<uuid>)
├── context/            # Working memory, spilled outputs & compaction (Part 4)
├── skills/             # On-demand SKILL.md docs, read only when needed
├── tools/              # Granted MCP & host-brokered tools as executables
├── events/             # Triggering event & transactional publish/wait (Part 5)
├── mailbox/            # Standing event watches & pending mail (Part 5)
├── sessions/           # This session (self/) and delegated children
└── agents/             # Other authored agents' sessions & files (via mounts:)
```

![[blog/img/advent-01a-middleware-vs-plan9.png]]

*Fig 1A — Today's bespoke middleware stack (40 MCP tool schemas, 180 KB inline blobs, and three separate RPC protocols) vs. `ansi`'s single `bash` tool and unified 9P tree.*

![[blog/img/advent-01a-one-tool-zero-network.mp4]]

Once that `/` tree is mounted, Plan 9's three bets start knocking down modern harness problems one after another.

---

## I - Synthetic Files Collapse Tool and Subagent Sprawl

The first bet of Plan 9 is that a service shouldn't invent a custom RPC surface when a directory of synthetic files will do. In `ansi`, that one idea absorbs two major subsystems that most harnesses build from scratch: MCP tools and subagent orchestration.

### 1. Taming MCP Token Bloat With Files (`/tools/`)

MCP solved connectivity, but created a context-engineering headache:

1. Every connected server dumps its tool schemas into the prompt upfront (although we have found ways around it).
2. When a tool returns 250 Linear issues or 50 Gmail threads, the entire JSON blob is shoved straight into the model's conversation history, burning thousands of tokens just to extract four fields.

In `ansi`, an MCP server (connected interactively with `ansi plugins add`, whether remote HTTP or local stdio, or checked into the repo as `plugins/<name>/plugin.yaml`) never adds a single tool to the LLM's `tools` array. Instead, the host holds the OAuth or API credentials, maintains the shared MCP connection, filters exposed tools by the agent's policy grants (`linear: [read]`), and projects each allowed tool under `/tools/` as an ordinary executable command (`#!/run/ansi-invoke`) beside plain-text `help` files:

```
/tools/
├── help                  # Invocation guide & summary of mounted tool groups
└── linear/
    ├── help              # Plugin description & granted tool summaries
    ├── list_issues       # Executable stub (#!/run/ansi-invoke)
    └── get_issue         # Executable stub (#!/run/ansi-invoke)
```

Underneath, every executable stub is backed by a hidden 9P protocol tree (`.actions/<group>/<name>/{action.json, call}`, mounted under `/agent/.actions/` inside the VM), directly borrowed from Plan 9's **`/net/tcp/clone` idiom**: write `{key, input}` to `call`, and for async tools get back a fresh invocation directory (`.actions/<group>/<name>/<inv>/{input, status, result, ctl}`).

When the model invokes `/tools/linear/list_issues`, the kernel executes `/run/ansi-invoke` (a small compiled Rust interpreter shared by the VM guest and leased host shells), which reads `action.json`, maps the Draft 2020-12 JSON Schema deterministically into Unix `--flags` (plus `--help`, `--describe`, `--input FILE|-`, `-o FILE`, `--key`, and `--no-wait`), writes to `call`, and blocks on `<inv>/result`:

```sh
# Discover what is mounted (zero schemas were in the system prompt!)
cat /tools/help
cat /tools/linear/help

# Read usage or the full JSON Schema only when about to call it
/tools/linear/list_issues --help
/tools/linear/list_issues --describe

# Save a huge 250-issue payload to /tmp WITHOUT putting it in the LLM context,
# then extract just the fields we care about with jq:
/tools/linear/list_issues \
  --state "In Progress" \
  --limit 250 \
  --fields '["id","title","status","assignee","priority","updatedAt","url"]' \
  -o /tmp/issues.json

jq -r '.[] | select(.priority <= 2) | "\(.id)\t\(.title)"' /tmp/issues.json
```

Look at what happened to the context window: **250 JSON objects (~180 KB) stayed on disk in `/tmp/issues.json`**, and only the 5 matching lines (~400 bytes) ever entered [[prompt-context-is-conditioning-set|the model's history]].

![[blog/img/advent-01c-mcp-token-diet.mp4]]

And because every async invocation is still a real 9P directory under `.actions/` with an explicit idempotency `--key`, long-running calls decompose into standard async shell primitives for free:

```sh
inv=$(/tools/web/search --no-wait --key q1 --query "9P2000.L flush semantics")
ansi-invoke status "$inv"
ansi-invoke wait "$inv" -o /tmp/search.json
```

If `ansi-invoke wait` is interrupted with `Ctrl-C`, it prints the request key and invocation path and stops waiting locally without cancelling the remote work; retrying with the same `--key` and input (or re-running `ansi-invoke wait "$inv"`) recovers the exact same invocation instead of double-executing.

OpenAI's [`mcpfs`](https://github.com/openai/mcpfs) follows a similar instinct for MCP specifically, mounting servers over FUSE or `virtio-fs` as a read-only tree of files and executable tool scripts.

### 2. Subagent Delegation Without a Delegation Tool (`/sessions/`)

Once external APIs are just 9P files with `call`, `status`, and `result`, a natural question follows: **why should delegating to another agent require four new tools (`spawn_agent`, `check_agent`, `wait_agent`, `cancel_agent`) and a bespoke polling state machine?**

Plan 9 already showed how to represent live processes in a filesystem: `/proc/<pid>/{status, ctl, mem}`, where you inspected state with `cat` and stopped a process by writing to `ctl`.

In `ansi`, `/sessions/` is `/proc` for sessions. **A session is just a directory**, `/sessions/{spawn,send,cancel}` are executable stubs backed by the same `.actions/` protocol (with raw `/sessions/new` and `/sessions/<id>/ctl` control files underneath for frontends and direct 9P clients), and **waiting for an answer is literally `cat`**.

Here is what it looks like straight from Bash to launch two parallel investigations and collect their answers:

```sh
# 1. Admit two child sessions in parallel.
#    Each child gets its own persistent Bubblewrap shell over the workspace.
/sessions/spawn --name parser --objective "Find why escaped delimiters fail in lexer.rs"
/sessions/spawn --name tests  --objective "Audit delimiter regression tests in tests/"

# 2. Both children are now running in parallel. Inspect status anytime:
cat /sessions/parser/status
cat /sessions/tests/status

# 3. Blocking until a child finishes is literally reading its answer file.
#    The 9P server parks the read until turn 1 commits a terminal answer
#    (or read /sessions/<name>/result to follow a child across multiple turns).
cat /sessions/parser/turns/1/answer
cat /sessions/tests/turns/1/answer
```

Steering a child into a second turn, or cancelling it, goes through the same directory (backed by the session's `ctl` file, just like Plan 9's `/proc/<pid>/ctl`):

```sh
/sessions/send --session parser --text "Also check UTF-8 boundaries in the same loop"
cat /sessions/parser/turns/2/answer

# Or cancel:
/sessions/cancel --session tests
```

(Meanwhile, `/agents/` now holds declarative Plan 9 mounts of *other authored agents'* past sessions and definition files — `/agents/<slug>/{sessions,AGENT.md,bin,hooks,skills}` — when explicitly granted via `mounts:` in frontmatter, letting a reviewer or coach agent inspect another agent's history and refine its instructions without privilege escalation.)

Notice that we didn't need:

* **A polling loop.** A 9P `stream` file (`turns/1/answer` for one turn, or `result` until the child session comes to rest across multi-turn waits) simply parks the reader until the answer commits in the journal. For longer work, `/events/wait --all '[{"children": "all"}]'` parks the parent turn instead of holding a shell command open (more in Part 5).
* **A separate permission layer.** `/sessions/spawn` (and raw `/sessions/new`) goes through the exact same runtime actor, tree limits (`jobs.max_executing: 8`), lineage rules, and deadlock protection (blocking on a child that cannot start while the caller holds a delegated slot or lock fails immediately with `EDEADLK` so the caller parks instead) as the CLI.
* **Special UI plumbing.** Every child directory has the exact same shape as `/sessions/self/`: `status`, `config.json`, `session.json`, `events`, `progress`, `result`, `ctl`, `sessions/`, and `turns/N/{input,status,progress,answer,item.json,attempts}`.

![[blog/img/advent-01b-waiting-is-cat.mp4]]

---

## II - Private Namespaces Replace Runtime Permission Checks

Handing an LLM `bash` on your laptop is normally a security nightmare. Early harnesses forced an awkward choice between clicking `[Allow / Deny]` forty times a session and giving up with `--dangerously-skip-permissions`. Modern harnesses try to escape that trap with command allowlists and agentic auto-approval classifiers that inspect each shell invocation before it runs.

Those classifiers cut down approval fatigue, but they are still probabilistic gatekeepers sitting in front of a privileged host namespace. You are asking a second model to predict from a shell command whether it might touch `~/.ssh`, read an API key from the environment, or exfiltrate data over the network. A false positive bounces back to a modal; a single false negative or prompt injection leaks real credentials.

Plan 9's second bet, **per-process private namespaces** paired with **`factotum`-style secret isolation**, turns security from [[safety-lives-in-the-namespace|a per-command judgment call into a structural property of the filesystem]].

In Plan 9, `factotum` held your passwords and keys in a separate process so applications never saw raw secrets in memory. In `ansi`, the host plays that role: the VM has no network interface and no host credentials, so the host-mounted 9P socket is the *only* bridge out of the sandbox. OAuth tokens and API keys never enter the guest; the agent only ever sees the specific `/tools/` endpoints its policy grants, and the project's own definition files (`agents/`, `skills/`, `events/`, `plugins/`, and `ansi.toml`) are bind-mounted read-only inside `/workspace` by default so an agent cannot grant itself new capabilities. You don't need a human or a classifier to guess whether a command is trying to steal a secret, rewrite its own policy, or phone home when neither the secret, write access, nor the network exists in its namespace.

There is still one issue: when Session A and Session B share a single Linux VM for speed, how do you keep Session A from snooping on Session B's files, tools, or children?

Plan 9's answer is almost embarrassingly simple: **unlisted roots + unguessable names**. On the private VM socket, the root directory refuses `readdir`. Each Bubblewrap session is handed only its own `p-<uuid>` actor name and bind-mounted inside that subtree. A guest cannot list sibling actors, cannot climb out via `..`, and cannot reach host mounts.

---

## III - Attaching Remote Resources for Free

Plan 9's third idea is the one that may look most futuristic: location transparency.

Think about what just happened when the agent ran `/tools/linear/list_issues`: the Bash process sat inside an offline Linux VM with no TCP stack and no credentials, yet it talked to a remote SaaS API by invoking a local path backed by 9P. The 9P server on the host bridged the boundary transparently.

Because `9P` is transport-agnostic, location transparency works in both directions without teaching the model a single new concept — the CLI (`ansi --connect`), editor ACP clients, and the Python SDK already talk to a remote `ansi runtime serve` over raw 9P without a separate application protocol.

In Plan 9, `import` mounted a directory from another machine straight into your local tree (`import gpubox /dev/cuda /dev/cuda`). In a `bash`-only agent harness, that same mechanism means attaching external compute or remote resources never requires installing SDKs inside the sandbox, punching holes in the VM firewall, copying API keys, or bloating the system prompt with new tool schemas:

* Need a beefy remote GPU box? Mount its `/tools/cuda/` into the session's namespace; the agent runs its commands the same way it runs local tools.
* Need a subagent running on a cloud microVM or CI cluster? Mount it under `/sessions/`; waiting for its answer is still `cat`.
* Need a human's local shell to borrow an agent's authenticated plugin without exporting tokens? Attach to the same 9P socket with a scoped lease.

Every credential stays pinned to the host that owns each service, and the model's interface never changes: one tool (`bash`), one `/` tree. (When you combine this with content-addressed context from [[blog/git-nix-bazel-for-prompts|Part 3]], your laptop, GPU server, and cloud runners collapse into a single federated operating system. We'll unpack how far that goes in Part 7.)

---

## Limitations

9P is obviously not the solution to everything. Here's where *"one tool, everything is a file"* showed its limits in practice:

1. **Filtered queries don't fit directories.** You can represent `journal/events/<id>` as a file and `journal/stream` as a tailing file, but a directory tree cannot naturally express *"give me the last 20 events for session X matching type Y."* So `ansi` kept one escape hatch: `journal/query`, a control file that accepts a JSON filter line and streams matching events back on the same open handle.
2. **Immediate command exits vs. transactional intent.** When an event-driven agent runs `/events/publish` (or adds a standing watch with `/mailbox/watch`), the command exits `0` immediately, so it *looks* like the effect fired. In reality, it only staged a proposal in memory that commits atomically if the turn succeeds (more on that in Part 5). Staged actions blur "this happened" and "this is staged to happen" unless the `help` text, `/events/pending`, and `/mailbox/watches` make it unmistakable.
3. **Raw 9P control files are ergonomic for machines, verbose for models.** Typing `exec 3<> ...; printf ... >&3; cat <&3` repeatedly wastes tokens and invites Bash quoting mistakes. Early `ansi` (`v0.1.0`) patched over that with hand-written Bash wrappers (`call`, `context`); in `ansi-namespace-v1` we pushed the idea to its conclusion. Raw 9P control files stay underneath (`.actions/`, `/sessions/new`, `/sessions/<id>/ctl`) for frontends and direct 9P clients, while every model-facing action (`/tools/*`, `/sessions/*`, `/context/*`, `/events/*`, `/mailbox/*`) is projected as a generated executable stub (`#!/run/ansi-invoke`) with schema-derived flags, `--help`, and typo hints. Pure 9P is the substrate, not the syntax the model should have to type.
4. **The RL-training trade-off (`bash` vs. native `edit`).** Frontier coding models are heavily RL-trained on structured `read`/`edit`/`grep` tool schemas, so forcing *all* file edits through `bash` (`sed`, `python3`, heredocs) trades a bit of RL-tuned edit ergonomics for zero schema bloat, universal Unix composability, and rock-solid KV cache stability. However, (1) more recent models seem to naturally use heredocs and python to edit files (2) models are extensively trained on Unix pipelines (`rg`, `jq`, `git`, `ast-grep`), so the gap is narrower than you'd expect. Thin shell helpers close most of the rest.

---

## Takeaway

Looking back at the whole stack side-by-side, almost every "feature" of `ansi` turned out to be a side effect of three Plan 9 ideas:

| Plan 9 Principle | Modern Harness Problem | What Collapsed in `ansi` |
| :---- | :---- | :---- |
| **Synthetic files over `9P`** | Tool/MCP bloat, giant API blobs, subagent polling and orchestration tools. | **One tool (`bash`).** Executable `/tools/` + `jq` keeps 180 KB on disk; `/sessions/` makes waiting `cat`. |
| **Private namespaces (`factotum`)** | Per-command `[Allow / Deny]` modals, auto-approval classifiers, or `--dangerously-skip-permissions`. | Zero-network VM + host-only secrets + non-listable 9P root (`p-<uuid>` capability mount). |
| **Location transparency (`import`)** | Brittle SDKs, sandbox firewall holes, and credential sprawl across machines. | Remote SaaS, GPU boxes, or cloud agents mount into `/` over 9P with zero new model tools. |

No one will be surprised that you can do plenty with `bash`. Other harnesses have taken that path. But I was surprised by what happened to the harness itself: once you treat an agent as a native citizen of Plan 9 and use a virtual filesystem as the single boundary, tool discovery, MCP output filtering, subagent orchestration, secret isolation, and remote mounting all collapse into one small abstraction.

[[blog/verbosity-is-about-trust|Part 2: Verbosity Is About Trust]] is a tad lighter. We look at what happens to the human interface once safety lives at that zero-network VM boundary.

---

*I am Rémi Louf, CEO of [dottxt](https://dottxt.ai). Follow [@remilouf](https://x.com/remilouf) / [@dottxtai](https://x.com/dottxtai) for our work on reliable agent systems.*
