---
title: "Normal distribution"
---

The Normal (Gaussian) distribution with mean $\mu \in \mathbb{R}$ and variance $\sigma^2 > 0$ has probability density:

$$
p(x \mid \mu, \sigma^2) = \frac{1}{\sqrt{2\pi\sigma^2}} \exp\!\left(-\frac{(x - \mu)^2}{2\sigma^2}\right)
$$

It is the maximum-entropy distribution on $\mathbb{R}$ for a fixed mean and variance, and the natural default for additive effects whose scale is known or hierarchically pooled.

# Precision parameterization and conjugate updates

In Bayesian algebra and [[gibbs_sampling|Gibbs sampling]], it is often cleaner to parameterize the Normal by its **precision** $\tau = \sigma^{-2}$. When combining a Normal prior $\theta \sim \operatorname{Normal}(\mu_0, \tau_0^{-1})$ with conditionally Normal observations $y_i \mid \theta \sim \operatorname{Normal}(\theta, w_i^{-1})$, precisions simply add and the posterior mean is the precision-weighted average:

$$
\begin{aligned}
\theta \mid y &\sim \operatorname{Normal}\!\left(\mu_n,\, \tau_n^{-1}\right) \\
\tau_n &= \tau_0 + \sum_{i=1}^n w_i \\
\mu_n &= \frac{\tau_0 \mu_0 + \sum_{i=1}^n w_i y_i}{\tau_n}
\end{aligned}
$$

The same identity lets us integrate $\theta$ out analytically in closed form — the engine behind collapsed updates in [[ranking-providers-crossed-random-effects|crossed random-effects models]] and segment marginal likelihoods in [[fearnhead-changepoint-sampling|Fearnhead changepoint sampling]].

# Conjugacy and extensions

- **Self-conjugate for the mean:** Normal prior + Normal likelihood (known variance) yields a Normal posterior ([[conjugate_distributions|Conjugate distributions]]).
- **Variance / precision priors:** The [[inverse_gamma_distribution|Inverse-Gamma]] (for $\sigma^2$) and [[gamma_distribution|Gamma]] (for $\tau = \sigma^{-2}$) are conjugate, though [[half_cauchy_distribution|Half-Cauchy]] scale mixtures are usually safer for hierarchical scale parameters ([[prior_choice|Prior choice]]).
- **Heavy-tailed generalizations:** Mixing the variance of a Normal over a positive distribution produces a [[gaussian_scale_mixture|Gaussian scale mixture]] — including the [[student_t_distribution|Student-t]], [[cauchy_distribution|Cauchy]], and [[horsehoe|Horseshoe]] distributions — keeping exact Normal full conditionals inside Gibbs samplers.
- **Sum-to-zero constraints:** For identifiable group effects without an extra ridge against the intercept, see the [[zero_sum_normal_distribution|Zero-sum Normal distribution]].

([[conjugate_distributions|Conjugate distributions]] · [[gaussian_scale_mixture|Gaussian scale mixture]] · [[student_t_distribution|Student t distribution]] · [[inverse_gamma_distribution|Inverse-gamma distribution]] · [[fearnhead-changepoint-sampling|Exact Bayesian changepoint sampling (Fearnhead)]])
