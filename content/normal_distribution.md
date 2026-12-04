---
title: "Normal distribution"
---

The Normal distribution with mean $\mu \in \mathbb{R}$ and variance $\sigma^2 > 0$ has density:

$$
p(x \mid \mu, \sigma^2) = \frac{1}{\sqrt{2\pi\sigma^2}} \exp\!\left(-\frac{(x - \mu)^2}{2\sigma^2}\right)
$$

# Precision parameterization

Parameterizing by the precision $\tau = \sigma^{-2}$ simplifies [[conjugate_distributions|conjugate]] updates. Given a prior $\theta \sim \operatorname{Normal}(\mu_0, \tau_0^{-1})$ and observations $y_i \mid \theta \sim \operatorname{Normal}(\theta, w_i^{-1})$, precisions add and the posterior mean is precision-weighted:

$$
\begin{aligned}
\theta \mid y &\sim \operatorname{Normal}(\mu_n, \tau_n^{-1}) \\
\tau_n &= \tau_0 + \sum_{i=1}^n w_i \\
\mu_n &= \frac{\tau_0 \mu_0 + \sum_{i=1}^n w_i y_i}{\tau_n}
\end{aligned}
$$

The same algebra lets us integrate $\theta$ out in closed form, which is used for collapsed updates in [[ranking-providers-crossed-random-effects|crossed random-effects models]] and segment likelihoods in [[fearnhead-changepoint-sampling|Fearnhead changepoint sampling]].

For the variance $\sigma^2$, the [[inverse_gamma_distribution|Inverse-Gamma]] (or [[gamma_distribution|Gamma]] on $\tau$) is conjugate, though [[half_cauchy_distribution|Half-Cauchy]] scale mixtures are usually preferable for hierarchical scales ([[prior_choice|Prior choice]]). Mixing the variance of a Normal over a positive distribution gives a [[gaussian_scale_mixture|Gaussian scale mixture]] — including the [[student_t_distribution|Student-t]], [[cauchy_distribution|Cauchy]], and [[horsehoe|Horseshoe]] distributions. See also the [[zero_sum_normal_distribution|Zero-sum Normal distribution]].

([[conjugate_distributions|Conjugate distributions]] · [[gaussian_scale_mixture|Gaussian scale mixture]] · [[student_t_distribution|Student t distribution]] · [[inverse_gamma_distribution|Inverse-gamma distribution]] · [[fearnhead-changepoint-sampling|Exact Bayesian changepoint sampling (Fearnhead)]])
