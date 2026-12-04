---
title: "Zero-inflated Negative Binomial"
date: 2022-02-14
lastmod: 2022-02-15
aliases:
  - ecec9c59-d480-4e23-bb22-1fea611c0ddf
---

The Zero-inflated [[negative_binomial_distribution|Negative Binomial]] (ZINB) model adresses both zero inflation and overdispersion in the data. It can be expressed as:

$$
X_j \sim (1-\pi_j)\; \mathds{1}_{w_j=0} + \pi_j\; \operatorname{NegativeBinomial}(\mu_j, r)
$$

where the $w_j$ are indivicator variables such that $w_j=x_j=0$ with probability $1-\pi_j$ and $w_j=1$ with probability $\pi_j$. We typically model the $w_j$ using a logistic model.

# Sample

We can use the method described in (neelon) to sample the ZINB model with a logistic mode:

1.  Use [[polya_gamma_augmentation|Polya-Gamma]] [[gibbs_sampling|Gibbs sampling]] (Polson et al. 2013) to sample the parameters of the logistic regression model;
2.  Use the same Polya-Gamma Gibbs sampler to sample the parameters of the negative binomial;
3.  Update $r$ using an MCMC step;
4.  Update the $w_j$ from their discrete full conditional distributions.

([[negative_binomial_distribution|The Negative Binomial distribution]] · [[polya_gamma_augmentation|Polya-Gamma augmentation]] · [[gibbs_sampling|Gibbs sampling]] · [[mixtures_of_poisson|Mixtures of Poisson]])

