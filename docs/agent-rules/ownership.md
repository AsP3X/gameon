# Ownership

**Applies to:** every work package.

The agent the owner starts does the whole task itself: the page, the server, the designs, the
deploy files and CI. There is no split by path, and no work is handed to another agent's CLI.

## Paths with a rule of their own

| Path | How it changes |
| ---- | -------------- |
| `AGENTS.md`, `docs/agent-rules/` | They belong to the owner. Change them only when the owner asks. |
| `web/src/protocol/generated/`, `fixtures/protocol/` | Generated from `skt-protocol`. Never edited by hand. |
| `fixtures/engine/` | Written by its generator from the reference engine. Never edited by hand. |
| `docs/protocol.md`, `docs/engine-conformance.md` | Only as [the protocol rule](protocol-contract.md) says. |
| `design/*.quill` | Only in Quill ([design sync](design-sync.md)). |
