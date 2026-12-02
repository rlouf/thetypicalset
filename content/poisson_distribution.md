---
title: "Poisson distribution"
aliases:
  - 9c7e22e7-3be7-495c-bdbb-d8449e0222c1
---

The Poisson distribution models counts $k \in \{0, 1, 2, \dots\}$ occurring at a constant average rate $\lambda > 0$:

$$
P(K = k \mid \lambda) = \frac{\lambda^k e^{-\lambda}}{k!}
$$

Its mean and variance are both equal to $\lambda$.

# Conjugacy and overdispersion

The [[gamma_distribution|Gamma distribution]] is [[conjugate_distributions|conjugate]] to the Poisson rate: a $\operatorname{Gamma}(\alpha, \beta)$ prior updates to $\operatorname{Gamma}(\alpha + \sum k_i,\, \beta + n)$.

Real count data often have variance larger than the mean. Mixing the Poisson rate $\lambda$ over a positive distribution handles overdispersion cleanly ([[mixtures_of_poisson|Mixtures of Poisson]]); in particular, mixing $\lambda$ over a Gamma produces [[negative_binomial_distribution|the Negative Binomial distribution]].

([[gamma_distribution|Gamma distribution]] · [[conjugate_distributions|Conjugate distributions]] · [[mixtures_of_poisson|Mixtures of Poisson]] · [[negative_binomial_distribution|The Negative Binomial distribution]] · [[bayesian_statistics|Bayesian statistics]])
