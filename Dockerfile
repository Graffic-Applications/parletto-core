# This Dockerfile is designed for production, not development. Use with Kamal or build'n'run by hand:
# docker build -t parletto_core .
# docker run -d -p 80:80 -e RAILS_MASTER_KEY=<value from config/master.key> --name parletto_core parletto_core

# For a containerized dev environment, see Dev Containers: https://guides.rubyonrails.org/getting_started_with_devcontainer.html

# Make sure RUBY_VERSION matches the Ruby version in .ruby-version
ARG RUBY_VERSION=3.4.13
FROM docker.io/library/ruby:$RUBY_VERSION-slim AS base

# Rails app lives here
WORKDIR /rails

# Install base packages
RUN apt-get update -qq && \
    apt-get install --no-install-recommends -y curl libjemalloc2 libvips sqlite3 && \
    ln -s /usr/lib/$(uname -m)-linux-gnu/libjemalloc.so.2 /usr/local/lib/libjemalloc.so && \
    rm -rf /var/lib/apt/lists /var/cache/apt/archives

# Set production environment variables and enable jemalloc for reduced memory usage and latency.
# Bundler skips a gem only when all its groups are excluded, so `group :development, :test`
# gems stay out of the image only if both groups are listed.
ENV RAILS_ENV="production" \
    BUNDLE_DEPLOYMENT="1" \
    BUNDLE_PATH="/usr/local/bundle" \
    BUNDLE_WITHOUT="development:test" \
    LD_PRELOAD="/usr/local/lib/libjemalloc.so"

# Throw-away build stage to reduce size of final image
FROM base AS build

# Install packages needed to build gems and JS assets
RUN apt-get update -qq && \
    apt-get install --no-install-recommends -y build-essential git libyaml-dev pkg-config nodejs npm && \
    rm -rf /var/lib/apt/lists /var/cache/apt/archives

# Install application gems
COPY Gemfile Gemfile.lock ./

RUN bundle install && \
    rm -rf ~/.bundle/ "${BUNDLE_PATH}"/ruby/*/cache "${BUNDLE_PATH}"/ruby/*/bundler/gems/*/.git && \
    # -j 1 disable parallel compilation to avoid a QEMU bug: https://github.com/rails/bootsnap/issues/495
    bundle exec bootsnap precompile -j 1 --gemfile

# Install Node.js dependencies used by Vite and frontend tooling
# Only the manifests are copied first, like the Gemfile above, so this layer
# stays cached until package.json or package-lock.json change. The later
# COPY . . leaves node_modules alone because .dockerignore excludes it.
# The cache mount keeps npm's download cache between builds, so a lockfile
# change only fetches what changed.
# Vite and its plugins are devDependencies, so --omit=dev is not an option.
# --loglevel=error hides the EBADENGINE and ERESOLVE warnings for the Jest-only
# @babel/* 8 packages on Debian's Node 20; real failures still print.
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci --no-audit --no-fund --loglevel=error

# Copy application code
COPY . .

# Precompile bootsnap code for faster boot times.
# -j 1 disable parallel compilation to avoid a QEMU bug: https://github.com/rails/bootsnap/issues/495
RUN bundle exec bootsnap precompile -j 1 app/ lib/

# Build Tailwind CSS before precompiling assets
RUN SECRET_KEY_BASE_DUMMY=1 ./bin/rails tailwindcss:build

# Precompiling assets for production without requiring secret RAILS_MASTER_KEY.
# npm ci already ran above, so skip vite_ruby's second install. Fail fast if
# node_modules has no vite: otherwise `npx vite` can resolve to the vite_ruby
# binstub on PATH and recurse until the build runs out of memory.
RUN test -x node_modules/.bin/vite || { echo "node_modules/.bin/vite is missing; did npm ci fail?" >&2; exit 1; } && \
    SECRET_KEY_BASE_DUMMY=1 VITE_RUBY_SKIP_ASSETS_PRECOMPILE_INSTALL=true ./bin/rails assets:precompile

# Drop build-only output before the final stage copies /rails. Production serves
# the built bundle from public/vite through its manifest and never runs node or
# vite, so node_modules (~390 MB) goes. tmp/local_secret.txt is the throwaway key
# from SECRET_KEY_BASE_DUMMY. Keep tmp/cache/bootsnap: it halves boot time.
RUN rm -rf node_modules tmp/cache/vite tmp/local_secret.txt

# Record what built this image for Settings and parletto:doctor (Parletto.build_info).
# .git is not in the build context, so the commit comes in as a build arg:
# docker-compose.yml passes PARLETTO_REVISION from the environment. Last, so a
# new commit only reruns this step.
ARG PARLETTO_REVISION=""
RUN printf 'revision=%s\nnode=%s\n' "$PARLETTO_REVISION" "$(node --version)" > BUILD_INFO



# Final stage for app image
FROM base

# Run and own only the runtime files as a non-root user for security
RUN groupadd --system --gid 1000 rails && \
    useradd rails --uid 1000 --gid 1000 --create-home --shell /bin/bash
USER 1000:1000

# Copy built artifacts: gems, application
COPY --chown=rails:rails --from=build "${BUNDLE_PATH}" "${BUNDLE_PATH}"
COPY --chown=rails:rails --from=build /rails /rails

# Entrypoint prepares the database.
ENTRYPOINT ["/rails/bin/docker-entrypoint"]

# Start server via Thruster by default, this can be overwritten at runtime.
# Thruster drops an upload that takes longer than HTTP_READ_TIMEOUT to arrive,
# and cuts off a response (a file download) still being sent after
# HTTP_WRITE_TIMEOUT; both default to 30 s. An attachment can be 50 MB, which
# needs 5 minutes at about 1.4 Mbit/s. Puma reads the whole upload before it
# takes a thread, so a slow one holds no request thread.
ENV HTTP_READ_TIMEOUT="300" \
    HTTP_WRITE_TIMEOUT="300"
EXPOSE 80
CMD ["./bin/thrust", "./bin/rails", "server"]
