---
title: "Exact Bayesian changepoint sampling (Fearnhead)"
---

Sampling an unknown number of changepoints changes the dimension of the parameter space. The general approach is [[reversible_jump_mcmc|Reversible-jump MCMC]], which requires split and merge proposals and often mixes slowly. When segment parameters are independent and [[conjugate_distributions|conjugate]] to the segment likelihood, Fearnhead (2006) integrates them out and draws the partition directly in $O(T^2)$ time by forward-backward dynamic programming.

# Segment marginal likelihood

Consider a sequence $y_1, \dots, y_T$ with known precisions $w_1, \dots, w_T$ (for example, latent daily log-odds conditioned on Student-$t$ weights inside a [[gibbs_sampling|Gibbs sampler]]). Within any segment $[s, t)$, observations share a level $\theta \sim \operatorname{Normal}(\mu_0, \tau^2)$:

$$
y_i \mid \theta \sim \operatorname{Normal}(\theta, w_i^{-1}), \qquad i \in \{s, \dots, t - 1\}
$$

Let $W_{s:t} = \sum_{i=s}^{t-1} w_i$ and $S_{s:t} = \sum_{i=s}^{t-1} w_i (y_i - \mu_0)$. Integrating out $\theta$ gives the log marginal likelihood of segment $[s, t)$ up to a constant independent of the partition:

$$
\log P(y_{s:t}) = -\frac{1}{2}\log\!\left(1 + \tau^2 W_{s:t}\right) + \frac{1}{2}\,\frac{\tau^2 S_{s:t}^2}{1 + \tau^2 W_{s:t}}
$$

Because $W_{s:t}$ and $S_{s:t}$ are differences of prefix sums, all $\binom{T+1}{2}$ segment likelihoods can be evaluated at once.

# Forward-backward pass

Let $g(s, t)$ be the log-prior of segment $[s, t)$. With a constant hazard $\pi$ after a minimum run length $L$, invalid segments shorter than $L$ get $-\infty$, starting a segment at $s > 0$ adds $\log \pi$, and each eligible day inside $[s, t)$ where the segment could have ended and did not adds $\log(1 - \pi)$. Write $Q(s, t) = \log P(y_{s:t}) + g(s, t)$.

Define $A_t$ as the log marginal likelihood of all valid partitions of $[0, t)$, starting from $A_0 = 0$:

$$
A_t = \log \sum_{s=0}^{t-1} \exp\!\left(A_s + Q(s, t)\right), \qquad t = 1, \dots, T
$$

To sample an exact partition from $P(\text{cutpoints} \mid y)$, walk backwards from $e = T$: draw the start $s \in \{0, \dots, e - 1\}$ with log-probability proportional to $A_s + Q(s, e)$, record $s$ as a regime start, set $e \leftarrow s$, and repeat until $e = 0$. Given the cutpoints, draw each segment's level from its conjugate [[normal_distribution|Normal]] posterior.

# References

- Paul Fearnhead, *Exact and efficient Bayesian inference for multiple changepoint problems*, Statistics and Computing 16 (2006), 203–213.

([[detecting-deployment-changepoints|Detecting regressions and fixes with a Bayesian changepoint model]] · [[gibbs_sampling|Gibbs sampling]] · [[reversible_jump_mcmc|Reversible-jump MCMC]] · [[conjugate_distributions|Conjugate distributions]] · [[bayesian_statistics|Bayesian statistics]])
