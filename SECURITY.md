# Security Policy

## Reporting a vulnerability

Please do not report security vulnerabilities in public GitHub issues, pull requests or discussions.

Report it privately through GitHub instead: on the [Security tab](https://github.com/Graffic-Applications/parletto-core/security), click **Report a vulnerability** ([direct link](https://github.com/Graffic-Applications/parletto-core/security/advisories/new)). If you would rather not use GitHub, email **security@parletto.com**. Include:

- a description of the issue and its impact
- steps to reproduce, or a proof of concept
- the commit or version you tested against

You should get a reply within a few days. Please give us a reasonable amount of time to release a fix before you disclose the issue publicly. We will credit you in the fix unless you ask us not to.

## Supported versions

Security fixes are made on the `main` branch. If you self-host, keep up to date by pulling `main` and rebuilding your image (see [UPGRADING.md](UPGRADING.md), or [DEPLOYMENT.md](DEPLOYMENT.md#upgrades) for `docker run`). `bin/rails parletto:doctor` says whether a newer release is out.
