---
title: "Gamma distribution"
aliases:
  - 5c34d536-2644-4386-ab72-509a274e1378
---

In the shape-rate parameterization ($\alpha > 0$, $\beta > 0$), a positive random variable $X \sim \operatorname{Gamma}(\alpha, \beta)$ has density:

$$
p(x \mid \alpha, \beta) = \frac{\beta^\alpha}{\Gamma(\alpha)}\, x^{\alpha - 1} e^{-\beta x}, \qquad x > 0
$$

Its mean and variance are:

$$
\mathbb{E}[X] = \frac{\alpha}{\beta}, \qquad \operatorname{Var}(X) = \frac{\alpha}{\beta^2}
$$

*(Watch out for library conventions: NumPy and SciPy use the shape-scale parameterization with $\theta = 1/\beta$, so $\operatorname{Gamma}(\alpha, \text{rate}=\beta)$ corresponds to `rng.gamma(alpha, 1 / beta)`.)*

# Key properties and Bayesian roles

- **Reciprocal:** $X \sim \operatorname{Gamma}(\alpha, \beta) \iff 1/X \sim \operatorname{InverseGamma}(\alpha, \beta)$ ([[inverse_gamma_distribution|Inverse-gamma distribution]]).
- **Scaling and sums:** For $c > 0$, $cX \sim \operatorname{Gamma}(\alpha, \beta / c)$; sums of independent Gammas with common rate $\beta$ add their shapes.
- **Conjugate prior:** The Gamma is [[conjugate_distributions|conjugate]] to the [[poisson_distribution|Poisson]] rate, the Exponential rate, the precision $\tau = \sigma^{-2}$ of a [[normal_distribution|Normal distribution]], and the scale parameter $b$ of a group of [[inverse_gamma_distribution|Inverse-Gamma]] variances.
- **Mixture building block:** Mixing a Poisson rate over a Gamma produces [[negative_binomial_distribution|the Negative Binomial distribution]]; mixing a Normal precision over $\operatorname{Gamma}(\nu/2, \nu/2)$ produces the [[student_t_distribution|Student-t distribution]] ([[gaussian_scale_mixture|Gaussian scale mixture]]).
- **Hyperprior on degrees of freedom:** $\operatorname{Gamma}(2, 0.1)$ (mean $20$, mode $10$) is the Juárez & Steel (2010) default prior for Student-$t$ degrees of freedom $\nu$ (see [[prior_choice|Prior choice]]).

# Normalizing constant

Setting $u = \beta x$ gives $\int_0^\infty x^{\alpha - 1} e^{-\beta x}\,\mathrm{d}x = \beta^{-\alpha}\int_0^\infty u^{\alpha - 1} e^{-u}\,\mathrm{d}u = \beta^{-\alpha}\Gamma(\alpha)$, where $\Gamma(\alpha + 1) = \alpha\Gamma(\alpha)$ follows by integration by parts.

([[inverse_gamma_distribution|Inverse-gamma distribution]] · [[conjugate_distributions|Conjugate distributions]] · [[gaussian_scale_mixture|Gaussian scale mixture]] · [[student_t_distribution|Student t distribution]] · [[negative_binomial_distribution|The Negative Binomial distribution]] · [[prior_choice|Prior choice]])
