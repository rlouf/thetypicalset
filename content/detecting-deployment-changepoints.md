---
title: "Detecting regressions and fixes with a Bayesian changepoint model"
---

The [[ranking-providers-crossed-random-effects|weekly provider ranking]] treats a deployment's daily error rates as independent draws around a static weekly level. Over multi-week windows, they are not: daily log-odds correlate at roughly $+0.36$ from one day to the next because providers deploy engine updates, change parser flags, or ship broken templates overnight. A random walk would smear a single deploy across a week and give no date; we want discrete regimes that stay put and jump. This is the changepoint model behind [Your open model isn't bad at tool calling](https://blog.dottxt.ai/your-open-model-isnt-bad-at-tool-calling.html).

# Generative model

For deployment $c$ (a provider's pooled endpoints on one model) on day $t \in \{1, \dots, T\}$, we observe $k_{ct}$ broken tool calls out of $n_{ct}$ requests:

$$
\begin{aligned}
k_{ct} &\sim \operatorname{Binomial}\!\left(n_{ct},\, \operatorname{logistic}(y_{ct})\right) \\
y_{ct} &= \theta_{c, r(c,t)} + \delta_{ct} \\
\delta_{ct} &\sim t_\nu\!\left(0,\, \sigma_c^2\right)
\end{aligned}
$$

Each deployment's days are partitioned into contiguous regimes $r(c, t)$ of at least $L = 3$ days (`MIN_RUN = 3`). After day $L$ of a regime, the regime ends before the next day with probability $\pi$, and every new regime draws a fresh level from a shared population prior:

$$
\begin{aligned}
\theta_{c, r} &\sim \operatorname{Normal}(\mu_0,\, \tau^2) \\
\sigma_c^2 &\sim \operatorname{InverseGamma}(2, b), \qquad b \sim \operatorname{Gamma}(1, 1) \\
\pi &\sim \operatorname{Beta}(1, 9), \qquad \tau^2 \sim \operatorname{InverseGamma}(1, 1) \\
\nu &\sim \operatorname{Gamma}(2, 0.1)\;\mathbb{I}(\nu \ge 3)
\end{aligned}
$$

# Why each choice matters

- **Independent regime levels ($\theta_{c,r} \sim \mathcal{N}(\mu_0, \tau^2)$).** Drawing each new regime's level afresh from the population prior rather than conditioning on the previous regime makes regimes conditionally independent given the cutpoints. That independence is what makes [[fearnhead-changepoint-sampling|exact forward-backward sampling]] of partitions possible, and it sets a naturally wide jump prior so small fluctuations stay absorbed in daily noise.
- **Heavy-tailed [[student_t_distribution|Student-t]] day noise ($\delta_{ct}$).** A one-day outage or a single caller's malformed prompt burst should register as a *bad day*, not a regime shift. The Student-$t$ residual absorbs isolated spikes without moving $\theta_{c,r}$ and lets the model flag bad days directly ($y_{ct} - \theta_{c,r} > \log 3$).
- **Minimum run length ($L = 3$ days).** Without a minimum regime length, a single $50\times$ spike is equally well explained as a one-day regime or as a Student-$t$ outlier, and the two explanations mix slowly. Requiring regimes to last at least three days separates sustained stack changes from single-day incidents (at the cost of treating a change on the final day of the window as a bad day until two more days arrive).
- **Hierarchically pooled per-deployment day variance ($\sigma_c^2$).** Some deployments hold steady within $10\%$; others swing by a factor of two every week. Sharing a single global $\sigma^2$ would miss real shifts on steady deployments and hallucinate shifts on noisy ones. Pooling $\sigma_c^2 \sim \operatorname{InverseGamma}(2, b)$ with a shared rate $b$ shrinks noisy short histories toward the population while preserving genuine stability differences.
- **Independent days within a regime.** Once regime levels are subtracted, lag-1 residual autocorrelation drops from $+0.30$ to $+0.04$: the step changes account for essentially all persistence, so an autoregressive day term has nothing left to explain.

# Inference

Two chains of Metropolis-within-[[gibbs_sampling|Gibbs sampling]] iterate over:

1. **Daily log-odds ($y_{ct}$):** Vectorized random-walk Metropolis against the [[binomial_distribution|Binomial]] likelihood and the current regime level, weighted by $w_{ct} = \lambda_{ct} / \sigma_c^2$.
2. **Exact regime partitions:** Conditional on $(y, w, \mu_0, \tau^2, \pi)$, the regime levels $\theta_{c,r}$ are [[conjugate_distributions|conjugate]] and integrated out analytically over every valid segment $(s, t)$. A [[fearnhead-changepoint-sampling|Fearnhead (2006) forward-backward pass]] draws the exact partition in $O(T^2)$ time per deployment — no reversible-jump proposals needed.
3. **Regime levels and joint shift:** Levels $\theta_{c,r}$ are drawn from their exact Normal posteriors, followed by a joint Metropolis move shifting $(\theta_{c,r}, y_{ct})$ together across every day in the regime. Leaving $(y_{ct} - \theta_{c,r})$ fixed prevents zero-failure regimes from freezing.
4. **Scale mixtures and hyperparameters:** Student-$t$ precision weights $\lambda_{ct}$ are drawn from [[gamma_distribution|Gamma]], $\sigma_c^2$ and $\tau^2$ from [[inverse_gamma_distribution|Inverse-Gamma]], $b$ from Gamma, $\nu$ on the discrete Juárez–Steel grid, $\mu_0$ from Normal, and $\pi$ from its conjugate [[beta_distribution|Beta]] posterior using the exact count of cutpoints versus eligible non-cut days.

# From posterior paths to dated events

A changepoint's exact day is often uncertain by a day or two, so probability mass spreads across adjacent days. Events are extracted directly from the posterior draws:

1. Group contiguous days where the per-day changepoint probability exceeds $0.05$.
2. Call a **break** (or **fix**) if the error odds at least double (or halve) in the same direction across that run in at least $50\%$ of posterior draws, dated to the likeliest day.
3. Refine the timestamp to the **hour** using hourly counts inside the surrounding window by finding the split hour that best separates the pre- and post-change rates.
4. Cross-check raw failed-call volume (`failed_ratio`) and total volume (`calls_ratio`) over the $48$ hours on each side: an error rate can double because a clean caller left rather than because a parser broke.

([[bayesian_statistics|Bayesian statistics]] · [[ranking-providers-crossed-random-effects|Ranking inference providers with a crossed random-effects model]] · [[fearnhead-changepoint-sampling|Exact Bayesian changepoint sampling (Fearnhead)]] · [[gibbs_sampling|Gibbs sampling]] · [[gaussian_scale_mixture|Gaussian scale mixture]] · [[conjugate_distributions|Conjugate distributions]])
