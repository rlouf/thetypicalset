---
title: "Bounded structure is mergeable; free text is not"
---

Collaborative editors solved concurrent prose with character-level CRDTs because almost any interleaving of characters still produces readable text. Code breaks that assumption. Intermediate states have to stay syntactically and semantically valid, so merging characters or lines blindly produces broken programs.

The more constrained the artifact (prose, source code, strongly typed code, schema-bounded structures), the smaller the space of valid states and the cleaner the merge rules become. Structure makes concurrent edits tractable in the same way it makes constrained generation tractable.

([[semantic-conflicts-explode-at-agent-throughput|At agent throughput, textual conflicts shrink and semantic conflicts explode]] · [[model-space-transport-space|Model space and transport space have always been conflated]] · [[facts-not-objects|The fundamental unit of LLM output is a fact, not an object]])
