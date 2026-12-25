# How AI tools were used

An AI coding agent (Claude Code) wrote most of the code, tests, infrastructure and documents in this repository from the rules in `CLAUDE.md` and the specification in `SPECS.md`.

What keeps that output honest:

- The central claim is tested, not stated: the drill stops a provider, kills the worker and then counts deliveries at the receiver, not in the sender's own tables.
- Adapters are tested over HTTP against the stub providers, and database rules against a real PostgreSQL.
- The database enforces the important rules itself: tenant isolation, one payload per provider, one notification per channel, no change to stored payloads.
- CI repeats every layer that does not need the cloud, including the drill.
