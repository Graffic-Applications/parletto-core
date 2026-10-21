<p align="center">
  <img src="public/logo.png" alt="Parletto" width="96" height="96">
</p>

# Parletto

Parletto is an open-source team chat app you can run yourself. It has organizations, public channels, direct messages, threaded replies, @mentions, emoji reactions and real-time delivery over WebSockets. It is a Ruby on Rails 8.1 app with a React front end and SQLite for storage, so one Docker container on one server is enough to run it. File uploads currently need Cloudflare R2. A hosted version is available at [app.parletto.com](https://app.parletto.com) if you would rather not run it yourself.

## How it is built

| Part | What it uses |
| --- | --- |
| Back end | Ruby 3.4.7, Rails 8.1 |
| Front end | React 19 + TypeScript single-page app, bundled by Vite ([vite_rails](https://vite-ruby.netlify.app/)), styled with Tailwind CSS |
| Server-rendered views | ERB is used only for the page shell that boots React (`app/views/layouts/react.html.erb`) and for emails |
| Rich text | Trix and Action Text |
| Database | SQLite, used for app data, cache (Solid Cache), jobs (Solid Queue) and WebSockets (Solid Cable) |
| Real time | Action Cable (async adapter in development, Solid Cable in production; no Redis needed) |
| File storage | Local disk in development; Cloudflare R2 in production (see [Cloudflare R2 is currently required](#cloudflare-r2-is-currently-required)) |

The app started out with Hotwire/Stimulus views. Those Stimulus controllers have since been replaced by React. The `stimulus-rails` and `turbo-rails` gems are still in the Gemfile, but no UI is built with them. New UI goes in `app/javascript/react/`. The JSON API it talks to is under `app/controllers/api/v1/`.

## Run it locally

### Prerequisites

- **Ruby 3.4.7** (the version in `.ruby-version`). Install it with a version manager such as [rbenv](https://github.com/rbenv/rbenv), [mise](https://mise.jdx.dev/) or [asdf](https://asdf-vm.com/).
- **Node.js 18 or newer** with npm (Vite 5 needs it)
- **SQLite 3** (preinstalled on macOS and most Linux distributions)
- **Git**

On Debian/Ubuntu you also need build tools for native gems: `sudo apt-get install build-essential libyaml-dev libsqlite3-dev pkg-config`.

### Set up and start

```bash
git clone https://github.com/grafficmedia/parletto-core.git
cd parletto-core
npm install        # JavaScript dependencies (bin/setup does not do this)
bin/setup          # installs gems, creates and seeds the database, then starts bin/dev
```

`bin/setup` finishes by running `bin/dev`. Use `bin/setup --skip-server` if you only want it to set things up. After the first run, start the app with:

```bash
bin/dev
```

`bin/dev` uses [foreman](https://github.com/ddollar/foreman), installing it first if needed, to start three processes from `Procfile.dev`:

- `web`: Rails/Puma on port 3000
- `vite`: the Vite dev server on port 3036, with hot reloading for the React app
- `css`: the Tailwind watcher

Open **http://localhost:3000** and sign in with a seeded account: `alice@example.com` / `password123`. Alice owns the "Sample Organization". `bob@`, `charlie@` and `diana@example.com` use the same password. You can also sign up with a new account.

In development, uploads are stored on local disk. Without the asset CDN configured, the browser console shows `Missing credentials asset_cookie.secret` warnings and uploaded images do not display. Everything else works.

> If `localhost.pem` and `localhost-key.pem` exist in the project root, Puma serves HTTPS on port 3000 instead. This is only needed for the CDN signed-cookie flow. See [DEPLOYMENT.md](DEPLOYMENT.md#local-https-and-cloudflare-tunnel-optional).

### Everyday commands

```bash
bin/rails test           # Ruby tests
npm test                 # Jest tests for the React code
npm run typecheck        # TypeScript
npm run lint             # ESLint
bin/rubocop              # Ruby style
bin/ci                   # the full CI suite (style, security scans, tests)
bin/rails db:reset       # drop, recreate and reseed the development database
```

## Self-host with Docker

The `Dockerfile` builds a production image. The image runs Rails behind [Thruster](https://github.com/basecamp/thruster), which serves HTTP on port 80. If you give it a domain, it also serves HTTPS on port 443 with an automatic Let's Encrypt certificate. When the container starts, `bin/docker-entrypoint` runs `bin/rails db:prepare`, which creates or migrates the SQLite databases. You don't need Ruby or Node on the server, only Docker.

### 1. Build the image

```bash
git clone https://github.com/grafficmedia/parletto-core.git
cd parletto-core
docker build -t parletto .
```

The image targets the architecture of the machine that builds it. If you build on an Apple Silicon Mac and deploy to an x86 server, add `--platform linux/amd64`.

### 2. Create production credentials

Production secrets are stored in an encrypted Rails credentials file, which is read using the `RAILS_MASTER_KEY`. Write the plain settings to a file outside the repository, then let the image encrypt it:

```bash
mkdir -p ~/parletto-secrets
cat > ~/parletto-secrets/production.yml <<EOF
secret_key_base: $(openssl rand -hex 64)
asset_cookie:
  secret: $(openssl rand -hex 32)
r2:
  access_key_id: YOUR_R2_ACCESS_KEY_ID
  secret_access_key: YOUR_R2_SECRET_ACCESS_KEY
  bucket: your-bucket-name
  endpoint: https://YOUR_ACCOUNT_ID.r2.cloudflarestorage.com
EOF

docker run --rm --user 0 -v ~/parletto-secrets:/secrets \
  -e SECRET_KEY_BASE_DUMMY=1 -e HOST_IDS="$(id -u):$(id -g)" --entrypoint bash parletto -c '
    EDITOR="cp /secrets/production.yml" bin/rails credentials:edit --environment production > /dev/null &&
    cp config/credentials/production.yml.enc config/credentials/production.key /secrets/ &&
    chown "$HOST_IDS" /secrets/production.* && chmod 644 /secrets/production.yml.enc'

rm ~/parletto-secrets/production.yml   # remove the plaintext copy
```

You now have `production.yml.enc`, the encrypted settings, and `production.key`, the master key. Back up both and keep the key private. To change settings later, write a new `production.yml` and rerun the `docker run` command. You can add SMTP settings for invitation emails the same way (see [DEPLOYMENT.md](DEPLOYMENT.md#email-smtp)). `config/credentials.example.yml` lists every key.

Keep these files out of the repository directory. The current `.dockerignore` does not exclude `config/credentials/*.key`, so a key left there would end up inside any image you build.

#### Cloudflare R2 is currently required

In production, Active Storage always uses the `r2` service (`config/environments/production.rb`). Without an `r2` section in the credentials, the container fails on its first start, during `db:prepare`. Placeholder values like the ones above are enough to boot and use messaging, channels, threads, mentions and reactions, but file uploads (avatars, organization icons, attachments) will fail. To make uploads work:

- Create an R2 bucket and API token ([R2_SETUP.md](R2_SETUP.md)), and put the real values in the `r2` section.
- Deploy the asset Worker in `workers/asset-auth` and set `asset_cookie.cdn_host` and `asset_cookie.domain`. The app serves uploaded images only through that CDN host. If it is not set, images do not display. This also applies in development.

[DEPLOYMENT.md](DEPLOYMENT.md#file-uploads-cloudflare-r2-and-the-asset-worker) covers both steps.

### 3. Run it

Everything Parletto stores lives in `/rails/storage` inside the container. That includes the SQLite databases (`production.sqlite3`, plus the cache, queue and cable databases) and Thruster's TLS certificates. Mount a named volume there, or your data is lost when the container is replaced.

On a server with a DNS name pointing at it:

```bash
docker run -d --name parletto --restart unless-stopped \
  -p 80:80 -p 443:443 \
  -v parletto_storage:/rails/storage \
  -v ~/parletto-secrets/production.yml.enc:/rails/config/credentials/production.yml.enc:ro \
  -e RAILS_MASTER_KEY="$(cat ~/parletto-secrets/production.key)" \
  -e TLS_DOMAIN=chat.example.com \
  -e ACTION_MAILER_HOST=chat.example.com \
  -e SOLID_QUEUE_IN_PUMA=true \
  parletto
```

Open `https://chat.example.com` and sign in.

Production forces HTTPS, so sign-in redirects to `https://` even when you start on plain HTTP. To try the image on your own machine without a domain, put a local TLS proxy in front of it. [Caddy](https://caddyserver.com/) works with one command:

```bash
docker network create parletto
docker run -d --name parletto --network parletto \
  -v parletto_storage:/rails/storage \
  -v ~/parletto-secrets/production.yml.enc:/rails/config/credentials/production.yml.enc:ro \
  -e RAILS_MASTER_KEY="$(cat ~/parletto-secrets/production.key)" -e SOLID_QUEUE_IN_PUMA=true \
  parletto
docker run -d --name parletto-tls --network parletto -p 8443:8443 caddy:2 \
  caddy reverse-proxy --from https://localhost:8443 --to parletto:80 --internal-certs
```

Open https://localhost:8443 and accept the browser warning about Caddy's self-signed certificate.

> **Important: remove the demo accounts.** On a brand-new database, `db:prepare` also runs `db/seeds.rb`, so a fresh production install contains the demo users (`alice@example.com` and others) with the password `password123`. Alice owns a sample organization. Sign up with your own account, then delete the demo users:
>
> ```bash
> docker exec parletto bin/rails runner 'User.where("email LIKE ?", "%@example.com").destroy_all'
> ```

### Environment variables

| Variable | Required | What it does |
| --- | --- | --- |
| `RAILS_MASTER_KEY` | Yes | Decrypts `config/credentials/production.yml.enc`. Use the contents of `production.key` from step 2. |
| `SECRET_KEY_BASE` | No | Signs sessions and cookies. It overrides `secret_key_base` in the credentials. Keep it stable, because changing it signs everyone out. |
| `TLS_DOMAIN` | Recommended | Domain(s) Thruster gets a Let's Encrypt certificate for. Leave it unset if a reverse proxy in front of the container terminates TLS. |
| `SOLID_QUEUE_IN_PUMA` | Recommended | Set to `true` to run background jobs (emails and the like) inside the web process. Otherwise run `bin/jobs` in a second container with the same volume. |
| `ACTION_MAILER_HOST` | For email | Host used in links in invitation and password-reset emails. Defaults to `example.com`. |
| `RAILS_LOG_LEVEL` | No | Defaults to `info`. |
| `WEB_CONCURRENCY` / `RAILS_MAX_THREADS` / `JOB_CONCURRENCY` | No | Puma workers, threads per worker, and Solid Queue processes. |

No Redis or external database is needed. R2, SMTP and CDN settings live in the credentials, not in environment variables. [ENVIRONMENT_VARIABLES.md](ENVIRONMENT_VARIABLES.md) explains how the two relate. [DEPLOYMENT.md](DEPLOYMENT.md) covers TLS options, email, backups, upgrades and troubleshooting.

## Contributing

Bug reports and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request, and run `bin/ci` before pushing.

## License

Parletto is released under the [MIT License](LICENSE).
