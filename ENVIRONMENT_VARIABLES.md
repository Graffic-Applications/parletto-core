# Environment Variables Example

This file documents the environment variables used by the application.

## Rails Credentials vs Environment Variables

This application supports **two methods** for storing configuration and secrets:

### Rails Encrypted Credentials (Recommended for Secrets)

**What**: Encrypted YAML file managed by Rails (`config/credentials/[development || test || production].yml.enc`)  
**How**: Edit with `bin/rails credentials:edit --environment [development || test || production]`  
**Security**: Encrypted, can be safely committed to git (only the master keys are secret)  
**Best For**: Secrets like API keys, passwords, tokens  
**Currently Used For**: R2 storage credentials, SMTP settings

**Advantages**:

- ✅ Encrypted and safe to commit to repository
- ✅ Version controlled (you can see changes in git)
- ✅ Rails-native, integrated with Rails
- ✅ Only one secret to manage (`config/credentials/development.key` in development, `config/credentials/production.key` in production)

**Access in code**: `Rails.application.credentials.dig(:r2, :access_key_id)`

### Environment Variables (Recommended for Runtime Config)

**What**: Plain text files (`.env`) or system environment variables  
**How**: Set in `.env` file or deployment platform settings  
**Security**: Plain text, **never commit** `.env` files  
**Best For**: Runtime configuration, deployment-specific settings  
**Currently Used For**: `REDIS_URL`, `ACTION_MAILER_HOST`, `RAILS_ENV`

**Advantages**:

- ✅ Platform-agnostic (works with Heroku, Railway, Docker, etc.)
- ✅ Easy to change without code changes
- ✅ Standard across all languages and frameworks
- ✅ Can be set per-environment easily

**Access in code**: `ENV.fetch("REDIS_URL")`

### Which Should You Use?

**Use Rails Credentials for**:

- API keys and secrets (R2, AWS, etc.)
- Database passwords
- SMTP passwords
- Any sensitive data

**Use Environment Variables for**:

- Runtime configuration (REDIS_URL, ACTION_MAILER_HOST)
- Deployment-specific settings
- Platform-as-a-Service deployments (Heroku, Railway, etc.)
- When you need to change values without editing code

**You can use both!** This application uses credentials for R2/SMTP secrets and environment variables for runtime config. This is a common pattern.

## Master Key Configuration

Rails needs the master key to decrypt credentials. Rails looks for it in this order:

1. `RAILS_MASTER_KEY` environment variable (if set)
2. `config/credentials/[development || test || production].key`
3. `config/master.key` file
4. Error if none exist

### Development (Local)

**Recommended**: Use `config/credentials/[development || test || production].key` file

- ✅ Already in your repository (gitignored, keep it local)
- ✅ No need to set environment variable
- ✅ Convenient - just keep the file local
- ✅ Works automatically

**Don't set** `RAILS_MASTER_KEY` in `.env` - it's not needed if you have the file.

### Production (Deployment)

**Recommended**: Use `RAILS_MASTER_KEY` environment variable

- ✅ More secure - don't deploy the production.key file to servers
- ✅ Standard practice for production deployments
- ✅ Works with all deployment platforms (Heroku, Railway, Kamal, etc.)
- ✅ Get the value: `cat config/master.key`

**To set in production**:

```bash
# Heroku
heroku config:set RAILS_MASTER_KEY=$(cat config/master.key)

# Railway/Render/etc - set in dashboard: RAILS_MASTER_KEY = <value from config/master.key>

# Kamal - add to .kamal/secrets
echo "RAILS_MASTER_KEY=$(cat config/master.key)" >> .kamal/secrets
```
