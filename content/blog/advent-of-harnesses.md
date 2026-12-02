---
title: "The Advent of Harnesses: Sixty Years of Computing, Reborn for Agents"
date: 2026-12-23
tags:
  - advent-of-harnesses
---

Every operating system was shaped by its user. Unix was built for programmers on teletypes, so it gave them text streams, pipes, and small composable tools. macOS and Windows were built for humans with mice, so they gave us windows, menus, and click-through dialogs. Plan 9 pushed Unix toward a networked, text-first ideal that humans rejected in favor of GUIs.

Now we have a new kind of user. An LLM lives in text, has finite working RAM, never touches a mouse, and degrades under UI chrome and schema bloat. The operating-system primitives have to be bent around those constraints.

Every week in 2026, someone ships a new framework to solve a "new" agent problem: MCP tool bloat, scrolling diff TUIs, silent KV-cache misses, compaction amnesia, brittle background workflows, vibes-based self-editing. Almost none of these problems are new. LLMs are giving classic systems ideas their second act.

*The Advent of Harnesses* is a seven-part engineering notebook (plus a formal-verification deep dive) from building `ansi`, an experimental Rust agent runtime. Instead of bolting JSON-RPC middleware onto a human OS, we rebuilt the harness out of sixty years of operating-system, compiler, and distributed-systems primitives—and documented where each metaphor breaks down.

## Sixty Years of Systems Ideas, One Agent Stack

| Era & Classic Idea | Modern Agent Pain | Where We Test It |
|---|---|---|
| **1961 · Virtual Memory** *(Atlas / Multics — page tables, `mlock`, demand paging)* | Compaction amnesia & context anxiety | [**Part 4: Context as Virtual Memory**](./context-as-virtual-memory) *(Dec 10)* |
| **1970s · Unix Rule of Silence, `gdb -p` & `telnet` `Ctrl-]`** | Fullscreen diff TUIs & `[Allow / Deny]` fatigue | [**Part 2: Verbosity Is About Trust**](./verbosity-is-about-trust) *(Dec 4)* |
| **1986 · Erlang/OTP Actors & Transactional Outbox** | Interactive CLIs split from rigid workflow DAGs | [**Part 5: An Agent Is a Session**](./an-agent-is-a-session) *(Dec 15)* |
| **1992 · Plan 9** *(`9P2000.L`, `factotum`, `import`)* | 40 MCP tool schemas, secret sprawl & duplicate IPC | [**Part 1: One Tool, Everything Is a File**](./one-tool-everything-is-a-file) *(Dec 1)* |
| **2005 · Git, Nix & Bazel** *(Merkle DAGs & hermetic builds)* | Mutable `messages = []`, silent KV-cache busts & log drift | [**Part 3: Git, Nix, and Bazel for Prompts**](./git-nix-bazel-for-prompts) *(Dec 8)* |
| **1990s–2010s · PGO & SRE "Runbooks Into Code"** | 14,000-token superstitious `CLAUDE.md` loops | [**Part 6: Self-Evolving Agents Without Vibes**](./self-evolving-agents-without-vibes) *(Dec 17)* |
| **2014 · AWS + TLA+ & CBMC Model Checking** | 3-fault crash, lease & laptop-sleep deadlocks | [**Bonus: Formal Verification**](./formally-verifying-an-agent-runtime) |
| **1994–2026 · Acme, Tracing JITs & Capability Typing (`dotctrl`)** | Chat-box ceilings, re-solving hot loops & *"will not"* guardrails | [**Part 7: What Comes After the Harness?**](./what-comes-after-the-harness) *(Dec 22)* |

Models will keep getting smarter every six months. Good operating-system primitives outlast every model generation.

Start at the beginning with [**Part 1: One Tool, Everything Is a File**](./one-tool-everything-is-a-file).
