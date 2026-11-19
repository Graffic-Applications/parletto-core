---
name: Bug report
about: Something in Parletto does not work as expected
title: ""
labels: bug
assignees: ""
---

<!-- Security issues: do not open a public issue. See SECURITY.md. -->

**Doctor output**

Run `docker compose exec web bin/rails parletto:doctor` (`docker exec parletto bin/rails parletto:doctor` with `docker run`, `bin/rails parletto:doctor` from source) and paste everything it prints. It hides email addresses and prints no secrets. On v0.1.2 or older, which has no doctor, give the release tag or commit (`git rev-parse --short HEAD`) instead.

```
paste here
```

**How you installed it:** Docker Compose from source / Docker Compose with the prebuilt image / `docker run` / `bin/dev` / other:

**Browser or app, and OS:**

**Steps to reproduce**

1.
2.

**Expected**

**Actual** (with the error text, and anything new in `docker compose logs --tail 100 web` when it happens)

**Screenshot**
