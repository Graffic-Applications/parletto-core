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
   - Set up the database
   - Seed sample data

   You don't need a credentials file or `RAILS_MASTER_KEY` to develop or run the tests. The repository ships no encrypted credentials, so never commit a `*.yml.enc` or `*.key` file. See [Set up and start](README.md#set-up-and-start) for optional local credentials.

3. **Start the development server:**
   ```bash
   bin/dev
   ```

### Prerequisites

- Ruby 3.4.7 or higher (3.4.7 is recommended and is what CI uses; see the README for newer Ruby versions and lockfile platforms)
- Rails 8.1.0 or higher
- SQLite3
- libvips (`brew install vips` or `apt-get install libvips`; Active Storage image analysis and some tests need it)
- Node.js 20.19+ or 22.12+ and npm (required by Vite 8; CI uses Node 20). Node 22.18+ or 24.11+ installs without `EBADENGINE` warnings from the Babel 8 packages Jest uses
- Git

## Development Workflow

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
- **ESLint / Prettier**: For JavaScript code (if applicable)

Run RuboCop before committing:

```bash
bin/rubocop
```

Auto-fix issues where possible:

```bash
bin/rubocop -a
```

### Testing

- Write tests for new features and bug fixes
- Ensure all tests pass before submitting:
  ```bash
  rails test
  ```
- Aim for good test coverage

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
3. **Run all checks:**
   ```bash
   bin/ci
   ```
4. **Ensure all tests pass:**
   ```bash
   rails test
   ```

CI runs on pull requests only (not on pushes to `main`), and every run uses up the project's limited GitHub Actions minutes. Run the tests and linters locally before you push, and push when the branch is ready rather than to see whether CI passes.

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

### Pull Request Checklist

- [ ] Code follows Rails conventions
- [ ] Tests added/updated and passing
- [ ] Documentation updated
- [ ] RuboCop checks pass
- [ ] Security checks pass (brakeman, bundler-audit)
- [ ] No sensitive data committed
- [ ] Commit messages are clear

## Releasing

Maintainers cut releases from `main`. Versions follow [Semantic Versioning](https://semver.org/). The tag is the version, and `Parletto::VERSION` in [lib/parletto.rb](lib/parletto.rb) must match it: Settings shows it at the bottom of the sidebar, and organization exports record it.

1. **Update the changelog and the version.** In a pull request, rename `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md) to `## [X.Y.Z] - YYYY-MM-DD`, add a new empty `## [Unreleased]` above it, and update the compare links at the bottom. Set `Parletto::VERSION` in [lib/parletto.rb](lib/parletto.rb) to `"X.Y.Z"` in the same pull request; `test/lib/parletto_version_test.rb` fails until it matches the newest `## [X.Y.Z]` heading in CHANGELOG.md. Also update the docs for the new version: change the release tag in the README's Compose quick start (the two `curl` URLs, the version named after them and the link to the README at that tag), and remove the **Not in vA.B.C** notes in README.md, DEPLOYMENT.md and `.env.example` for features this release ships. Merge it.
2. **Run the Compose smoke test on `main`:**

   ```bash
   git checkout main && git pull
   bin/compose-smoke
   ```

   It builds the image from the checkout with `docker-compose.yml`, starts it as its own Compose project on a free port, waits for `/up`, then signs up the first user, creates an organization, posts a message and sends an invitation with no SMTP configured. It ends with `PASS` and removes its own containers, volume and image, and nothing else. It does not run in CI. Do not tag if it fails.
3. **Tag the merge commit on `main` and push the tag:**

   ```bash
   git tag -a vX.Y.Z -m "vX.Y.Z"
   git push origin vX.Y.Z
   ```

4. **Check the release.** Pushing the tag runs two workflows. `release.yml` creates the GitHub Release with notes generated from the merged pull requests, grouped by `.github/release.yml` (Features for `enhancement`, Fixes for `bug`, Dependencies for `dependencies`). `docker.yml` publishes `ghcr.io/grafficmedia/parletto-core:vX.Y.Z` and moves `latest` to it. The tag is the only thing that publishes an image; merging to `main` does not. To create the release by hand instead, run `gh release create vX.Y.Z --generate-notes`; the workflow skips a release that already exists.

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

## Areas for Contribution

- Bug fixes
- New features
- Documentation improvements
- Performance optimizations
- Test coverage improvements
- UI/UX enhancements
- Security improvements

## Getting Help

- Open an issue for bugs or feature requests, using the bug report or feature request template
- Report security vulnerabilities privately as described in [SECURITY.md](SECURITY.md), not in an issue
- Ask questions in issue discussions
- Review existing issues before creating new ones

## Commit Message Guidelines

Use clear, descriptive commit messages:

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

By contributing, you agree that your contributions will be licensed under the MIT License.

Thank you for contributing to Parletto Core!
