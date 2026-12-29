# Security

## Report a problem

Please do not open a public issue. Tell the maintainers privately. If you do not know how to reach them, ask the person who runs your awflow.

Say what you did, what happened, and which version (`git rev-parse HEAD`).

## What awflow can do on a machine

The connector runs Claude Code on the developer's machine with text that came from the web. Anyone who can send text to an agent can ask it to do things that the agent is allowed to do there. So:

- Only people with a role in the project, or the work's owner, can send anything.
- Machine owners can require their OK for typed text, or for everything.
- By default the connector runs Claude Code with `--permission-mode acceptEdits`: the agent may edit files, but other commands still follow the project's allow list. Do not pass a mode that skips permissions.
- Text is passed to Claude Code through standard input, never through a shell.

## What leaves a machine

Every Markdown file under `aidlc/` except hidden folders, records of the work, and the last message the agent wrote when it asked a question. Values that look like passwords, tokens or keys are removed first. That removal is a safety net, not a guarantee: do not put secrets in documents.

## Running it for a team

- Put it behind HTTPS and leave `AWFLOW_INSECURE_COOKIE` unset.
- Set your own `POSTGRES_PASSWORD`. Do not publish the database port.
- Set `AWFLOW_TRUST_PROXY` only when a proxy you control sets `X-Forwarded-For`.
- Passwords are stored with scrypt. Session, machine and device keys are stored only as hashes.
- The audit log blocks edits and deletes through a database trigger. Someone with full access to the database can still remove the trigger, and rebuild the check, so send the log elsewhere with `AWFLOW_AUDIT_STDOUT=1` if you need stronger proof.
