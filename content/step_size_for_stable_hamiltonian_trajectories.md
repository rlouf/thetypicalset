---
title: "Step size for stable Hamiltonian trajectories"
date: 2022-05-17
lastmod: 2022-05-17
aliases:
  - 00cdf6ad-f3cc-4e9a-a084-c6dcf5681d9c
---

Let us consider the following Hamiltonian (corresponds to sampling from a univariate Gaussian with standard deviation $\sigma$):

$$
H(q, p) = q^2\,/\,2\sigma + p^2\,/\,2
$$

A leapfrog step with step size $\epsilon$ is a linear mapping between $\left(q(t), p(t)\right)$ and $\left(q(t+\epsilon), p(t+\epsilon)\right)$ with the following transition matrix:

$$
\begin{pmatrix}
1-\epsilon^2\,/\, 2\sigma^2 & \epsilon\\
-\epsilon/\sigma^2+\epsilon^3/4\sigma^4 & 1-\epsilon^2/2\sigma^2
\end{pmatrix}
$$

Whether this leads to a stable trajectory or diverges depends on the magnitude of thge eigenvalues:

$$
\left(1 - \epsilon^2/2\sigma^2\right) \pm (\epsilon/\sigma) \sqrt{\epsilon^2/4\sigma^2-1}
$$

When $\epsilon/\sigma > 2$ these eigenvalues are real and one will have absolute value greated than one. Trajectories computed with $\epsilon < 2\sigma$ are thus stable. For multi-dimensional problems, the stability will be determined by the width of the distribution in the most constrained region. Stability for general quadratic hamiltonian $K(p) = p^T M^{-1} p$

# References

- Neal Radford, MCMC using Hamiltonian dynamics (p 22)

([[hamiltonian_monte_carlo|Hamiltonian Monte Carlo]] · [[hoffman2011|The No-U-Turn Sampler: Adaptively Setting Path Lengths in Hamiltonian Monte Carlo]] · [[mass_matrix_acts_on_the_correlation_between_position_variables|Mass matrix acts on the correlation between position variables]])

