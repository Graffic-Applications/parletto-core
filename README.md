# Parletto Core

A modern chat application built with Ruby on Rails 8.1, featuring real-time messaging, organization management, channels, and thread-based conversations.

## Features

- **User Management**: Secure user accounts with authentication and profile management
- **Organizations**: Create and manage multiple organizations with custom branding
- **Channels**: Public and private channels within organizations for team communication
- **Direct Messages**: One-on-one conversations between users
- **Real-time Messaging**: Instant message delivery via Action Cable WebSockets
- **Threaded Conversations**: Reply to messages and participate in threaded discussions
- **Mentions**: @mention users in messages to notify them
- **Reactions**: Add emoji reactions to messages
- **File Attachments**: Upload and share files with rich text formatting
- **Rich Text Editor**: Format messages with Trix editor
- **Responsive Design**: Mobile-first design that works on all devices
- **Modern UI**: Clean, professional interface with Tailwind CSS

## Technology Stack

- **Ruby**: 3.4.7
- **Rails**: 8.1.0
- **Database**: SQLite3 (development/test), production-ready with SQLite
- **Real-time**: Action Cable with Redis (production) or async (development)
- **Frontend**: HTML5, CSS3, JavaScript (ES6+), Stimulus
- **Styling**: Tailwind CSS
- **File Storage**: Cloudflare R2 (optional, falls back to local storage)
- **Deployment**: Docker + Kamal
- **Background Jobs**: Solid Queue
- **Caching**: Solid Cache

## Prerequisites

Before you begin, ensure you have the following installed:

- **Ruby**: 3.4.7 or higher (use [rbenv](https://github.com/rbenv/rbenv) or [rvm](https://rvm.io/))
- **Rails**: 8.1.0 or higher
- **SQLite3**: Database (usually comes with macOS/Linux)
- **Node.js**: For JavaScript dependencies
- **Git**: For version control
- **Docker** (optional): For containerized deployment
- **Redis** (optional): For production Action Cable (required for multi-server deployments)

## Getting Started

### Local Development

1. **Clone the repository:**

   ```bash
   git clone <repository-url>
   ```

2. **Install Ruby dependencies:**

   ```bash
   bundle install
   ```

3. **Install JavaScript dependencies:**

   ```bash
   npm install
   ```

4. **Set up the database:**

   ```bash
   bin/rails db:create
   bin/rails db:migrate
   bin/rails db:seed
   ```

5. **Start the development server:**

   ```bash
   bin/dev
   ```

   Or start individually:

   ```bash
   # Terminal 1: Rails server
   bin/rails server

   # Terminal 2: Tailwind CSS watcher (if needed)
   bin/rails tailwindcss:watch
   ```

6. **Visit the application:**
   Open your browser and visit `http://localhost:3000`

### HTTPS Local Development (Optional)

If you want to test the CDN signed-cookie flow locally, you need HTTPS so cookies can be shared across domains.

#### 1. Generate local SSL certificates with mkcert

```bash
# Install mkcert
brew install mkcert
mkcert -install

# Generate certificates in project root
mkcert localhost
```

This creates `localhost.pem` and `localhost-key.pem` in your project root. Puma will automatically detect these and serve HTTPS.

#### 2. Set up Cloudflare Tunnel for local testing

To test the full CDN flow, cookies must be shared between your app and assets subdomains (e.g., `dev.example.com` and `assets-dev.example.com`). This requires running your local app on a subdomain of your production domain.

```bash
# Install cloudflared
brew install cloudflare/cloudflare/cloudflared

# Login to Cloudflare (opens browser)
cloudflared tunnel login

# Create a named tunnel
cloudflared tunnel create <tunnel-name>

# Add DNS route (replace with your domain)
cloudflared tunnel route dns <tunnel-name> dev.<your-domain>.com
```

Copy the example config to `~/.cloudflared/config.yml`:

```bash
cp cloudflared.config.example.yml ~/.cloudflared/config.yml
# Edit with your tunnel ID and domain
```

Or create `~/.cloudflared/config.yml` manually (see `cloudflared.config.example.yml` for template).

The tunnel configuration routes:

- `/vite-dev/*` and `/@vite/*` → Vite dev server (port 3036) for Hot Module Replacement (HMR)
- All other requests → Rails app (port 3000)

**CRITICAL: Before running the tunnel, you must start your dev server with `DEV_HOST` set.** This tells Rails and Vite to run on HTTP (instead of HTTPS) since the tunnel handles TLS termination. See step 4 below for the exact command.

Run the tunnel:

```bash
cloudflared tunnel run <tunnel-name>
```

Then access your app at `https://dev.<your-domain>.com`. The CDN cookies will work because both `dev.<your-domain>.com` and `assets-dev.<your-domain>.com` share the `.<your-domain>.com` cookie domain.

#### 3. Configure Cloudflare to Disable Caching (Required for HMR)

Cloudflare will cache assets by default, which prevents Vite HMR from working. You must disable caching for your dev subdomain:

**Option 1: Cache Rules (Recommended)**

1. Go to **Cloudflare Dashboard** → Your domain → **Caching** → **Cache Rules**
2. Click **Create rule**
3. Set rule name: "Bypass cache for dev subdomain"
4. **When incoming requests match**: `Hostname equals dev.<your-domain>.com`
5. **Then**: Select **Bypass cache**
6. Click **Deploy**

**Option 2: Page Rules (Legacy)**

1. Go to **Cloudflare Dashboard** → Your domain → **Rules** → **Page Rules**
2. Click **Create Page Rule**
3. URL pattern: `dev.<your-domain>.com/*`
4. Setting: **Cache Level** → **Bypass**
5. Click **Save and Deploy**

#### 4. Start Dev Server with DEV_HOST (REQUIRED)

**CRITICAL**: You **must** start your dev server with the `DEV_HOST` environment variable set to your dev domain. This is required for the Cloudflare tunnel to work properly because:

1. It tells Rails (Puma) to run on HTTP instead of HTTPS (the tunnel handles TLS)
2. It tells Vite to run on HTTP instead of HTTPS
3. It configures ViteRuby to connect to Vite using the correct protocol
4. It enables HMR to work through the tunnel

**Start your dev server with one of these commands:**

```bash
# Option 1: Use the npm script (if configured for your domain)
# Note: Update package.json "dev:tunnel" script with your domain first
npm run dev:tunnel

# Option 2: Set DEV_HOST manually (recommended for flexibility)
DEV_HOST=dev.<your-domain>.com bin/dev
```

**Note**: The `npm run dev:tunnel` script in `package.json` is hardcoded to a specific domain. You can either:

- Update the script in `package.json` to use your domain
- Use Option 2 above to set `DEV_HOST` directly

**⚠️ Important**:

- You **must** use the tunnel-aware startup when accessing via `dev.<your-domain>.com`
- If you start with regular `bin/dev` (without `DEV_HOST`), the tunnel will fail to connect with EOF errors
- The tunnel config expects HTTP connections to `localhost:3000` and `localhost:3036`, which only happens when `DEV_HOST` is set

#### 5. Vite Hot Module Replacement (HMR)

HMR works in both environments when configured correctly:

| Access Method           | Start Command                | HMR Status    |
| ----------------------- | ---------------------------- | ------------- |
| `localhost:3000`        | `bin/dev`                    | ✅ Works      |
| `dev.<your-domain>.com` | `npm run dev:tunnel`         | ✅ Works      |
| `dev.<your-domain>.com` | `bin/dev` (without DEV_HOST) | ❌ Won't work |

**Troubleshooting:**

- **Tunnel connection errors (EOF errors)**:
  1. **Most common cause**: Make sure you started the dev server with `DEV_HOST=dev.<your-domain>.com bin/dev` or `npm run dev:tunnel`
  2. Verify Rails is running on HTTP (not HTTPS) - check that `DEV_HOST` is set in your environment
  3. Verify Vite is running on HTTP (not HTTPS) when `DEV_HOST` is set
  4. Check that your `.cloudflared/config.yml` uses `http://` (not `https://`) for origin services
  5. Ensure the Cloudflare Tunnel is running (`cloudflared tunnel run <tunnel-name>`)

- **Changes not updating on localhost**:
  - Check that the Vite dev server is running (`bin/vite dev` or `bin/dev`)
  - Check browser console for WebSocket connection errors
  - Verify you're accessing `https://localhost:3000` (with HTTPS if certs are set up)

- **Changes not updating on dev domain (HMR issues)**:
  1. Make sure you started with `npm run dev:tunnel` (or `DEV_HOST=... bin/dev`)
  2. Verify Cloudflare caching is disabled (see step 3 above)
  3. Check the Cloudflare Tunnel is running (`cloudflared tunnel run <tunnel-name>`)
  4. Check browser console for WebSocket connection errors
  5. Try a hard refresh (Cmd+Shift+R / Ctrl+Shift+R) to clear browser cache

**Note**: You can run both `localhost:3000` and `dev.<your-domain>.com` simultaneously, but HMR will only work on the dev domain if you started with `DEV_HOST` set.

### Quick Setup Script

You can also use the setup script for a complete setup:

```bash
bin/setup
```

This will install dependencies, prepare the database, and start the development server.

## Usage

### Creating an Account

1. Navigate to the sign-up page
2. Fill in your name, email, and password
3. Click "Create Account"

### Creating an Organization

1. After signing up, you'll be prompted to create or join an organization
2. Enter a name for your organization
3. Your organization will automatically have a "General" channel

### Working with Channels

- **Public Channels**: Visible to all organization members
- **Direct Messages**: One-on-one conversations

### Sending Messages

1. Select a channel or start a direct message
2. Type your message in the rich text editor
3. Use @mentions to notify specific users
4. Add emoji reactions to messages
5. Reply to messages to create threads

### Features

- **Threads**: Click "Reply" on any message to start a thread
- **Mentions**: Type `@username` to mention someone
- **Reactions**: Click the reaction button on messages
- **File Uploads**: Drag and drop files or use the attachment button
- **Organization Settings**: Customize your organization with icons and descriptions

## Architecture

### Models

- **User**: User accounts with authentication and profiles
- **Organization**: Groups that contain channels and members
- **OrganizationMembership**: Links users to organizations with roles (owner/member)
- **Channel**: Communication channels within organizations (public, private, or DM)
- **ChannelMembership**: Tracks user membership and unread counts in channels
- **Message**: Chat messages with rich text content and threading support
- **Mention**: Tracks @mentions in messages
- **Reaction**: Emoji reactions on messages
- **ThreadParticipation**: Tracks user participation in message threads
- **OrganizationInvitation**: Invites users to join organizations

### Controllers

- **SessionsController**: Handles user authentication
- **UsersController**: User registration and management
- **OrganizationsController**: Organization CRUD and switching
- **ChannelsController**: Channel management and direct messages
- **MessagesController**: Message creation, threading, reactions
- **OrganizationSettingsController**: Organization configuration
- **UserSettingsController**: User profile management
- **MentionsController**: Mention tracking and notifications

### Real-time Communication

The application uses **Action Cable** for WebSocket connections:

- **Development**: Uses async adapter (single-process)
- **Production**: Requires Redis for multi-server deployments
- **Alternative**: Can use Solid Cable (SQLite-based) for single-server deployments

See `config/cable.yml` for configuration details.

## Deployment

For detailed deployment instructions, see [DEPLOYMENT.md](DEPLOYMENT.md).

### Quick Deploy with Docker

```bash
# Build the image
docker build -t parletto_core .

# Run with environment variables
docker run -d -p 80:80 \
  -e RAILS_MASTER_KEY=$(cat config/master.key) \
  -e REDIS_URL=redis://redis:6379/1 \
  parletto_core
```

### Deployment Options

- **Kamal (Docker)**: Primary deployment method (see `config/deploy.yml`)
- **Docker Compose**: For local testing
- **Platform-as-a-Service**: Heroku, Railway, Render
- **Self-hosted VPS**: Manual server setup

## Development

### Running Tests

```bash
rails test
```

### Database Operations

```bash
# Reset database
rails db:reset

# Run migrations
rails db:migrate

# Seed database
rails db:seed
```

### Code Quality

The project uses:

- **RuboCop**: Ruby code style checker (`bin/rubocop`)
- **Brakeman**: Security vulnerability scanner (`bin/brakeman`)
- **Bundler Audit**: Dependency vulnerability scanner (`bin/bundler-audit`)

Run all checks:

```bash
bin/ci
```

### Environment Configuration

- **Development**: Uses local storage, async Action Cable, SQLite
- **Production**: Configured for R2 storage, Redis Action Cable, SSL

See `.env.example` for available environment variables.

## Configuration

### Required Configuration

- **RAILS_MASTER_KEY**: Rails encrypted credentials master key
- **Database**: SQLite (configured in `config/database.yml`)

### Optional Configuration

- **Cloudflare R2**: For file storage (see [R2_SETUP.md](R2_SETUP.md))
  - Credentials template: `config/credentials.example.yml`
- **Redis**: For Action Cable in production (see `config/cable.yml`)
- **SMTP**: For email invitations (see `config/environments/production.rb`)
  - Credentials template: `config/credentials.example.yml`

## Contributing

We welcome contributions! Please see [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines on:

- Development setup
- Code style
- Testing requirements
- Pull request process

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Acknowledgments

- Built with [Ruby on Rails](https://rubyonrails.org/)
- Styled with [Tailwind CSS](https://tailwindcss.com/)
- Real-time features powered by [Action Cable](https://guides.rubyonrails.org/action_cable_overview.html)
- Rich text editing with [Trix](https://trix-editor.org/)

## Support

For issues and questions:

- Open an issue on GitHub
- Check the [DEPLOYMENT.md](DEPLOYMENT.md) for deployment help
- Review [R2_SETUP.md](R2_SETUP.md) for file storage configuration
