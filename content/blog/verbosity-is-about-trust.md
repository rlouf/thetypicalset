---
title: "Verbosity Is About Trust"
date: 2026-12-04
tags:
  - advent-of-harnesses
---

*The Advent of Harnesses — **Part 2 of 7** (Dec 4) · Previous: [[blog/one-tool-everything-is-a-file|Everything Is a File]] · Next: [[blog/git-nix-bazel-for-prompts|Git, Nix, and Bazel for Prompts]]*

---

Open almost any coding agent in your terminal today and it takes over the screen. It streams every `Read` and `Grep`, scrolls walls of diffs faster than you can actually read them, and interrupts you every ten seconds with `[Allow / Deny]` when you don't use auto mode.

[[ui-verbosity-compensates-for-missing-isolation|That verbosity is about trust]]. Today's agents put safety in the UI: when an agent runs directly on your laptop with access to `~/.ssh`, environment secrets, and the internet, your eyeballs are the firewall. The TUI has to show you every command and every diff because nothing else is stopping it.

Computing has been here before, every time isolation lagged behind capability. On 1960s mainframes before hardware memory protection, operators stared at *blinkenlights* (rows of register and address lamps) with a finger near the `HALT` switch, ready to kill a runaway job before it overwrote core memory. The same reflex moved onto screens: ops teams babysat scrolling batch consoles and live `tail -f` deploys ready to hit `Ctrl-C`, while pre-sandbox desktop firewalls and Windows Vista's UAC threw `[Allow / Deny]` modals at every socket and privileged call until approval fatigue trained everyone to click through blindly. These interfaces went quiet when the boundary moved down into hardware and the OS: MMUs, process isolation, and real sandboxes.

That's why we don't stare at `cc` or `cargo test` printing nowadays. We let them run quietly, check the diff or log when they finish, and attach live (`gdb -p`) only when something gets stuck. That same idea can work for agents: keep the CLI quiet for the 95% of turns that don't need you, and let you step directly into its live shell for the 5% that do.

In [[blog/one-tool-everything-is-a-file|Part 1]], we explained how we moved agents into a zero-network Linux VM with a Plan 9 namespace. A nice side-effect is that it frees you from having to stare at your terminal.

---

## Compress the CLI Until Only Signal Survives

In `ansi`, the CLI does not hijack your terminal. While an agent turn is running, the live presentation caps everything the model is doing to a **five-row transient activity stack** (`MAX_TRANSIENT_ACTIVITY_ROWS = 5`) on `stderr`:

![[blog/img/advent-02a-quiet-cli.mp4]]

Older completed commands fold into `… N earlier actions` so a 30-step turn can never blow away your scrollback. If you actually want to peek at the full text of a long running command, pressing `Tab` expands it once; otherwise it stays out of your way.

When the turn finishes, the transient stack disappears completely. What stays behind depends on how you invoked it:

* **In a pipeline**, `stdout` gets **only the final answer**, while progress stays on `stderr` (`crates/ui/src/terminal/shell.rs`). That means `ansi` composes like `rg` or `jq` (`git diff | ansi 'Review this change' > review.md`).
* **In an interactive session**, you get the answer and a **single-line receipt**:

```console
Fixed escaped delimiters and added a regression test.
✓ 7 steps · 3 files edited · 9 commands passed · 14s · /show 12 for details
```

If you want the play-by-play, `/show 12` (or `ansi show SESSION --turn 12`) replays the durable journal on demand, and `git diff` is already sitting in your terminal. Inspection is opt-in, like reading a log.

### The Catch

You could do that without the `ansi` machinery, nothing special here. But compressing forty tool calls down to five lines hits two roadblocks:

1. **Trust:** You cannot hide commands behind a short status line if the agent runs directly on your laptop. Hiding `bash` without a sandbox is just `--dangerously-skip-permissions`. Compressing the UI forces [[safety-lives-in-the-namespace|execution safety out of the UI]] and into the zero-network Linux VM from [[blog/one-tool-everything-is-a-file|Part 1]].
2. **Control:** Once you drop the modal TUI and seal the agent inside a zero-network VM, what happens on the 5% of turns when it gets stuck?

Every remote or containerized sandbox hits the control wall. The agent runs safely with zero permission prompts until it hits an interactive CLI (`git rebase -i`, `cargo insta review`, `gdb`, `psql`) or gets stuck on a 500-line test failure. At that point, your only choices are coaching it slowly over five turns of chat or killing the container and losing its shell state.

To solve this you need the Unix counterpart: [[attach-dont-single-step-agents|don't single-step, attach]].

---

## Co-Driving the Live Shell (`ansi attach --shell`)

In `ansi`, every session owns a single persistent Bash process. Working directory, shell functions, and unexported shell variables persist across tool calls and turns.

Instead of choosing between babysitting on your host and a sealed container, `ansi` gives you the agent equivalent of `gdb -p`. When you want to step in, you can attach directly to its live Bash process (`ansi attach --shell`), fix the snag, and hand control back with `Ctrl-]`.

![[blog/img/advent-02a-codriving-shell.png]]

*Fig 2A — Twelve modal approval gates and a scrolling diff TUI vs. a quiet 5-line heartbeat inside a zero-network VM, a 10-second `attach --shell` human takeover on the same live PTY, and the automatic `Unowned` safety brake on disconnect.*

![[blog/img/advent-02b-same-shell.mp4]]

---

## Walkthrough

Suppose you kicked off a background refactor (`ansi spawn --name parser-fix 'Update escaped delimiter snapshots and fix tests'`). Glancing at `ansi attach parser-fix`, you see the five-row heartbeat stall on a noisy snapshot diff.

Instead of explaining in English what your fingers already know how to do, you attach to the live shell:

```console
$ ansi attach --shell parser-fix
```

Suddenly you are sitting inside the exact same Bash process the agent was typing into two seconds ago:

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

# Hand the keyboard cleanly back at the next prompt boundary:
# (press Ctrl-])
[detached — control returned to agent]
```

Now the agent resumes right where you left it, still in `/workspace/parser`, with your accepted snapshots on disk and finishes the turn in one clean step.

![[blog/img/advent-02c-ten-second-assist.mp4]]

---

## If Only It Could Be "Just Attach a PTY"

Anyone who has dealt with `ptrace` knows how fast "just share one live process" gets tricky. Consider the possible races between an autonomous executor and a human terminal:

* The agent queues another Bash command while you are waiting for the current command to finish so you can attach.
* You hit `Ctrl-C` to interrupt a slow `cargo test` inside the shell. That should stop the command, not detach you.
* Your terminal crashes, SSH drops, or your laptop sleeps halfway through typing an incomplete command.
* A delayed agent command arrives over `vsock` after you have already taken over.

These required special handling:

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

1. **Claim *before* waiting (fenced generations):** `ansi attach --shell` claims a lease and bumps `generation` *before* waiting for the current command to finish. Every queued agent command checks its generation both after acquiring the host execution lock *and* again inside the Linux guest at dequeue so nothing can sneak in ahead of you or race you mid-session.
2. **`Ctrl-]` and `Ctrl-C` are strictly separate:** Just like `telnet`, `Ctrl-C` interrupts a running foreground command inside the guest like a normal shell. `Ctrl-]` requests handoff back to the agent and waits for Bash's next prompt boundary, so the agent never inherits a half-busy terminal.
3. **Fail safe to `Unowned`, never auto-return to the agent:** Every human terminal lease carries a 15-second heartbeat (`LEASE_DURATION`). If your terminal closes, SSH drops, or the lease expires, ownership transitions to **`Unowned`** rather than snapping back to `Executor`:
   * The agent pauses safely instead of firing commands on top of whatever half-finished state your crashed terminal left behind.
   * Bash stays alive inside the VM (and other sessions keep running uninterrupted).
   * Reconnecting with `ansi attach --shell SESSION` puts you right back where you dropped off; `Ctrl-]` deliberately returns control once you've checked the coast is clear.

---

## Limitations

Compressing the CLI and co-driving a live shell introduce four real trade-offs:

1. **Zero context pollution cuts both ways.** Because your keystrokes inside `attach --shell` stay out of the model's prompt, the agent only sees what changed in the environment: files on disk, accepted snapshots, `cwd`, or shell variables. If you figure something out in `less` without writing it down or telling the agent in a follow-up, it won't know.
2. **Quiet live status assumes post-hoc review.** Without diffs scrolling live, you review work at the boundary (`git diff`, `/show`, or staged worktree review for background runs) instead of vetoing edits line by line mid-flight.
3. **Safety beats liveness when a terminal drops.** Moving to `Unowned` on disconnect is the right safety invariant, and only one frontend can hold a shell lease at a time. The cost is that a forgotten detached terminal leaves the agent paused until someone reconnects and presses `Ctrl-]`.
4. **Terminal forwarding is unforgiving.** Running `vim`, `less`, or `cargo insta review` across a host/VM PTY bridge is not trivial and requires careful handling.

---

## Takeaway

Let's be honest, I didn't come to this thanks to my knowledge of computer history. Compressing the CLI started as an aesthetic preference, and attaching on demand became a necessity. But it's always good to remind ourselves: nothing new under the sun, the problems of yesterday are the problems of tomorrow.

There is still one element missing, though. Compressing forty tool calls down to a single line (`✓ 7 steps · /show 12 for details`) is only viable if the durable record underneath is complete, reproducible, and verifiable. In [[blog/git-nix-bazel-for-prompts|Part 3: Git, Nix, and Bazel for Prompts]], we drop below the shell and filesystem and look into how `ansi` handles prompts and conversation traces.

---

*I am Rémi Louf, CEO of [dottxt](https://dottxt.ai). Follow [@remilouf](https://x.com/remilouf) / [@dottxtai](https://x.com/dottxtai) for our work on reliable agent systems.*
