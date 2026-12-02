---
title: "Binomial distribution"
---

The Binomial distribution models the number of successes $k \in \{0, 1, \dots, n\}$ in $n$ independent Bernoulli trials, each with probability $p \in [0, 1]$:

$$
P(K = k \mid n, p) = \binom{n}{k}\, p^k (1 - p)^{n - k}
$$

Its mean is $\mathbb{E}[K] = np$ and its variance is $\operatorname{Var}(K) = np(1 - p)$.

# Log-odds parameterization

In hierarchical and regression models, it is usually cleaner to model the probability on the unconstrained log-odds scale $\eta = \operatorname{logit}(p) = \log\frac{p}{1 - p}$, so that $p = \operatorname{logistic}(\eta) = (1 + e^{-\eta})^{-1}$. Dropping the normalizing constant $\binom{n}{k}$, the log-likelihood is simply:

$$
\log P(K = k \mid n, \eta) = k\eta - n \log\!\left(1 + e^\eta\right) + \text{const}
$$

Working with the exact Binomial likelihood instead of a [[normal_distribution|Normal]] approximation on the empirical log-odds $\log\frac{k + 1/2}{n - k + 1/2}$ matters most when $k = 0$ (or $k = n$): an empirical approximation invents a point estimate from the $1/2$ continuity correction, whereas the exact likelihood properly encodes a one-sided bound ($0$ failures in $50{,}000$ trials rules out high error rates without pretending to know how far below zero the true log-odds lies).

# Overdispersion and conjugacy

- **Conjugacy:** The [[beta_distribution|Beta distribution]] is the [[conjugate_distributions|conjugate prior]] for $p$: a $\operatorname{Beta}(\alpha, \beta)$ prior updates to $\operatorname{Beta}(\alpha + k, \beta + n - k)$.
- **Latent-variable augmentation:** On the logit scale, [[polya_gamma_augmentation|Polya-Gamma augmentation]] turns the Binomial-logit likelihood into a conditionally Gaussian likelihood for [[gibbs_sampling|Gibbs sampling]].
- **Overdispersion:** Real count data almost always vary more than $np(1 - p)$ allows. Rather than trusting binomial standard errors, hierarchical models add a latent observation-level random effect $z_{i} = \eta_i + \delta_i$ (as in [[ranking-providers-crossed-random-effects|provider ranking]] and [[detecting-deployment-changepoints|changepoint detection]]) or marginalize $p$ over a Beta prior to obtain a Beta-Binomial likelihood.

([[beta_distribution|Beta distribution]] · [[conjugate_distributions|Conjugate distributions]] · [[polya_gamma_augmentation|Polya-Gamma augmentation]] · [[ranking-providers-crossed-random-effects|Ranking inference providers with a crossed random-effects model]] · [[detecting-deployment-changepoints|Detecting regressions and fixes with a Bayesian changepoint model]])
