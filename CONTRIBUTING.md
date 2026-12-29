# Contributing

## Set up

Node.js 22 or newer.

```bash
npm install
```

```bash
npm run dev
```

## Before you send a change

```bash
npm test
```

```bash
npm run typecheck
```

```bash
npm run lint
```

If you add or update a package, also check its licence:

```bash
npm run check:licenses
```

Tests use an in-memory database. To run the same tests on PostgreSQL, point them at an empty database. Each test file creates its own schema and leaves it there, so use a throwaway database.

```bash
AWFLOW_TEST_DATABASE_URL=postgres://user@localhost:5432/awflow_test npm test
```

## Where things are

| Folder | What is in it |
| --- | --- |
| `src/app/(app)`, `src/components` | Screens |
| `src/app/api` | HTTP routes. Thin: check the input, call `src/server` |
| `src/server` | Rules, database, sign-in |
| `src/lib/types.ts` | What the API returns. Change this first |
| `packages/connector` | Runs on the developer's machine |
| `packages/connector/src/protocol.ts` | What the connector and the web app say to each other |
| `packages/reader` | Reads the `aidlc/` folder |

## Rules we keep

- Never write to a project's `aidlc/` folder, and never set `AIDLC_SKIP_HUMAN_PRESENCE_GUARD` or `AIDLC_UNATTENDED`. An approval must come from a person.
- Say "the agent received it" only when AI-DLC's own record says so.
- Database changes only add. An older connector must keep working with a newer web app.
- Take locks in this order: project, then users and members, then gates and questions.
- Text on screen exists in English and Thai, side by side in `t("ไทย", "English")`. Keep both short and plain.
- This project uses a Next.js version with breaking changes. Read the guide in `node_modules/next/dist/docs/` before you change routes or config.
