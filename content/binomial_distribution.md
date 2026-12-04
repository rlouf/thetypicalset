---
title: "Binomial distribution"
---

The Binomial distribution gives the number of successes $k \in \{0, 1, \dots, n\}$ in $n$ independent Bernoulli trials with probability $p \in [0, 1]$:

$$
P(K = k \mid n, p) = \binom{n}{k}\, p^k (1 - p)^{n - k}
$$

Its mean is $np$ and its variance is $np(1 - p)$.

# Log-odds parameterization

Writing $p = \operatorname{logistic}(\eta) = (1 + e^{-\eta})^{-1}$ puts the parameter on $\mathbb{R}$. Up to a constant independent of $\eta$:

$$
\log P(K = k \mid n, \eta) = k\eta - n \log\!\left(1 + e^\eta\right)
$$

Using this exact likelihood instead of a [[normal_distribution|Normal]] approximation on empirical log-odds $\log\frac{k + 1/2}{n - k + 1/2}$ matters when $k = 0$: the Binomial likelihood imposes a one-sided upper bound on $\eta$ rather than inventing a point estimate from the $1/2$ offset.

# Conjugacy and overdispersion

The [[beta_distribution|Beta distribution]] is [[conjugate_distributions|conjugate]] to the Binomial, updating $\operatorname{Beta}(\alpha, \beta)$ to $\operatorname{Beta}(\alpha + k, \beta + n - k)$. On the logit scale, [[polya_gamma_augmentation|Polya-Gamma augmentation]] yields conditionally Gaussian updates for [[gibbs_sampling|Gibbs sampling]].

Count data in practice are often overdispersed relative to $np(1 - p)$. Standard ways to handle this are adding an observation-level random effect $z_i = \eta_i + \delta_i$ (the [[logit_normal_binomial|Logit-Normal Binomial]], used in [[ranking-providers-crossed-random-effects|provider ranking]] and [[detecting-deployment-changepoints|changepoint detection]]) or integrating $p$ over a Beta prior to get a Beta-Binomial likelihood.

([[beta_distribution|Beta distribution]] · [[conjugate_distributions|Conjugate distributions]] · [[polya_gamma_augmentation|Polya-Gamma augmentation]] · [[ranking-providers-crossed-random-effects|Ranking inference providers with a crossed random-effects model]] · [[detecting-deployment-changepoints|Detecting regressions and fixes with a Bayesian changepoint model]])
