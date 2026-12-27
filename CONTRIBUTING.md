# Contributing to Parletto Core

Thank you for your interest in contributing to Parletto Core! This document provides guidelines and instructions for contributing.

## Code of Conduct

This project follows the [Contributor Covenant Code of Conduct](CODE_OF_CONDUCT.md). By participating, you agree to uphold it. Report unacceptable behavior to graf@grafficmedia.com.

## Getting Started

### Development Setup

1. **Fork and clone the repository:**

   ```bash
   git clone https://github.com/your-username/parletto-core.git
   cd parletto-core
   ```

2. **Set up your development environment:**

   ```bash
   bin/setup
   ```

   This will:

   - Install Ruby dependencies
   - Install JavaScript dependencies
   - Build the Tailwind CSS
   - Set up the database
   - Seed sample data
   - Start `bin/dev` (run `bin/setup --skip-server` to stop before that)

   You don't need a credentials file or `RAILS_MASTER_KEY` to develop or run the tests. The repository ships no encrypted credentials, so never commit a `*.yml.enc` or `*.key` file. See [Set up and start](README.md#set-up-and-start) for optional local credentials.

3. **Start the development server:**
   ```bash
   bin/dev
   ```

### Prerequisites

- Ruby 3.4.13 or higher (3.4.13 is recommended and is what CI uses; see the README for newer Ruby versions and lockfile platforms)
- SQLite3
- Google Chrome (the system tests in `bin/ci` run it headless)
- libvips (`brew install vips` or `apt-get install libvips`; Active Storage image analysis and some tests need it)
- Node.js 20.19+ or 22.12+ and npm (required by Vite 8; CI uses Node 20). Node 22.18+ or 24.11+ installs without `EBADENGINE` warnings from the Babel 8 packages Jest uses
- Git

### Supported setup

The supported development setup is the one above: Rails with the React front end served by Vite (`bin/dev`), and SQLite for every database. Pull requests are tested against it. Docker Compose is how people run released versions and it is not a development environment. If you develop another way (PostgreSQL, a dev container, another OS), you're welcome to, but we can't debug that setup for you, and your changes still have to pass the checks below on the supported setup.

## Development Workflow

### Start with an issue for large changes

For a bug fix, a small improvement or a docs fix, open a pull request directly. For a new feature, a change to the API or the data model, a new dependency, or anything that touches many files, open an issue first (use the feature request template) and wait for a maintainer to agree on the approach. A large pull request that arrives without that conversation may be closed, even if the code is good, because it doesn't fit the plan for the project.

Issues labeled `good first issue` are small and well described, which makes them good starting points. Issues labeled `help wanted` are ones the maintainer would like someone else to take on. Comment on the issue before you start so two people don't work on the same thing.

### Creating a Branch

1. Create a feature branch from `main`:

   ```bash
   git checkout -b feature/your-feature-name
   ```

   Or for bug fixes:

   ```bash
   git checkout -b fix/your-bug-fix
   ```

### Making Changes

- Write clear, descriptive commit messages
- Follow Rails conventions and best practices
- Keep changes focused and atomic
- Add tests for new features

### Code Style

This project uses:

- **RuboCop**: Follows the [Rails Omakase](https://rubystyle.guide/) style guide
- **ESLint and TypeScript** for the React front end in `app/javascript/`. There is no Prettier config on purpose, so don't run Prettier over files: it reformats lines you didn't change. Match the formatting of the code around your change.
- **[EditorConfig](https://editorconfig.org/)**: `.editorconfig` sets UTF-8, LF line endings, a final newline, no trailing whitespace and 2-space indentation. Most editors pick it up on their own or with a plugin.

Run RuboCop before committing:

```bash
bin/rubocop
```

Auto-fix issues where possible:

```bash
bin/rubocop -a
```

Lint and typecheck the front end:

```bash
npm run lint
npm run typecheck
```

### Testing

Write tests for new features and bug fixes. The full suite has three parts:

```bash
bin/rails test          # Rails unit, controller and integration tests
bin/rails test:system   # Browser tests with headless Chrome (needs Chrome installed)
npm test                # Jest tests for the React front end
```

`bin/ci` runs setup, RuboCop, the security audits, `bin/rails test`, `bin/rails test:system` and a seed check. It doesn't run the front-end checks, so the full local check before you push is:

```bash
bin/ci
npm test
npm run lint
npm run typecheck
```

Run a single file or test while you work, for example `bin/rails test test/models/message_test.rb` or `npx jest test/javascript/components`.

#### PostgreSQL (optional)

Parletto Pro runs this code on PostgreSQL 16, while the suite above runs on SQLite only. `bin/ci-pg` runs the Rails tests against a throwaway PostgreSQL 16 so you can catch PG-only problems before they reach Pro. It needs Docker and is not part of `bin/ci`:

```bash
bin/ci-pg                                    # bin/rails test on PostgreSQL 16
SYSTEM=1 bin/ci-pg                           # also bin/rails test:system and the seed check
bin/ci-pg test/models/message_test.rb        # selected files or directories
```

The script leaves db/schema.rb alone. It starts `postgres:16` in a `--rm` container with its data in a tmpfs, on the first free port from 55432. It points `DATABASE_URL` at it, runs `db:create db:migrate` with the schema dump going to `tmp/ci-pg/schema.rb`, and stops the container on exit (`KEEP=1` leaves it running). The usual parallel workers apply. The URL sets `gssencmode=disable` because on macOS libpq otherwise segfaults in the forked workers.

### Database Migrations

- Create migrations for schema changes:
  ```bash
  rails generate migration YourMigrationName
  ```
- Ensure migrations are reversible (use `change` or provide both `up` and `down`)
- Test migrations in both directions

### Security

- Run security checks before submitting:
  ```bash
  bin/brakeman
  bin/bundler-audit
  ```

## Pull Request Process

### Before Submitting

1. **Update documentation** if you've changed functionality
2. **Add tests** for new features
3. **Add a CHANGELOG entry** for user-facing changes (see [Writing a CHANGELOG entry](#writing-a-changelog-entry))
4. **Run the full local check** from [Testing](#testing): `bin/ci`, `npm test`, `npm run lint` and `npm run typecheck`

GitHub Actions CI is turned off for this repository, so pull requests get no automatic checks. The local check is the only check: run it before you push, and the maintainer runs it again before merging.

### Submitting a Pull Request

1. **Push your branch:**

   ```bash
   git push origin feature/your-feature-name
   ```

2. **Create a Pull Request** on GitHub. The [pull request template](.github/PULL_REQUEST_TEMPLATE.md) prefills the description; fill in:

   - Clear title and description
   - Reference any related issues
   - Screenshots (if UI changes)
   - Checklist of changes

3. **Wait for review:**
   - Address feedback promptly
   - Make requested changes
   - Keep discussions constructive

### How pull requests are reviewed and merged

- Every change reaches `main` through a pull request, including the maintainer's own. Nobody pushes to `main` directly.
- The code owner in [.github/CODEOWNERS](.github/CODEOWNERS) is asked for a review automatically when you open a pull request.
- A pull request is merged when a maintainer approves it, the full local check passes, and the branch is up to date with `main`. If `main` moves while your pull request waits, you may be asked to merge `main` into your branch; please don't force-push a branch that is already under review.
- Pull requests are **squash-merged**: the whole branch becomes one commit on `main`, titled after the pull request. Your branch's individual commits don't need to be tidy, but the pull request title and description do.
- The head branch is deleted automatically after the merge.

### Response times

Parletto Core has one maintainer. Expect a first response to an issue or pull request within about a week, and sometimes longer around releases or holidays. If you haven't heard anything after two weeks, a polite comment on the pull request or issue is welcome. Security reports follow [SECURITY.md](SECURITY.md) instead.

### Pull request conventions

- **One change per pull request.** Separate refactors, dependency bumps and formatting from the change itself.
- **Title:** a short, imperative summary of the change, such as "Add read receipts to direct messages". It becomes the commit message on `main`.
- **Description:** fill in the template: what changed, why, the linked issue (`Fixes #123` closes it on merge), how you tested it, and screenshots for UI changes. Implementation details, trade-offs and notes for people who run forks belong here, not in the CHANGELOG.
- **Draft pull requests** are fine for early feedback. Mark the pull request ready for review when it is.

### Pull Request Checklist

- [ ] Code follows Rails conventions
- [ ] Tests added/updated and passing (`bin/ci` and `npm test`)
- [ ] ESLint and TypeScript pass (`npm run lint`, `npm run typecheck`)
- [ ] CHANGELOG.md Unreleased updated for user-facing changes
- [ ] Documentation updated
- [ ] RuboCop checks pass
- [ ] Security checks pass (brakeman, bundler-audit)
- [ ] No sensitive data committed
- [ ] Commit messages are clear

### Writing a CHANGELOG entry

Add one bullet under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md), in the matching Keep a Changelog section (`Added`, `Changed`, `Fixed`, `Removed`, `Security`), for any change a user or someone running Parletto would notice. Write one or two sentences about what changed for them, not how, and end with a link to your pull request, for example: `- Direct messages show read receipts ([#123](https://github.com/Graffic-Applications/parletto-core/pull/123)).` Implementation details, migration notes for forks and the reasoning behind the change go in the pull request description. Refactors, test-only changes and internal tooling don't need an entry.

## Releasing

Maintainers cut releases from `main`. Versions follow [Semantic Versioning](https://semver.org/). The tag is the version, and `Parletto::VERSION` in [lib/parletto.rb](lib/parletto.rb) must match it: Settings shows it at the bottom of the sidebar, `parletto:doctor` prints it, and organization exports record it. Settings and the doctor add `+unreleased` (for example `0.1.2+unreleased`) while `## [Unreleased]` in CHANGELOG.md has anything under it, so a build of `main` after a release doesn't look like the release. Keep that section empty at the tag.

1. **Update the changelog and the version.** In a pull request, rename `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md) to `## [X.Y.Z] - YYYY-MM-DD`, add a new empty `## [Unreleased]` above it, and update the compare links at the bottom. Set `Parletto::VERSION` in [lib/parletto.rb](lib/parletto.rb) to `"X.Y.Z"` in the same pull request; `test/lib/parletto_version_test.rb` fails until it matches the newest `## [X.Y.Z]` heading in CHANGELOG.md. Also update the docs for the new version: change the release tag in the README's Compose quick start (the two `curl` URLs, the version named after them and the link to the README at that tag), and remove the **Not in vA.B.C** notes in README.md, DEPLOYMENT.md and `.env.example` for features this release ships. Merge it.
2. **Run the Compose smoke test on `main`:**

   ```bash
   git checkout main && git pull
   bin/compose-smoke
   ```

   It builds the image from the checkout with `docker-compose.yml`, starts it as its own Compose project on a free port, waits for `/up`, then follows the README's "Your first 10 minutes" with no SMTP configured: it creates the admin and the workspace on "Set up Parletto", creates a channel, posts a message and sends an invitation by email, creates an invite link that a second person signs up through and posts with, and checks that the owner sees that message and that the second person sees the owner's thread reply. It then resets the owner's password with `bin/rails parletto:reset_password` and logs in with the new one, requires `bin/rails parletto:doctor` to pass, and backs up and restores with `bin/backup` and `bin/restore`. It needs only docker, curl, jq, openssl and sqlite3. It ends with `PASS` and removes its own containers, volume and image, and nothing else. It does not run in CI. Do not tag if it fails.
3. **Run the upgrade test on `main`:**

   ```bash
   bin/upgrade-test            # every earlier release x SQLite and PostgreSQL
   bin/upgrade-test v0.1.2 pg  # one release, one database
   ```

   For each earlier release it checks the release out in a scratch worktree under `tmp/upgrade-test`, seeds a production-mode database with that release's code (`script/upgrade_test_seed.rb`: people, one with two-factor sign-in where the release has it, public and private channels, a DM and a group DM, a thread, reactions, read points, files uploaded through the release's own endpoint, and pins, bookmarks, Web Push and pending Send later messages where the release has them), and backs it up. Then it runs `db:prepare` with the committed `HEAD` on the same database and storage, boots puma, waits for `/up`, and checks the result (`script/upgrade_test_check.rb`): no table lost rows, a member logs in over HTTP and the API returns the channels, DMs, thread replies and the files with the same bytes, the two-factor user logs in with a TOTP code, push subscriptions and pending scheduled messages are kept, and `parletto:doctor` reports no pending migrations. PostgreSQL runs in a `--rm` `postgres:16` container, with `pg` in a scratch bundle as in `bin/ci-pg`. It prints a summary table, removes its worktrees and container, and exits non-zero if any check failed. It takes about a minute and needs Docker, sqlite3, npm and the Ruby of `.ruby-version`. Do not tag if it fails. After the release, add its tag to `ALL_TAGS` in `bin/upgrade-test`. `bin/upgrade-test HEAD sqlite` seeds with `HEAD` itself, which checks the seed's paths for two-factor sign-in, pins and push.
4. **Tag the merge commit on `main` and push the tag:**

   ```bash
   git tag -a vX.Y.Z -m "vX.Y.Z"
   git push origin vX.Y.Z
   ```

5. **Check the release.** Pushing the tag runs two workflows. `release.yml` creates the GitHub Release with notes generated from the merged pull requests, grouped by `.github/release.yml` (Features for `enhancement`, Fixes for `bug`, Dependencies for `dependencies`), and ends them with `.github/release-footer.md` (links to the upgrading guide and the website). `docker.yml` publishes `ghcr.io/graffic-applications/parletto-core:vX.Y.Z` and moves `latest` to it, then its smoke job pulls that tag anonymously on amd64 and arm64, boots it and requires `/up` and `bin/rails parletto:doctor` to pass (re-run it with `gh workflow run docker.yml -f tag=vX.Y.Z`); a red smoke job means don't announce the release. The same smoke also pulls `latest` every night and, when it fails, opens or comments on the issue "Nightly :latest pull smoke failed"; run that path by hand with `gh workflow run docker.yml -f tag=latest`. The tag is the only thing that publishes an image; merging to `main` does not. To create the release by hand instead, run `gh release create vX.Y.Z --generate-notes` and then add the footer with `gh release edit vX.Y.Z --notes "$(gh release view vX.Y.Z --json body -q .body; cat .github/release-footer.md)"`; the workflow skips a release that already exists.

## Project Structure

```
app/
  ├── controllers/     # Application controllers
  ├── models/          # ActiveRecord models
  ├── views/           # ERB templates
  ├── javascript/      # React app (react/) and front-end code
  ├── channels/        # Action Cable channels
  ├── mailers/         # Email templates
  └── services/        # Service objects

config/
  ├── routes.rb        # Application routes
  ├── database.yml     # Database configuration
  └── cable.yml        # Action Cable configuration

db/
  ├── migrate/         # Database migrations
  └── schema.rb        # Current database schema

test/
  ├── controllers/     # Controller tests
  ├── models/          # Model tests
  └── fixtures/        # Test data
```

`mobile/` holds the Capacitor iOS and Android shell. It is its own npm package and the checks above don't cover it; see [mobile/README.md](mobile/README.md) and [docs/mobile.md](docs/mobile.md).

## Areas for Contribution

- Bug fixes
- New features
- Documentation improvements
- Performance optimizations
- Test coverage improvements
- UI/UX enhancements
- Security improvements

## Getting Help

- Open an issue for bugs, feature requests, docs problems or questions, using the matching template
- Report security vulnerabilities privately as described in [SECURITY.md](SECURITY.md), not in an issue
- Questions about the hosted app at app.parletto.com (accounts, billing) go to [parletto.com](https://parletto.com), not to this repository
- Review existing issues before creating new ones

## Issue Triage and Labels

The maintainer triages new issues about once a week. Triage means confirming the issue, adding labels and closing what won't be acted on, with a comment saying why. The issue templates add the first label for you.

| Label | Meaning |
| --- | --- |
| `bug` | Something doesn't work as documented (bug report template) |
| `enhancement` | A new feature or an improvement (feature request template) |
| `documentation` | Docs are wrong, missing or unclear (documentation template) |
| `question` | A question rather than a change (question template) |
| `good first issue` | Small and well described, a good first contribution |
| `help wanted` | The maintainer would welcome a pull request for it |
| `needs-info` | Waiting for the reporter. Closed after about 30 days without a reply; comment to reopen |
| `security` | Security hardening that is safe to discuss in public. Vulnerabilities go through [SECURITY.md](SECURITY.md) |
| `wontfix` | Won't be worked on, with the reason in a comment |
| `duplicate` | Already tracked in another issue, linked in a comment |
| `invalid` | Not an issue with Parletto Core |
| `api` | The REST API under `/api/v1` |
| `bots` | Bot users, bot tokens and agent integrations |
| `ui` | The React front end |
| `deploy` | The Docker image, Docker Compose and self-hosting |
| `dependencies` | Dependency updates (Dependabot adds it, along with `ruby`, `javascript` and `github_actions`) |

Release notes are grouped by label (see `.github/release.yml`), so a merged pull request labeled `enhancement` appears under Features and one labeled `bug` under Fixes.

## Commit Message Guidelines

Use clear, descriptive commit messages. Pull requests are squash-merged, so the pull request title becomes the commit on `main`; follow the same rules for it:

- Use present tense: "Add feature" not "Added feature"
- Capitalize the first letter
- No period at the end
- Reference issues when applicable: "Fix #123"

Examples:

```
Add user avatar upload functionality
Fix message threading bug in channels
Update README with deployment instructions
```

## License

Parletto Core is licensed under the [MIT License](LICENSE). By submitting a pull request, you agree that your contribution is licensed under the same MIT License (inbound = outbound), and that you have the right to submit it under that license. No separate contributor agreement or sign-off is required.

Thank you for contributing to Parletto Core!
