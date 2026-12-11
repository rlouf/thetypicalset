---
title: "pass^k hides the most important information"
date: 2026-12-09
---

Agentic benchmarks like `tau2-bench` routinely report `pass^1` alongside `pass^4`. I guess the idea is to read them as two independent axes: capability and reliability. I have been running RL experiments lately, and I’ve always felt uncomfortable reporting these measures as a proxy for success. I have also found them not very useful to improve my training.

Mathematically, these numbers are two projections of the same object. A benchmark induces a distribution $F$ of per-task success probabilities $p_t \in [0, 1]$, and `pass^k` is its $k$-th raw moment:

$$
\text{pass}^k = \mathbb{E}[p_t^k] = \int_0^1 p^k \, dF(p) = \int_0^1 k \tau^{k-1} P(p_t \ge \tau)\, d\tau
$$

So every `pass^k` is the same distribution seen through a different weight. The same goes for `pass@K` and SLA thresholds: each is the average of some utility of $p_t$. `pass^k` isn't wrong in itself, the problem is how it gets used:

1. **The projection is picked by convention.** Leaderboards report `pass^1` and `pass^4` whatever the deployment looks like. With a verifier and retries, you care about `pass@K`. With an SLA, you care about the share of tasks above a threshold. Few deployments need four successes in a row.
2. **The measure is binary.** Escalating to a human costs a few dollars; issuing an unauthorized refund can be catastrophic. Binary reward scores both as `0`. That deserves its own post, so I leave it aside here.

As some of you know, I’ve done some Bayesian modeling in a previous life. It turns out we can fit one small model to trial outcomes, estimate $F$ itself, and read off whichever utility matches your deployment, with credibility intervals and some useful debugging leads on top (and remember: [[ranking-is-a-posterior|a ranking is a posterior]], not a sorted list).

Maybe everybody knows this already, so read it as personal notes.

One (real, anonymized) experiment on `tau2-bench` shows what modeling the trials directly told us: which agent to ship, and which checkpoint still has signal left for RL. Don’t mind the small scores, I’m GPU poor and can’t run gigantic models.

---

## Which Agent to Ship Depends on Your Loss Function

In this experiment (`tau2-bench`, $T = 20$ tasks, $n = 4$ independent trials each), we compare two checkpoints whose `pass^1` and `pass^4` disagree: `Agent A` (`pass^1 = 40%`, `pass^4 = 25%`) and `Agent B` (`pass^1 = 35%`, `pass^4 = 35%`). A natural reaction is: *"Just ship the higher `pass^4`."* Not that simple, unfortunately.

What do we actually want to know about a single agent? A few things:

1. **The share of tasks that clear a reliability bar.** `pass^1` alone can't tell “half the tasks always work” from “every task is a coin flip” (both give `50%`). What I want is the **reliability survival curve** $C(\tau) = P(p_t \ge \tau)$, the fraction of tasks that succeed at least $\tau$ of the time. The bar maps to a retry budget: a `90%` chance of success within $K$ tries needs $\tau = 0.90$ for $K = 1$, $0.44$ for $K = 4$ and $0.25$ for $K = 8$.
2. **Average capability vs. flakiness.** How often the agent succeeds on a typical task ($\bar{p} = \mathbb{E}[p_t]$), and whether failures are smeared across the middle ($0.10 < p_t < 0.90$, which I'll call *flaky*) or separated cleanly into solved and unsolved tasks. The intraclass correlation $\rho$ measures this: the share of outcome variance that sits between tasks rather than within them ($\rho \approx 0$: everything is flaky; $\rho \approx 1$: a sharp boundary). It needs no model: $\rho = (\text{pass}^2 - \bar{p}^2) / (\bar{p}(1 - \bar{p}))$.

Here, we have $n$ trials that produce $c_t$ passes for each task $t$. We call $p_t \in [0, 1]$ the success probability of each task.

We can get these quantities by modelling the results. On task $t$, the $n$ trials are $n$ coin flips with bias $p_t$. We map $p_t$ to log-odds $\eta_t = \operatorname{logit}(p_t) = \log\!\frac{p_t}{1 - p_t}$ and draw $\eta_t$ from a Normal:

$$
\begin{aligned}
c_t \mid p_t &\sim \operatorname{Binomial}(n, p_t) \\
p_t &= \operatorname{invlogit}(\eta_t) \\
\eta_t &\sim \mathcal{N}(\mu, \sigma^2) \\
\mu &= z_0 \sigma, \qquad z_0 \sim \mathcal{N}(0, 1) \\
\sigma &= \sqrt{\frac{\pi^2}{3}\,\frac{\rho_{\text{lat}}}{1 - \rho_{\text{lat}}}}, \qquad \rho_{\text{lat}} \sim \operatorname{Beta}(1, 0.5)
\end{aligned}
$$

$\mu$ sets the baseline log-odds of success. $\sigma$ sets how spread out the tasks are: a small $\sigma$ keeps them in the flaky middle, a large $\sigma$ pushes them toward `0` and `1`.

I put the priors on $z_0 = \mu / \sigma$ and on $\rho_{\text{lat}}$ (the log-odds version of $\rho$) rather than on $\mu$ and $\sigma$ directly, because both are flat on something interpretable: $z_0 \sim \mathcal{N}(0, 1)$ gives a uniform prior on the share of tasks above `50%`, and $\rho_{\text{lat}} \sim \operatorname{Beta}(1, 0.5)$ gives a nearly uniform prior on the probability-scale intraclass correlation $\rho$ (a flat prior on $\rho_{\text{lat}}$ gets squashed by the sigmoid, and a naive `HalfNormal` on $\sigma$ would cap it and invent flakiness on sharply separated benchmarks).

The reliability survival curve drops out in closed form:

$$
C(\tau) = P(p_t \ge \tau) = \Phi\!\left(\frac{\mu - \operatorname{logit}(\tau)}{\sigma}\right)
$$

where $\Phi$ is the standard Normal CDF. From the posterior over $(\mu, \sigma)$, we read off $C(\tau)$ with full credible intervals, the flaky share $C(0.10) - C(0.90)$, the mean pass rate $\bar{p}$, and the intraclass correlation $\rho$.

One caveat. With 4 trials per task, the data are just the histogram of pass counts (`0/4` to `4/4`), which holds the same information as `pass^1` to `pass^4`. $C(\tau)$ and `pass@8` go beyond that, so they lean on the Logistic-Normal model. The model doesn't find information that `pass^k` throws away. It adds credible intervals, pooling across tasks and extrapolation, and its shape is worth checking against the count histogram.

![[blog/img/pass-k-exp1-survival.png]]

Fit this Logistic-Normal model to `Agent A` and `Agent B`, and neither agent is universally better. With $n = 4$ trials we cannot tell what happens as $K \to \infty$, but in Panel A we *can* see that their reliability curves **cross** around $\tau \approx 0.60$ (brackets are 95% credible intervals):

| | **Agent A** | **Agent B** | **$P(A > B)$** |
| --- | --- | --- | --- |
| Expected success, 1 try | `40%` | `35%` | `67%` |
| Expected success, 8 tries with a verifier (`pass@8`) | `71% [49, 89]` | `39% [20, 61]` | `98%` |
| Tasks with ≥ 90% success within 8 tries ($\tau = 0.25$) | `55% [34, 75]` | `37% [19, 58]` | `88%` |
| Tasks with ≥ 90% success in 1 try ($\tau = 0.90$) | `17% [3, 38]` | `34% [16, 54]` | `11%` |

With a verifier and retries, A wins clearly, whether you ask about expected success or about per-task guarantees. Shipping on `pass^4` would throw away tasks that a handful of retries solves.

With one shot, A is still slightly ahead on expected success. B only wins if you need each task to be dependable on its own, for example when you route only some intents to the agent. Even then, the intervals on 20 tasks are wide, which a bare `35% vs. 25%` hides.

Panel B separates **which checkpoint is ready to ship** from **which checkpoint to keep training**. Under GRPO-style RL, a task where every rollout fails or every rollout succeeds gives zero advantage, so the learning signal comes from tasks with mixed outcomes.

B has collapsed to a sharp boundary ($\rho = 0.95$, `0/20` mixed tasks): good for per-task guarantees, but with little gradient left. A is flakier ($\rho = 0.53$, `8/20` mixed tasks) and still has signal on a large part of the benchmark. The model can also predict this at your training group size: with groups of 16, about `66%` of tasks would give a mixed group for A, against `8%` for B. Moving B will mostly take new data, SFT, or more exploration.

---

## Stop Projecting Away What Matters

Agentic benchmarks do not need another exponent on `pass^k`. Please. Report the count histogram, pick the utility that matches your deployment, and put a credible interval on it.

Notes:

- I fit each agent separately, although both ran on the same 20 tasks. A joint model would use that pairing and show which tasks moved between checkpoints.
- Following the standard [Bayesian workflow](https://arxiv.org/abs/2011.01808), I checked both the prior and posterior predictive distributions: the prior predictive check caught that $\rho_{\text{lat}} \sim \operatorname{Uniform}(0, 1)$ was squashed away from sharp boundaries by the sigmoid (leading to $\operatorname{Beta}(1, 0.5)$), and posterior predictive checks reproduce the observed count histograms, mixed-task counts, and dispersion for both agents (Freeman–Tukey $p = 0.49$ for A, $0.50$ for B).
