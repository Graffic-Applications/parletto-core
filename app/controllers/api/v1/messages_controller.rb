module Api
  module V1
    class MessagesController < BaseController
      include ApplicationConstants
      include MessagesHelper
      include ChannelSummaries

      # The "action" a reaction request may ask for, and what it answers
      REACTION_ACTIONS = { "add" => "added", "remove" => "removed" }.freeze
      # Files a bot may send with one message or reply
      MAX_FILES_PER_MESSAGE = 10

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :set_channel
      # Reading is open to anyone who can see the channel, so a public channel
      # can be previewed before joining; everything else is members only
      before_action :require_channel_visibility, only: [ :index, :thread, :reaction_users ]
      before_action :require_channel_membership, except: [ :index, :thread, :reaction_users ]

      def index
        # Before the reads, so a change they miss is at or after it: the
        # client's changed_since when it catches up after a reconnect
        @synced_at = Time.current
        base_scope = with_message_json_includes(@channel.messages.in_channel_timeline)
          .order(created_at: :desc, id: :desc)

        if params[:around_date].present?
          if params[:after_id].present? || params[:before_id].present? || params[:around].present?
            return render json: { errors: [ "around_date can't be combined with after_id, before_id or around" ] }, status: :bad_request
          end

          return render_messages_around_date(base_scope)
        end

        if params[:after_id].present?
          if params[:before_id].present? || params[:around].present?
            return render json: { errors: [ "after_id can't be combined with before_id or around" ] }, status: :bad_request
          end

          return render_messages_after(base_scope)
        end

        return render_messages_around(base_scope) if params[:around].present?

        if params[:before_id].present?
          base_scope = base_scope.where("id < ?", params[:before_id])
        end

        page = base_scope.limit(page_size + 1).to_a
        has_more = page.length > page_size
        page = page.first(page_size)
        messages = page.reverse

        oldest_id = messages.first&.id

        render json: {
          success: true,
          messages: messages_json(messages),
          has_more: has_more,
          oldest_id: oldest_id,
          synced_at: synced_at_json
        }
      end

      # Text search in this one channel, so a bot can find the
      # thread it opened for a ticket without paging the history. The same
      # match as message search (Message.search, a LIKE on plain text), roots
      # and replies, newest first. Members only; before_id pages on.
      def search
        query = params[:q].to_s.squish.first(MessageSearchController::MAX_QUERY_LENGTH)
        return render json: { success: false, errors: [ "q can't be blank" ] }, status: :bad_request if query.empty?

        before = nil
        if params[:before_id].present?
          cursor = @channel.messages.find_by(id: params[:before_id])
          return render json: { success: false, errors: [ "before_id is not a message in this channel" ] }, status: :bad_request unless cursor

          before = { created_at: cursor.created_at, id: cursor.id }
        end

        scope = Message.search(query, user: current_user, organization: current_organization,
          channel_id: @channel.id, before: before, limit: page_size + 1)
        page = with_message_json_includes(scope).to_a
        has_more = page.length > page_size
        page = page.first(page_size)

        render json: {
          success: true,
          query: query,
          messages: messages_json(page),
          has_more: has_more,
          oldest_id: page.last&.id
        }
      end

      def create
        files = message_files
        return render_file_errors(files) if files.is_a?(String)

        blobs = upload_message_files(files)
        message = MessageCreationService.create(
          params: with_bot_buttons(message_params_with_files(blobs)),
          user: current_user,
          channel: @channel,
          organization: current_organization
        )
        blobs.each(&:purge) unless message.persisted?

        if message.persisted?
          # Sent: the composer's draft goes on every device (Draft)
          Draft.discard_for(user: current_user, channel: @channel)
          render json: {
            success: true,
            message: message_json(message),
            unresolved_mentions: unresolved_mentions_json(message),
            redirect_url: params[:redirect_url]
          }
        else
          errors = message.errors.full_messages
          errors = [ "Message could not be created." ] if errors.empty?
          forbidden = MessageCreationService.forbidden?(message) || errors.any? { |e| e.include?("access") }
          render json: { errors: errors }, status: forbidden ? :forbidden : :unprocessable_entity
        end
      end

      def update
        message = @channel.messages.find(params[:id])

        # A deleted message is gone for editing, even for its author
        return not_found if message.deleted?
        return refuse_system_message if message.system?
        # A bot changing only its buttons, say once it has acted on a click
        return update_buttons(message) if buttons_only_edit?

        result = MessageEditService.update(
          message: message,
          params: with_bot_buttons(message_edit_params),
          user: current_user,
          organization: current_organization
        )

        if result.success
          render json: { success: true, message: message_json(result.message),
            unresolved_mentions: unresolved_mentions_json(result.message) }
        else
          errors = result.errors.presence || [ result.error ].compact
          errors = [ "Message could not be updated." ] if errors.empty?
          status = result.error == "You can only edit your own messages." ? :forbidden : :unprocessable_entity
          render json: { errors: errors }, status: status
        end
      end

      def destroy
        message = @channel.messages.find(params[:id])

        result = MessageDeletionService.delete(
          message: message,
          user: current_user,
          organization: current_organization
        )

        if result.success
          # Reload message to get updated deleted_at
          message.reload
          render json: { success: true, message: message_json(message) }
        else
          errors = result.errors.presence || [ result.error ].compact
          errors = [ "Message could not be deleted." ] if errors.empty?
          status = result.error == "You can only delete your own messages." ? :forbidden : :unprocessable_entity
          render json: { errors: errors }, status: status
        end
      end

      # The × on a message's link preview. Its author removes it, as in
      # Slack, a bot from its own messages too, and an organization owner
      # from anyone's; the message isn't marked edited.
      def destroy_link_preview
        message = @channel.messages.find(params[:id])

        return not_found if message.deleted?
        own_message = message.user_id == current_user.id && !message.app_message?
        unless own_message || (!current_bot && current_user.owner_of?(@channel.organization))
          return render json: { errors: [ "You can only remove the link preview from your own messages." ] }, status: :forbidden
        end
        return render json: { errors: [ "This message has no link preview." ] }, status: :not_found unless message.remove_link_preview!

        render json: { success: true, message: message_json(message) }
      end

      def show
        message = @channel.messages.find(params[:id])
        message_organization = @channel.organization

        # A bot reads the message as in its other reads; a deleted
        # one is gone for it
        if current_bot
          return not_found if message.deleted?

          return render json: { success: true, message: message_json(message) }
        end

        # Allow message owner OR organization owner to view deleted message content
        unless message.user_id == current_user.id || current_user.owner_of?(message_organization)
          return render json: { errors: [ "Only message owners and organization owners can view deleted message content." ] }, status: :forbidden
        end

        render json: {
          success: true,
          message: {
            id: message.id,
            content: highlight_mentions(message.get_html_content, organization: message_organization, message: message),
            user: {
              name: message.user.shown_name
            },
            created_at: message.created_at.iso8601
          }
        }
      end

      def reactions
        message = @channel.messages.find(params[:id])

        # A deleted message can't be reacted to, and its reactions stay as they were
        return not_found if message.deleted?
        return refuse_system_message if message.system?

        emoji = params[:emoji]
        if emoji.blank?
          return render json: { errors: [ "Emoji is required" ] }, status: :unprocessable_entity
        end
        # Not a number, a list or an object
        unless emoji.is_a?(String)
          return render json: { errors: [ "Emoji must be a string" ] }, status: :unprocessable_entity
        end

        # An optional "add" or "remove" makes a retry safe; without it the
        # call toggles. params[:action] is Rails' action name,
        # so read the client's from the body or query string.
        requested = request.request_parameters.fetch("action") { request.query_parameters["action"] }
        unless requested.nil? || REACTION_ACTIONS.key?(requested)
          return render json: { errors: [ "Action must be \"add\" or \"remove\"" ] }, status: :unprocessable_entity
        end

        # An alias reacts with its emoji: :lgtm: is a 👍 like the others
        emoji = CustomEmoji.reaction_emoji(@channel.organization, emoji)

        reaction = message.reactions.find_by(user: current_user, emoji: emoji)

        # Already as asked: nothing changes, so nothing is broadcast
        if (requested == "add" && reaction) || (requested == "remove" && !reaction)
          return render json: { success: true, action: REACTION_ACTIONS[requested], message: message_json(message) }
        end

        if reaction
          reaction.destroy
          action = "removed"
          ReactionEvent.record(message: message, user: current_user, emoji: emoji, action: action)
        else
          # A custom emoji has to be one of the organization's
          custom_name = CustomEmoji.name_in_reaction(emoji)
          if custom_name && !@channel.organization.custom_emojis.exists?(name: custom_name)
            return render json: { errors: [ "Unknown emoji" ] }, status: :unprocessable_entity
          end

          reaction = message.reactions.create!(user: current_user, emoji: emoji)
          action = "added"
          ReactionEvent.record(message: message, user: current_user, emoji: emoji, action: action)
          # First in the person's quick reactions, on every device
          current_user.record_recent_emoji!(emoji)
        end

        # Broadcast reaction changes
        broadcast_reaction_changes(message)

        # Reload message to get fresh reactions
        message.reload

        render json: {
          success: true,
          action: action,
          message: message_json(message)
        }
      end

      # Everyone who reacted, by emoji, with their photos: the message's own
      # reactions carry every name but no photos, which would cost a
      # presigned URL per person on every message
      def reaction_users
        message = @channel.messages.find(params[:id])
        return not_found if message.deleted?

        records = message.reactions.includes(user: { photo_attachment: :blob }).order(:created_at, :id)
        reactions = records.group_by(&:emoji).map do |emoji, group|
          {
            emoji: emoji,
            users: group.map do |reaction|
              user = reaction.user
              {
                id: user.id,
                name: user.shown_name,
                photo_url: user.photo.attached? ? PresignedUrlService.generate_for_user_photo(user: user)&.dig(:url) : nil
              }
            end
          }
        end

        render json: { reactions: reactions }
      end

      def destroy_reaction
        message = @channel.messages.find(params[:id])

        return not_found if message.deleted?

        emoji = CustomEmoji.reaction_emoji(@channel.organization, params[:emoji].to_s)
        reaction = message.reactions.find_by(user: current_user, emoji: emoji)

        if reaction
          reaction.destroy
          ReactionEvent.record(message: message, user: current_user, emoji: emoji, action: "removed")
          broadcast_reaction_changes(message)

          # Reload message to get fresh reactions
          message.reload

          render json: {
            success: true,
            message: message_json(message)
          }
        else
          render json: { errors: [ "Reaction not found" ] }, status: :not_found
        end
      end

      def toggle_thread_mute
        root_message = @channel.messages.find(params[:id])

        # Ensure it's a root message (thread root)
        unless root_message.thread_root_id.nil?
          root_message = root_message.thread_root_or_self
        end
        # For a bot a deleted thread is gone, as in its thread read
        return not_found if current_bot && root_message.deleted?

        # An optional "muted" sets the state the client showed it would;
        # without it the call toggles. No participation counts
        # as muted, so the first toggle follows the thread.
        requested = params[:muted]
        unless requested.nil? || [ true, false, "true", "false" ].include?(requested)
          return render json: { errors: [ "muted must be true or false" ] }, status: :unprocessable_entity
        end

        participation = ThreadParticipation.find_or_initialize_by(user: current_user, root_message: root_message)
        currently_muted = participation.new_record? || participation.muted
        participation.update!(muted: requested.nil? ? !currently_muted : ActiveModel::Type::Boolean.new.cast(requested))

        render json: { success: true, muted: participation.muted }
      end

      # POST /channels/:channel_id/messages/:id/follow: follows the thread of
      # the message without replying, as Slack's "Follow thread": it lists
      # on the Threads page and its replies notify them, unmuted
      def follow_thread
        set_thread_following(true)
      end

      # DELETE /channels/:channel_id/messages/:id/follow: unfollows it, also
      # one they replied to or are mentioned in, until they reply or are
      # mentioned again. Its new replies no longer count for them.
      def unfollow_thread
        set_thread_following(false)
      end

      def thread
        # As in index: the changed_since of a later catch-up
        @synced_at = Time.current
        message = @channel.messages.find(params[:id])
        root_message = message.thread_root_id.nil? ? message : message.thread_root_or_self
        # For a bot a deleted message, or a thread whose root is
        # deleted, is a 404 like in its other reads
        return not_found if current_bot && (message.deleted? || root_message.deleted?)

        # Newest first, like the channel index: a page is the newest
        # THREAD_REPLIES_LIMIT replies, or those before before_id
        base_scope = with_message_json_includes(root_message.replies).order(created_at: :desc, id: :desc)

        if params[:after_id].present?
          if params[:before_id].present? || params[:around].present?
            return render json: { errors: [ "after_id can't be combined with before_id or around" ] }, status: :bad_request
          end

          return render_thread_replies_after(root_message, base_scope)
        end

        page, has_more = thread_replies_page(base_scope)
        replies = page.reverse

        render json: {
          success: true,
          root_message: message_json(root_message),
          replies: messages_json(replies),
          has_more: has_more,
          oldest_id: replies.first&.id,
          # Replies not deleted before oldest_id, so the panel's "N replies"
          # counts the thread's older pages without loading them
          older_reply_count: has_more ? root_message.replies.not_deleted.where("id < ?", replies.first.id).count : 0,
          first_new_reply_id: first_new_reply_id(root_message),
          synced_at: synced_at_json
        }
      end

      def replies
        root_message = @channel.messages.find(params[:id])
        unless root_message.thread_root_id.nil?
          root_message = root_message.thread_root_or_self
        end

        # A deleted root can't take new replies; its existing replies stay readable
        return not_found if root_message.deleted?
        return refuse_system_message if root_message.system?

        files = message_files
        return render_file_errors(files) if files.is_a?(String)

        blobs = upload_message_files(files)
        message = Message.new(with_bot_buttons(message_params_with_files(blobs)))
        # "Also send to #channel", only when replying
        message.also_in_channel = ActiveModel::Type::Boolean.new.cast(params.dig(:message, :also_in_channel)) || false
        result = ThreadReplyService.create(
          message: message,
          user: current_user,
          channel: @channel,
          root_message: root_message,
          organization: current_organization
        )
        blobs.each(&:purge) unless result.success

        if result.success
          Draft.discard_for(user: current_user, channel: @channel, parent_message: root_message)
          # Get thread participation state for the current user to update UI
          thread_participation = ThreadParticipation.find_by(user: current_user, root_message: root_message)
          is_muted = thread_participation.nil? ? true : thread_participation.muted

          render json: {
            success: true,
            message: message_json(message),
            unresolved_mentions: unresolved_mentions_json(message),
            root_message_id: root_message.id,
            thread_participation: {
              muted: is_muted
            }
          }
        else
          errors = result.errors.presence || [ result.error ].compact
          errors = [ "Reply could not be created." ] if errors.empty?
          forbidden = [ "No access", Channel::ONLY_OWNERS_CAN_POST_ERROR, Channel::READ_ONLY_ERROR, Channel::ARCHIVED_ERROR ].include?(result.error)
          render json: { errors: errors }, status: forbidden ? :forbidden : :unprocessable_entity
        end
      end

      # A file in a message, downloaded with a bot token. Only the
      # files the message embeds, so reading one takes what reading the
      # message does: being in the channel.
      def attachment
        message = @channel.messages.not_deleted.find(params[:id])
        blob = message.content.embeds.map(&:blob).find { |embed| embed.id.to_s == params[:attachment_id].to_s }
        return not_found unless blob

        # Anything a browser could run is sent as binary, as UploadsController does
        type = ActiveStorage.content_types_to_serve_as_binary.include?(blob.content_type) ?
          ActiveStorage.binary_content_type : blob.content_type
        # Streamed in chunks: a file can be 50 MB, too much to hold in memory
        key = PresignedUrlService.storage_key_for(blob)
        response.headers["Content-Type"] = type
        response.headers["Content-Disposition"] =
          ActionDispatch::Http::ContentDisposition.format(disposition: "attachment", filename: blob.filename.to_s)
        response.headers["Content-Length"] = blob.byte_size.to_s
        self.response_body = Enumerator.new do |chunks|
          blob.service.download(key) { |chunk| chunks << chunk }
        end
      end

      def mark_read
        root_message = @channel.messages.find(params[:id])
        unless root_message.thread_root_id.nil?
          root_message = root_message.thread_root_or_self
        end
        participation = ThreadParticipation.find_or_create_by!(user: current_user, root_message: root_message)

        # Get the previous unread count before updating it
        previous_unread_count = participation.unread_count
        channel_membership = current_user.channel_memberships.find_by(channel: @channel)

        # The channel badge loses only the unread replies it counted, which
        # can be fewer than the thread's: a thread-only reply reaches it only
        # for those it mentions
        channel_decrement = 0
        if previous_unread_count > 0 && channel_membership
          unread_replies = root_message.replies.not_deleted
          unread_replies = unread_replies.where("created_at > ?", participation.last_read_at) if participation.last_read_at
          channel_decrement = [ UnreadRetraction.new(unread_replies).channel_count(channel_membership), previous_unread_count ].min
        end

        # Update thread participation
        participation.update!(unread_count: 0, last_read_at: Time.current)

        # Decrement channel unread count (but ensure it doesn't go below 0)
        if channel_decrement > 0
          new_channel_unread_count = [ channel_membership.unread_count - channel_decrement, 0 ].max
          channel_membership.update!(unread_count: new_channel_unread_count)
        end

        # Send updated thread unread count to the client so the badge disappears
        NotificationBroadcaster.deliver(user: current_user, payload: {
          type: "thread_unread_counts",
          root_message_id: root_message.id,
          unread_count: 0,
          channel_id: @channel.id
        })

        # Send updated channel and organization unread counts to update badges
        NotificationBroadcaster.deliver(user: current_user, payload: current_user.unread_counts_payload)
        # And the thread's notifications close on every device
        NotificationDismissal.thread_read(current_user, root_message)

        render json: { success: true }
      end

      # "Mark unread" from a channel message on. Replies (unless
      # also sent to the channel) and deleted messages can't be marked: the
      # read point is the channel's.
      def mark_unread
        message = @channel.messages.find(params[:id])
        return not_found if message.deleted? || !message.in_channel_timeline?

        membership = current_user.channel_memberships.find_by!(channel: @channel)
        membership.mark_unread_from!(message)

        # Other tabs update their badges from this
        NotificationBroadcaster.deliver(user: current_user, payload: current_user.unread_counts_payload)

        render json: {
          success: true,
          unread_count: membership.unread_count,
          last_read_at: membership.last_read_at.iso8601
        }
      end

      def edit_history
        message = @channel.messages.find(params[:id])

        # Like show: only the author and organization owners may read a
        # deleted message; for a bot it is gone, even its own
        return not_found if current_bot && message.deleted?
        if message.deleted? && !(message.user_id == current_user.id || current_user.owner_of?(current_organization))
          return not_found
        end

        edits = message.message_edits.ordered

        # Process content using helper (handles attachments and mentions)
        helper = ApplicationController.helpers
        current_content = helper.highlight_mentions(message.content, organization: current_organization, message: message)

        # Build edit history data
        edit_history_data = edits.map do |edit|
          {
            content: helper.highlight_mentions(edit.content, organization: current_organization, message: message),
            edited_at: edit.edited_at.iso8601
          }
        end

        render json: {
          success: true,
          current_version: {
            content: current_content,
            updated_at: message.updated_at.iso8601
          },
          edits: edit_history_data
        }
      end

      private

      # A message that isn't an object (a string, a list) is as good as none,
      # not a 500
      def message_params
        raise ActionController::ParameterMissing, :message unless params[:message].is_a?(ActionController::Parameters)

        params.require(:message).permit(:content)
      end

      # A bot's files: multipart files[] (or one file), checked
      # before anything is stored. Returns the files, or the error as a string.
      def message_files
        return [] unless current_bot && params.key?(:files)

        files = params[:files].is_a?(ActionDispatch::Http::UploadedFile) ? [ params[:files] ] : params[:files]
        unless files.is_a?(Array) && files.all?(ActionDispatch::Http::UploadedFile)
          return "files must be file uploads in a multipart/form-data request"
        end
        return "At most #{MAX_FILES_PER_MESSAGE} files per message" if files.size > MAX_FILES_PER_MESSAGE

        too_large = files.find { |file| OrganizationFileUpload.too_large?(file) }
        return "#{too_large.original_filename}: #{OrganizationFileUpload.too_large_error}" if too_large

        files
      end

      def render_file_errors(error)
        render json: { errors: [ error ] }, status: :unprocessable_entity
      end

      # Stored the way the composer stores them; if one fails, the ones
      # before it go too
      def upload_message_files(files)
        blobs = []
        files.each do |file|
          blobs << OrganizationFileUpload.call(file: file, organization: current_organization, user: current_user)
        end
        blobs
      rescue StandardError
        blobs.each(&:purge)
        raise
      end

      # The files go after the text, embedded as the composer embeds them, so
      # the message renders like one a person posted with the same files.
      # With files, the text is optional.
      def message_params_with_files(blobs)
        return message_params if blobs.empty?

        content = params[:message].is_a?(ActionController::Parameters) ? message_params[:content].to_s : ""
        attachments = blobs.map do |blob|
          url = PresignedUrlService.generate_for_blob(blob: blob, wait_for_upload: true)&.dig(:url)
          ActionText::Attachment.from_attachable(blob, url: url).to_html
        end
        { content: content + attachments.join }
      end

      # An edit replaces the content, so leaving it out (or sending a list or
      # an object, which permit drops) is blank content, not a no-op 200
      # A join line ("Bo joined #General") takes no edits, reactions or replies
      def refuse_system_message
        render json: { errors: [ "This message can't be changed or replied to." ] }, status: :unprocessable_entity
      end

      def message_edit_params
        message_params.with_defaults(content: "")
      end

      # A bot's buttons (Message#buttons) from the top-level "buttons", added
      # to the message's attributes. Only bots post buttons: anyone else's
      # are ignored.
      def with_bot_buttons(attributes)
        return attributes unless current_bot && params.key?(:buttons)

        raw = params[:buttons]
        raw = raw.to_unsafe_h if raw.respond_to?(:to_unsafe_h)
        raw = raw.map { |button| button.respond_to?(:to_unsafe_h) ? button.to_unsafe_h : button } if raw.is_a?(Array)
        attributes.to_h.merge("buttons" => raw)
      end

      # Buttons and no content. Not params.key?(:message): params wraps a JSON
      # body's buttons, a Message attribute, in a message.
      def buttons_only_edit?
        return false unless current_bot && params.key?(:buttons)

        !(params[:message].is_a?(ActionController::Parameters) && params[:message].key?(:content))
      end

      # Replaces (or with null or [] clears) a bot's buttons and leaves the
      # text as it is, so the message isn't marked edited. Everyone sees the
      # new buttons at once.
      def update_buttons(message)
        unless message.user_id == current_user.id && !message.app_message?
          return render json: { errors: [ "You can only edit your own messages." ] }, status: :forbidden
        end

        message.assign_attributes(with_bot_buttons({}))
        if message.save
          ButtonClick.broadcast_update(message)
          render json: { success: true, message: message_json(message) }
        else
          render json: { errors: message.errors.full_messages }, status: :unprocessable_entity
        end
      end

      def set_thread_following(following)
        root_message = @channel.messages.find(params[:id]).thread_root_or_self
        return not_found if root_message.deleted?

        participation = ThreadParticipation.create_or_find_by!(user: current_user, root_message: root_message)
        if following
          participation.update!(following: true, muted: false)
        else
          participation.update!(following: false, unread_count: 0)
        end

        render json: { success: true, following: following, muted: participation.muted }
      end

      def message_json(message)
        MessagePresenter.present(message, organization: current_organization, **thread_mute_options([ message ]))
      end

      # Who the message mentions but won't notify: not in the channel, and
      # not added by the mention (PCORE-917). For this response only.
      def unresolved_mentions_json(message)
        message.unresolved_mentions.map { |user| { id: user.id, username: user.name, display_name: user.name } }
      end

      # Where the thread panel's "New" divider goes: the oldest reply from
      # someone else since the viewer last opened a thread they follow, read
      # before the panel's mark_read moves that point. nil without new replies.
      def first_new_reply_id(root_message)
        participation = ThreadParticipation.find_by(user: current_user, root_message: root_message)
        return unless participation && participation.unread_count > 0
        return unless Message.followed_root_ids(current_user, [ root_message.id ]).any?

        Message.first_new_reply_ids(current_user, [ root_message.id ])[root_message.id]
      end

      # A person's thread bell state for the roots among these, with their
      # new replies in each thread and its newest reply's time for the
      # parent's reply row. Opening the channel leaves the new replies: only
      # opening the thread clears them (mark_read)
      def thread_mute_options(messages)
        return {} if current_bot

        states = ThreadParticipation.state_by_root(user: current_user, messages: messages)
        # The threads they follow, for the menus' Follow/Unfollow thread,
        # and only those show new replies, as on the Threads page and its
        # sidebar item
        followed = Message.followed_root_ids(current_user, messages.select { |message| message.thread_root_id.nil? }.map(&:id))
        {
          thread_mutes: states.transform_values(&:first),
          thread_following: followed,
          thread_unread_counts: states.to_h { |id, (_, count)| [ id, followed.include?(id) ? count : 0 ] },
          last_reply_times: Message.last_reply_times(messages),
          # The faces before "N replies"
          thread_repliers: Message.thread_repliers(messages)
        }
      end

      # A page of messages; a bot's reply counts take one query
      # What MessagePresenter reads, so a page runs no query per message
      def with_message_json_includes(scope)
        scope = scope.with_rich_text_content
          .includes(link_preview: { thumbnail_attachment: :blob }, user: { photo_attachment: :blob }, reactions: :user, poll: [ :options, :votes ],
            forwarded_message: [ :user, :channel ])
        # For mentions_bot and attachments
        current_bot ? scope.includes(:mentions, rich_text_content: { embeds_attachments: :blob }) : scope
      end

      def messages_json(messages)
        options = current_bot ? { thread_summaries: Message.thread_summaries(messages) } : thread_mute_options(messages)
        options = options.merge(forwarded_card_options(messages))
        Message.preload_button_clicks(messages)
        messages.map { |m| MessagePresenter.present(m, organization: current_organization, **options) }
      end

      # A page of channel history centred on one message, for message links.
      # A reply is centred on its thread root, and target_thread_root_id tells
      # the client to open that thread. A deleted or unknown message 404s like
      # any other message action.
      def render_messages_around(base_scope)
        target = @channel.messages.find_by(id: params[:around])
        return not_found if target.nil? || target.deleted?

        anchor = base_scope.find_by(id: target.thread_root_id || target.id)
        return not_found if anchor.nil?

        render_page_around(base_scope, anchor, target)
      end

      # "Jump to date": the page of history around the first message at or
      # after around_date (an ISO 8601 time; the web app sends the user's
      # local midnight, so days are theirs), or the newest message when
      # there is none after it. A deleted message is passed over, as it
      # can't be highlighted. An empty channel gives an empty page.
      def render_messages_around_date(base_scope)
        date = parse_time_param(:around_date)
        return render json: { errors: [ "around_date is invalid" ] }, status: :bad_request if date.nil?

        anchor = base_scope.not_deleted.reorder(created_at: :asc, id: :asc).where(created_at: date..).first ||
          base_scope.first
        if anchor.nil?
          return render json: {
            success: true, messages: [], has_more: false, oldest_id: nil, has_newer: false,
            target_id: nil, target_thread_root_id: nil, synced_at: synced_at_json
          }
        end

        render_page_around(base_scope, anchor, anchor)
      end

      # Up to MESSAGES_AROUND_HALF_PAGE messages each side of anchor
      def render_page_around(base_scope, anchor, target)
        older =base_scope.where("id < ?", anchor.id).limit(MESSAGES_AROUND_HALF_PAGE + 1).to_a
        has_more = older.length > MESSAGES_AROUND_HALF_PAGE
        newer = base_scope.reorder(created_at: :asc, id: :asc).where("id > ?", anchor.id)
          .limit(MESSAGES_AROUND_HALF_PAGE + 1).to_a
        has_newer = newer.length > MESSAGES_AROUND_HALF_PAGE

        messages = older.first(MESSAGES_AROUND_HALF_PAGE).reverse + [ anchor ] + newer.first(MESSAGES_AROUND_HALF_PAGE)

        render json: {
          success: true,
          messages: messages_json(messages),
          has_more: has_more,
          oldest_id: messages.first.id,
          has_newer: has_newer,
          target_id: target.id,
          target_thread_root_id: target.thread_root_id,
          synced_at: synced_at_json
        }
      end

      # The next page forward from a cursor, for bots polling for new messages:
      # the oldest page_size messages after after_id, by
      # id so the cursor never skips one. The cursor is just a number, so a
      # deleted or unknown id works too. newest_id is the next cursor.
      def render_messages_after(base_scope)
        page = base_scope.reorder(id: :asc).where("id > ?", params[:after_id].to_i)
          .limit(page_size + 1).to_a
        has_more = page.length > page_size
        messages = page.first(page_size)
        json = {
          success: true,
          messages: messages_json(messages),
          has_more: has_more,
          oldest_id: messages.first&.id,
          newest_id: messages.last&.id,
          synced_at: synced_at_json
        }
        render_with_changed_messages(json, base_scope)
      end

      # Renders an after_id read's json, with changed and changed_has_more
      # when it asks for changed_since: the channel's read and the thread's
      def render_with_changed_messages(json, base_scope)
        return render json: json if params[:changed_since].blank?

        changed_since = parse_changed_since
        return render json: { errors: [ "changed_since is invalid" ] }, status: :bad_request if changed_since.nil?

        changed = changed_messages(base_scope, changed_since).to_a
        render json: json.merge(
          changed: messages_json(changed.first(page_size)),
          changed_has_more: changed.length > page_size
        )
      end

      # The web app catching up after its cable reconnects: the messages it
      # has loaded (changed_from_id up to after_id) that were edited or
      # deleted at or after changed_since, the synced_at of its last read.
      # Bounded by the loaded ids, so the channel's (or the thread's) id
      # index serves it.
      def changed_messages(base_scope, changed_since)
        from_id = params[:changed_from_id].presence&.to_i || params[:after_id].to_i
        base_scope.reorder(id: :asc)
          .where(id: from_id..params[:after_id].to_i)
          .where("messages.edited_at >= :at OR messages.deleted_at >= :at", at: changed_since)
          .limit(page_size + 1)
      end

      def parse_changed_since
        parse_time_param(:changed_since)
      end

      def parse_time_param(name)
        Time.iso8601(params[name].to_s)
      rescue ArgumentError
        nil
      end

      def synced_at_json
        @synced_at.utc.iso8601(6)
      end

      # The replies after a cursor, for an agent following a long thread:
      # the oldest page_size replies after after_id, by id, like
      # the channel's after_id read. The cursor is just a number, so an id
      # from another thread or a non-numeric one (0) works too. Deleted
      # replies are left out, so newest_id lines up with the root's
      # last_reply_id. With changed_since, changed is as in the channel's
      # read: loaded replies edited or deleted since, deleted ones included.
      def render_thread_replies_after(root_message, base_scope)
        page = base_scope.not_deleted.reorder(id: :asc).where("id > ?", params[:after_id].to_i)
          .limit(page_size + 1).to_a
        has_more = page.length > page_size
        replies = page.first(page_size)
        json = {
          success: true,
          root_message: message_json(root_message),
          replies: messages_json(replies),
          has_more: has_more,
          oldest_id: replies.first&.id,
          newest_id: replies.last&.id,
          synced_at: synced_at_json
        }
        render_with_changed_messages(json, base_scope)
      end

      # One page of thread replies, newest first, and whether older ones remain.
      # around=:reply_id (a message link) runs from a few replies before that
      # reply through the newest, so the panel stays contiguous with live
      # replies; a reply outside this thread gets the newest page instead.
      def thread_replies_page(base_scope)
        if params[:around].present?
          target = base_scope.find_by(id: params[:around])
          if target
            start = base_scope.where("id < ?", target.id).limit(MESSAGES_AROUND_HALF_PAGE).to_a.last || target
            page = base_scope.where("id >= ?", start.id).to_a
            if page.length > THREAD_REPLIES_LIMIT
              return [ page, base_scope.where("id < ?", start.id).exists? ]
            end
          end
        elsif params[:before_id].present?
          base_scope = base_scope.where("id < ?", params[:before_id])
        end

        page = base_scope.limit(THREAD_REPLIES_LIMIT + 1).to_a
        [ page.first(THREAD_REPLIES_LIMIT), page.length > THREAD_REPLIES_LIMIT ]
      end

      def broadcast_reaction_changes(message)
        # Reload message to get fresh reactions
        message.reload

        reactions = message.reactions_grouped_by_emoji.map do |reaction_data|
          {
            emoji: reaction_data[:emoji],
            users: reaction_data[:users].map { |user| { id: user.id, name: user.shown_name } }
          }
        end

        message.channel.broadcast_to_recipients({
          type: "reaction_update",
          message_id: message.id,
          channel_id: message.channel.id,
          reactions: reactions
        })
      end
    end
  end
end
