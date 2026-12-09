---
title: "pass^k Is the Wrong Projection of the Wrong Measure"
date: 2026-12-09
---

Agentic benchmarks like `tau2-bench` routinely report `pass^1` alongside `pass^4` (and `pass@4`). Side by side in a table, they read like two independent axes: capability and reliability. I have been running RL experiments lately, and I’ve always felt uncomfortable reporting these measures as a proxy for success. I have also found them not very useful to improve my training.

Mathematically, these numbers are two projections of the same object. A benchmark induces a distribution $\mu$ of per-task success probabilities $p_t \in [0, 1]$, and `pass^k` is its $k$-th raw moment:

$$
\text{pass}^k = \mathbb{E}[p_t^k] = \int_0^1 p^k \, d\mu(p) = \int_0^1 k \tau^{k-1} P(p_t \ge \tau)\, d\tau
$$

That identity exposes a **double mismatch** between benchmark scoring and real deployment:

1. **The wrong measure.** The distribution $\mu$ tracks a binary pass/fail bit, weighted uniformly across tasks. In production, failures are wildly asymmetric: escalating to a human costs a few dollars, while issuing an unauthorized refund or breaking a business rule can be catastrophic. Binary reward collapses both into `0`.
2. **The wrong projection.** Even restricted to reliability, nobody ships on an arbitrary 4th moment weighted by $4\tau^3$. What I would want is the **reliability survival curve** $C(\tau) = P(p_t \ge \tau)$ (the share of tasks clearing an SLA threshold), and *ideally* the expected loss under asymmetric costs.

In this note, I'll stay strictly inside the benchmark's own binary pass/fail world—even without adding extra failure categories, the second mismatch alone is enough to flip shipping decisions and hide regressions during training.

As some of you know, I’ve done some Bayesian modeling in a previous life. Here we go again. It turns out we can fit one small model to trial outcomes and read off these deployment decisions, and get useful debugging leads (and remember: [[ranking-is-a-posterior|a ranking is a posterior]], not a sorted list).

Maybe everybody knows that already, so read them as personal notes.

---

## The Model

The generative story is as simple as it gets.

Suppose we evaluate an agent on $T$ tasks, running $n$ independent trials per task. Each task $t$ has some unknown true success probability $p_t \in [0, 1]$, and our $n$ trials are just $n$ coin flips with bias $p_t$:

$$
c_t \mid p_t \sim \operatorname{Binomial}(n, p_t)
$$

Instead of squashing the benchmark into a single pass rate or an arbitrary 4th power, we ask: *what distribution did those per-task probabilities $p_t$ come from?*

**For one agent at a time**, we put a [[beta_distribution|Beta prior]] on $p_t$, written in terms of two numbers that actually mean something operationally:

$$
p_t \sim \operatorname{Beta}\!\left(\bar{p}\kappa,\; (1 - \bar{p})\kappa\right), \qquad \rho = \frac{1}{\kappa + 1} \in (0, 1)
$$

- **$\bar{p}$ is average capability:** how often the agent succeeds on a typical task (what `pass^1` estimates).
- **$\rho$ is the intraclass correlation (sharpness vs. flakiness):** the share of outcome randomness that lives *between* tasks rather than *within* a task. When $\rho$ is small, every task has roughly the same mediocre success rate—the agent is flaky everywhere. As $\rho$ approaches $1$, the Beta bends into a U-shape, piling tasks near $0$ and $1$: a sharp capability boundary where the tasks the agent can solve, it solves reliably.

**When comparing two agents $A$ and $B$ on the same $T$ tasks**, we should not throw away the pairing. Moving each task's probabilities to the log-odds scale ($\eta_{a, t} = \operatorname{logit}(p_{a, t})$), we let every task draw a correlated pair:

$$
\boldsymbol{\eta}_t = (\eta_{A, t}, \eta_{B, t})^\top \sim \mathcal{N}(\boldsymbol{\mu}, \boldsymbol{\Sigma}), \qquad \boldsymbol{\Sigma} = \operatorname{diag}(\boldsymbol{\sigma})\,\mathbf{R}\,\operatorname{diag}(\boldsymbol{\sigma})
$$

Again, every parameter answers a concrete training question: $\mu_a$ is agent $a$'s baseline ability, $\sigma_a$ is how sharply it separates solvable from unsolvable tasks (small $\sigma_a$ = flaky middle, large $\sigma_a$ = sharp boundary), and the correlation $R_{AB}$ tells us whether Agent $B$ is solving the *same* tasks as Agent $A$ or reshuffling them. Most usefully for training, the posterior over each task's shift $\Delta p_t = p_{B, t} - p_{A, t}$ tells us which tasks got fixed—and which quietly broke.

With only 20 tasks per split, hyperparameter uncertainty is most of the uncertainty, so we fit both models by full Bayes (NUTS in NumPyro; zero divergences and $\hat{R} \le 1.002$ below) rather than plug-in MLE.

Two (real, anonymized) experiments on `tau2-bench` show what we learned from the model that we couldn’t have from `pass^k`.

---

## Experiment #1: Higher `pass^1`, Half the Reliable Tasks

In Experiment #1 (`tau2-bench`, $N = 20 \times 4$), compare two agents with similar `pass^1`: `Agent A` (`pass^1 = 40%`, `pass@4 = 65%`, `pass^4 = 25%`, per-task pass histogram `[7, 5, 2, 1, 5]`) and `Agent B` (`pass^1 = 35%`, `pass@4 = 35%`, `pass^4 = 35%`, histogram `[13, 0, 0, 0, 7]`). Panel B also includes a third candidate (`Agent C`, `pass^1 = 38%`, histogram `[9, 2, 2, 4, 3]`) for context.

![[blog/img/pass-k-exp1-survival.png]]

Panel A plots the posterior reliability survival curve $C(\tau) = P(p_T \ge \tau)$ from the Beta-Binomial model. The curves **cross**:

- At low thresholds, Agent A reaches far more tasks (**69%** vs. **39%** at $\tau = 0.10$), which is why it wins `pass^1` and crushes Agent B on `pass@4`.
- Look at Panel B to see why: **52%** of Agent A's tasks sit in the flaky interior ($\rho = 0.53$ `[0.29, 0.76]`). Agent B sits right at the sharp capability boundary ($\rho = 0.95$ `[0.81, 1.00]`, only **5%** flaky).
- Above $\tau \approx 0.60$, Agent B takes over—delivering nearly **2× as many SLA-ready tasks** at $\tau = 0.90$ (**33.5%** `[14.9%, 53.9%]` vs. **17.4%** `[2.6%, 38.0%]`).

Watch the dashed line in Panel A too. On sharply bimodal counts like `[13, 0, 0, 0, 7]` (or `[13, 0, 0, 1, 6]`), it is tempting to fit a **Zero-Inflated Beta-Binomial** by marginal MLE to separate "unsolvable" ($\pi_0$) from "in-scope" ($\operatorname{Beta}(\alpha, \beta)$). Don't: $\operatorname{Beta}(\alpha, \beta)$ is already U-shaped whenever $\alpha, \beta < 1$, confounding $\pi_0$ with the left tail, and whenever the positive counts lack overdispersion relative to a [[binomial_distribution|Binomial]], MLE pushes $\kappa \to \infty$—collapsing the survival curve into a vertical cliff at `100%` reliability with zero uncertainty. A plain two-parameter Beta-Binomial fit by full Bayes handles bimodality cleanly and keeps intervals honest.

---

## Experiment #2: Both `pass^1` and `pass^4` Go Up—and Hide a `4/4 → 0/4` Regression

Experiment #1 is about choosing what to ship. Experiment #2 is about improving training.

On a second `tau2-bench` comparison ($N = 20 \times 4$), compare `Agent A` (`pass^1 = 31.2%`, `pass^4 = 5.0%`, `pass@4 = 60%`, histogram `[8, 5, 2, 4, 1]`) against `Agent B` (`pass^1 = 33.8%`, `pass^4 = 25.0%`, `pass@4 = 40%`, histogram `[12, 1, 0, 2, 5]`) on the exact same 20 tasks.

![[blog/img/pass-k-exp2-paired.png]]

Look at the headline numbers: **both `pass^1` (+2.5 pp) and `pass^4` (5× higher) go up.** Panel A of the paired Logistic-Normal model agrees on aggregate reliability: as Agent B sharpens its task boundary ($\sigma_A = 1.97 \to \sigma_B = 5.50$), the share of tasks clearing $\tau = 0.90$ jumps from **5.2%** to **22.4%** ($P(B > A) = 98\%$).

Now look at Panel B. Because the model pairs both agents on the same tasks ($R_{AB} = 0.62$ `[0.14, 0.93]`), the per-task shifts $\Delta p_t$ expose what the aggregate jump erased:

- Agent B locked in several flaky tasks (`Task 12`: `1/4 → 4/4`, $\Delta p = +55\text{ pp}$; `Task 11`: `2/4 → 4/4`, $+41\text{ pp}$; `Tasks 7–9`: `3/4 → 4/4`, $+27\text{ pp}$).
- At the exact same time, **Task 1 collapsed from `4/4` to `0/4`** ($\Delta p = -57\text{ pp}$ `[-95, -8]`, $P(\Delta p < 0) = 99\%$), and **Task 2 dropped from `2/4` to `0/4`** ($\Delta p = -30\text{ pp}$, $P(\Delta p < 0) = 96\%$).

Aggregate `pass^1` and `pass^4` both celebrated Agent B and gave zero clue where to look next. The paired posterior tells you *both* that reliability improved overall *and* which exact task just broke.

---

## Stop Projecting Away What Matters

Agentic benchmarks do not need another exponent on `pass^k`. Please.
