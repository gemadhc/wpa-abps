# CLAUDE.md — wpa-abps (system code: FA)

Field technician PWA (Next.js). Talks to the ABPS API.

- This repository is public: never commit keys, URLs with tokens, or internal details.
- Production branch: `master` (never touched). Release branch: `claude`; it becomes production through blue-green deployment. Ignore all other branches.

## Project management

Project management for ABPS lives in the private repo `gemadhc/abps-pm` (status, backlog, bugs,
risks, decisions, testing, release checklist). Its `CLAUDE.md` defines the PM routine; follow it.

- Start of session: read `abps-pm/pm/STATUS.md` and the P0/P1 items in `BACKLOG.md`, check this repo's
  branch and uncommitted changes, then propose a plan for the time available.
- During work: record new tasks and bugs in abps-pm with IDs (`<TYPE>-<SYSTEM>-<NNN>`), update statuses,
  and stay in scope.
- End of session: update the abps-pm docs and summarize work done, files touched, tests and results,
  open tasks, new bugs or risks, blockers, next steps and production-readiness changes.

## Rules

- Never invent progress or test results; mark anything unverified as Unknown. Implemented is not done.
- Never commit credentials, API keys, signed URLs, customer or payment data. Config comes from env / AWS.
- Never deploy to production, touch the production database, or do destructive operations without
  Gema's explicit approval.
