---
title: "Tool sprawl is a symptom of protocol fragmentation"
---

Debating whether an agent harness should expose four tools or forty misses the underlying problem. Tool sprawl happens because every new capability — external APIs via MCP, subagent delegation, interactive permissions, frontend daemon IPC — invents its own bespoke protocol and schema surface. Each layer is a rational patch when there is no unified resource boundary between the agent and the world around it. Operating systems ran into the same fragmentation in the late 1980s, and Plan 9 solved it by collapsing every resource behind one synthetic filesystem. Replace the boundary with a single filesystem primitive and the separate tool surfaces do not need better wrappers — they collapse.

([[agent-frameworks-rational-response|Agent frameworks are rational responses to an irrational constraint]] · [[agent-topology-emerges-from-facts|Agent topology should emerge from facts, not be declared]] · [[stream-as-transaction-log|The stream is a transaction log]] · [[an_api_is_good_when_you_do_not_think_about_it|An API is good when you do not think about it]] · [[blog/one-tool-everything-is-a-file|Everything Is a File: Building an Agent Harness on Plan 9]])
