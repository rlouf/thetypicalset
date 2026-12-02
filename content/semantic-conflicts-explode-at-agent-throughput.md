---
title: "At agent throughput, textual conflicts shrink and semantic conflicts explode"
---

Agents tend to make small, targeted edits rather than sprawling refactors, so line-level merge conflicts can actually drop when several agents work in parallel. What grows fast is semantic conflict: two branches that merge cleanly as text but break an invariant together, two migrations adding incompatible types, or two agents fixing the same bug in different files.

Git's optimistic concurrency worked because humans coordinated out-of-band and could still be asked what they meant at merge time. By the time an agent's branch is merged, its session is over and its reasoning is gone. Unless commits carry intent alongside the diff, conflict detection has to move from files and lines up to tasks and intent.

([[git-storage-survives-workflow-breaks|Git's storage layer survives the agent era; its workflow layer does not]] · [[bounded-structure-is-mergeable|Bounded structure is mergeable; free text is not]] · [[agent-sessions-externalize-reasoning|Agent sessions make reasoning explicit]] · [[diff-residue-thinking|The diff is the residue of thinking]])
