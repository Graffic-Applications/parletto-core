# Deployment Guide

This guide covers deploying Parletto Core to production using various methods.

## Table of Contents

- [Prerequisites](#prerequisites)
- [Environment Variables](#environment-variables)
- [Required Services](#required-services)
- [Optional Services](#optional-services)
  - [Cloudflare R2 (File Storage)](#cloudflare-r2-file-storage)
  - [Cloudflare Worker (Asset CDN)](#cloudflare-worker-asset-cdn)
- [Kamal Deployment (Docker)](#kamal-deployment-docker)
- [Docker Compose](#docker-compose)
- [Platform-as-a-Service](#platform-as-a-service)
- [Manual Deployment](#manual-deployment)
- [Post-Deployment](#post-deployment)
- [Troubleshooting](#troubleshooting)

## Prerequisites

### Server Requirements

- **Minimum**: 1GB RAM, 1 CPU core, 10GB storage
- **Recommended**: 2GB RAM, 2 CPU cores, 20GB storage
- **Operating System**: Linux (Ubuntu 20.04+ recommended)

### Required Software

- **Docker**: For containerized deployment
- **Kamal CLI**: For Kamal deployments
- **Git**: For cloning the repository

### Optional Software

- **Redis**: For Action Cable in production (required for multi-server)
- **Nginx/Caddy**: Reverse proxy (usually handled by Kamal)

## Environment Variables

### Required Variables

| Variable           | Description                     | Example                                    |
| ------------------ | ------------------------------- | ------------------------------------------ |
| `RAILS_MASTER_KEY` | Rails encrypted credentials key | (from `config/credentials/production.key`) |
| `RAILS_ENV`        | Rails environment               | `production`                               |

### Optional Variables

| Variable             | Description          | Default                    | Required For              |
| -------------------- | -------------------- | -------------------------- | ------------------------- |
| `REDIS_URL`          | Redis connection URL | `redis://localhost:6379/1` | Action Cable (production) |
| `ACTION_MAILER_HOST` | Host for email links | `example.com`              | Email invitations         |
| `RAILS_LOG_LEVEL`    | Log verbosity        | `info`                     | -                         |
| `WEB_CONCURRENCY`    | Puma workers         | `1`                        | -                         |
| `JOB_CONCURRENCY`    | Solid Queue workers  | `1`                        | -                         |

See `.env.example` for a complete list.

## Required Services

### Database

**SQLite3** is used by default. The database is stored in `/rails/storage/` and should be backed up regularly.

**Note**: For high-traffic applications, consider PostgreSQL or MySQL. See migration instructions in [Database Migration](#database-migration).

### Action Cable (Real-time Messaging)

**Production**: Requires **Redis** for multi-server deployments.

**Single Server**: Can use **Solid Cable** (SQLite-based) - no Redis needed.

Configuration:

- See `config/cable.yml` for settings
- Redis URL format: `redis://host:port/db`
- Default: `redis://localhost:6379/1`

## Optional Services

### Cloudflare R2 (File Storage)

For production file storage, configure Cloudflare R2:

1. See [R2_SETUP.md](R2_SETUP.md) for detailed instructions
2. Review `config/credentials.example.yml` for the structure template
3. Add credentials via Rails encrypted credentials:
   ```bash
   bin/rails credentials:edit --environment production
   ```
4. Add (replace with your actual values):
   ```yaml
   r2:
     access_key_id: YOUR_ACCESS_KEY_ID
     secret_access_key: YOUR_SECRET_ACCESS_KEY
     bucket: your-bucket-name
     endpoint: https://your-account-id.r2.cloudflarestorage.com
   ```

### Cloudflare Worker (Asset CDN)

The Worker serves private assets from R2 with CDN caching. Deploy it after setting up R2:

1. **Install Wrangler CLI** (if not already installed):

   ```bash
   npm install -g wrangler
   # or
   brew install cloudflare/cloudflare/wrangler
   ```

2. **Navigate to Worker directory**:

   ```bash
   cd workers/asset-auth
   ```

3. **Deploy the Worker**:

   ```bash
   npx wrangler deploy
   ```

4. **Configure R2 bucket bindings** (if not already in `wrangler.toml`):

   ```bash
   # Via dashboard: Workers & Pages → Your Worker → Settings → Bindings
   # Or add to wrangler.toml:
   # [[r2_buckets]]
   # binding = "ORG_BUCKET"
   # bucket_name = "organizations-prod"
   #
   # [[r2_buckets]]
   # binding = "USER_PHOTOS_BUCKET"
   # bucket_name = "users-prod"
   ```

5. **Set the cookie secret** (must match Rails credentials):

   ```bash
   npx wrangler secret put COOKIE_SECRET
   # Paste the same value as asset_cookie.secret from Rails credentials
   ```

6. **Configure custom domain route**:

   - In Cloudflare dashboard: Workers & Pages → Your Worker → Settings → Routes
   - Add route: `assets.<your-domain>.com/*` → Your Worker
   - Or add to `wrangler.toml`:
     ```toml
     [[routes]]
     pattern = "assets.<your-domain>.com/*"
     zone_name = "<your-domain>.com"
     ```

7. **Verify deployment**:
   - Check Worker logs in Cloudflare dashboard
   - Test asset URL: `https://assets.<your-domain>.com/<org-id>/files/<key>`
   - Should return 401 if no cookie, 200 if authenticated

**Note**: The Worker must be deployed and configured before assets will work via the CDN. Until then, the app falls back to presigned URLs.

### SMTP (Email)

For organization invitations and notifications:

1. Review `config/credentials.example.yml` for the structure template
2. Add SMTP settings to Rails credentials:
   ```bash
   bin/rails credentials:edit --environment production
   ```
3. Add (replace with your actual values):
   ```yaml
   smtp:
     user_name: your-email@example.com
     password: your-app-password
     address: smtp.example.com
     port: 587
     authentication: plain
   ```
4. Update `config/environments/production.rb`:
   ```ruby
   config.action_mailer.smtp_settings = {
     user_name: Rails.application.credentials.dig(:smtp, :user_name),
     password: Rails.application.credentials.dig(:smtp, :password),
     address: "smtp.example.com",
     port: 587,
     authentication: :plain
   }
   ```

**Without SMTP**: Email features are disabled but the app runs normally.

## Kamal Deployment (Docker)

Kamal is the recommended deployment method for self-hosted servers.

### Prerequisites

1. **Install Kamal**:

   ```bash
   gem install kamal
   ```

2. **Server Setup**:
   - SSH access configured
   - Docker registry access (Docker Hub, GitHub Container Registry, etc.)

### Configuration

1. **Edit `config/deploy.yml`**:

   - Set `servers` with your server IP
   - Configure `registry` (Docker Hub, GHCR, etc.)
   - Set `proxy.host` for your domain
   - Enable `proxy.ssl` for HTTPS

2. **Set up secrets**:

   ```bash
   mkdir -p .kamal
   echo "RAILS_MASTER_KEY=$(cat config/master.key)" > .kamal/secrets
   echo "REDIS_URL=redis://redis:6379/1" >> .kamal/secrets
   ```

3. **Deploy**:
   ```bash
   kamal setup
   kamal deploy
   ```

### Redis with Kamal

Add Redis as an accessory in `config/deploy.yml`:

```yaml
accessories:
  redis:
    image: redis:7-alpine
    host: 192.168.0.1
    port: "6379:6379"
    directories:
      - data:/data
```

Then reference it in your app:

```yaml
env:
  clear:
    REDIS_URL: redis://redis:6379/1
```

### SSL/TLS

Kamal automatically provisions SSL certificates via Let's Encrypt:

```yaml
proxy:
  ssl: true
  host: chat.example.com
```

### Health Checks

The app includes a health check endpoint at `/up`. Kamal uses this automatically.

### Useful Commands

```bash
# Deploy
kamal deploy

# View logs
kamal app logs -f

# Open Rails console
kamal app exec --interactive "bin/rails console"

# Database migrations
kamal app exec "bin/rails db:migrate"

# View app details
kamal app details
```

## Docker Compose

For local testing or simple deployments:

1. **Create `docker-compose.yml`**:

   ```yaml
   version: "3.8"
   services:
     app:
       build: .
       ports:
         - "3000:80"
       environment:
         - RAILS_MASTER_KEY=${RAILS_MASTER_KEY}
         - REDIS_URL=redis://redis:6379/1
       volumes:
         - storage:/rails/storage
       depends_on:
         - redis

     redis:
       image: redis:7-alpine
       volumes:
         - redis_data:/data

   volumes:
     storage:
     redis_data:
   ```

2. **Set environment variables**:

   ```bash
   export RAILS_MASTER_KEY=$(cat config/master.key)
   ```

3. **Start services**:

   ```bash
   docker-compose up -d
   ```

4. **Run migrations**:
   ```bash
   docker-compose exec app bin/rails db:migrate
   ```

## Manual Deployment

### Server Setup

1. **Install dependencies**:

   ```bash
   sudo apt-get update
   sudo apt-get install -y ruby3.4.7 sqlite3 nodejs npm
   ```

2. **Clone repository**:

   ```bash
   git clone <repository-url>
   cd rails-start
   ```

3. **Install gems**:

   ```bash
   bundle install --deployment
   ```

4. **Install JavaScript dependencies**:

   ```bash
   npm install
   ```

5. **Set environment variables**:

   ```bash
   export RAILS_ENV=production
   export RAILS_MASTER_KEY=$(cat config/master.key)
   export SECRET_KEY_BASE=$(bin/rails secret)
   ```

6. **Precompile assets**:

   ```bash
   RAILS_ENV=production bin/rails assets:precompile
   ```

7. **Set up database**:

   ```bash
   RAILS_ENV=production bin/rails db:create
   RAILS_ENV=production bin/rails db:migrate
   ```

8. **Start server** (with systemd or similar):
   ```bash
   bin/thrust ./bin/rails server
   ```

## Post-Deployment

### Initial Setup

1. **Create first user**: Visit the sign-up page
2. **Create organization**: Follow the onboarding flow
3. **Verify real-time**: Send a test message
4. **Check health**: Visit `/up` endpoint

### Database Backups

**SQLite Backup**:

```bash
# Manual backup
cp storage/production.sqlite3 backups/production-$(date +%Y%m%d).sqlite3

# Automated backup (add to cron)
0 2 * * * cp /path/to/storage/production.sqlite3 /path/to/backups/production-$(date +\%Y\%m\%d).sqlite3
```

### Monitoring

- **Health Check**: `/up` endpoint returns 200 if healthy
- **Logs**: Check application logs for errors
- **Database**: Monitor SQLite file size
- **Storage**: Monitor disk usage for file uploads

### Updates

1. **Pull latest code**:

   ```bash
   git pull origin main
   ```

2. **Run migrations**:

   ```bash
   bin/rails db:migrate
   ```

3. **Restart application**:

   ```bash
   # Kamal
   kamal deploy

   # Docker Compose
   docker-compose restart

   # Manual
   systemctl restart your-app
   ```

## Troubleshooting

### Action Cable Not Working

1. **Check Redis connection**:

   ```bash
   redis-cli ping
   ```

2. **Verify REDIS_URL** environment variable
3. **Check cable.yml** configuration
4. **Review application logs** for WebSocket errors

### File Uploads Not Working

1. **Check R2 credentials** (if using R2)
2. **Verify storage directory** permissions
3. **Check disk space**
4. **Review Active Storage logs**

### Asset CDN Not Working (403/401 Errors)

1. **Verify Worker is deployed**:

   ```bash
   cd workers/asset-auth
   npx wrangler deploy
   ```

2. **Check cookie secret matches**:

   - Worker secret: `npx wrangler secret list`
   - Rails credentials: `bin/rails credentials:show --environment production`
   - Both should have the same `asset_cookie.secret` value

3. **Verify R2 bucket bindings**:

   - Check `wrangler.toml` has `[[r2_buckets]]` sections
   - Or verify in Cloudflare dashboard: Workers & Pages → Settings → Bindings

4. **Check custom domain route**:

   - Verify route exists: `assets.<your-domain>.com/*` → Your Worker
   - DNS should point to Cloudflare (orange cloud enabled)

5. **Review Worker logs**:

   - Cloudflare dashboard → Workers & Pages → Your Worker → Logs
   - Look for authentication errors or routing issues

6. **Test cookie issuance**:
   - Log in to your app
   - Check browser DevTools → Application → Cookies
   - Should see `parletto_assets` cookie with domain `.your-domain.com`

### Database Errors

1. **Check database file permissions**
2. **Verify disk space**
3. **Check for database locks**
4. **Review migration status**: `rails db:migrate:status`

### Email Not Sending

1. **Verify SMTP credentials**
2. **Check spam folders**
3. **Review mailer logs**
4. **Test SMTP connection**:
   ```bash
   rails console
   ActionMailer::Base.mail(from: 'test@example.com', to: 'test@example.com', subject: 'Test', body: 'Test').deliver
   ```

### Performance Issues

1. **Increase WEB_CONCURRENCY** for more Puma workers
2. **Increase JOB_CONCURRENCY** for background jobs
3. **Enable caching** (Solid Cache is already configured)
4. **Monitor database queries** with Rails query logs
5. **Consider PostgreSQL** for high-traffic applications

## Security Considerations

1. **Keep Rails master key secure** - never commit to repository
2. **Use HTTPS** in production (SSL/TLS)
3. **Regular updates** - keep dependencies updated
4. **Database backups** - regular automated backups
5. **Environment variables** - use secrets management
6. **Monitor logs** - watch for suspicious activity

## Database Migration

To migrate from SQLite to PostgreSQL:

1. **Add PostgreSQL gem** to Gemfile
2. **Update database.yml**:
   ```yaml
   production:
     adapter: postgresql
     database: parletto_core_production
     username: postgres
     password: <%= ENV['DATABASE_PASSWORD'] %>
     host: <%= ENV['DATABASE_HOST'] %>
   ```
3. **Export data**:
   ```bash
   rails db:data:dump
   ```
4. **Import to PostgreSQL** and run migrations

## Additional Resources

- [Kamal Documentation](https://kamal-deploy.org/)
- [Rails Deployment Guide](https://guides.rubyonrails.org/deployment.html)
- [Action Cable Overview](https://guides.rubyonrails.org/action_cable_overview.html)
- [R2_SETUP.md](R2_SETUP.md) - Cloudflare R2 configuration
