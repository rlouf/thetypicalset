---
title: "Student t distribution"
date: 2022-02-14
lastmod: 2022-02-15
aliases:
  - 9f774e2f-c51c-443e-bab4-5bd2f831f862
---

The location-scale Student-$t$ distribution $t_\nu(\mu, \sigma^2)$ with location $\mu \in \mathbb{R}$, scale $\sigma > 0$, and degrees of freedom $\nu > 0$ has density:

$$
p(x \mid \nu, \mu, \sigma^2) = \frac{\Gamma\!\left(\frac{\nu + 1}{2}\right)}{\Gamma\!\left(\frac{\nu}{2}\right)\sqrt{\pi \nu \sigma^2}} \left(1 + \frac{(x - \mu)^2}{\nu \sigma^2}\right)^{-\frac{\nu + 1}{2}}
$$

The degrees of freedom $\nu$ smoothly interpolate between heavy tails and Gaussian tails:

- $\nu = 1$ recovers the [[cauchy_distribution|Cauchy distribution]] (no finite mean or variance).
- $\nu \to \infty$ converges to $\operatorname{Normal}(\mu, \sigma^2)$ ([[normal_distribution|Normal distribution]]).
- The mean $\mu$ exists for $\nu > 1$; the variance $\frac{\nu}{\nu - 2}\sigma^2$ is finite only for $\nu > 2$.

In hierarchical models, replacing Normal random effects with Student-$t$ effects prevents a few extreme units or single-day incidents from inflating the scale parameter $\sigma$ or dragging the population centre.

# Normal-Gamma scale mixture

The Student-$t$ distribution is a [[gaussian_scale_mixture|Gaussian scale mixture]]:

$$
\begin{aligned}
X \mid \lambda &\sim \operatorname{Normal}\!\left(\mu,\, \frac{\sigma^2}{\lambda}\right) \\
\lambda &\sim \operatorname{Gamma}\!\left(\frac{\nu}{2},\, \frac{\nu}{2}\right)
\end{aligned}
\quad \Longleftrightarrow \quad X \sim t_\nu(\mu, \sigma^2)
$$

This auxiliary-variable representation makes Student-$t$ priors and likelihoods effortless inside a [[gibbs_sampling|Gibbs sampler]]:

1. Conditional on $\lambda$, $X$ is Gaussian with effective precision $\lambda / \sigma^2$, so every linear/hierarchical update stays conjugate.
2. Conditional on $(x, \mu, \sigma^2, \nu)$, each observation's precision weight has a conjugate [[gamma_distribution|Gamma]] full conditional:

$$
\lambda \mid x, \mu, \sigma^2, \nu \sim \operatorname{Gamma}\!\left(\frac{\nu + 1}{2},\, \frac{\nu + (x - \mu)^2 / \sigma^2}{2}\right)
$$

Outliers automatically receive small $\lambda$, down-weighting their pull on $\mu$ and $\sigma^2$.

# Choosing a prior on $\nu$

When $\nu$ is learned from the data, Juárez & Steel (2010) recommend $\nu \sim \operatorname{Gamma}(2, 0.1)$. In Binomial-logit hierarchical models with zero-count groups, truncating to $\nu \ge 3$ ensures finite variance so one-sided cells cannot drift indefinitely into the tail (see [[prior_choice|Prior choice]]).

([[gaussian_scale_mixture|Gaussian scale mixture]] · [[gamma_distribution|Gamma distribution]] · [[cauchy_distribution|Cauchy distribution]] · [[normal_distribution|Normal distribution]] · [[prior_choice|Prior choice]] · [[ranking-providers-crossed-random-effects|Ranking inference providers with a crossed random-effects model]] · [[detecting-deployment-changepoints|Detecting regressions and fixes with a Bayesian changepoint model]])
