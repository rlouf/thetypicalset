---
title: "The prompt-injection boundary and the KV-cache boundary are the same boundary"
---

Splitting context into trusted input (system policy, user intent, workspace rules) and untrusted external content (web pages, issue bodies, API responses) lines up with KV cache lifetimes. Trusted prefixes stay stable across turns and can be cached aggressively. Untrusted payloads change on every call and should be kept isolated so they cannot poison shared caches or leak into subsequent planning passes. Enforcing trust provenance adds no structural performance penalty because the security seam and the caching seam sit in the same place.

([[prompt-injection-is-authority-propagation|Prompt injection is an authority propagation problem]] · [[prompt-context-is-conditioning-set|A language model's context is a conditioning set, not RAM]] · [[blog/git-nix-bazel-for-prompts|Git, Nix, and Bazel for Prompts]])
