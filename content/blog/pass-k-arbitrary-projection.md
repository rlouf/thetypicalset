---
title: "pass^k Is an Arbitrary Projection of an Incomplete Measure"
date: 2026-12-09
---

Agentic benchmarks like `tau2-bench` routinely report `pass^1` alongside `pass^4` (and `pass@4`). Side by side in a table, they read like two independent axes: capability and reliability. I have been running RL experiments lately, and I’ve always felt uncomfortable reporting these measures as a proxy for success. I have also found them not very useful to improve my training.

Mathematically, these numbers are two projections of the same object. A benchmark induces a distribution $\mu$ of per-task success probabilities $p_t \in [0, 1]$, and `pass^k` is its $k$-th raw moment:

$$
\text{pass}^k = \mathbb{E}[p_t^k] = \int_0^1 p^k \, d\mu(p) = \int_0^1 k \tau^{k-1} P(p_t \ge \tau)\, d\tau
$$

That identity exposes a **double mismatch** between benchmark scoring and real deployment:

1. **An incomplete measure.** The distribution $\mu$ tracks a binary pass/fail bit, weighted uniformly across tasks. In production, failures are wildly asymmetric: escalating to a human costs a few dollars, while issuing an unauthorized refund or breaking a business rule can be catastrophic. Binary reward collapses both into `0`.
2. **An arbitrary projection.** Even restricted to reliability, nobody ships on an arbitrary 4th moment weighted by $4\tau^3$. What I would want is the **reliability survival curve** $C(\tau) = P(p_t \ge \tau)$ (the share of tasks clearing an SLA threshold), and *ideally* the expected loss under asymmetric costs.

In this note, I'll stay strictly inside the benchmark's own binary pass/fail world—even without adding extra failure categories, the second mismatch alone is enough to flip shipping decisions and hide regressions during training.

As some of you know, I’ve done some Bayesian modeling in a previous life. Here we go again. It turns out we can fit one small model to trial outcomes and read off these deployment decisions, and get useful debugging leads (and remember: [[ranking-is-a-posterior|a ranking is a posterior]], not a sorted list).

Maybe everybody knows that already, so read them as personal notes.

---

## The Model

Start from what we actually want to know.

Suppose we evaluate an agent on $T$ tasks, running $n$ independent trials per task. Each task $t$ has a hidden success probability $p_t \in [0, 1]$, and we observe $c_t$ passes out of $n$. Rather than summarizing $p_1, \dots, p_T$ with an arbitrary moment, there are three things we actually want:

1. **The reliability survival curve $C(\tau) = P(p_t \ge \tau)$:** what fraction of tasks clear a reliability bar $\tau$ (for example, $\tau = 0.90$ for one-shot deployment, or a lower $\tau$ if we can retry).
2. **Average capability vs. flakiness:** how often the agent succeeds on a typical task ($\bar{p} = \mathbb{E}[p_t]$), and whether failures are smeared across the middle ($0.10 < p_t < 0.90$, which I'll call *flaky*) or separated cleanly into solved and unsolved tasks ($p_t$ near $0$ or $1$). That split is measured by the **intraclass correlation $\rho \in (0, 1)$**—the fraction of total outcome variance that lives *between* tasks rather than *within* a task ($\rho \approx 0$ means every task is equally flaky; $\rho \approx 1$ means a sharp boundary).
3. **Per-task shifts when iterating (`v1 → v2`):** when we test two versions of a model on the *same* $T$ tasks, we want the shift $\Delta p_t = p_{2, t} - p_{1, t}$ on each task and the task-level correlation $R_{1,2}$ between `v1` and `v2`—to see whether an update lifted tasks together or broke some while fixing others.

Unrolling a generative model from those quantities is straightforward. In every case, the $n$ trials on task $t$ are just $n$ coin flips with bias $p_t$:

$$
c_t \mid p_t \sim \operatorname{Binomial}(n, p_t)
$$

**For a single agent** (Experiment #1), we need a distribution over $p_t \in [0, 1]$ controlled directly by $\bar{p}$ and $\rho$. A [[beta_distribution|Beta distribution]] gives us exactly that:

$$
p_t \sim \operatorname{Beta}\!\left(\bar{p}\kappa,\; (1 - \bar{p})\kappa\right), \qquad \kappa = \frac{1 - \rho}{\rho}
$$

Here $\kappa > 0$ is the concentration implied by $\rho$: small $\rho$ means large $\kappa$ (tasks cluster near $\bar{p}$, flaky everywhere), while $\rho \to 1$ sends $\kappa \to 0$ and bends the Beta into a U-shape piling tasks near $0$ and $1$. From the posterior over $(\bar{p}, \rho)$, both $C(\tau)$ and the flaky share $P(0.10 < p_t < 0.90)$ drop straight out of the Beta CDF with full credible intervals.

**For two iterations `v1 → v2` on the same tasks** (Experiment #2), a Beta only models one agent at a time—it cannot pair two checkpoints on the same task $t$. Instead, we map each probability $p_{a, t}$ to log-odds, $\eta_{a, t} = \log\!\frac{p_{a, t}}{1 - p_{a, t}}$, and draw the pair $(\eta_{1, t}, \eta_{2, t})$ from a bivariate Normal:

$$
(\eta_{1, t}, \eta_{2, t})^\top \sim \mathcal{N}\!\left(\begin{pmatrix}\mu_1 \\ \mu_2\end{pmatrix},\; \begin{pmatrix}\sigma_1^2 & R_{1,2}\sigma_1\sigma_2 \\ R_{1,2}\sigma_1\sigma_2 & \sigma_2^2\end{pmatrix}\right)
$$

Each parameter maps cleanly to what we want: $\mu_1, \mu_2$ are the baseline log-odds of `v1` and `v2`; $\sigma_1, \sigma_2$ measure how sharply each checkpoint separates solvable from unsolvable tasks (small $\sigma$ = flaky middle, large $\sigma$ = sharp boundary); and $R_{1,2}$ is their correlation across tasks. Transforming back through the logistic sigmoid gives posterior draws for $C(\tau)$ and every per-task shift $\Delta p_t = p_{2, t} - p_{1, t}$.

Two (real, anonymized) experiments on `tau2-bench` show what we learned from the model that we couldn’t have from `pass^k`. Don’t mind the small scores, I’m GPU poor and can’t run gigantic models.

---

## Experiment #1: Which Agent to Ship Depends on Your Loss Function

In Experiment #1 (`tau2-bench`, $N = 20 \times 4$), we compare two agents where `pass^1` and `pass^4` disagree: `Agent A` (`pass^1 = 40%`, `pass^4 = 25%`) and `Agent B` (`pass^1 = 35%`, `pass^4 = 35%`).

![[blog/img/pass-k-exp1-survival.png]]

A fair reaction is: *"Just ship the higher `pass^4`."* The problem is that neither agent is universally better. Panel A plots the posterior reliability survival curve $C(\tau) = P(p_t \ge \tau)$ from the Beta-Binomial model. Notice what $\tau$ means operationally: wanting a 90% chance of at least one pass within $K$ verified tries requires $p_t \ge 1 - 0.10^{1/K}$, so the horizontal axis maps directly to your finite retry budget (shown on the top axis: $K = 1 \Rightarrow \tau = 0.90$, $K = 4 \Rightarrow \tau = 0.44$, $K = 8 \Rightarrow \tau = 0.25$). With $n = 4$ trials we cannot tell what happens as $K \to \infty$ ($p_t = 0$ and $p_t = 0.02$ look identical), but we *can* see where the curves **cross** around $\tau \approx 0.60$:

- **With a verifier and a finite retry budget** (say $K = 8$ tries, $\tau = 0.25$), **Agent A is the better model**: it clears **56.4%** `[36.0%, 75.6%]` of tasks versus **37.3%** `[18.5%, 57.5%]` for Agent B ($P(A > B) = 90\%$). Blindly shipping the higher `pass^4` throws away a sizable chunk of tasks solvable within a handful of retries.
- **With one shot and no retries** ($K = 1$, $\tau = 0.90$), **Agent B leads**: **33.5%** `[14.9%, 53.9%]` vs. **17.4%** `[2.6%, 38.0%]` ($P(B > A) = 88\%$)—though notice how wide those bands still are on 20 tasks, something a bare `35% vs. 25%` hides.

Panel B also separates **which checkpoint to ship** from **which checkpoint to keep training with on-policy RL**. Under GRPO-style RL, `0/4` and `4/4` tasks produce zero advantage—learning signal lives on mixed-outcome tasks ($0 < p_t < 1$). Agent B ($\rho = 0.95$ `[0.81, 1.00]`, 5% flaky, 0/20 mixed tasks) has collapsed to a sharp boundary: stronger for one-shot deployment, but almost no on-policy RL gradient left (moving it takes new data, SFT, or stronger exploration). Agent A ($\rho = 0.53$ `[0.29, 0.76]`, 52% flaky, 8/20 mixed tasks) is worse unattended today, yet still carries live learning signal across half the benchmark.

Watch the dashed line in Panel A too. On sharply bimodal counts like `[13, 0, 0, 0, 7]` (or `[13, 0, 0, 1, 6]`), it is tempting to fit a **Zero-Inflated Beta-Binomial** by marginal MLE to separate "unsolvable" ($\pi_0$) from "in-scope" ($\operatorname{Beta}(\alpha, \beta)$). Don't: $\operatorname{Beta}(\alpha, \beta)$ is already U-shaped whenever $\alpha, \beta < 1$, confounding $\pi_0$ with the left tail, and whenever the positive counts lack overdispersion relative to a [[binomial_distribution|Binomial]], MLE pushes $\kappa \to \infty$—collapsing the survival curve into a vertical cliff at `100%` reliability with zero uncertainty. A plain two-parameter Beta-Binomial fit by full Bayes handles bimodality cleanly and keeps intervals honest.

---

## Experiment #2: Both `pass^1` and `pass^4` Go Up—and Hide a `4/4 → 0/4` Regression

Experiment #1 is about choosing what to ship. Experiment #2 is about improving training.

Here we compare two successive training iterations of the same model on `tau2-bench` ($N = 20 \times 4$): `v1` (`pass^1 = 31.2%`, `pass^4 = 5.0%`, `pass@4 = 60%`, histogram `[8, 5, 2, 4, 1]`) and `v2` (`pass^1 = 33.8%`, `pass^4 = 25.0%`, `pass@4 = 40%`, histogram `[12, 1, 0, 2, 5]`), evaluated on the exact same 20 tasks.

![[blog/img/pass-k-exp2-paired.png]]

Look at the headline numbers: **both `pass^1` (+2.5 pp) and `pass^4` (5× higher) go up.** Panel A of the paired Logistic-Normal model agrees on aggregate reliability: as `v2` sharpens its task boundary ($\sigma_1 = 1.97 \to \sigma_2 = 5.50$), the share of tasks clearing $\tau = 0.90$ jumps from **5.2%** to **22.4%** ($P(\text{v2} > \text{v1}) = 98\%$).

Now look at Panel B. Pairing both iterations on the same tasks gives a task correlation of only $R_{1,2} = 0.62$ `[0.14, 0.93]`—the update did not lift capability uniformly, it reshuffled which tasks the model solves. The per-task shifts $\Delta p_t$ expose what the aggregate jump erased:

- `v2` locked in several flaky tasks (`Task 12`: `1/4 → 4/4`, $\Delta p = +55\text{ pp}$; `Task 11`: `2/4 → 4/4`, $+41\text{ pp}$; `Tasks 7–9`: `3/4 → 4/4`, $+27\text{ pp}$).
- At the exact same time, **Task 1 collapsed from `4/4` to `0/4`** ($\Delta p = -57\text{ pp}$ `[-95, -8]`, $P(\Delta p < 0) = 99\%$), and **Task 2 dropped from `2/4` to `0/4`** ($\Delta p = -30\text{ pp}$, $P(\Delta p < 0) = 96\%$).

Aggregate `pass^1` and `pass^4` both celebrated `v2` and gave zero clue where to look next. The paired posterior tells you *both* that reliability improved overall *and* which exact task just broke.

---

## Stop Projecting Away What Matters

Agentic benchmarks do not need another exponent on `pass^k`. Please.
