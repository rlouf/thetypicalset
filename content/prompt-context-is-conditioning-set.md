---
title: "A language model's context is a conditioning set, not RAM"
---

Treating a context window like RAM is a category mistake. In RAM, unused bytes sit idle until read. In an autoregressive model, every token in the window is part of the conditioning set $x$ that shapes $p(s \mid x)$ — forty unused tool schemas or a 180 KB JSON payload do not wait quietly in the background, they shift the predictive distribution and raise entropy across every subsequent generation. Working storage and conditioning context are two different jobs. Large artifacts belong on disk, where the agent can filter them with Unix tools and bring only the relevant lines into the prompt. Separating storage from conditioning is what keeps the model sharp.

([[uncertainty_in_language_model|Uncertainty in language model]] · [[bayesian_statistics|Bayesian statistics]] · [[model-space-transport-space|Model space and transport space have always been conflated]] · [[colocation-useful-context|Colocation is what makes context useful]] · [[blog/one-tool-everything-is-a-file|Everything Is a File: Building an Agent Harness on Plan 9]])
