---
title: "Exact Bayesian changepoint sampling (Fearnhead)"
---

Sampling an unknown number of changepoints in a time series is a trans-dimensional problem: adding or removing a regime changes the number of parameters. The general-purpose tool is [[reversible_jump_mcmc|Reversible-jump MCMC]], which requires designing split/merge proposals that match dimensions and often mixes poorly. When observations are conditionally independent across segments and each segment's parameter has a [[conjugate_distributions|conjugate]] prior, Fearnhead (2006) shows we can bypass reversible jump completely and draw the **exact** posterior partition in $O(T^2)$ time using forward-backward dynamic programming.

# Segment marginal likelihood

Suppose a sequence $y_1, \dots, y_T$ is observed with known precisions $w_1, \dots, w_T$ (for instance, after conditioning on latent daily log-odds and Student-$t$ precision weights inside a [[gibbs_sampling|Gibbs sampler]]). Within any contiguous segment $[s, t)$, observations share a single level $\theta \sim \operatorname{Normal}(\mu_0, \tau^2)$:

$$
y_i \mid \theta \sim \operatorname{Normal}\!\left(\theta,\, w_i^{-1}\right), \qquad i \in \{s, \dots, t-1\}
$$

Because the [[normal_distribution|Normal]] prior is conjugate to the Normal likelihood, $\theta$ integrates out in closed form. Letting $W_{s:t} = \sum_{i=s}^{t-1} w_i$ and $S_{s:t} = \sum_{i=s}^{t-1} w_i (y_i - \mu_0)$, the log marginal likelihood of segment $[s, t)$ (up to a constant independent of the partition) is:

$$
\log P(y_{s:t}) = -\frac{1}{2}\log\!\left(1 + \tau^2 W_{s:t}\right) + \frac{1}{2}\,\frac{\tau^2 S_{s:t}^2}{1 + \tau^2 W_{s:t}}
$$

Notice that $W_{s:t}$ and $S_{s:t}$ are just differences of prefix sums, so all $\binom{T+1}{2}$ segment scores can be computed in one vectorized pass.

# Segment prior and minimum run length

Assigning each valid segment $[s, t)$ a log-prior $g(s, t)$ turns the problem into a semi-Markov partition. With a constant hazard $\pi$ after a minimum run length $L$:

- Segments shorter than $L$ (unless fixed at the boundary) receive $-\infty$.
- Starting a new regime at $s > 0$ contributes $\log \pi$.
- Each eligible day inside $[s, t)$ where the regime *could* have ended and did not contributes $\log(1 - \pi)$.

Let $Q(s, t) = \log P(y_{s:t}) + g(s, t)$ be the total log-score of segment $[s, t)$.

# Forward filtering, backward sampling

Define $A_t$ as the log marginal likelihood of all valid partitions of the prefix $[0, t)$, with $A_0 = 0$. The forward recursion sums over every valid start $s < t$ for the segment ending at $t$:

$$
A_t = \log \sum_{s=0}^{t-1} \exp\!\left(A_s + Q(s, t)\right), \qquad t = 1, \dots, T
$$

Once $A_0, \dots, A_T$ are computed, an exact draw from $P(\text{cutpoints} \mid y)$ walks backwards from $e = T$:

1. Sample the start $s \in \{0, \dots, e-1\}$ of the segment ending at $e$ with log-probability proportional to $A_s + Q(s, e)$.
2. Mark $s$ as a regime start, set $e \leftarrow s$, and repeat until $e = 0$.

Given the sampled cutpoints, each segment's level $\theta_r$ is drawn directly from its conjugate Normal posterior.

# References

- Paul Fearnhead, *Exact and efficient Bayesian inference for multiple changepoint problems*, Statistics and Computing 16 (2006), 203–213.

([[detecting-deployment-changepoints|Detecting regressions and fixes with a Bayesian changepoint model]] · [[gibbs_sampling|Gibbs sampling]] · [[reversible_jump_mcmc|Reversible-jump MCMC]] · [[conjugate_distributions|Conjugate distributions]] · [[bayesian_statistics|Bayesian statistics]])
