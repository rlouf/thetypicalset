---
title: "We Formally Verified Our Agent Runtime With TLA+ and Kani — Here Are the 5 Bugs It Found"
date: 2026-12-16
tags:
  - advent-of-harnesses
---

*The Advent of Harnesses — **Bonus Deep Dive***
*1. [Plan 9 & One Tool](./one-tool-everything-is-a-file) · 2. [Verbosity Is About Trust](./verbosity-is-about-trust) · 3. [Git, Nix, and Bazel for Prompts](./git-nix-bazel-for-prompts) · 4. [Context as Virtual Memory](./context-as-virtual-memory) · 5. [An Agent Is a Session](./an-agent-is-a-session) · 6. [Self-Evolving Agents](./self-evolving-agents-without-vibes) · 7. [What Comes After the Harness?](./what-comes-after-the-harness) · **Bonus: Formal Verification***

---

Almost every "durable agent" runtime ships with the same test suite: a few happy-path integration tests, a mocked network timeout, and a note in the README saying crashes and retries are handled.

Then your laptop sleeps halfway through a turn, or a lease expires at the millisecond a user hits `Ctrl-C`, and the session deadlocks permanently—or runs an interactive turn twice.

In [Part 5](./an-agent-is-a-session), we put interactive CLI turns, background cron jobs, exclusion locks, durable waits, and webhook deliveries inside one SQLite state machine (`ansi-dispatch`). Concurrency protocols like that resist unit tests because the real bugs live in **3-fault interleavings** nobody thinks to write down.

Most engineers hear "formal verification" and picture PhDs spending five years proving a microkernel in Coq. In 2014, Chris Newcombe and his team at AWS showed the practical version in *How Amazon Web Services Uses Formal Methods*: a 200-line TLA+ model of a core protocol catches multi-fault bugs in days, before production traffic ever hits them.

If your agent runtime has leases, retries, cancellations, and exclusion locks, you are building a distributed system—even when it runs on one laptop in SQLite.

So we applied three layers of verification—**Kani (Rust CBMC), exhaustive finite-domain tests, and TLA+ (TLC)**—to `ansi`'s core runtime (`tests/verification/README.md`). They found **five real bugs** on `main` that had already passed our full test suite.

---

## The Three Tiers: Picking the Right Hammer for Each Layer

Formal verification fails when you throw one heavyweight solver at an entire application. Instead, `ansi` uses three distinct tiers, each strictly where it decides the exact question at hand:

| Layer | Typical Agent Harness | `ansi` Verification Stack |
|---|---|---|
| **Hash & state-machine math** | A handful of example unit tests | **15 Kani CBMC proofs** checking every input, overflow, and panic within bounds |
| **Parsers, globs, 9P confinement** | Spot-checked edge cases | **Exhaustive enumeration** (5.8M glob pairs vs. CPython `fnmatch`, 7,381 BLAKE3 histories, full 9P tree induction) |
| **Crash / lease / cancel races** | Pray and patch after production hangs | **TLA+ (`Dispatch.tla`)** exploring 460k–3.9M distinct states across crashes, stalls, cancellations & lock suspensions |
| **Honest boundaries** | Vague "battle-tested" claims | Explicit *"What is NOT verified"* inventory right beside the proofs |

```mermaid
flowchart TB
    T1["Tier 1: Kani (Rust CBMC) — 15 Proofs (~20 min)\nEvery input, overflow & panic in pure functions\n(b3: hex round-trip, state transitions, retry backoff bounds)"]
    T2["Tier 2: Exhaustive Tests (in cargo test CI)\nComplete finite-domain proofs where CBMC hit solver limits\n(5.8M glob pairs, 7,381 BLAKE3 journals, 9P actor confinement)"]
    T3["Tier 3: TLA+ / TLC (Dispatch.tla) — 460k to 3.9M States (~3–6 min)\nMulti-step concurrency & liveness across SQLite IMMEDIATE txns\n(leases, crashes, cancellations, locks, durable waits)"]

    T1 --> T2 --> T3
```

* **Tier 1 — Kani (`tests/verification/kani.sh`):** Lives beside the Rust code in `cfg(kani)` `proofs.rs` modules (`crates/substrate/src/hash/proofs.rs`, `crates/dispatch/src/state/proofs.rs`). Proves 15 properties including: every `b3:` address has **one and only one** valid lowercase-hex spelling, `validate_transition` matches `can_transition`'s table exactly, every queue state reaches a terminal state in at most 3 edges, and retry backoff delays stay bounded in `[0, max]` for *any* conforming `powf` (even infinity).
* **Tier 2 — Exhaustive tests (run in ordinary `cargo test --workspace`):** Replaced Kani harnesses that exhausted the SAT solver. Highlights:
  * **5.8 million glob pairs** (every pattern ≤5 chars over `ac-![]*?` against every candidate ≤3 chars over `abc-]`) checked against CPython's `fnmatch._translate` — **0 mismatches**.
  * **7,381 real-BLAKE3 journal histories** (`crates/journal/tests/exhaustive.rs`) verifying that every swap, repeat, or drop of a `journal-v0` entry is caught.
  * **9P actor confinement by induction:** every tree of two actors, an alias, a host mount, and ≤2 directories under shadowing names proves one step inside an actor stays inside it — so no walk of *any* length escapes.
* **Tier 3 — TLA+ (`tests/verification/tla/Dispatch.tla`):** Models every SQLite `IMMEDIATE` transaction and host actor refresh step — and **every single TLA+ action cites the exact Rust file and line numbers it abstracts** (`coord:91`, `attempts:165-205`, `refresh:412-438`). Fifteen witness predicates verify the invariants aren't vacuous.

![[blog/img/advent-bonus-verification-pyramid.png]]
*Fig B1 — `ansi`'s three-tier verification pyramid (TLA+ / TLC, exhaustive CI tests, and Kani CBMC proofs) alongside the five shipping bugs caught on `main`.*

---

## Part A — The Three Concurrency Bugs (Caught by TLA+)

All five bugs below existed on `main` (commit `9cdb975`), passed every existing unit and integration test, and now carry permanent regression tests. The first three all lived in the exact same blind spot: what happens when a lease expires mid-turn.

### Bug 1: The Laptop-Sleep Deadlock
**What happened:** Close your laptop for 65 seconds while a turn is running.
1. The worker's 60-second lease expires while the laptop sleeps.
2. On wake, `renew_due_agents` sees renewal fail and calls `cancel_queue_item`. Because the expired claim row still exists in SQLite, Dispatch records only a *cancellation request* instead of finalizing cancellation.
3. Reconciliation then releases the expired claim and returns the queue item to `available`.
4. **The trap:** Claiming skips any `available` item with a cancellation request, while an unfinished `available` item blocks every later item in that session via head-of-line ordering. Its attempt stayed `running` forever. One laptop sleep bricked the session permanently.

### Bug 2: Zombie `running` Attempts
**What happened:** When a claim expired and another worker re-claimed the queue item, Dispatch started attempt `n+1`. But completion and failure only closed the attempt carrying the *current* claim token — leaving attempt `n` stuck in `running` forever beside it. Even after the turn finished cleanly, the session still reported itself as `running` indefinitely.

### Bug 3: `max_attempts = 1` Silently Bypassed Across Crashes
**What happened:** `RetryPolicy::max_attempts` was consulted *only* when an attempt explicitly failed. If a worker crashed or its lease expired and a fresh worker re-claimed the item, the retry budget was never checked — so **an interactive turn with `max_attempts = 1` silently re-ran after a crash.**

### The Unified Fix — And the Bonus Corner Case TLC Caught Immediately
We introduced `Dispatch::recover_next_abandoned_attempt` (`crates/dispatch/src/sqlite/abandoned.rs`), which closes the oldest `running` attempt no live claim holds — as `cancelled` (with its item) if cancellation was requested, otherwise as `failed` under the agent's retry policy (counting crashes against `max_attempts`). Claiming now skips any item with a live running attempt, starting refuses a second one, and the host actor runs recovery on every refresh.

Then we gave TLC one more fault budget, and it caught another corner case immediately: a claim that expired in the window between `claim` and `start_attempt`, leaving a cancellation request with neither a claim nor an attempt. The host refresh loop now finalizes those too, and TLC proves liveness (`Every item eventually terminal`) across lease stalls, cancellations, and crashes combined (`MC_live_host_crash`, `MC_live_host_cancel`).

> **[VIDEO PLACEHOLDER — Clip 6A (`18_tla_counterexample`): "Watching TLC Catch the Laptop-Sleep Deadlock" (~40s)]**
> - **Shot 1:** Run `tests/verification/tla/check.sh --quick` against the pre-fix spec — watch TLC print the exact 7-step counterexample trace in <5 seconds showing `exp=TRUE → HostRenewCancels → status="available" + cancel_req=TRUE` violating `EventuallyTerminal`.
> - **Shot 2:** Switch to the fixed spec with `recover_next_abandoned_attempt` — watch TLC explore 460,873 distinct states with 0 violations (`Model checking completed. No error has been found.`).

---

## Part B — Two Boundary Bugs (Spec Audit & 9P Codec Verification)

Formal modeling didn't just catch concurrency races inside SQLite — writing strict specs and exhaustive codec tests exposed two nasty bugs right at the system's boundaries.

### Bug 4: Delimiter Collision in Deterministic IDs (Found by Spec/Model Audit)
**What happened:** Queue item IDs joined the event ID and agent slug with `_` (`qi_<event_id>_<agent>`).
* Event `evt` routed to agent `a` produced **`qi_evt_a`**.
* A later event literally named `evt_a` created an unbound pending row also named **`qi_evt_a`**.

The second event was journaled cleanly, its pending queue row silently collided and dropped, and **it never ran.** Because the ID format is pinned by conformance vectors, `ingest_event` now explicitly refuses any ingress event ID that extends a retained ID by `_` (or is extended by one) with `DispatchError::IngressEventIdOverlaps`.

### Bug 5: The 19-Byte 4 GiB 9P DoS Allocation (Found by Codec Verification)
**What happened:** While building exhaustive codec tests for our vendored 9P serializer (`vendor/rs9p/src/serialize.rs`), we noticed the decoder trusted the 4-byte payload length header of a `Twrite` frame upfront — pre-allocating a `Vec` of that exact size *before* reading the payload bytes.

A malicious or buggy guest inside the VM could send a **19-byte `Twrite` frame claiming a `u32::MAX` payload**, forcing the host runtime to allocate **4 GiB of RAM** before hitting EOF and OOM-aborting the host.

Buffers now grow incrementally as bytes arrive, and `crates/ninep/tests/codec.rs` explicitly decodes that 19-byte poison frame under a 1 GiB memory cap.

---

## What Is *Not* Verified (The Honest Boundary)

Formal proofs are dangerous when you overstate what they cover. Our verification doc (`tests/verification/README.md`) keeps an explicit inventory of what sits *outside* the proofs:

* **Whole-message 9P decoding & Kani on the 9P tree:** Decoding full 9P strings/name lists exhausted CBMC at 15 GB RAM, and Kani hit a Rust intrinsic signature mismatch on string-keyed maps — which is why 9P confinement and payload round-trips moved to exhaustive CI tests.
* **Canonical JSON & float formatting:** Pinned by cross-language conformance vectors (`spec/vectors/substrate/encoding.json`) rather than proved.
* **Everything outside the dispatch protocol:** The LLM loop, HTTP provider adapters, VM/Bubblewrap launcher, manifest parser, and plugins rely on integration tests, not formal models.
* **SQLite itself:** `Dispatch.tla` assumes each `IMMEDIATE` transaction is atomic and serializable — which SQLite WAL provides, but we did not verify SQLite's C code.

---

## Takeaway

Writing `Dispatch.tla` and 15 Kani proofs took a fraction of the time it would have taken to chase one intermittent laptop-sleep deadlock reported by users three months later:

| Verification Tier | What Unit Tests Miss | What It Proved (or Caught) in `ansi` |
|---|---|---|
| **Kani CBMC (15 proofs)** | Subtle integer/float corner cases and non-canonical hex parsing. | Unique `b3:` spelling, bounded retry backoff even at `∞`, exact state transition table. |
| **Exhaustive CI tests** | Rare parser/path edge cases and malicious wire frames. | 5.8M glob pairs (0 mismatches), 9P actor confinement by induction, **19-byte 4 GiB DoS caught**. |
| **TLA+ / TLC (`Dispatch.tla`)** | 3-fault crash/lease/cancel interleavings across restarts. | **Caught laptop-sleep deadlock, zombie attempts & `max_attempts` bypass** across 3.9M states. |

If you are building a durable agent harness with leases, retries, cancellations, and locks, **you are building a tiny distributed system** — even when it runs on one laptop in SQLite. Checking your state machine with TLC before trusting it with autonomous side effects is the highest-leverage weekend you can spend.

Back on the main track: jump to [**Part 6: Self-Evolving Agents Without Vibes**](./self-evolving-agents-without-vibes) to see how `ansi learn` mines friction from this verified journal, or skip straight to the finale in [**Part 7: What Comes After the Harness?**](./what-comes-after-the-harness).
