---
title: "A model turn is a CPU timeslice, not the agent"
---

We call LLM systems agents while giving them the lifecycle of functions: `response = agent(prompt)`. Real work consists mostly of waiting for replies, approvals, tests, webhooks, and external events. An end-of-sequence token only means the model finished speaking, not that the task is done.

Operating systems already have the right vocabulary for this. A model invocation is a CPU timeslice, a durable responsibility is the process, an event is a signal, and blocking on a future condition (`wait_for`) is blocking on I/O. The unit of agent work is the durable process that spans turns, not a single response.

([[memory-is-not-continuity|Memory is not continuity]] · [[blog/your-agent-framework-is-a-chatbot|Your Agent Framework Is A Chatbot]] · [[stream-as-transaction-log|The stream is a transaction log]] · [[every-os-is-shaped-by-its-user|Every operating system is shaped by its user]])
