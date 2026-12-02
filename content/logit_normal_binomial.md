---
title: "Logit-Normal Binomial"
---

Grouped count data $(n_i, k_i)$ rarely match the variance $n_i p_i (1 - p_i)$ of a plain [[binomial_distribution|Binomial]] model. Unmeasured covariates, shifting traffic mixes, or temporal correlation create extra-binomial dispersion; ignoring it makes credible intervals far too narrow.

There are two standard ways to add overdispersion to a Binomial likelihood: on the probability scale (Beta-Binomial) or on the log-odds scale (Logit-Normal Binomial, also called a Binomial GLMM with an observation-level random effect).

# Beta-Binomial vs Logit-Normal Binomial

Putting a [[beta_distribution|Beta]] prior on each group's probability $p_i \sim \operatorname{Beta}(\alpha, \beta)$ lets us integrate $p_i$ out in closed form to get the Beta-Binomial marginal likelihood. That is convenient for a single unstructured population, but awkward once $p_i$ depends on multiple covariates or nested/crossed group effects, since $\alpha$ and $\beta$ must stay positive and linked to the mean.

Putting the dispersion on the unconstrained log-odds scale instead gives the Logit-Normal Binomial:

$$
\begin{aligned}
k_i &\sim \operatorname{Binomial}\!\left(n_i,\, \operatorname{logistic}(z_i)\right) \\
z_i &= \eta_i + \delta_i, \qquad \delta_i \sim \operatorname{Normal}(0, \tau^2)
\end{aligned}
$$

The marginal likelihood no longer has a closed form, but additive linear and hierarchical terms stack directly inside $\eta_i$ on $\mathbb{R}$, and replacing $\delta_i$ with a [[student_t_distribution|Student-t]] distribution handles isolated outlier observations without changing the structure. Inside a [[gibbs_sampling|Gibbs sampler]], once we condition on the latent $z_i$ (updated by Metropolis or [[polya_gamma_augmentation|Polya-Gamma augmentation]]), every layer above $z_i$ sees a Gaussian observation and keeps conjugate updates.

# References

- N. E. Breslow & D. G. Clayton, *Approximate Inference in Generalized Linear Mixed Models*, JASA 88 (1993), 9–25.
- Andrew Gelman & Jennifer Hill, *Data Analysis Using Regression and Multilevel/Hierarchical Models* (2007).
- Xavier A. Harrison, *A comparison of observation-level random effect and Beta-Binomial models for modelling overdispersion in Binomial data in ecology & evolution*, PeerJ 3 (2015), e1114.

([[binomial_distribution|Binomial distribution]] · [[beta_distribution|Beta distribution]] · [[normal_distribution|Normal distribution]] · [[rasch_model|Rasch model]] · [[ranking-providers-crossed-random-effects|Ranking inference providers with a crossed random-effects model]] · [[detecting-deployment-changepoints|Detecting regressions and fixes with a Bayesian changepoint model]])
