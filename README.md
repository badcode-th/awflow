# awflow

A web app where a team reads what an AI agent wrote and decides whether it may go on.

awflow sits on top of [AI-DLC](https://github.com/awslabs/aidlc-workflows) running in Claude Code. It shows every piece of work, the documents waiting for review and the questions the agent asked. When someone presses **Approve**, asks for changes or answers a question, the reply goes back into the same Claude Code chat on the developer's machine, and the agent carries on.

[ภาษาไทย](README.th.md)

## Problems from monitoring

A project admin creates a key on the **Problems** page. Monitoring posts JSON to `/api/intake` with `Authorization: Bearer <key>` and `title`, plus optional `detail`, `key` (same key means same problem) and `source`. A member with a role accepts or rejects each one. Accepting shows a message to paste into the agent's chat.

Automatic fixing is off by default and needs two switches: a project admin turns it on on the Problems page, and the machine owner runs `node ~/.awflow/awflow.mjs autofix on` in a separate clone (Claude Code only). The connector then cuts a new branch and starts an AI-DLC bugfix run, one at a time and at most 3 a day. It blocks the direct `git push` command, but this is not a sandbox: use a clone and a machine that cannot reach production. Open `claude` in that clone once and accept the folder trust prompt, so the AI-DLC permissions in the project apply to unattended runs. Questions and approvals still wait for a person. Secrets that match known patterns are masked, but personal data is not, so strip it before sending.

## Try it

With Docker:

```bash
docker compose up -d
```

Or with Node.js 22 or newer:

```bash
npm install
```

```bash
npm run dev
```

Open http://127.0.0.1:3000 and create the first administrator. Choose the sample project to look around without connecting anything.

Without Docker, data is stored in `.data/db`. To use PostgreSQL instead, set `DATABASE_URL` (see `.env.example`). Tables are created on start.

## Connect a developer's machine

You need Node.js 22 and Claude Code. The connector only pairs in a folder where AI-DLC is set up (it has an `aidlc/` folder). Open `claude` in that project once and accept the trust prompt. Otherwise Claude Code ignores the commands AI-DLC is allowed to run, and work stops halfway.

In awflow, open the project's settings and choose **Add machine**. The page takes you through it:

1. Say whose machine it is, and whether it uses Claude Code or Codex.
2. Open the agent in the project folder and accept its trust prompt. To prepare AI-DLC and Git by hand instead, the page has the commands. Codex needs Git. Claude Code works without it, but commits are then not shown.
3. Copy the message it gives you and paste it in the agent's chat, open in the project folder. The agent installs what is missing, connects the machine and gets the team's settings. The same command can be run by hand.
4. See that the connector is in contact, AI-DLC was found, and the agent's chat was found once the first work starts.

The connector pairs the machine and runs in the background from every login, one per project folder (launchd on macOS, systemd user services on Linux and WSL). No terminal stays open. While the machine sleeps or is off, approvals wait. After setup, tell the agent things like "get the latest from awflow", "update awflow" or "stop the connector": a skill in the project (`.claude/skills/awflow`, and `.agents/skills/awflow` for Codex) tells it which command to run. By hand they are `sync`, `update`, `status`, `on` and `off` after `node ~/.awflow/awflow.mjs`. `start` runs it in a terminal instead. The machine's key is kept in `~/.awflow`, readable only by its owner.

When awflow has a newer connector, the machine is marked **Old connector** and the page shows a message for the agent that updates it. It never updates by itself. The old one keeps working, without the new features.

An open Claude Code window does not show messages added from elsewhere. So while the chat for a piece of work is open, the connector waits, shows a notice on that computer, and sends once the chat is closed. Reopen it with `claude --resume`. The web also has a Send now button. Codex chats are not detected, so close them yourself.

## How it works

1. The connector reads the `aidlc/` folder every 3 seconds and sends status and documents. It removes values that look like secrets, never sends source code, and never changes AI-DLC's files.
2. When someone decides, awflow records their name, role, the time and the exact version they read. If the document changes afterwards, the decision no longer counts.
3. When every required role has approved, the connector checks that the documents on the machine are still that version, then runs `claude -p --resume` in the same chat.
4. awflow says the agent received it only after AI-DLC has written the result to its own record.

The connector sends only what a person pressed or typed on the web. It never turns off AI-DLC's check that a real person answered.

For questions asked in a chat, the connector also sends the agent's last message from that chat, so people can see what they are answering. Nothing else from a chat leaves the machine.

Each Unit also shows the commits that touched its files, read from git on the machine: the commit id, message, author name, time and file names, never the code. **Requirements** then shows, for each requirement, the Unit, the test or file that covers it and its latest commit. Turn the connector on with `--no-commits` to send none of this.

Before it sends an approval or an answer, the connector runs `git fetch` in the project folder and its recorded repos. If the current branch is behind its remote, the message waits until you pull, or until someone presses **Send now**. The connector never pulls, merges or pushes.

Answers and approvals for a work stay with the machine that first had its chat. If a second machine opens a chat on the same work, the work's page says so, and the owner of that machine can move delivery to it. When the first machine is disconnected, the other takes over.

Each project shows where its documents and code repos are and how many there are, read from AI-DLC's `aidlc/repos.json` or from the folders. **Pushed work** links to the branches, commits and merge or pull requests on GitHub or GitLab, self-hosted included. The connector builds these from the Git remote address, with user names, passwords and tokens removed on the machine, and from the output of the agent's own `git push`, `gh pr create` and `glab mr create`. It never contacts GitHub or GitLab, so it cannot tell that a request was closed, and it does not know a request someone opened on the site until it is merged and fetched.

## Who can do what

- **Roles** decide who can approve each stage. Administrators can add and rename roles.
- **Work owners cannot approve their own work**, and one person counts for one role per decision. Working alone? Turn both off in the project's settings.
- **Organisation rules** apply to every project. A project can be stricter, never looser.
- **Machine owners** choose what reaches their agent: everything, everything except typed text, or nothing without their OK.
- **Delegation** lets a colleague approve in your place while you are away. The record shows both names.
- **Disabling an account** signs the person out, disconnects their machines and stops anything not yet delivered.
- **Auditors** see every project and the audit log, and cannot change anything.
- **Accounts can have an end date.** After that day the account is disabled in the same way. At least one admin always has no end date.
- **Unfinished work** of someone who leaves can be handed to another member on their account page. The new person then counts as an owner too, so they cannot approve that work.
- **Organisation rules** can sign people out when idle, ask for the password before every approval, require two-step sign-in, allow only some networks, and set how long the audit log is kept.
- **Rule sets** hold approval rules that any project can copy. They can be saved to a file and loaded into another awflow.
- **Document templates** list the sections a document must have. awflow does not copy them into `aidlc/` itself. Run `node ~/.awflow/awflow.mjs templates` in the project folder: it puts the files in `awflow-templates/` and prints the command that copies them in. AI-DLC then asks for those sections.
- **Stages** can be turned on or off per project, under Project settings. Run `node ~/.awflow/awflow.mjs plan` in the project folder to put the choice to use: it writes one file, `aidlc/scopes/awflow.md`, and has AI-DLC load it. Start work with `/aidlc --scope awflow "..."`. Work already running keeps its plan, and awflow cannot stop someone from starting work with another plan.
- **Reference repos** are repos the agent should read but not change, such as an API the project calls. A project admin lists them in the project's Repo tab. Run `node ~/.awflow/awflow.mjs context` in the project folder: it fetches the latest version of each into `.awflow/context/` with that machine's own Git access and writes `.claude/rules/awflow-context.md`, which tells Claude Code what they are and to refresh them before new work. For Codex it prints a line to add to `AGENTS.md`. awflow stores no Git passwords and refuses addresses that contain one.
- **The audit log** records sign-ins and changes to accounts, roles, rules and machines. It cannot be edited from the app. **Check for tampering** finds entries that were changed or deleted in the database.

## Settings

| Variable | What it does |
| --- | --- |
| `DATABASE_URL` | Use PostgreSQL instead of the built-in database |
| `AWFLOW_DATA_DIR` | Where the built-in database is kept. Default `.data/db` |
| `AWFLOW_LANG` | `en` or `th` for people who have not chosen. Unset follows each browser |
| `AWFLOW_AUDIT_STDOUT` | `1` also prints each audit entry as a line of JSON, for a central log |
| `AWFLOW_URL` | Public address, used for links in notifications |
| `AWFLOW_SECRET` | At least 32 random characters. Needed for two-step sign-in. Keep it with your backups: without it, nobody with two-step sign-in can enter a code |
| `AWFLOW_SMTP_URL` | Mail server, such as `smtps://user:password@mail.example.com`. Email also needs `AWFLOW_MAIL_FROM` and `AWFLOW_URL` |
| `AWFLOW_MAIL_FROM` | Sender address for email |
| `AWFLOW_TRUST_PROXY` | Number of reverse proxies in front. Needed to record IP addresses. Leave unset without a proxy, because the address can be forged |
| `AWFLOW_INSECURE_COOKIE` | `1` allows sign-in over plain HTTP. Use only on your own machine |
| `AWFLOW_WEBHOOK_ALLOW_PRIVATE` | `1` lets webhooks call addresses inside your network |

To let other people in, put awflow behind a reverse proxy with HTTPS.

## Locked out

If no admin can sign in, run this on the server. It enables the account, makes it an admin and prints a new password. With the built-in database, stop awflow first and add `--web-is-stopped`.

```bash
npm run recover-admin -- USERNAME
```

With Docker:

```bash
docker compose exec web node recover-admin.mjs USERNAME
```

This also turns off two-step sign-in for that account. If the allowed networks lock everyone out, add `--clear-networks`.

## Read data from other programs

An admin creates a token under **Organisation rules**, **API tokens**. It can read projects, work, approvals, questions and the audit log. It cannot approve anything.

```bash
curl -H "Authorization: Bearer $AWFLOW_TOKEN" "https://awflow.example.com/api/v1/approvals?state=open"
```

`/api/v1/openapi.json` describes every address and field.

## Back up and restore

With Docker or PostgreSQL, awflow can keep running while you back up. To restore on a new server, start only the database, load the backup, then start the rest.

```bash
docker compose exec -T db pg_dump -U awflow -Fc awflow > awflow.dump
```

```bash
docker compose up -d --wait db
```

```bash
docker compose exec -T db pg_restore -U awflow --no-owner -d awflow < awflow.dump
```

```bash
docker compose up -d
```

With the built-in database, stop awflow first, then copy the folder. A copy taken while it runs may be damaged.

```bash
tar -czf awflow-data.tgz -C .data db
```

A backup holds password hashes and every synced document. Keep it as safe as the server.

## Documents

**Documents** opens the Markdown files under `aidlc/` as a wiki: folders, links between pages, pages that link here, headings, search and a graph of how pages link. Images in a piece of work's folder are shown too, also on the approval page. It is read-only. The files on the developer's machine stay the originals. Everyone in the project can read them.

## Limits

- Tested with Claude Code and AI-DLC 2.12.0. Codex has been tried once from start to finish on a small bug fix (codex-cli 0.164.0): two questions answered and five approvals sent from the web, each reaching the chat. It has not been tried while the Codex chat was open, or with a team. ZCode and Hermes support is experimental and has not been tried with a real agent. AI-DLC does not start in Codex until you trust its hooks there: type `/hooks`, then `t`.
- Sign-in uses passwords. Company sign-in (OIDC, SAML) is not available yet.
- Code changes are reviewed in your Git host. awflow shows the plan and the summary.

## Develop

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

`packages/reader` is adapted from aidlc-ui (MIT).

## License

[MIT](LICENSE). `packages/reader` is adapted from aidlc-ui (MIT) and keeps its own [license](packages/reader/LICENSE).
