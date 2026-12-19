## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues for this repo, managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Ticket workflow

`/implement` commits on its own, without asking: commit the implementation, run `code-review`, then commit the review fixes separately. This is an explicit exception to the user's global rule "Commit only when I ask".

The ticket then waits for the user's review. Do not push or close the ticket until the user says the review passed. The same limit applies to `/implement-spec`. After the user says so:

1. Commit all uncommitted changes that belong to the ticket.
2. Close the ticket:
   - **Markdown file**: set its status to `done`, commit that change, then push the commits.
   - **GitHub Issues**: push the commits, then close the issue.

Write commit messages in English, in Conventional Commits format. Reference the ticket in each of its commits: number and name for a Markdown ticket (e.g. `01-register`), issue number for GitHub Issues (e.g. `Refs #12`). Do not use closing keywords such as `Closes #12`: they can close the issue before the review passes.
