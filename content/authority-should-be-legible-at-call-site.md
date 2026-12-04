---
title: "Agent authority should be legible at the call site"
---

Explaining an error, drafting a shell command, editing a file, and installing a system dependency have very different blast radii. Flat chat interfaces hide all of them behind identical sentences and only surface the difference afterward in a permission modal.

Authority should be explicit in the invocation itself before the model runs, following a visible ladder: `read`, `propose`, `write`, `execute`, `privileged`. Shells already use small symbols (`|`, `>`, `&`) to carry operational meaning. Encoding the authority level in the call-site syntax puts the control plane in punctuation and leaves plain English as the payload.

([[agent-is-not-the-workspace|The agent is not the workspace]] · [[safety-lives-in-the-namespace|Agent safety should live in the namespace, not in permission modals]] · [[blog/a-comma-and-a-question-mark|A comma and a question mark]])
