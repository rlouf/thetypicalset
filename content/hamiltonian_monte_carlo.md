---
title: "Hamiltonian Monte Carlo"
---

Hamiltonian Monte Carlo (HMC) is a gradient-based [[markov_chain_monte_carlo_new|Markov Chain Monte Carlo]] algorithm for sampling from continuous target densities $\pi(q)$. Instead of proposing local random walks that diffuse slowly in high dimensions, it augments the state $q$ with an auxiliary momentum variable $p \sim \operatorname{Normal}(0, M)$ and follows trajectories of constant energy on the augmented space $(q, p)$.

# Dynamics

Defining the potential energy $U(q) = -\log \pi(q)$ and kinetic energy $K(p) = \frac{1}{2} p^T M^{-1} p$, the Hamiltonian is:

$$
H(q, p) = U(q) + K(p)
$$

The trajectory evolves according to Hamilton's equations:

$$
\begin{aligned}
\frac{\mathrm{d}q}{\mathrm{d}t} &= \frac{\partial H}{\partial p} = M^{-1} p \\
\frac{\mathrm{d}p}{\mathrm{d}t} &= -\frac{\partial H}{\partial q} = \nabla \log \pi(q)
\end{aligned}
$$

Because exact Hamiltonian flow preserves volume and leaves $H(q, p)$ invariant, we discretize it with a symplectic integrator (typically leapfrog with step size $\epsilon$ for $L$ steps) and correct discretization error with a Metropolis-Hastings accept/reject step of probability $\min\!\left(1, \exp(H(q, p) - H(q', p'))\right)$. Taking a single leapfrog step recovers [[metropolis_adjusted_langevin_algorithm|MALA]].

# Tuning and variants

- Step size $\epsilon$ must stay below the stability limit set by the narrowest curvature of the target ([[step_size_for_stable_hamiltonian_trajectories|Step size for stable Hamiltonian trajectories]]).
- The mass matrix $M$ preconditions the geometry by rotating and rescaling correlated directions ([[mass_matrix_acts_on_the_correlation_between_position_variables|Mass matrix acts on the correlation between position variables]]).
- Setting the integration length $L$ adaptively leads to NUTS ([[hoffman2011|The No-U-Turn Sampler]]).
- Variants that avoid discarding intermediate points or re-sampling momentum every step include [[orbital_mcmc|Orbital MCMC]] and [[perpetual_hmc|Perpetual HMC]].

# References

- Radford M. Neal, *MCMC using Hamiltonian dynamics*, Handbook of Markov Chain Monte Carlo (2011).
- Michael Betancourt, *A Conceptual Introduction to Hamiltonian Monte Carlo* ([ArXiv](https://arxiv.org/abs/1701.02434)).

([[bayesian_statistics|Bayesian statistics]] · [[markov_chain_monte_carlo_new|Markov Chain Monte Carlo]] · [[blackjax|Blackjax]] · [[hoffman2011|The No-U-Turn Sampler: Adaptively Setting Path Lengths in Hamiltonian Monte Carlo]] · [[step_size_for_stable_hamiltonian_trajectories|Step size for stable Hamiltonian trajectories]] · [[mass_matrix_acts_on_the_correlation_between_position_variables|Mass matrix acts on the correlation between position variables]] · [[orbital_mcmc|Orbital MCMC]])
