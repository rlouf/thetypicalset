---
title: "Stop Staring at Diffs: Quiet CLIs and Co-Driving an Agent's Shell"
date: 2026-12-04
tags:
  - advent-of-harnesses
---

*The Advent of Harnesses — **Part 2 of 7** (Dec 4)*
*1. [Plan 9 & One Tool](./one-tool-everything-is-a-file) · 2. **Co-Driving a Shell** · 3. [Git, Nix, and Bazel for Prompts](./git-nix-bazel-for-prompts) · 4. [Context as Virtual Memory](./context-as-virtual-memory) · 5. [An Agent Is a Session](./an-agent-is-a-session) · 6. [Self-Evolving Agents](./self-evolving-agents-without-vibes) · 7. [What Comes After the Harness?](./what-comes-after-the-harness) · Bonus: [Formal Verification](./formally-verifying-an-agent-runtime)*

---

Open almost any coding agent in your terminal today and it takes over the screen. It streams every `Read` and `Grep`, scrolls walls of diffs faster than you can actually read them, and interrupts you every ten seconds with `[Allow / Deny]`.

That happens because today's agents put safety in the UI. When an agent runs directly on your laptop with access to `~/.ssh`, environment secrets, and the internet, your eyeballs are the firewall. The TUI has to show you every command and every diff because nothing else is stopping it.

In [Part 1](./one-tool-everything-is-a-file), we moved that boundary out of the UI and into a zero-network Linux VM with a Plan 9 namespace. Once the VM is the firewall, the terminal doesn't need to be one.

We don't stare at `cc` or `cargo test` printing every instruction. We let them run quietly, check the diff or log when they finish, and attach live (`gdb -p`) only when something gets stuck. That same idea works for an agent: keep the CLI quiet for the 95% of turns that don't need you, and let you step directly into its live shell for the 5% that do.

---

## First, Compress the CLI Until Only Signal Survives

In `ansi`, the CLI refuses to hijack your terminal. There is no alternate-screen takeover, no scrolling river of colored diffs, and no `[Allow / Deny]` modals.

While an agent turn is running, the live presentation caps everything the model is doing to a **five-row transient activity stack** (`MAX_TRANSIENT_ACTIVITY_ROWS = 5`) on `stderr` — a heartbeat, not a movie:

```console
$ cargo test 2>&1 | ansi 'Fix the failing parser tests'
  … 4 earlier actions
  ✓ ran · $ rg escaped_quote crates/parser · 1s
  ✓ ran · $ cargo test escaped_quote · 3s
  ◌ thinking · 2s
```

Older completed commands fold into `… N earlier actions` so a 30-step turn can never blow away your scrollback. If you actually want to peek at the full text of a long running command, pressing `Tab` expands it once; otherwise it stays out of your way.

When the turn finishes, the transient stack disappears completely. What stays behind depends on how you invoked it:

* **In a pipeline**, `stdout` gets **only the final answer**, while progress stays on `stderr` (`crates/ui/src/terminal/shell.rs`). That means `ansi` composes like `rg` or `jq` (`git diff | ansi 'Review this change' > review.md`).
* **In an interactive session**, you get the answer and a **single-line receipt**:

```console
Fixed escaped delimiters and added a regression test.
✓ 7 steps · 3 files edited · 9 commands passed · 14s · /show 12 for details
```

If you want the play-by-play, `/show 12` (or `ansi sessions show SESSION --turn 12`) replays the durable journal on demand, and `git diff` is already sitting in your terminal. Inspection is opt-in, like reading a log.

### The Catch

Compressing forty tool calls down to five lines and a one-line receipt raises two hard questions:

1. **Trust:** You cannot hide commands behind a short status line if the agent runs directly on your laptop. Hiding `bash` without a sandbox is just `--dangerously-skip-permissions` with cleaner output. Compressing the UI forces execution safety out of the UI and into the zero-network Linux VM from [Part 1](./one-tool-everything-is-a-file).
2. **Control:** Once you drop the modal TUI and seal the agent inside a zero-network VM, what happens on the 5% of turns when it gets stuck?

Every remote or containerized sandbox hits this wall. The agent runs safely with zero permission prompts until it hits an interactive CLI (`git rebase -i`, `cargo insta review`, `gdb`, `psql`) or gets stuck on a 500-line test failure. At that point, your only choices are coaching it slowly over five turns of chat or killing the container and losing its shell state.

Compressing the UI handles the 95% of turns where the agent works fine. For the other 5%, you need the Unix counterpart: don't single-step, attach.

---

## Step 2: Co-Driving the Live Shell (`ansi attach --shell`)

In `ansi`, every session owns a single persistent Bash process inside a Bubblewrap namespace inside the zero-network Linux VM (`vfkit` on Apple Silicon macOS, QEMU/KVM on Linux). Working directory, shell functions, and unexported shell variables persist across tool calls and turns.

Instead of choosing between modal babysitting on your host and a sealed container, `ansi` gives you the agent equivalent of `gdb -p`:

> **Let the agent run quietly inside a zero-network Linux VM with a compact CLI. When you want to step in, attach directly to its live Bash process (`ansi attach --shell`), fix the snag in ten seconds, and hand control back with `Ctrl-]`.**

Here is what changes once the UI stops acting as a firewall:

| Friction in Today's Agents | Today's Paradigm | Quiet CLI + Co-Driving a VM Shell |
|---|---|---|
| **Attention & terminal UI** | Fullscreen TUI hijacks scrollback, streams walls of diffs and tool calls you can't audit at 80 tok/s. | Capped 5-row transient heartbeat (`Tab` to peek) → clean `stdout` + 1-line receipt; `/show` and `git diff` on demand. |
| **Permission prompts vs. YOLO** | Click *Allow* 40 times, or run YOLO on your host machine with ambient access to secrets and network. | Zero prompts **and** zero YOLO risk — safety lives at the zero-network VM boundary, so you only step in when *you want to*, not to babysit `grep`. |
| **Coaching an agent out of a ditch** | Burn 5 turns and 25k tokens typing *"no, check `/tmp/out`… no, run with `RUST_LOG=trace`…"* while the model loops. | Step in for 10 seconds with your own muscle memory (`less`, `vim`, tab-completion), fix the snag, hit `Ctrl-]`. Done. |
| **"Works in my shell, fails in the agent's"** | Your login terminal has your dotfiles, Homebrew shims, and env vars; the agent runs in a stripped shell or container. | You land in **literally the same PID, Bubblewrap namespace, `cwd`, and unexported variables** the agent is using. Zero environment mismatch. |
| **Interactive tools LLMs choke on** | `git rebase -i`, `cargo insta review`, `gdb`/`pdb`, `psql`, and TUI tools hang or require brittle non-interactive flags. | Let the agent do 90% of the work, attach for the 10-second interactive step, press `Ctrl-]`, and let it finish. |
| **Context window pollution** | Asking the agent to run 8 exploratory commands so *you* can inspect state dumps thousands of noisy tokens straight into its prompt. | Your exploratory keystrokes inside `attach --shell` stay **completely out of the model's context**. You explore freely; the prompt stays pristine. |
| **Intervening in background / IDE runs** | When a background or cloud agent goes sideways, your only lever is `kill` (destroying its shell state) or waiting. | Attach to any live background or Zed/ACP session cleanly at the next command boundary, inspect `/tmp` and state, clean up, and hand it back. |

![[blog/img/advent-02a-codriving-shell.png]]
*Fig 2A — Twelve modal approval gates and a scrolling diff TUI vs. a quiet 5-line heartbeat inside a zero-network VM, a 10-second `attach --shell` human takeover on the same live PTY, and the automatic `Unowned` safety brake on disconnect.*

> **[VIDEO PLACEHOLDER — Clip B0 (existing `E07-TakeOverTheShell`): "Same Shell, Same State" (~25s)]**
> - Fast 25-second proof of the mechanism: agent sets an unexported variable inside its persistent VM Bash, user runs `ansi attach --shell`, sees the variable, sets `REVIEWED=1`, hits `Ctrl-]`, and watches the agent read `REVIEWED=1` immediately.

---

## Walkthrough: The 10-Second Assist

Suppose you kicked off a background refactor (`ansi spawn --name parser-fix 'Update escaped delimiter snapshots and fix tests'`). Glancing at `ansi attach parser-fix`, you see the five-row heartbeat stall on a noisy snapshot diff — the exact moment where coaching an LLM through chat prose burns four turns and 15,000 tokens.

Instead of explaining in English what your fingers already know how to do, you attach to the live shell:

```console
$ ansi attach --shell parser-fix
```

Control transfers cleanly **at the next command boundary** (waiting for any running command to finish rather than killing it). Suddenly you are sitting inside the exact same Bash process the agent was typing into two seconds ago:

```console
# Literally the agent's live VM Bash — same cwd, same unexported variables:
/workspace/parser$ pwd
/workspace/parser
/workspace/parser$ echo "$FAILING_CASE"
escaped_quote

# Use human tools at human speed (pagers, interactive review, quick probes)
# without polluting a single token of the agent's context window:
/workspace/parser$ cargo test escaped_quote -- --nocapture | less
/workspace/parser$ cargo insta review
/workspace/parser$ REVIEWED=1

# Hand the keyboard cleanly back at the next prompt boundary:
# (press Ctrl-])
[detached — control returned to agent]
```

Now the agent resumes right where you left it — still in `/workspace/parser`, with your accepted snapshots on disk and `$REVIEWED=1` sitting in its live shell — and finishes the turn in one clean step.

And if you inspect the turn afterward with `ansi sessions show parser-fix --last`, **none of your exploratory `less` or interactive keystrokes appear in the model's prompt.** Zero wasted tokens, zero context drift.

> **[VIDEO PLACEHOLDER — Clip B1 (`17_ten_second_assist`): "The 10-Second Assist — Zero Context Pollution" (~45s, split-pane)]**
> - **Left pane (`ansi attach parser-fix`):** Background agent running quietly with the compact 5-row heartbeat (zero permission prompts) hits an interactive snapshot review (`cargo insta review`) / noisy 500-line failure.
> - **Right pane:** User runs `ansi attach --shell parser-fix`, verifies `pwd` and `$FAILING_CASE` match the agent's live shell, pipes into `less` + approves snapshots interactively, sets `REVIEWED=1`, and presses `Ctrl-]`.
> - **Payoff beat:** Left pane immediately resumes in the same shell with the updated state and finishes cleanly; quick flash of `ansi sessions show parser-fix --last` proving **0 tokens** of human exploration entered the model's prompt.

---

## Why "Just Attach a PTY" Is Tricky

Anyone who has dealt with `ptrace` or controlling-terminal handoffs (`tcsetpgrp`) knows how fast "just share one live process" stops being a 20-line hack. Consider the races between an autonomous executor and a human terminal:

* The agent queues another Bash command while you are waiting for the current command to finish so you can attach.
* You hit `Ctrl-C` to interrupt a slow `cargo test` inside the shell. That should stop the command, not detach you.
* Your terminal crashes, SSH drops, or your laptop sleeps halfway through typing an incomplete command. Control must not silently snap back to the agent.
* A delayed agent command arrives over `vsock` after you have already taken over.

Handling all four took 228 lines of pure Rust (`crates/host/src/namespace/shell_backend/ownership.rs`) with no I/O in the core state machine: a monotonic clock, a monotonically increasing `Generation(u64)`, and three owners (`Executor`, `Frontend`, and **`Unowned`**):

```mermaid
stateDiagram-v2
    [*] --> Executor
    Executor --> Attaching: claim() [gen++]
    Attaching --> Attached: guest ack
    Attached --> Detaching: Ctrl-] (RequestDetach)
    Detaching --> Executor: guest ack [gen++]

    Attaching --> Unowned: disconnect / lease expired
    Attached --> Unowned: disconnect / lease expired (15s)
    Detaching --> Unowned: disconnect / lease expired

    Unowned --> Attaching: reconnect & claim() [gen++]
```

Three small invariants make co-driving safe enough to actually trust:

1. **Claim *before* waiting (fenced generations):** `ansi attach --shell` claims a lease and bumps `generation` *before* waiting for the current command to finish. Every queued agent command checks its generation both **after** acquiring the host execution lock *and* **again inside the Linux guest** at dequeue — so nothing can sneak in ahead of you or race you mid-session.
2. **`Ctrl-]` and `Ctrl-C` are strictly separate:** Just like `telnet`, `Ctrl-C` interrupts a running foreground command inside the guest like a normal shell. `Ctrl-]` requests handoff back to the agent and waits for Bash's next prompt boundary, so the agent never inherits a half-busy terminal.
3. **Fail safe to `Unowned`, never auto-return to the agent:** Every human terminal lease carries a 15-second heartbeat (`LEASE_DURATION`). If your terminal closes, SSH drops, or the lease expires, ownership transitions to **`Unowned`** rather than snapping back to `Executor`:
   * The agent pauses safely instead of firing commands on top of whatever half-finished state your crashed terminal left behind.
   * **Bash stays alive** inside the VM (and other sessions keep running uninterrupted).
   * Reconnecting with `ansi attach --shell SESSION` puts you right back where you dropped off; `Ctrl-]` deliberately returns control once you've checked the coast is clear.

---

## Where the Metaphor Bends

Compressing the CLI and co-driving a live shell introduce four real trade-offs:

1. **Zero context pollution cuts both ways.** Because your keystrokes inside `attach --shell` stay out of the model's prompt, the agent only sees what changed in the environment: files on disk, accepted snapshots, `cwd`, or shell variables like `REVIEWED=1`. If you figure something out in `less` without writing it down or telling the agent in a follow-up, it won't know.
2. **Quiet live status assumes post-hoc review.** Without diffs scrolling live, you review work at the boundary (`git diff`, `/show`, or staged worktree review for background runs) instead of vetoing edits line by line mid-flight. If an agent wanders into the wrong directory, you rely on the five-row heartbeat or `Tab` to catch it early.
3. **Safety beats liveness when a terminal drops.** Moving to `Unowned` on disconnect is the right safety invariant, and only one frontend can hold a shell lease at a time. The cost is that a forgotten detached terminal leaves the agent paused until someone reconnects and presses `Ctrl-]`.
4. **Terminal forwarding is unforgiving.** Running `vim`, `less`, or `cargo insta review` across a host/VM PTY bridge means propagating raw mode, `SIGWINCH` resizes, and signal boundaries faithfully across the wire. One missed resize or leaked escape sequence breaks the shell.

---

## Takeaway

Compressing the CLI wasn't an aesthetic preference. It forced the human-in-the-loop model back to three ideas computing already settled fifty years ago:

| Classic Computing Idea | Modern Agent Friction | What Changed in `ansi` |
|---|---|---|
| **OS-level isolation (MMU / processes)** | `[Allow / Deny]` modal fatigue vs. `--dangerously-skip-permissions`. | Zero-network Linux VM boundary — safety leaves the UI. |
| **Unix Rule of Silence (`stderr` progress, clean `stdout`)** | Fullscreen TUIs scrolling walls of diffs and tool calls. | 5-row transient heartbeat (`Tab` to peek) → pipeable `stdout` + 1-line receipt + `/show` on demand. |
| **Attach on demand (`gdb -p`, Lisp frames, `telnet` `Ctrl-]`)** | Sealed sandboxes (coach through glass or `kill` and lose state). | `ansi attach --shell` on the live Bash PID, zero context pollution, fenced `ownership.rs` + `Unowned` brake. |

Once you stop staring at every instruction an agent executes, you let it cruise quietly for the 95% of turns that don't need you, take the wheel with `ansi attach --shell` for the 5% where human speed or interactive tools win, and hand it back with `Ctrl-]`.

There is one promise we quietly relied on in Step 1: you only feel comfortable compressing forty tool calls down to a single line (`✓ 7 steps · /show 12 for details`) if the durable record underneath is complete, reproducible, and verifiable. In [**Part 3: Git, Nix, and Bazel for Prompts**](./git-nix-bazel-for-prompts), we drop below the shell and filesystem into the hermetic BLAKE3 build graph underneath every turn.
