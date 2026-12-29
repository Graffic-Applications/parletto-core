module Api
  module V1
    class BaseController < ApplicationController
      # The React app calls the API with the session cookie, so its
      # writes need the CSRF token (X-CSRF-Token, from the page's meta tag)
      # like any form; a missing or stale one is ErrorHandler's JSON 422. A
      # bot token is the credential on its own and the session is never read,
      # so bots send none. Any other Authorization header still falls back to
      # the cookie, so it gets checked too.
      skip_before_action :verify_authenticity_token, if: :bot_token

      # Ensure JSON format
      before_action :ensure_json_request

      # The build this server runs, on every response: the web app compares
      # it with the one its page loaded and offers a reload when they differ
      # (PCORE-714, lib/utils/appBuild.ts). Prepended, so a request a later
      # callback stops (a 401, a 403, a 429) carries it too.
      prepend_before_action :set_build_header

      BUILD_HEADER = "X-Parletto-Build"

      # Bot tokens: "Authorization: Bearer <token>" authenticates
      # as that bot, in its organization, for these actions only. Every other
      # action is a 403 for a bot. A bot is in no organization, so the
      # organization checks pass for it here; the channel checks are the
      # ones everybody gets, through its channel memberships.
      BOT_ACTIONS = {
        "api/v1/bot" => %w[show],
        "api/v1/bot_events" => %w[index],
        # Its own slash commands: list, replace the list, delete one
        "api/v1/bot_commands" => %w[index update destroy],
        # show reads one channel the bot is in, without messages;
        # leave steps out of one, but not out of a DM;
        # update sets its description only, as a member may;
        # join a public channel, as a member, but not an archived one;
        # toggle_mute and notification_level quiet one it is in;
        # star marks one it is in for itself;
        # sidebar_section files one it is in under its own section;
        # search browses the public ones to join, no archived ones;
        # create makes a public or private channel with the bot as its
        # creator and a member, as a person's does (not a DM)
        "api/v1/channels" => %w[index show members create join leave update toggle_mute notification_level star sidebar_section search],
        # show and thread let a bot catch up one thread;
        # destroy_reaction removes only the bot's own reaction;
        # search finds messages by text in one channel;
        # attachment downloads a file in a message;
        # edit_history shows what an edited message said before;
        # mark_read resets the bot's new replies in a thread;
        # toggle_thread_mute stops or resumes counting them;
        # mark_unread moves the bot's own read point back;
        # destroy_link_preview removes the preview from its own message
        "api/v1/messages" => %w[index search show thread create update destroy replies reactions destroy_reaction attachment edit_history mark_read mark_unread toggle_thread_mute destroy_link_preview],
        # Pins in a channel the bot is in, as for any member
        "api/v1/pins" => %w[index create destroy],
        # Bookmarks in a channel the bot is in, as for any member
        "api/v1/channel_bookmarks" => %w[index create update destroy],
        # The Canvas of a channel the bot is in, its edit history and
        # saving it, as for any member; not an archived channel's save
        "api/v1/channel_canvases" => %w[show update revisions revision],
        # The documents under the Docs tab of a channel the bot is in: list,
        # make, read, save, delete and their edit history, as for any member
        "api/v1/channel_documents" => %w[index show create update destroy revisions revision],
        # Comment threads on those documents: read, comment, reply, resolve
        # and reopen, as for any member; deleting a comment stays people-only
        "api/v1/document_comments" => %w[index create replies update],
        # Forwards from and to channels the bot is in
        "api/v1/message_forwards" => %w[create],
        # Voting and creating polls in a channel the
        # bot is in, as for any member
        "api/v1/polls" => %w[create vote],
        # The organization's custom emoji, to react with :name:
        # as any member; adding and deleting them stays owner-only
        "api/v1/custom_emojis" => %w[index],
        # The People directory, to turn a user id into a name, as
        # a member who isn't an owner sees it: no emails
        "api/v1/people" => %w[index],
        # The organization's user groups, to @mention the right
        # team, as any member lists them; managing them stays owner-only
        "api/v1/user_groups" => %w[index],
        # The bot's own mentions in channels and DMs it is in, as
        # a member's list scopes them
        "api/v1/mentions" => %w[index],
        # The threads the bot started or replied to, in channels
        # and DMs it is in, as on a member's Threads page; unread
        # is the sidebar dot's count of them with new replies
        "api/v1/threads" => %w[index unread],
        # Message search across the channels and DMs the bot is in,
        # as for a member, but no archived channels
        "api/v1/message_search" => %w[index],
        # The bot's own messages, newest first, in the channels and DMs
        # it can search
        "api/v1/sent_messages" => %w[index],
        # The All unreads page for the channels and DMs the bot is
        # in, from its own badges and read points, no archived channels
        "api/v1/unreads" => %w[index],
        # "Mark all read" in the bot's own organization, for its
        # own channels, DMs and threads only
        "api/v1/organizations" => %w[mark_all_read],
        # "Send later" in a channel the bot is in, its own
        # scheduled messages only, and send_now posts one at once
        "api/v1/scheduled_messages" => %w[index create update destroy send_now],
        # Saved messages in channels and DMs the bot is in, its
        # own and private to it, as a member's Saved list; update marks
        # one completed or back in progress
        "api/v1/saved_messages" => %w[index create update destroy],
        # "Remind me" on messages in channels and DMs the bot is
        # in, its own reminders only; a fired one comes back in bot_events
        "api/v1/message_reminders" => %w[index create destroy],
        # The bot's own sidebar sections, to file its channels
        # under with channels#sidebar_section, and to rename, move, collapse
        # and delete, as a member's
        "api/v1/sidebar_sections" => %w[index create update destroy],
        # The bot's own notification keywords: a message with one,
        # in a channel the bot is in, mentions it as it would a person
        "api/v1/notification_keywords" => %w[index create destroy],
        # Blocks the bot made, private to it, as a member's (UserBlock)
        "api/v1/blocks" => %w[index create destroy],
        # Reporting a message or a person to the organization's owners, as
        # any member; listing and resolving reports stays owner-only
        "api/v1/content_reports" => %w[create],
        # Unmatched paths: a JSON 404, not a 403
        "api/v1/not_found" => %w[show]
      }.freeze

      # Retries: a bot's POST with an Idempotency-Key is answered
      # once; a repeat within 24 h gets the first response back without
      # creating anything or counting against the write limit. Prepended
      # before authenticate_bot is, so it runs right after it and before the
      # rate limits.
      IDEMPOTENT_ACTIONS = {
        "api/v1/channel_documents" => %w[create],
        "api/v1/document_comments" => %w[create replies],
        "api/v1/message_forwards" => %w[create],
        "api/v1/message_reminders" => %w[create],
        "api/v1/messages" => %w[create replies reactions],
        "api/v1/notification_keywords" => %w[create],
        "api/v1/pins" => %w[create],
        "api/v1/polls" => %w[create vote],
        "api/v1/saved_messages" => %w[create],
        "api/v1/scheduled_messages" => %w[create],
        "api/v1/sidebar_sections" => %w[create]
      }.freeze
      IDEMPOTENCY_KEY_MAX_LENGTH = 255
      IDEMPOTENCY_WINDOW = 24.hours
      # How long a request holds its key while it runs, in case the process
      # dies before it can let go
      IDEMPOTENCY_CLAIM_WINDOW = 1.minute

      prepend_around_action :idempotent_request, if: -> { current_bot && idempotency_key }

      # A person's POST with an Idempotency-Key is answered once too, as a
      # bot's: the Android app's notification Reply (PCORE-693) sends one, so
      # a reply the system retries isn't posted twice. Not prepended: it runs
      # after the CSRF check and the sign-in, so a replay needs both.
      # Its own name: a second callback named idempotent_request would replace
      # the bots' one.
      around_action :idempotent_person_request, if: -> { !current_bot && idempotency_key && current_user }

      # A bot's body that isn't valid JSON is a 400 before the
      # idempotency checks and the rate limits, so it is never stored under
      # an Idempotency-Key and doesn't count as a write. Prepended between
      # them and bot_rate_limit_headers, so it still gets the headers.
      prepend_before_action :parse_request_body, if: :current_bot

      # X-RateLimit-* headers on every response to a valid bot
      # token for an action it may use. Prepended before authenticate_bot is,
      # so it runs right after it and wraps the rate limits and everything
      # else: a 429, an error and an idempotent replay, which skips the rate limits, all get
      # them, from the counters as they stand after the request.
      prepend_around_action :bot_rate_limit_headers, if: :current_bot

      # Only tokens that look like a bot's: the asset Worker sends its own
      # Bearer token to AssetAccessController
      prepend_before_action :authenticate_bot, if: :bot_token

      # Rate limits for bots, counted per bot after
      # authenticate_bot and before any other work. Writes match incoming
      # webhooks; reads get a generous limit so a polling loop can't hammer
      # the database. People with a session aren't limited here.
      BOT_WRITE_ACTIONS = {
        "api/v1/bot_commands" => %w[update destroy],
        "api/v1/channels" => %w[create join leave update toggle_mute notification_level star sidebar_section],
        "api/v1/blocks" => %w[create destroy],
        "api/v1/channel_bookmarks" => %w[create update destroy],
        "api/v1/channel_canvases" => %w[update],
        "api/v1/channel_documents" => %w[create update destroy],
        "api/v1/document_comments" => %w[create replies update],
        "api/v1/content_reports" => %w[create],
        "api/v1/messages" => %w[create update destroy replies reactions destroy_reaction mark_read mark_unread toggle_thread_mute destroy_link_preview],
        "api/v1/message_forwards" => %w[create],
        "api/v1/message_reminders" => %w[create destroy],
        "api/v1/notification_keywords" => %w[create destroy],
        "api/v1/organizations" => %w[mark_all_read],
        "api/v1/pins" => %w[create destroy],
        "api/v1/polls" => %w[create vote],
        "api/v1/saved_messages" => %w[create update destroy],
        "api/v1/scheduled_messages" => %w[create update destroy send_now],
        "api/v1/sidebar_sections" => %w[create update destroy]
      }.freeze
      BOT_WRITE_LIMIT = 30
      BOT_READ_LIMIT = 300
      BOT_LIMIT_WINDOW = 1.minute
      # Unknown or revoked bot tokens, per IP
      FAILED_BOT_TOKEN_LIMIT = 10
      FAILED_BOT_TOKEN_WINDOW = 3.minutes

      rate_limit to: BOT_WRITE_LIMIT, within: BOT_LIMIT_WINDOW, by: -> { current_bot.id }, scope: "api/v1/bots",
        name: "write", if: -> { current_bot && bot_write? }, with: -> { rate_limited(BOT_LIMIT_WINDOW) }
      rate_limit to: BOT_READ_LIMIT, within: BOT_LIMIT_WINDOW, by: -> { current_bot.id }, scope: "api/v1/bots",
        name: "read", if: -> { current_bot && !bot_write? }, with: -> { rate_limited(BOT_LIMIT_WINDOW) }

      # Error handling
      rescue_from ActiveRecord::RecordNotFound, with: :not_found
      rescue_from ActiveRecord::RecordInvalid, with: :unprocessable_entity
      # Otherwise the StandardError catch-all makes it a 500, for people too
      rescue_from ActionDispatch::Http::Parameters::ParseError, with: :malformed_json

      private

      # ?limit= for the messages index, after_id, search and thread after_id
      # pages and the bot event feed:
      # above MAX_MESSAGE_PAGE_SIZE is clamped to it, and a missing,
      # non-numeric or below-1 value is MESSAGE_PAGE_SIZE. around keeps its
      # fixed window.
      def page_size
        limit = Integer(params[:limit].to_s, 10, exception: false)
        return ApplicationConstants::MESSAGE_PAGE_SIZE if limit.nil? || limit < 1

        [ limit, ApplicationConstants::MAX_MESSAGE_PAGE_SIZE ].min
      end

      # One error shape for bots: every non-2xx answer to a bot
      # token is {"success":false,"errors":[...]}, whatever rendered it (an
      # action, a before_action, rescue_from, the idempotency checks or a
      # replay). This wraps rescue_from, so it sees what that rendered too.
      # People's responses keep their shapes.
      def process_action(*)
        result = super
        normalize_bot_error_body if bot_token
        result
      end

      # A bare "error" string goes into "errors"; other keys are dropped
      def normalize_bot_error_body
        return if response.status < 400
        return unless response.body.blank? || response.media_type == "application/json"

        body = JSON.parse(response.body) if response.body.present?
        errors = body.is_a?(Hash) ? Array(body["errors"].presence || body["error"].presence) : []
        errors = [ Rack::Utils::HTTP_STATUS_CODES.fetch(response.status, "Error") ] if errors.empty?
        response.body = { success: false, errors: errors.map(&:to_s) }.to_json
        response.content_type = "application/json"
      rescue JSON::ParserError
        nil
      end

      def bot_token
        return @bot_token if defined?(@bot_token)

        token = request.authorization.to_s[/\ABearer\s+(\S+)\s*\z/i, 1]
        @bot_token = token if token&.start_with?(Bot::TOKEN_PREFIX)
      end

      def current_bot
        @current_bot
      end

      # Runs before everything else, so a bot request never reads the session
      def authenticate_bot
        @current_bot = Bot.includes(:user, :organization).find_by_token(bot_token)
        unless @current_bot
          return rate_limited(FAILED_BOT_TOKEN_WINDOW) if failed_bot_token_count > FAILED_BOT_TOKEN_LIMIT

          return render json: { success: false, errors: [ "Invalid or revoked bot token" ] }, status: :unauthorized
        end

        unless BOT_ACTIONS.fetch(controller_path, []).include?(action_name)
          return render json: { success: false, errors: [ "Bots can't use this endpoint" ] }, status: :forbidden
        end

        Current.bot = @current_bot
        @current_bot.touch_last_used!
      end

      def bot_write?
        BOT_WRITE_ACTIONS.fetch(controller_path, []).include?(action_name)
      end

      # The bucket this request counts against, with the cache key the
      # rate_limit above uses for it
      def bot_rate_limit_bucket
        bot_rate_limit(bot_write? ? "write" : "read")
      end

      def bot_rate_limit(name)
        limit = name == "write" ? BOT_WRITE_LIMIT : BOT_READ_LIMIT
        [ "rate-limit:api/v1/bots:#{name}:#{current_bot.id}", limit ]
      end

      # Where the bot stands on both limits, from the same
      # counters as the X-RateLimit-* headers, without counting
      def bot_rate_limits
        %w[read write].index_with do |name|
          key, limit = bot_rate_limit(name)
          { limit: limit, window_seconds: BOT_LIMIT_WINDOW.to_i, remaining: [ limit - cache_store.read(key).to_i, 0 ].max }
        end
      end

      # Reads the counter without counting. Rails keeps no window start, so
      # the request that opens a window (its count going from none to 1)
      # remembers when it ends.
      def bot_rate_limit_headers
        key, limit = bot_rate_limit_bucket
        count_before = cache_store.read(key).to_i
        yield
      ensure
        count = cache_store.read(key).to_i
        if count == 1 && count_before.zero?
          cache_store.write("#{key}:reset-at", BOT_LIMIT_WINDOW.from_now.to_f, expires_in: BOT_LIMIT_WINDOW)
        end
        reset_at = cache_store.read("#{key}:reset-at") if count.positive?
        reset = reset_at ? (reset_at - Time.current.to_f).ceil.clamp(0, BOT_LIMIT_WINDOW.to_i) : BOT_LIMIT_WINDOW.to_i

        response.set_header("X-RateLimit-Limit", limit.to_s)
        response.set_header("X-RateLimit-Remaining", [ limit - count, 0 ].max.to_s)
        response.set_header("X-RateLimit-Reset", reset.to_s)
      end

      # A blank header counts as none
      def idempotency_key
        return @idempotency_key if defined?(@idempotency_key)

        @idempotency_key = (request.headers["Idempotency-Key"].presence if request.post? &&
          IDEMPOTENT_ACTIONS.fetch(controller_path, []).include?(action_name))
      end

      def idempotent_request
        if idempotency_key.length > IDEMPOTENCY_KEY_MAX_LENGTH
          return render json: { errors: [ "Idempotency-Key must be at most #{IDEMPOTENCY_KEY_MAX_LENGTH} characters" ] },
            status: :bad_request
        end

        # The key is hashed so any characters fit; the fingerprint tells a
        # retry from a different request under the same key
        owner = current_bot ? "bots:#{current_bot.id}" : "users:#{current_user.id}"
        cache_key = "idempotency:api/v1/#{owner}:#{Digest::SHA256.hexdigest(idempotency_key)}"
        fingerprint = Digest::SHA256.hexdigest([ request.method, request.path, idempotency_body ].join("\n"))
        claim = { fingerprint: fingerprint, status: nil, body: nil }

        until Rails.cache.write(cache_key, claim, unless_exist: true, expires_in: IDEMPOTENCY_CLAIM_WINDOW)
          stored = Rails.cache.read(cache_key)
          # Gone between the write and the read: it expired or its request
          # failed, so claim it again
          next unless stored

          if stored[:fingerprint] != fingerprint
            return render json: { errors: [ "Idempotency-Key reused with a different request" ] }, status: :unprocessable_entity
          end

          # The first request is still running: retrying later gets its response
          unless stored[:status]
            return render json: { errors: [ "A request with this Idempotency-Key is in progress" ] }, status: :conflict
          end

          response.set_header("Idempotent-Replayed", "true")
          return render body: stored[:body], status: stored[:status], content_type: "application/json"
        end

        begin
          yield
        rescue Exception
          Rails.cache.delete(cache_key)
          raise
        end

        # A rate-limited or failed request didn't happen, so a retry runs it
        if response.status == 429 || response.status >= 500
          Rails.cache.delete(cache_key)
        else
          Rails.cache.write(cache_key, claim.merge(status: response.status, body: response.body), expires_in: IDEMPOTENCY_WINDOW)
        end
      end

      def idempotent_person_request(&block)
        idempotent_request(&block)
      end

      # A multipart body's boundary changes with every send (curl picks a
      # random one), so a retry of a bot's files is told by its
      # fields and each file's name, type and digest instead
      def idempotency_body
        return request.raw_post unless request.media_type == "multipart/form-data"

        idempotency_value(request.request_parameters).to_json
      end

      def idempotency_value(value)
        case value
        when ActionDispatch::Http::UploadedFile
          [ value.original_filename, value.content_type, Digest::SHA256.file(value.path).hexdigest ]
        when Hash then value.to_h.sort.map { |key, item| [ key, idempotency_value(item) ] }
        when Array then value.map { |item| idempotency_value(item) }
        else value
        end
      end

      # Counted only on a miss, so a valid token is never held back by it
      def failed_bot_token_count
        cache_store.increment("rate-limit:api/v1/bots:failed-token:#{request.remote_ip}", 1,
          expires_in: FAILED_BOT_TOKEN_WINDOW).to_i
      end

      # Fixed windows, so the wait is at most the whole window
      def rate_limited(window)
        response.set_header("Retry-After", window.to_i.to_s)
        render json: { success: false, errors: [ "Rate limit exceeded" ] }, status: :too_many_requests
      end

      def current_user
        current_bot ? current_bot.user : super
      end

      def current_organization
        current_bot ? current_bot.organization : super
      end

      # The before_actions that remember the current organization in the
      # session and require two-factor setup check this; a bot has neither
      def logged_in?
        current_bot ? false : super
      end

      def require_authentication
        super unless current_bot
      end

      def require_login
        super unless current_bot
      end

      def require_organization_membership
        super unless current_bot
      end

      # A bot token is not a session
      def require_two_factor_setup
        super unless current_bot
      end

      def set_build_header
        response.set_header(BUILD_HEADER, Parletto.build_id)
      end

      def ensure_json_request
        return if request.format.json?
        render json: { error: "Content-Type must be application/json" }, status: :not_acceptable
      end

      def not_found
        render json: { error: "Resource not found" }, status: :not_found
      end

      # Parses the body now, so a malformed one raises ParseError here
      def parse_request_body
        request.request_parameters
      end

      def malformed_json
        render json: { success: false, errors: [ "Request body is not valid JSON" ] }, status: :bad_request
      end

      # For routes nested under a channel (/channels/:channel_id/...). A deleted
      # channel is gone, even for its members, so it 404s like a missing one.
      def set_channel
        @channel = current_organization.channels.not_deleted.find(params[:channel_id])
      end

      # Non-members get the same 404 as a missing channel, so a private
      # channel's or DM's existence isn't revealed. Expects @channel.
      def require_channel_membership
        not_found unless current_user.channel_memberships.exists?(channel: @channel)
      end

      # Public channels are visible to the whole organization except guests;
      # private channels, DMs and guests need membership. The
      # channel browser lists the same channels, and this gate is what lets a
      # public channel be previewed before joining.
      def require_channel_visibility
        not_found unless @channel.visible_to?(current_user)
      end

      # Guests can't create channels, invite people or the like
      def forbid_guests
        return unless current_user_guest?

        render json: { error: "Guests can't do that" }, status: :forbidden
      end

      def current_user_guest?
        return @current_user_guest if defined?(@current_user_guest)

        @current_user_guest = current_user.guest_of?(current_organization)
      end

      # Whether the current user may learn about this person: anyone in the
      # organization, or for a guest only their channel mates
      def user_visible?(user_id)
        visible_user_ids.nil? || visible_user_ids.include?(user_id)
      end

      # The ids a guest may see, nil when the current user sees everyone
      def visible_user_ids
        return @visible_user_ids if defined?(@visible_user_ids)

        @visible_user_ids = (current_user.channel_mates_in(current_organization).pluck(:id).to_set if current_user_guest?)
      end

      def unprocessable_entity(exception)
        render json: { errors: exception.record.errors.full_messages }, status: :unprocessable_entity
      end
    end
  end
end
