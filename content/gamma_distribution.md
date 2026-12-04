---
title: "Gamma distribution"
aliases:
  - 5c34d536-2644-4386-ab72-509a274e1378
---

In the shape-rate parameterization ($\alpha > 0$, $\beta > 0$), $X \sim \operatorname{Gamma}(\alpha, \beta)$ has density:

$$
p(x \mid \alpha, \beta) = \frac{\beta^\alpha}{\Gamma(\alpha)}\, x^{\alpha - 1} e^{-\beta x}, \qquad x > 0
$$

with mean $\alpha / \beta$ and variance $\alpha / \beta^2$. (NumPy and SciPy use the shape-scale parameterization $\theta = 1/\beta$, so $\operatorname{Gamma}(\alpha, \beta)$ is `rng.gamma(alpha, 1 / beta)`.)

Substituting $u = \beta x$ gives the normalizing constant: $\int_0^\infty x^{\alpha - 1} e^{-\beta x}\,\mathrm{d}x = \beta^{-\alpha}\Gamma(\alpha)$, where $\Gamma(\alpha + 1) = \alpha\Gamma(\alpha)$ by integration by parts.

# Relationships and conjugacy

- $X \sim \operatorname{Gamma}(\alpha, \beta) \iff 1/X \sim \operatorname{InverseGamma}(\alpha, \beta)$ ([[inverse_gamma_distribution|Inverse-gamma distribution]]).
- It is [[conjugate_distributions|conjugate]] to the [[poisson_distribution|Poisson]] rate, the Exponential rate, the precision $\tau = \sigma^{-2}$ of a [[normal_distribution|Normal distribution]], and the scale parameter of an Inverse-Gamma.
- Mixing a Poisson rate over a Gamma gives [[negative_binomial_distribution|the Negative Binomial distribution]]; mixing a Normal precision over $\operatorname{Gamma}(\nu/2, \nu/2)$ gives the [[student_t_distribution|Student-t distribution]] ([[gaussian_scale_mixture|Gaussian scale mixture]]).
- $\operatorname{Gamma}(2, 0.1)$ is the Juárez & Steel (2010) prior for Student-$t$ degrees of freedom $\nu$ ([[prior_choice|Prior choice]]).

([[inverse_gamma_distribution|Inverse-gamma distribution]] · [[conjugate_distributions|Conjugate distributions]] · [[gaussian_scale_mixture|Gaussian scale mixture]] · [[student_t_distribution|Student t distribution]] · [[negative_binomial_distribution|The Negative Binomial distribution]] · [[prior_choice|Prior choice]])
