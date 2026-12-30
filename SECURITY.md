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
- `on` keeps the connector running whenever the machine's owner is logged in, so what the web sends can reach the agent without a terminal open. Only the owner turns it on, and `off` stops it. It runs as that user, with no extra rights. The machine's key stays in `~/.awflow` and is not written into the service file.
- The connector never updates itself, and never applies stages, repos or templates by itself. That happens when the owner runs the command or allows the agent to. The awflow skill does not approve its own commands in advance.

## What leaves a machine

Every Markdown file under `aidlc/` except hidden folders, PNG, JPEG, GIF and WebP images in the folders of the work, records of the work, and the last message the agent wrote when it asked a question. The files that belong to each Unit are matched to git commits, and the commit id, message, author name, time and file names are sent too (not e-mail addresses, not code; `--no-commits` turns this off). Values that look like passwords, tokens or keys are removed first. That removal is a safety net, not a guarantee: do not put secrets in documents. Images are sent as they are.

## Running it for a team

- Put it behind HTTPS and leave `AWFLOW_INSECURE_COOKIE` unset.
- Set your own `POSTGRES_PASSWORD`. Do not publish the database port.
- Set `AWFLOW_TRUST_PROXY` only when a proxy you control sets `X-Forwarded-For`.
- Set `AWFLOW_SECRET` and require two-step sign-in in the organisation rules. The secret encrypts the keys that make the codes.
- Allowed networks limit people, not machines or API tokens, which use their own keys. Behind a proxy, set `AWFLOW_TRUST_PROXY` first, or no address can be checked.
- Pages allow only awflow's own scripts (Content-Security-Policy) and cannot be shown inside another site. If your proxy sets its own policy, keep the one awflow sends.
- API tokens only read, and stop working when the admin who created them leaves. Give each program its own token, limited to the projects it needs.
- Passwords are stored with scrypt. Session, machine and device keys are stored only as hashes.
- The audit log blocks edits and deletes through a database trigger. The only exception is the retention time an admin sets in the organisation rules; each clean-up is itself recorded. Someone with full access to the database can still remove the trigger, and rebuild the check, so send the log elsewhere with `AWFLOW_AUDIT_STDOUT=1` if you need stronger proof.
