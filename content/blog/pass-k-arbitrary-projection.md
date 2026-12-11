---
title: "pass^k Is an Arbitrary Projection of an Incomplete Measure"
date: 2026-12-09
---

Agentic benchmarks like `tau2-bench` routinely report `pass^1` alongside `pass^4`. I guess the idea is that we have to read like two independent axes: capability and reliability. I have been running RL experiments lately, and I’ve always felt uncomfortable reporting these measures as a proxy for success. I have also found them not very useful to improve my training.

Mathematically, these numbers are two projections of the same object. A benchmark induces a distribution $F$ of per-task success probabilities $p_t \in [0, 1]$, and `pass^k` is its $k$-th raw moment:

$$
\text{pass}^k = \mathbb{E}[p_t^k] = \int_0^1 p^k \, dF(p) = \int_0^1 k \tau^{k-1} P(p_t \ge \tau)\, d\tau
$$

That identity exposes a **double mismatch** between benchmark scoring and real deployment:

1. **An incomplete measure.** The distribution $F$ tracks a binary pass/fail bit, weighted uniformly across tasks. In production, failures are wildly asymmetric: escalating to a human costs a few dollars, while issuing an unauthorized refund or breaking a business rule can be catastrophic. Binary reward collapses both into `0`.
2. **An arbitrary projection.** Even restricted to reliability, nobody ships on an arbitrary 4th moment weighted by $4\tau^3$. What I would want is the **reliability survival curve** $C(\tau) = P(p_t \ge \tau)$ (the share of tasks clearing an SLA threshold), and *ideally* the expected loss under asymmetric costs.

As some of you know, I’ve done some Bayesian modeling in a previous life. Here we go again. It turns out we can fit one small model to trial outcomes and read off these deployment decisions, and get useful debugging leads (and remember: [[ranking-is-a-posterior|a ranking is a posterior]], not a sorted list).

Maybe everybody knows that already, so read them as personal notes.

Two (real, anonymized) experiments on `tau2-bench` show what we learned from modeling the trials directly that we couldn’t have from `pass^k`. This could have flipped shipping decisions, and identified regressions during training. Don’t mind the small scores, I’m GPU poor and can’t run gigantic models.

---

## Experiment #1: Which Agent to Ship Depends on Your Loss Function

In Experiment #1 (`tau2-bench`, $T = 20$ tasks, $n = 4$ independent trials each), we compare two agents where `pass^1` and `pass^4` disagree: `Agent A` (`pass^1 = 40%`, `pass^4 = 25%`) and `Agent B` (`pass^1 = 35%`, `pass^4 = 35%`). A fair reaction is: *"Just ship the higher `pass^4`."* Not that simple, unfortunately.

What do we actually want to know about a single agent? A few things:

1. **The share of tasks that clear a reliability bar.** `pass^k` and `pass@K` average across tasks. Impossible to distinguish “half the tasks work reliably” with “every task is a coin flip.” What you actually want is the **reliability survival curve** $C(\tau) = P(p_t \ge \tau)$: what fraction of tasks meet a target success rate $\tau$. That bar maps directly to a retry budget $K$: requiring at least an $x\%$ chance of passing within $K$ verified tries means $p_t \ge 1 - (1 - x/100)^{1/K}$ (for 90%, $K = 1 \Rightarrow \tau = 0.90$, $K = 4 \Rightarrow \tau = 0.44$, $K = 8 \Rightarrow \tau = 0.25$).
2. **Average capability vs. flakiness:** how often the agent succeeds on a typical task ($\bar{p} = \mathbb{E}[p_t]$), and whether failures are smeared across the middle ($0.10 < p_t < 0.90$, which I'll call *flaky*) or separated cleanly into solved and unsolved tasks ($p_t$ near $0$ or $1$). That split is measured by the **intraclass correlation $\rho \in (0, 1)$**: the fraction of total outcome variance that lives *between* tasks rather than *within* a task ($\rho \approx 0$ means every task is equally flaky; $\rho \approx 1$ means a sharp boundary).

Here, we have $n$ trials that produce $c_t$ passes for each task $t$. We call $p_t \in [0, 1]$ the success probability of each task.

We can get these quantities by modelling the results. On task $t$, the $n$ trials are $n$ coin flips with bias $p_t$. We map $p_t$ to log-odds $\eta_t = \operatorname{logit}(p_t) = \log\!\frac{p_t}{1 - p_t}$ and draw $\eta_t$ from a Normal:

$$
\begin{aligned}
c_t \mid p_t &\sim \operatorname{Binomial}(n, p_t) \\
p_t &= \operatorname{invlogit}(\eta_t) \\
\eta_t &\sim \mathcal{N}(\mu, \sigma^2) \\
\mu &= z_0 \sigma, \qquad z_0 \sim \mathcal{N}(0, 1) \\
\sigma &= \sqrt{\frac{\pi^2}{3}\,\frac{\rho_{\text{lat}}}{1 - \rho_{\text{lat}}}}, \qquad \rho_{\text{lat}} \sim \operatorname{Uniform}(0, 1)
\end{aligned}
$$

Both $\mu$ and $\sigma$ map directly to the geometry we care about: $\mu$ sets the baseline log-odds of success, and $\sigma$ controls whether tasks cluster in the flaky middle (small $\sigma$) or split into a sharp bimodal boundary hugging `0` and `1` (large $\sigma$, bimodal once $\sigma > \sqrt{2}$). Putting the priors on $(z_0, \rho_{\text{lat}})$ instead of directly on $(\mu, \sigma)$ avoids a subtle trap on sharply separated benchmarks: $z_0 = \mu / \sigma \sim \mathcal{N}(0, 1)$ puts an exact $\operatorname{Uniform}(0, 1)$ prior on the share of tasks above 50% (so a large $\sigma$ doesn't drag the baseline toward 50%), and $\rho_{\text{lat}} = \frac{\sigma^2}{\sigma^2 + \pi^2/3} \sim \operatorname{Uniform}(0, 1)$ puts a flat prior on the logistic-scale intraclass correlation (so a naive `HalfNormal` doesn't cap $\sigma$ and invent fake flakiness).

Even better, the reliability survival curve drops out in closed form—where $\Phi$ is the standard Normal CDF:

$$
C(\tau) = P(p_t \ge \tau) = \Phi\!\left(\frac{\mu - \operatorname{logit}(\tau)}{\sigma}\right)
$$

From the posterior over $(\mu, \sigma)$, we read off $C(\tau)$ with full credible intervals, the flaky share $C(0.10) - C(0.90)$, the mean pass rate $\bar{p}$, and the intraclass correlation $\rho$.

![[blog/img/pass-k-exp1-survival.png]]

Fit this Logistic-Normal model to `Agent A` and `Agent B`, and neither agent is universally better. With $n = 4$ trials we cannot tell what happens as $K \to \infty$ ($p_t = 0$ and $p_t = 0.02$ look identical), but in Panel A we *can* see where their reliability curves **cross** around $\tau \approx 0.60$:

- **With a verifier and a finite retry budget** (say $K = 8$ tries, $\tau = 0.25$), **Agent A is the better model**: it clears **56.1%** `[35.0%, 76.5%]` of tasks versus **38.2%** `[19.9%, 58.7%]` for Agent B ($P(A > B) = 89\%$). Blindly shipping the higher `pass^4` throws away a sizable chunk of tasks solvable within a handful of retries.
- **With one shot and no retries** ($K = 1$, $\tau = 0.90$), **Agent B leads**: **30.7%** `[13.1%, 51.3%]` vs. **15.6%** `[2.1%, 36.0%]` ($P(B > A) = 87\%$)—though notice how wide those bands still are on 20 tasks, something a bare `35% vs. 25%` hides.

Panel B also separates **which checkpoint to ship** from **which checkpoint to keep training with on-policy RL**. Under GRPO-style RL, `0/4` and `4/4` tasks produce zero advantage—learning signal lives on mixed-outcome tasks ($0 < p_t < 1$). Agent B ($\rho = 0.90$ `[0.72, 0.99]`, 10% flaky, 0/20 mixed tasks) has collapsed to a sharp boundary: stronger for one-shot deployment, but almost no on-policy RL gradient left (moving it takes new data, SFT, or stronger exploration). Agent A ($\rho = 0.50$ `[0.28, 0.72]`, 55% flaky, 8/20 mixed tasks) is worse unattended today, yet still carries live learning signal across half the benchmark.

Watch the dashed line in Panel A too. On sharply bimodal counts like `[13, 0, 0, 0, 7]` (or `[13, 0, 0, 1, 6]`), it is tempting to fit a **Zero-Inflated Beta-Binomial** by marginal MLE to separate "unsolvable" from "in-scope" tasks. Don't: whenever positive counts lack overdispersion relative to a [[binomial_distribution|Binomial]], MLE pushes concentration to infinity—collapsing the survival curve into a vertical cliff at `100%` reliability with zero uncertainty. A plain two-parameter Logistic-Normal fit by full Bayes handles sharp bimodality naturally and keeps intervals honest.

---

## Experiment #2: Both `pass^1` and `pass^4` Go Up—and Hide a `4/4 → 0/4` Regression

Experiment #1 is about choosing what to ship. Experiment #2 is about improving training.

Here we compare two successive training iterations of the same model on `tau2-bench` ($T = 20$ tasks, $n = 4$ trials each): `v1` (`pass^1 = 31.2%`, `pass^4 = 5.0%`, `pass@4 = 60%`, histogram `[8, 5, 2, 4, 1]`) and `v2` (`pass^1 = 33.8%`, `pass^4 = 25.0%`, `pass@4 = 40%`, histogram `[12, 1, 0, 2, 5]`), evaluated on the exact same 20 tasks. Look at the headline numbers: **both `pass^1` (+2.5 pp) and `pass^4` (5× higher) go up.**

When iterating on a model, knowing the aggregate curve $C(\tau)$ isn't enough—we also want to know whether the update lifted tasks together or broke some while fixing others. That asks for two new quantities: the **per-task shift** $\Delta p_t = p_{2, t} - p_{1, t}$ on each task, and the **task-level correlation** $R_{1,2}$ between `v1` and `v2`.

Because our model already lives on unconstrained log-odds, pairing two iterations on the same $T$ tasks does not require a new model family—we simply extend the 1D Normal from Experiment #1 to a 2D Normal sharing one task-level correlation $R_{1,2}$ for each version $a \in \{1, 2\}$:

$$
\begin{aligned}
c_{a, t} \mid p_{a, t} &\sim \operatorname{Binomial}(n, p_{a, t}) \\
p_{a, t} &= \operatorname{invlogit}(\eta_{a, t}) \\
(\eta_{1, t}, \eta_{2, t})^\top &\sim \mathcal{N}\!\left(\begin{pmatrix}\mu_1 \\ \mu_2\end{pmatrix},\; \begin{pmatrix}\sigma_1^2 & R_{1,2}\sigma_1\sigma_2 \\ R_{1,2}\sigma_1\sigma_2 & \sigma_2^2\end{pmatrix}\right) \\
R &\sim \operatorname{LKJ}(1.5)
\end{aligned}
$$

Each marginal $(\mu_1, \sigma_1)$ and $(\mu_2, \sigma_2)$ uses the exact same $(z_0, \rho_{\text{lat}})$ priors as Experiment #1; $R_{1,2}$ is the only new piece, measuring whether `v1` and `v2` succeed on the same tasks. Transforming back through `invlogit` gives posterior draws for $C(\tau)$ and every per-task shift $\Delta p_t = p_{2, t} - p_{1, t}$.

![[blog/img/pass-k-exp2-paired.png]]

Panel A agrees with the headline on aggregate reliability: as `v2` sharpens its task boundary ($\sigma_1 = 1.66 \to \sigma_2 = 6.16$), the share of tasks clearing $\tau = 0.90$ jumps from **3.5%** to **21.5%** ($P(\text{v2} > \text{v1}) = 99\%$).

Now look at Panel B. Pairing both iterations on the same tasks gives a task correlation of only $R_{1,2} = 0.63$ `[0.12, 0.94]`—the update did not lift capability uniformly, it reshuffled which tasks the model solves. The per-task shifts $\Delta p_t$ expose what the aggregate jump erased:

- `v2` locked in several flaky tasks (`Task 12`: `1/4 → 4/4`, $\Delta p = +55\text{ pp}$; `Task 11`: `2/4 → 4/4`, $+42\text{ pp}$; `Tasks 7–9`: `3/4 → 4/4`, $+29\text{ pp}$).
- At the exact same time, **Task 1 collapsed from `4/4` to `0/4`** ($\Delta p = -56\text{ pp}$ `[-94, -9]`, $P(\Delta p < 0) = 99\%$), and **Task 2 dropped from `2/4` to `0/4`** ($\Delta p = -31\text{ pp}$, $P(\Delta p < 0) = 97\%$).

Aggregate `pass^1` and `pass^4` both celebrated `v2` and gave zero clue where to look next. The paired posterior tells you *both* that reliability improved overall *and* which exact task just broke.

---

## Stop Projecting Away What Matters

Agentic benchmarks do not need another exponent on `pass^k`. Please.
