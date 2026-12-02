---
title: "Mixtures of Poisson"
aliases:
  - 3eacc5b3-e0fe-42ce-99fd-49bbcadb78f2
source: https://www.google.com/url?sa=t&rct=j&q=&esrc=s&source=web&cd=&ved=2ahUKEwjS-av03ZTwAhXDx4UKHZl8Cm4QFjAHegQICxAD&url=http%3A%2F%2Fwww.publications-sfds.fr%2Findex.php%2FJ-SFdS%2Farticle%2Fview%2F556%2F529&usg=AOvVaw2lGLIVq4VG3j-LVmO2EW_D
---

Many overdispersed count distributions arise from the [[poisson_distribution|Poisson distribution]] in one of two ways: mixing the rate $\Lambda$ over a positive distribution, or taking a compound Poisson sum $X = \sum_{i=1}^Z Y_i$ with $Z \sim \operatorname{Poisson}(\lambda)$.

# Rate mixtures

With $X \mid \Lambda \sim \operatorname{Poisson}(\Lambda)$:

- [[negative_binomial_distribution|Negative Binomial]]: $\Lambda \sim \operatorname{Gamma}(\alpha, \beta)$ (shape $\alpha > 0$, rate $\beta > 0$) gives $X \sim \operatorname{NegativeBinomial}\!\left(r = \alpha,\, p = \frac{\beta}{\beta + 1}\right)$ on $\{0, 1, 2, \dots\}$.
- Geometric: $\Lambda \sim \operatorname{Exponential}(\beta)$ (rate $\beta > 0$, i.e. $\alpha = 1$ above) gives $X \sim \operatorname{Geometric}\!\left(p = \frac{\beta}{\beta + 1}\right)$ on $\{0, 1, 2, \dots\}$.
- Neyman Type A: $\Lambda = L\theta$ with $L \sim \operatorname{Poisson}(\lambda)$ ($\lambda > 0$, $\theta > 0$) gives mean $\lambda\theta$ and variance $\lambda\theta(1 + \theta)$. Equivalently, $X = \sum_{i=1}^L Y_i$ with $Y_i \stackrel{\text{i.i.d.}}{\sim} \operatorname{Poisson}(\theta)$.

# Compound Poisson

With $X = \sum_{i=1}^Z Y_i$ and $Z \sim \operatorname{Poisson}(\lambda)$ ($\lambda > 0$):

- Pólya–Aeppli: $Y_i \stackrel{\text{i.i.d.}}{\sim} \operatorname{Geometric}(p)$ on $\{1, 2, \dots\}$ ($p \in (0, 1]$, $\lambda > 0$), with $P(X = 0) = e^{-\lambda}$, mean $\lambda / p$, and variance $\lambda(2 - p) / p^2$.
- [[negative_binomial_distribution|Negative Binomial]] (Quenouille 1949): $Y_i \stackrel{\text{i.i.d.}}{\sim} \operatorname{Logarithmic}(1 - p)$ on $\{1, 2, \dots\}$ ($P(Y_i = k) = -\frac{(1 - p)^k}{k \ln p}$, $p \in (0, 1)$) gives $X \sim \operatorname{NegativeBinomial}\!\left(r = -\frac{\lambda}{\ln p},\, p\right)$.

([[poisson_distribution|Poisson distribution]] · [[negative_binomial_distribution|The Negative Binomial distribution]] · [[gamma_distribution|Gamma distribution]] · [[gaussian_scale_mixture|Gaussian scale mixture]] · [[bayesian_statistics|Bayesian statistics]])
