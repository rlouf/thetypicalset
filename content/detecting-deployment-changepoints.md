---
title: "Detecting regressions and fixes with a Bayesian changepoint model"
---

The [[ranking-providers-crossed-random-effects|weekly provider ranking]] treats a deployment's daily rates as independent around a static level. Over several weeks they are not: daily log-odds correlate at roughly $+0.36$ from one day to the next because providers deploy engine updates, change parser flags, or ship broken templates overnight. A random walk would spread an overnight fix over a week and give no date. We want a level that stays put and jumps. This is the changepoint model behind [Your open model isn't bad at tool calling](https://blog.dottxt.ai/your-open-model-isnt-bad-at-tool-calling.html).

# Model

For deployment $c$ (a provider's pooled endpoints on one model) on day $t \in \{1, \dots, T\}$, we observe $k_{ct}$ broken tool calls out of $n_{ct}$ requests. Letting $y_{ct}$ be the daily log-odds of a broken tool call, we model the counts with a [[binomial_distribution|Binomial]] likelihood and decompose $y_{ct}$ into a regime level ($\theta_{c, r(c,t)}$) plus a daily deviation ($\delta_{ct}$):

$$
\begin{aligned}
k_{ct} &\sim \operatorname{Binomial}\!\left(n_{ct},\, \operatorname{logistic}(y_{ct})\right) \\
y_{ct} &= \theta_{c, r(c,t)} + \delta_{ct}
\end{aligned}
$$

A single-day incident or a burst from one caller should show up as a bad day rather than a regime change, so daily deviations follow a heavy-tailed [[student_t_distribution|Student-t]] distribution with a per-deployment [[inverse_gamma_distribution|Inverse-Gamma]] variance pooled through a [[gamma_distribution|Gamma]] hyperprior:

$$
\delta_{ct} \sim t_\nu(0, \sigma_c^2), \qquad \sigma_c^2 \sim \operatorname{InverseGamma}(2, b), \qquad b \sim \operatorname{Gamma}(1, 1)
$$

Sharing one $\sigma^2$ across all deployments would miss real shifts on steady deployments (which vary within $10\%$) and invent shifts on noisy ones (which swing by $2\times$). Pooling through $b$ shrinks short histories toward the population without flattening genuine differences. Around the fitted regime levels, lag-1 residual autocorrelation drops from $+0.30$ to $+0.04$, so we keep days conditionally independent within a regime.

Each deployment's days are partitioned into contiguous regimes $r(c, t)$ lasting at least $L = 3$ days. Left unconstrained, a single day at $50\times$ the usual error rate can be read either as a Student-$t$ outlier or as a one-day regime, and the sampler swaps slowly between the two. After day $L$, a regime ends before the next day with a [[beta_distribution|Beta]]-distributed probability $\pi \sim \operatorname{Beta}(1, 9)$, and every new regime draws a fresh level independently from a [[normal_distribution|Normal]] population prior:

$$
\theta_{c, r} \sim \operatorname{Normal}(\mu_0, \tau^2), \qquad \tau^2 \sim \operatorname{InverseGamma}(1, 1)
$$

Drawing each regime afresh rather than from the previous level makes regimes conditionally independent given the cutpoints, which is what allows exact partition sampling. It also puts a wide prior on jumps (two independent draws from the population), so small fluctuations stay absorbed in daily noise. As in the ranking model, $\nu \sim \operatorname{Gamma}(2, 0.1)$ on a discrete grid with $\nu \ge 3$.

# Sampling

We fit two chains with Metropolis-within-[[gibbs_sampling|Gibbs sampling]]. Daily log-odds $y_{ct}$ are updated with a vectorized random-walk Metropolis step against the [[binomial_distribution|Binomial]] likelihood and the current regime level, weighted by the Student-$t$ precision $w_{ct} = \lambda_{ct} / \sigma_c^2$.

Conditional on $(y, w, \mu_0, \tau^2, \pi)$, each segment's level $\theta_{c,r}$ is [[conjugate_distributions|conjugate]] and integrates out in closed form, so we draw every deployment's cutpoints exactly with [[fearnhead-changepoint-sampling|Fearnhead's forward-backward recursion]] instead of reversible-jump proposals. We then sample the regime levels from their Normal conditionals, followed by a joint Metropolis shift moving $(\theta_{c,r}, y_{ct})$ together across each regime so zero-failure stretches do not freeze. The remaining updates ($\lambda_{ct}$, $\sigma_c^2$, $b$, $\nu$, $\mu_0$, $\tau^2$, and $\pi$) are standard conjugate draws from [[gamma_distribution|Gamma]], [[inverse_gamma_distribution|Inverse-Gamma]], [[normal_distribution|Normal]], and [[beta_distribution|Beta]].

# Reading off events

Because a changepoint's exact day is often uncertain by a day or two, we group contiguous days whose posterior changepoint probability exceeds $0.05$ and call a break (or fix) when error odds at least double (or halve) in the same direction across that run in at least $50\%$ of draws. We then refine the date to an hour on the hourly counts by picking the split hour that best separates the two rates, and compare total calls and failed calls over the $48$ hours on either side to tell a parser regression apart from clean traffic leaving.

([[bayesian_statistics|Bayesian statistics]] · [[ranking-providers-crossed-random-effects|Ranking inference providers with a crossed random-effects model]] · [[fearnhead-changepoint-sampling|Exact Bayesian changepoint sampling (Fearnhead)]] · [[gibbs_sampling|Gibbs sampling]] · [[conjugate_distributions|Conjugate distributions]])
