module Api
  module V1
    class ChannelsController < BaseController
      # The largest page of members with ?limit=, as Slack's conversations.members
      MEMBER_PAGE_LIMIT = 1000

      include MessagesHelper
      include ChannelSummaries

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :set_channel, only: [ :show, :update, :destroy, :archive, :unarchive, :join, :leave, :toggle_mute, :notification_level, :star, :sidebar_section, :close, :convert_to_channel, :members, :remove_member, :update_member, :visit, :mark_read ]
      before_action :require_channel_membership, only: [ :update, :close, :convert_to_channel, :members, :update_member, :visit, :mark_read ]
      # show is the preview too: a public channel opens read-only
      # for members of the organization who haven't joined it
      before_action :require_channel_visibility, only: [ :show, :destroy, :archive, :unarchive, :leave, :toggle_mute, :notification_level, :star, :sidebar_section, :remove_member ]
      # Guests are added to channels; they don't make them
      before_action :forbid_guests, only: [ :create, :convert_to_channel ]

      def index
        member_channel_ids = current_user.channel_memberships.select(:channel_id)
        channels = current_organization.channels.active.where(id: member_channel_ids)
        # A bot lists its DMs too, named after the person in it
        channels = channels.non_direct unless current_bot
        # A-Z ignoring case, the same on SQLite (bytewise) and PostgreSQL
        # (its collation ignores case), as in Slack (PCORE-856)
        channels = channels.order(Arel::Nodes::NamedFunction.new("LOWER", [ Channel.arel_table[:name] ]), :id).to_a
        # Only the user's own memberships: every member's cost tens of
        # thousands of rows at 1000 people (PCORE-473)
        @own_memberships = current_user.channel_memberships.where(channel_id: channels.map(&:id)).index_by(&:channel_id)
        # The DMs' users name them, so load those in one go too
        ActiveRecord::Associations::Preloader.new(records: channels.select(&:dm?), associations: :users).call

        # A bot reads its own mute and notification level here,
        # as a person's channel page has them
        render json: { channels: channels.map { |c| channel_json(c, membership: current_bot && own_membership(c), include_dm_display_name: true) } }
      end

      def direct_messages
        member_channel_ids = current_user.channel_memberships.select(:channel_id)
        # A revoked bot's DM is archived but stays, read-only
        dms = current_organization.channels
          .direct_messages
          .not_deleted
          .where(id: member_channel_ids)
          .includes(:channel_memberships, :users)
          .order(Arel.sql("last_message_at DESC NULLS LAST"))
        # Starred DMs sit in the sidebar's Starred section, so they
        # come on top of the 5 most recent others and never drop off
        # So do DMs the user put in one of their sidebar sections
        kept_channel_ids = current_user.channel_memberships
          .where.not(starred_at: nil).or(current_user.channel_memberships.where.not(sidebar_section_id: nil))
          .select(:channel_id)
        # A DM with someone they blocked doesn't come back up when that
        # person writes in it (UserBlock); the profile still opens it
        recent_ids = dms.where.not(id: kept_channel_ids).where.not(id: blocked_dm_ids(member_channel_ids))
          .limit(5).pluck(:id)
        direct_messages = dms.where(id: kept_channel_ids).or(dms.where(id: recent_ids))
        # Closed ones are left out, starred or filed ones too, until a
        # message or opening it reopens it (PCORE-827). The 5 recent are
        # picked first, so closing one doesn't bring up an older one.
        direct_messages = direct_messages.where.not(id: current_user.channel_memberships.where.not(closed_at: nil).select(:channel_id)).to_a
        # The phone's DMs tab shows each one's last message (PCORE-880)
        last_messages = LastMessagePreview.for_channels(direct_messages.map(&:id))

        render json: {
          channels: direct_messages.map do |c|
            channel_json(c, include_dm_display_name: true).merge(last_message: last_messages[c.id])
          end
        }
      end

      def search
        query = params[:q].to_s.strip
        user_member_channel_ids = current_user.channel_memberships.pluck(:channel_id).to_set
        all_channels = current_organization.channels.non_direct.not_deleted
        all_channels = if params[:postable] == "true"
          # The forward dialog: only channels the user can post
          # in, private ones included, and no archived ones
          all_channels.not_archived.where(id: user_member_channel_ids.to_a)
        elsif current_user_guest?
          # The browser shows a guest only the channels they were added to
          all_channels.where(id: user_member_channel_ids.to_a)
        elsif current_bot
          # A bot browses the public channels to join, but not
          # archived ones, which it could neither join nor read
          all_channels.not_archived.where.not(kind: Channel.kinds[:private_channel])
        elsif params[:include_private] == "true"
          # The top search box: the public channels and the
          # private ones the user is in, never other private channels
          all_channels.where.not(kind: Channel.kinds[:private_channel])
            .or(all_channels.where(id: user_member_channel_ids.to_a))
        else
          all_channels.where.not(kind: Channel.kinds[:private_channel])
        end

        channels_with_scores = all_channels.map do |channel|
          is_member = user_member_channel_ids.include?(channel.id)
          score = query.present? ? calculate_channel_score(channel.name, query) : 50
          { channel: channel, score: score, is_member: is_member }
        end

        channels_with_scores = channels_with_scores.select { |item| item[:score] > 0 } if query.present?
        channels_with_scores.sort_by! { |item| [ -item[:score], item[:channel].name.downcase ] }
        channels_with_scores = channels_with_scores.first(20)
        member_counts = ChannelMembership.where(channel_id: channels_with_scores.map { |item| item[:channel].id })
          .group(:channel_id).count

        # The quick switcher jumps to DMs too, named after the other members
        dms_with_scores = current_organization.channels
          .direct_messages
          .not_deleted
          .where(id: user_member_channel_ids.to_a)
          .includes(:users)
          .map do |dm|
            name = dm_display_name(dm)
            score = query.present? ? calculate_channel_score(name, query) : 50
            { id: dm.id, name: name, score: score }
          end
        dms_with_scores = dms_with_scores.select { |item| item[:score] > 0 } if query.present?
        dms_with_scores.sort_by! { |item| [ -item[:score], item[:name].downcase ] }

        render json: {
          direct_messages: dms_with_scores.first(10).map { |item| item.slice(:id, :name, :score) },
          channels: channels_with_scores.map do |item|
            {
              id: item[:channel].id,
              name: item[:channel].name,
              kind: item[:channel].kind,
              description: item[:channel].description,
              member_count: member_counts.fetch(item[:channel].id, 0),
              is_member: item[:is_member],
              archived: item[:channel].archived?,
              archived_at: item[:channel].archived_at&.iso8601,
              score: item[:score]
            }
          end
        }
      end

      # With include_bots=true (the New DM picker), also the bots
      # in a channel with the current user
      def dm_members
        members = member_rows(dm_candidates.where.not(id: current_user.id).distinct.order(:name))
        if params[:include_bots] == "true"
          # A bot's email is a placeholder, so never shown
          members = (members + member_rows(dm_bots, columns: %i[id name bot])).sort_by { |member| member[:name].downcase }
        end
        render json: members
      end

      def check_existing_dm
        member_ids = normalize_member_ids(params[:member_ids])
        member_ids << current_user.id unless member_ids.include?(current_user.id)

        # Only yourself: your notes-to-self DM
        existing = if member_ids == [ current_user.id ]
          current_organization.channels.find_by(self_dm_user_id: current_user.id)
        else
          current_organization.channels
            .direct_messages
            .with_exact_members(member_ids)
            .first
        end

        if existing
          membership = current_user.ensure_membership_in(existing)
          messages = load_dm_messages(existing)
          forward_options = forwarded_card_options(messages)
          Message.preload_button_clicks(messages)

          render json: {
            exists: true,
            channel_id: existing.id,
            messages: messages.map { |m| MessagePresenter.present(m, organization: current_organization, **forward_options) },
            oldest_message_id: messages.first&.id,
            has_more_messages: has_more_messages?(existing, messages.first&.id),
            last_read_at: membership.last_read_at&.iso8601
          }
        else
          render json: { exists: false }
        end
      end

      def create_dm
        member_ids = normalize_member_ids(params[:member_ids])
        member_ids << current_user.id unless member_ids.include?(current_user.id)

        bot_ids = User.where(id: member_ids, bot: true).pluck(:id)
        return create_bot_dm(member_ids, bot_ids) if bot_ids.any?

        validated_member_ids = current_organization.users.where(id: member_ids).pluck(:id).sort
        if validated_member_ids != member_ids.sort
          return render json: { errors: [ "Invalid members" ] }, status: :unprocessable_entity
        end
        # A guest DMs only people they share a channel with
        others = member_ids - [ current_user.id ]
        if dm_candidates.where(id: others).count != others.size
          return render json: { errors: [ "Guests can only message people they share a channel with" ] }, status: :forbidden
        end

        open_dm(member_ids)
      end

      def show
        return render_bot_channel if current_bot

        membership = @channel.channel_memberships.find_by(user_id: current_user.id)

        # Ensure users are loaded for DM channels
        if @channel.dm?
          @channel.users.load if @channel.users.loaded? == false
        end

        # nil while previewing a public channel: membership is then null too
        last_read_at = membership&.last_read_at

        # Lets the UI hide "Add people", "Rename channel", topic editing and
        # "Remove from channel" where the API would refuse them
        member = membership.present?
        channel = channel_json(@channel, membership: membership, include_members: @channel.dm?)
          .merge(is_member: member,
                 can_add_members: member && @channel.can_be_edited_by?(current_user),
                 can_rename: member && @channel.can_be_renamed_by?(current_user),
                 can_edit_description: member && @channel.can_be_edited_by?(current_user),
                 can_remove_members: member && @channel.members_removable_by?(current_user),
                 can_set_join_leave_messages: member && @channel.join_leave_messages_editable_by?(current_user),
                 # "Only owners can post": owners and the channel's managers
                 can_set_posting_restriction: member && @channel.posting_restriction_editable_by?(current_user),
                 # "Make channel manager" and "Remove as channel manager"
                 can_edit_managers: member && @channel.managers_editable_by?(current_user),
                 # "Change to a private channel"
                 can_make_private: member && @channel.make_private_error.nil? && @channel.privacy_editable_by?(current_user),
                 # A group DM's "Convert to a private channel"
                 can_convert_to_channel: member && @channel.dm? && !current_user_guest? &&
                   @channel.convert_to_channel_error.nil?,
                 # For the channel intro shown at the start of its history
                 created_by: @channel.created_by&.slice(:id, :name),
                 # The About tab's "Managed by" (PCORE-980)
                 managers: @channel.dm? ? [] : channel_managers_json(@channel),
                 general: @channel.general?,
                 # For the channel details' About tab
                 member_count: @channel.channel_memberships.count)

        json = { channel: channel, last_read_at: last_read_at&.iso8601 }
        # The web client reads history from GET .../messages, so the latest
        # page is only built when asked for with ?include=messages
        if include_messages?
          load_channel_messages(@channel)
          json[:messages] = @messages.map { |m| message_json(m, **@forward_options) }
        end

        render json: json
      end

      def create
        channel = current_organization.channels.build(channel_params)
        channel.created_by = current_user
        # "1" from the form; a bot's JSON may send true
        channel.kind = ActiveModel::Type::Boolean.new.cast(params.dig(:channel, :private)) ? :private_channel : :public_channel

        if channel.save
          current_user.ensure_membership_in(channel)
          record_channel_event("channel_created", channel)

          if params[:member_ids].present?
            added_user_ids = addable_member_ids(params[:member_ids]).filter_map do |user_id|
              next if user_id == current_user.id
              user_id if add_member(channel, user_id)
            end
            broadcast_new_channel_to(channel, User.where(id: added_user_ids, bot: false))
            post_join_messages(channel, added_user_ids)
          end

          render json: {
            success: true,
            channel: channel_json(channel),
            redirect_url: channel_path(channel)
          }
        else
          render json: { errors: channel.errors.full_messages }, status: :unprocessable_entity
        end
      end

      def update
        # A bot sets the description and nothing else: renaming,
        # members and the posting restriction stay with people
        if current_bot && (params.key?(:member_ids) || params.key?(:private) || bot_channel_fields.any? { |field| field != "description" })
          return render json: { success: false, errors: [ "A bot can only change a channel's description" ] }, status: :forbidden
        end

        # A blank description clears the topic, so it is kept when compacting
        attributes = channel_params.compact_blank
        attributes[:description] = channel_params[:description] if channel_params.key?(:description)

        # A boolean, which compacting would drop when false, and checked on its own
        restriction = channel_params[:only_owners_can_post]
        attributes.delete(:only_owners_can_post)
        join_leave = channel_params[:join_leave_messages_enabled]
        attributes.delete(:join_leave_messages_enabled)
        # Not a column, so it isn't in channel_params, and JSON params wrapping
        # leaves a top-level "private" out of "channel"
        make_private = bot_channel_fields.include?("private") ? params[:channel][:private] : params[:private]

        if (params[:member_ids].present? || attributes.present?) && !@channel.can_be_edited_by?(current_user)
          return render json: { error: "Permission denied" }, status: :forbidden
        end

        # Announcement channels: organization owners and the channel's managers
        unless restriction.nil?
          unless @channel.posting_restriction_editable_by?(current_user)
            return render json: { error: "Permission denied" }, status: :forbidden
          end

          attributes[:only_owners_can_post] = ActiveModel::Type::Boolean.new.cast(restriction) || false
        end

        # "Show when people join or leave": owners and the channel's managers
        unless join_leave.nil?
          unless @channel.join_leave_messages_editable_by?(current_user)
            return render json: { error: "Permission denied" }, status: :forbidden
          end

          attributes[:join_leave_messages_enabled] = ActiveModel::Type::Boolean.new.cast(join_leave) || false
        end

        # "Change to a private channel": owners and managers, and one way
        unless make_private.nil?
          unless @channel.privacy_editable_by?(current_user)
            return render json: { error: "Permission denied" }, status: :forbidden
          end

          error = ActiveModel::Type::Boolean.new.cast(make_private) ? @channel.make_private_error : "A channel can't be made public"
          return render json: { errors: [ error ] }, status: :unprocessable_entity if error

          attributes[:kind] = :private_channel
        end

        # Handle member additions if provided
        if params[:member_ids].present?
          added_user_ids = addable_member_ids(params[:member_ids]).select { |user_id| add_member(@channel, user_id) }
          broadcast_new_channel_to(@channel, User.where(id: added_user_ids, bot: false))
          post_join_messages(@channel, added_user_ids)
        end

        if attributes.present?
          updated = Channel.transaction do
            next false unless @channel.update(attributes)

            record_channel_update(@channel)
            true
          end
          return render json: { errors: @channel.errors.full_messages }, status: :unprocessable_entity unless updated

          ChannelEventMessages.updated(user: current_user, channel: @channel)
          ChannelEventMessages.made_private(user: current_user, channel: @channel) if @channel.saved_change_to_kind?
        end

        if @channel.saved_change_to_kind?
          # Everyone who could see it hears it went private: members see the
          # lock, everyone else drops it from browse, search and an open copy
          broadcast_channel_updated(@channel, as_public: true)
        elsif @channel.saved_change_to_name? || @channel.saved_change_to_description? ||
            @channel.saved_change_to_only_owners_can_post? || @channel.saved_change_to_join_leave_messages_enabled?
          broadcast_channel_updated(@channel)
        end

        render json: { success: true, channel: channel_json(@channel) }
      end

      def destroy
        if @channel.can_be_deleted_by?(current_user)
          @channel.update!(deleted_at: Time.current)
          record_channel_event("channel_deleted", @channel)
          render json: { success: true, message: "Channel deleted successfully" }
        else
          render json: { error: "Permission denied" }, status: :forbidden
        end
      end

      def archive
        if @channel.can_be_archived_by?(current_user)
          @channel.update!(archived_at: Time.current)
          record_channel_event("channel_archived", @channel)
          ChannelEventMessages.archived(user: current_user, channel: @channel)
          render json: { success: true, message: "Channel archived successfully" }
        else
          render json: { error: "Permission denied" }, status: :forbidden
        end
      end

      def unarchive
        unless @channel.can_be_archived_by?(current_user)
          return render json: { error: "Permission denied" }, status: :forbidden
        end

        unless @channel.archived?
          return render json: { error: "Channel is not archived" }, status: :unprocessable_entity
        end

        @channel.update!(archived_at: nil)
        record_channel_event("channel_unarchived", @channel)
        ChannelEventMessages.unarchived(user: current_user, channel: @channel)
        render json: { success: true, message: "Channel unarchived successfully" }
      end

      def join
        # Only public channels are open to self-join. DMs and private channels
        # need an invite, and so does every channel for a guest.
        # Archived public channels stay joinable because channel search offers them.
        if !@channel.public_channel? || (current_user_guest? && !@channel.channel_memberships.exists?(user: current_user))
          return render json: { error: "Permission denied" }, status: :forbidden
        end
        # A bot sees only active channels, so it can't join an
        # archived one it could neither list nor leave
        if current_bot && @channel.archived?
          return render json: { error: "Channel is archived" }, status: :forbidden
        end

        membership = current_user.ensure_membership_in(@channel)
        # The joining tab refreshes its own sidebar; this reaches the user's
        # other tabs. A bot has none: it reads the channel from its event feed.
        broadcast_new_channel_to(@channel, [ current_user ]) if membership.previously_new_record? && !current_bot
        JoinMessages.post(user: current_user, channels: [ @channel ]) if membership.previously_new_record?
        render json: { success: true, redirect_url: channel_path(@channel) }
      end

      def leave
        # A DM with a bot stays as it is: the person opened it
        if current_bot && @channel.dm?
          return render json: { success: false, errors: [ "A bot can't leave a DM" ] }, status: :forbidden
        end

        membership = current_user.channel_memberships.find_by(channel: @channel)
        if membership
          ChannelMembership.transaction do
            membership.destroy!
            AuditEvent.record_channel_membership!("channel_member_removed", channel: @channel, actor: current_user, user: current_user)
          end
          ChannelEventMessages.left(user: current_user, channel: @channel)
          render json: { success: true, message: "You've left ##{@channel.name}" }
        else
          render json: { error: "Not a member" }, status: :forbidden
        end
      end

      # "Remove from channel", as in Slack: an organization owner or the
      # channel's creator takes someone else out (Channel#members_removable_by?).
      # The people still in it see "Ada removed Bo from #x"; the removed
      # person's sidebar drops it, and their open channel closes.
      def remove_member
        error = if @channel.dm?
          "People can't be removed from a direct message"
        elsif @channel.general?
          "Everyone stays in #General"
        elsif @channel.archived?
          "Channel is archived"
        end
        return render json: { error: error }, status: :unprocessable_entity if error

        unless @channel.members_removable_by?(current_user)
          return render json: { error: "Permission denied" }, status: :forbidden
        end

        if params[:user_id].to_i == current_user.id
          return render json: { error: "Leave the channel to take yourself out" }, status: :unprocessable_entity
        end

        membership = @channel.channel_memberships.includes(:user).find_by(user_id: params[:user_id])
        return render json: { error: "Not a member" }, status: :unprocessable_entity unless membership

        removed_user = membership.user
        ChannelMembership.transaction do
          membership.destroy!
          AuditEvent.record_channel_membership!("channel_member_removed", channel: @channel, actor: current_user, user: removed_user)
        end
        ChannelEventMessages.removed(user: current_user, channel: @channel, removed_user: removed_user)
        broadcast_channel_removed_to(@channel, removed_user) unless removed_user.bot?
        render json: { success: true, message: "#{removed_user.name} was removed from ##{@channel.name}" }
      end

      # "Make channel manager" and "Remove as channel manager" (PCORE-980),
      # as Slack's Channel Managers: organization owners and the managers
      # make a member a manager, with the creator's rights in the channel,
      # or take it back, their own included. Never a guest or a bot.
      def update_member
        error = if @channel.dm?
          "A direct message has no channel managers"
        elsif @channel.archived?
          "Channel is archived"
        end
        return render json: { error: error }, status: :unprocessable_entity if error

        unless @channel.managers_editable_by?(current_user)
          return render json: { error: "Permission denied" }, status: :forbidden
        end

        unless params.key?(:manager) && !params[:manager].nil?
          return render json: { error: "manager must be true or false" }, status: :unprocessable_entity
        end

        membership = @channel.channel_memberships.includes(:user).find_by(user_id: params[:user_id])
        return render json: { error: "Not a member" }, status: :unprocessable_entity unless membership

        manager = ActiveModel::Type::Boolean.new.cast(params[:manager]) || false
        if manager && (membership.user.bot? || membership.user.guest_of?(current_organization))
          return render json: { error: "Guests and bots can't be channel managers" }, status: :unprocessable_entity
        end

        membership.update!(manager: manager)
        render json: { success: true, user_id: membership.user_id, manager: membership.manager,
                       managers: channel_managers_json(@channel) }
      end

      def toggle_mute
        membership = current_user.channel_memberships.find_by(channel: @channel)
        unless membership
          return render json: { error: "Not a member" }, status: :forbidden
        end

        membership.update!(muted: !membership.muted)
        render json: { success: true, muted: membership.muted, notification_level: membership.notification_level }
      end

      # Sets the current user's notification level for the channel or DM:
      # "all", "mentions", "nothing" or "muted"
      def notification_level
        membership = current_user.channel_memberships.find_by(channel: @channel)
        unless membership
          return render json: { error: "Not a member" }, status: :forbidden
        end

        unless ChannelMembership::NOTIFICATION_LEVELS.include?(params[:level])
          return render json: { error: "Unknown notification level" }, status: :unprocessable_entity
        end

        membership.update!(notification_level: params[:level])
        render json: { success: true, notification_level: membership.notification_level, muted: membership.muted }
      end

      # The channel page opened this channel or DM: switching back to the
      # organization opens it again (PCORE-619). Its own request, as GET
      # show is also a prefetch (the channel browser) and a preview.
      def visit
        current_user.organization_membership_for(current_organization)&.remember_channel(@channel)
        # Opening a closed DM (the DM picker, search, a link, a profile's
        # Message) puts it back in the sidebar (PCORE-827)
        current_user.channel_memberships.find_by(channel: @channel)&.reopen!
        head :no_content
      end

      # "Close conversation" on a DM or group DM, as in Slack (PCORE-827):
      # it leaves the current user's sidebar until a message arrives in it
      # or they open it again. They stay in it; history and unread count
      # are untouched. A channel has Leave instead (422).
      def close
        unless @channel.dm?
          return render json: { error: "Only a direct message can be closed" }, status: :unprocessable_entity
        end

        current_user.channel_memberships.find_by!(channel: @channel).close!
        render json: { success: true, closed: true }
      end

      # "Convert to a private channel" on a group DM, as in Slack (PCORE-842):
      # the conversation becomes a private channel with its name, its
      # creator the converter, and everyone and everything in it kept. Its
      # id stays, so links to it and its threads keep working. People who
      # aren't guests only (a bot can't reach it, a guest can't create
      # channels); 422 with the reason for a 1:1, self or bot DM, an archived
      # one, a channel, or a name that is refused.
      def convert_to_channel
        if (error = @channel.convert_to_channel_error)
          return render json: { errors: [ error ] }, status: :unprocessable_entity
        end

        description = params.key?(:description) ? params[:description].to_s : nil
        unless @channel.convert_to_private_channel!(user: current_user, name: params[:name].to_s, description: description)
          return render json: { errors: @channel.errors.full_messages }, status: :unprocessable_entity
        end

        AuditEvent.record!(organization: current_organization, actor: current_user, action: "channel_converted",
          target: @channel, metadata: { name: @channel.name, private: true })
        ChannelEventMessages.converted(user: current_user, channel: @channel)
        # Each member's sidebar moves it from Direct messages to Channels,
        # and an open copy refetches in place: its URL is the same
        @channel.broadcast_to_recipients({
          type: "channel_converted",
          channel_id: @channel.id,
          channel_name: @channel.name,
          channel_kind: @channel.kind,
          organization_id: @channel.organization_id,
          converted_by: current_user.name
        })
        # A DM's unread counted as a mention; a channel's doesn't
        @channel.broadcast_unread_counts

        render json: { success: true, channel: channel_json(@channel), redirect_url: channel_path(@channel) }
      end

      # "Mark as read" on a notification of the Android app (PCORE-693): the
      # read point moves up to message_id, the message the notification was
      # for, as opening the channel would, and only forward: a later read
      # point (read elsewhere already, or a second tap) stays. Without
      # later messages from others the channel is read; with some, they stay
      # unread. Then every tab and device gets the counts and closes the
      # notifications, as NotificationsChannel#mark_as_read does. A message
      # of another channel is a 404, as is a channel the user isn't in.
      def mark_read
        membership = current_user.channel_memberships.find_by!(channel: @channel)
        message = @channel.messages.find(params.require(:message_id))
        if membership.last_read_at.nil? || membership.last_read_at < message.created_at
          membership.mark_read_up_to!(message)
          NotificationBroadcaster.deliver(user: current_user, payload: current_user.unread_counts_payload)
          NotificationDismissal.channel_read(current_user, @channel)
        end
        head :no_content
      end

      # Stars or unstars the channel or DM for the current user only.
      # Idempotent: starred=true keeps an existing star's time.
      def star
        membership = current_user.channel_memberships.find_by(channel: @channel)
        unless membership
          return render json: { error: "Not a member" }, status: :forbidden
        end

        starred = ActiveModel::Type::Boolean.new.cast(params[:starred])
        if starred
          # Starred is a section of its own: a star takes it out of the
          # user's sidebar section
          membership.update!(starred_at: membership.starred_at || Time.current, sidebar_section: nil)
        else
          membership.update!(starred_at: nil)
        end
        render json: { success: true, starred: membership.starred_at.present?, sidebar_section_id: membership.sidebar_section_id }
      end

      # Lists the channel or DM under one of the current user's sidebar
      # sections, or back under Channels with a null sidebar_section_id.
      # A star and a section exclude each other. Another user's section, or one from another
      # organization, is a 404. A bot files a channel it is in under
      # one of its own.
      def sidebar_section
        membership = current_user.channel_memberships.find_by(channel: @channel)
        unless membership
          return render json: { error: "Not a member" }, status: :forbidden
        end

        section = if params[:sidebar_section_id].present?
          current_user.sidebar_sections.where(organization: current_organization).find(params[:sidebar_section_id])
        end
        # It is listed in one place only, so filing a starred channel unstars it
        membership.update!(sidebar_section: section, starred_at: section ? nil : membership.starred_at)
        render json: { success: true, sidebar_section_id: membership.sidebar_section_id, starred: membership.starred_at.present? }
      end

      # A bot gets everyone, itself included, so a message's
      # user_id always resolves, and never an email.
      #
      # With ?limit= it pages like Slack's conversations.members:
      # { members: [...], next_cursor: } and ?cursor=<next_cursor> for the
      # next page, null after the last (PCORE-473). Without it, the whole
      # list as an array, which the composer's mention suggestions filter.
      def members
        members = @channel.users.order(:name, :id)
        members = members.where.not(id: current_user.id) unless current_bot
        # With the Guest badge
        guest_ids = current_organization.guest_user_ids
        return render_member_page(members, guest_ids) if params[:limit].present?

        json = member_rows(members).each do |member|
          member[:guest] = guest_ids.include?(member[:id])
          # A channel manager (PCORE-980), for people's member lists
          member[:manager] = @channel.manager_user_ids.include?(member[:id]) unless current_bot
        end
        json += addable_members_json(guest_ids) if params[:include_addable] == "true"
        render json: json
      end

      private

      # Still a 404, but a channel the user can open in another of their
      # organizations says where, so the app goes there once instead of
      # showing "Channel not found" (PCORE-610)
      def not_found
        channel = channel_in_other_organization(params[:id]) if action_name == "show" && !current_bot
        return super unless channel

        render json: { error: "Resource not found", organization_id: channel.organization_id,
                       redirect_path: organization_organization_channel_path(channel.organization_id, channel) }, status: :not_found
      end

      # The two-person DMs, among the user's, whose other member they blocked.
      # Not an owner's: their DMs are still delivered.
      def blocked_dm_ids(member_channel_ids)
        blocked_ids = current_user.user_blocks.where.not(blocked_id: current_organization.owners.select(:id)).pluck(:blocked_id)
        return [] if blocked_ids.empty?

        pairs = ChannelMembership.where(channel_id: current_organization.channels.direct_messages.where(id: member_channel_ids).select(:id))
          .group(:channel_id).having("COUNT(*) = 2").select(:channel_id)
        ChannelMembership.where(channel_id: pairs, user_id: blocked_ids).pluck(:channel_id)
      end

      # Other people's emails go to organization owners only, as in
      # Settings → Members
      def show_member_emails?
        return @show_member_emails if defined?(@show_member_emails)

        @show_member_emails = current_user.owner_of?(current_organization)
      end

      # Finds or makes the DM of +member_ids+ (the current user among them),
      # posts the first message if there is one, and answers with its id
      def open_dm(member_ids)
        channel = Channel.find_or_create_dm(member_ids, current_organization)
        unless channel
          return render json: { errors: [ "Failed to create direct message" ] }, status: :unprocessable_entity
        end

        current_user.ensure_membership_in(channel)

        if params[:message]&.dig(:content).present?
          message = MessageCreationService.create(
            params: params[:message].permit(:content),
            user: current_user,
            channel: channel,
            organization: current_organization
          )
          unless message.persisted?
            return render json: { errors: message.errors.full_messages }, status: :unprocessable_entity
          end
        end

        # A bot hears of it from its event feed
        broadcast_new_channel_to(channel, channel.users.where(bot: false))
        render json: { success: true, channel_id: channel.id, redirect_url: channel_path(channel) }
      end

      # A DM with a bot is one person and that bot, and the bot
      # must be in a channel with them. Bots are never added to DMs between
      # people. Guests follow the same rule: a shared channel is enough.
      def create_bot_dm(member_ids, bot_ids)
        if bot_ids.size > 1 || member_ids.size != 2
          return render json: { errors: [ "A bot can only be in a direct message with one person" ] }, status: :unprocessable_entity
        end
        unless dm_bots.exists?(id: bot_ids.first)
          return render json: { errors: [ "You can only message bots you share a channel with" ] }, status: :forbidden
        end

        open_dm(member_ids)
      end

      # The bots the current user may DM and find in the New DM picker
      def dm_bots
        Bot.users_sharing_channel_with(current_user, current_organization)
      end

      # Whom the current user may start a DM with: the organization, or for a
      # guest only the people they share a channel with
      def dm_candidates
        return current_user.channel_mates_in(current_organization) if current_user_guest?

        current_organization.users
      end

      # With include_addable (the composer's mention suggestions):
      # the people, not guests, and active bots of the organization who aren't
      # in the channel, marked addable, after the members. Mentioning one adds
      # them, so they're listed only to someone who may add members here.
      def addable_members_json(guest_ids)
        return [] unless @channel.members_addable_by?(current_user)

        outside = User.active.where.not(id: @channel.channel_memberships.select(:user_id)).where.not(id: guest_ids.to_a)
        people = outside.where(id: current_organization.users.select(:id))
        bots = outside.where(id: current_organization.bots.active.select(:user_id))
        # A bot's email is a placeholder, so never shown
        member_rows(people.or(bots).order(:name)).each do |member|
          member.delete(:email) if member[:bot]
          member.merge!(guest: false, addable: true)
        end
      end

      # bot marks a bot's user, shown with a BOT badge
      def member_columns
        show_member_emails? && !current_bot ? %i[id name email bot] : %i[id name bot]
      end

      # One page of +members+, ordered by name and id, after ?cursor=
      def render_member_page(members, guest_ids)
        limit = Integer(params[:limit].to_s, exception: false)
        unless limit&.between?(1, MEMBER_PAGE_LIMIT)
          return render json: { error: "limit must be 1 to #{MEMBER_PAGE_LIMIT}" }, status: :bad_request
        end

        if params[:cursor].present?
          name, id = parse_member_cursor(params[:cursor])
          return render json: { error: "Invalid cursor" }, status: :bad_request unless id

          members = members.where("users.name > :name OR (users.name = :name AND users.id > :id)", name: name, id: id)
        end
        page = member_rows(members.limit(limit + 1))
        last = page[limit - 1] if page.size > limit
        page = page.first(limit).each do |member|
          member[:guest] = guest_ids.include?(member[:id])
          member[:manager] = @channel.manager_user_ids.include?(member[:id]) unless current_bot
        end
        render json: { members: page, next_cursor: last && member_cursor(last) }
      end

      # The channel's managers by name, for "Managed by"
      def channel_managers_json(channel)
        channel.users.where(channel_memberships: { manager: true }).order(:name, :id).map { |user| user.slice(:id, :name) }
      end

      # The last member's name and id, opaque to clients
      def member_cursor(member)
        Base64.urlsafe_encode64([ member[:name], member[:id] ].to_json, padding: false)
      end

      def parse_member_cursor(value)
        name, id = JSON.parse(Base64.urlsafe_decode64(value.to_s))
        name.is_a?(String) && id.is_a?(Integer) ? [ name, id ] : nil
      rescue ArgumentError, JSON::ParserError, TypeError
        nil
      end

      # The member lists' rows as hashes of +columns+, plucked: a thousand
      # people as User records cost more than the query (PCORE-473)
      def member_rows(users, columns: member_columns)
        rows = users.pluck(*columns.map { |column| User.arel_table[column] }).map { |row| columns.zip(row).to_h }
        photos = member_photo_urls(rows.map { |row| row[:id] })
        rows.each { |row| row[:photo_url] = photos[row[:id]] }
      end

      # The photos of +user_ids+ by user id, in one query: the mention
      # suggestions show them beside the names (PCORE-763)
      def member_photo_urls(user_ids)
        return {} if user_ids.empty?

        ActiveStorage::Blob.joins(:attachments)
          .where(active_storage_attachments: { record_type: "User", name: "photo", record_id: user_ids })
          .select("active_storage_blobs.*", "active_storage_attachments.record_id AS photo_user_id")
          .to_h { |blob| [ blob.photo_user_id, PresignedUrlService.url_for_blob(blob) ] }
      end

      # The users of +member_ids+ that create and update add: the
      # organization's people and its active bots, which the
      # Add people picker lists alongside them. A bot hears of it from its
      # event feed, so the new_channel broadcast skips it.
      def addable_member_ids(member_ids)
        member_ids = Array(member_ids).map(&:to_i).uniq
        current_organization.users.where(id: member_ids).pluck(:id) +
          current_organization.bots.active.where(user_id: member_ids).pluck(:user_id)
      end

      # Adds +user_id+ to +channel+, true if they weren't in it. A private
      # channel logs who added them.
      def add_member(channel, user_id)
        ChannelMembership.transaction do
          membership = ChannelMembership.find_or_create_by(channel: channel, user_id: user_id)
          next false unless membership.previously_new_record?

          AuditEvent.record_channel_membership!("channel_member_added", channel: channel, actor: current_user, user: membership.user)
          true
        end
      end

      # "Bo joined #design" for each person Add people put in +channel+, in
      # the order they were picked. Bots get none (JoinMessages).
      def post_join_messages(channel, user_ids)
        users = User.where(id: user_ids, bot: false).index_by(&:id)
        user_ids.each { |user_id| JoinMessages.post(user: users[user_id], channels: [ channel ]) if users[user_id] }
      end

      # The audit log keeps the name the channel had at the time.
      # DMs are private conversations, not organization structure, so they're left out.
      def record_channel_event(action, channel)
        return if channel.dm?

        AuditEvent.record!(organization: current_organization, actor: current_user, action: action,
          target: channel, metadata: { name: channel.name, private: channel.private_channel? })
      end

      # A rename, a change to who can post or to join and leave lines, or making
      # it private (kind public_channel → private_channel), with only what
      # changed as [old, new]. The description is content, so it isn't logged.
      def record_channel_update(channel)
        return if channel.dm?

        changes = channel.saved_changes.slice("name", "only_owners_can_post", "join_leave_messages_enabled", "kind")
        return if changes.empty?

        AuditEvent.record!(organization: current_organization, actor: current_user, action: "channel_updated",
          target: channel, metadata: { name: channel.name, private: channel.private_channel?, changes: changes })
      end

      # A deleted channel is gone, even for its members: every action 404s.
      # Only a DM's few users are read whole (its name and members), so they
      # load when used: preloading a channel's users cost 1000 rows for
      # General at 1000 people (PCORE-473).
      def set_channel
        return set_bot_channel if current_bot && %w[show leave update toggle_mute notification_level star sidebar_section].include?(action_name)

        @channel = current_organization.channels.not_deleted.find(params[:id])
      end

      # A bot reads one channel only if it is in it, its DMs
      # included, and only while it is active, as in the index. Anything else
      # is the same 404 as a missing channel, so nothing about it is revealed.
      def set_bot_channel
        member_channel_ids = current_user.channel_memberships.select(:channel_id)
        @channel = current_organization.channels.active.where(id: member_channel_ids).find_by(id: params[:id])
        render json: { success: false, errors: [ "Resource not found" ] }, status: :not_found unless @channel
      end

      # The index's JSON for the channel, the bot's membership included, with
      # how many are in it, the bot included. No messages: those are
      # GET /api/v1/channels/:id/messages.
      def render_bot_channel
        render json: { channel: channel_json(@channel, membership: own_membership(@channel), include_dm_display_name: true)
          .merge(member_count: @channel.channel_memberships.count, can_edit_description: @channel.can_be_edited_by?(current_user)) }
      end

      # Every field a bot's PATCH sends under "channel", permitted or not, so
      # one it may not change is refused rather than ignored. Also where update
      # finds "private", which isn't a permitted column.
      def bot_channel_fields
        fields = params[:channel]
        fields.is_a?(ActionController::Parameters) ? fields.keys : []
      end

      # JSON params wrapping adds an empty "channel" hash to every JSON body,
      # so a member-only update has the key but nothing in it. Fetch instead
      # of require so that case is just "no channel attributes to change".
      def channel_params
        params.fetch(:channel, {}).permit(:name, :description, :only_owners_can_post, :join_leave_messages_enabled)
      end

      def channel_json(channel, membership: nil, include_dm_display_name: false, include_members: false)
        # Map enum value to frontend-friendly string
        kind_string = case channel.kind
        when "dm"
          "direct_message"
        else
          channel.kind
        end

        json = {
          id: channel.id,
          name: channel.name,
          description: channel.description,
          kind: kind_string,
          # Announcement channel: only organization owners post
          only_owners_can_post: channel.only_owners_can_post,
          # "Bo joined" and "Bo left" lines are posted in it (PCORE-825)
          join_leave_messages_enabled: channel.join_leave_messages_enabled,
          organization_id: channel.organization_id,
          archived: channel.archived?,
          archived_at: channel.archived_at&.iso8601,
          deleted: channel.deleted?,
          deleted_at: channel.deleted_at&.iso8601,
          created_at: channel.created_at.iso8601,
          updated_at: channel.updated_at.iso8601,
          # The sidebar's "By recent activity" order (PCORE-872)
          last_message_at: channel.last_message_at&.iso8601,
          membership: membership ? {
            id: membership.id,
            muted: membership.muted,
            notification_level: membership.notification_level,
            last_read_at: membership.last_read_at&.iso8601
          } : nil,
          # Starred by the current user, shown in the sidebar's Starred section
          starred: (membership || own_membership(channel))&.starred_at.present? || false,
          # Muted by the current user: dimmed and listed last in the sidebar
          muted: (membership || own_membership(channel))&.muted? || false,
          # The current user's own sidebar section it is listed under
          sidebar_section_id: (membership || own_membership(channel))&.sidebar_section_id
        }

        # Your DM with yourself: "<Name> (you)", no presence dot or typing
        json[:self_dm] = channel.self_dm? if channel.dm?

        # For DM channels, compute display name
        if include_dm_display_name && channel.dm?
          # The sidebar shows the other member's presence
          json[:dm_user_ids] = dm_other_users(channel).map(&:id)
          json[:name] = dm_display_name(channel)
          # The channel page shows the header and the composer from the
          # sidebar's entry while the channel itself loads (PCORE-732)
          json[:system_dm] = channel.system_dm?
          json[:members] = dm_other_users(channel).sort_by(&:name).map do |user|
            { id: user.id, name: user.name, bot: user.bot? }
          end
        end

        # Include members for DM channels
        if include_members && channel.dm?
          # Ensure users are loaded
          channel.users.load if channel.users.loaded? == false
          others = channel.users.reject { |u| u.id == current_user.id }
          others = channel.dm_others(current_user).to_a if others.empty?
          # Parletto's welcome DM: no composer
          json[:system_dm] = channel.system_dm?
          json[:members] = others.sort_by(&:name).map do |user|
            member = { id: user.id, name: user.name, bot: user.bot? }
            member[:email] = user.email if show_member_emails?
            member
          end
        end

        json
      end

      # From the preloaded memberships when there are some
      def own_membership(channel)
        if @own_memberships
          @own_memberships[channel.id]
        elsif channel.channel_memberships.loaded?
          channel.channel_memberships.find { |m| m.user_id == current_user.id }
        else
          channel.channel_memberships.find_by(user_id: current_user.id)
        end
      end

      def message_json(message, **options)
        # Keeps the deleted flag so a deleted message's empty content reads as a tombstone
        MessagePresenter.present(message, organization: current_organization, include_reactions: false, **options)
      end

      def include_messages?
        params[:include].to_s.split(",").map(&:strip).include?("messages")
      end

      def load_channel_messages(channel)
        base_scope = channel.messages
          .in_channel_timeline
          .with_rich_text_content
          .includes(link_preview: { thumbnail_attachment: :blob }, user: { photo_attachment: :blob }, poll: [ :options, :votes ],
            forwarded_message: [ :user, :channel ])
          .order(created_at: :desc, id: :desc)
          .limit(ApplicationConstants::MESSAGE_PAGE_SIZE)

        @messages = base_scope.reverse
        @forward_options = forwarded_card_options(@messages)
      end

      # A DM's name: its other members, from the users association
      # (preload it for a list), or dm_others' bots for a revoked bot's DM
      def dm_display_name(channel)
        return "#{current_user.name} (you)" if channel.self_dm?

        others = dm_other_users(channel)
        return others.first.name.to_s if others.size == 1

        others.first(3).map(&:name).join(", ") + (others.size > 3 ? ", …" : "")
      end

      def dm_other_users(channel)
        others = channel.users.reject { |u| u.id == current_user.id }
        others = channel.dm_others(current_user).to_a if others.empty?
        others.sort_by(&:id)
      end

      def calculate_channel_score(channel_name, query)
        channel_lower = channel_name.downcase
        query_lower = query.downcase

        return 100 if channel_lower == query_lower
        return 80 if channel_lower.start_with?(query_lower)
        return 60 if channel_lower.include?(query_lower)

        query_chars = query_lower.chars
        channel_chars = channel_lower.chars
        query_idx = 0
        channel_chars.each { |c| query_idx += 1 if query_idx < query_chars.length && c == query_chars[query_idx] }

        if query_idx == query_chars.length
          first_match = channel_lower.index(query_chars.first)
          last_match = channel_lower.rindex(query_chars.last)
          spread = last_match - first_match
          max_spread = channel_lower.length - query_lower.length
          compactness = max_spread > 0 ? (1.0 - (spread.to_f / max_spread)) : 1.0
          return (40 + (compactness * 20)).to_i
        end

        0
      end

      def normalize_member_ids(param)
        if param.respond_to?(:values)
          param.values.map(&:to_i).uniq
        elsif param.is_a?(Array)
          param.map(&:to_i).uniq
        else
          [ param.to_i ].uniq.reject(&:zero?)
        end
      end

      # With reactions, which check_existing_dm presents
      def load_dm_messages(channel)
        channel.messages
          .in_channel_timeline
          .with_rich_text_content
          .includes(link_preview: { thumbnail_attachment: :blob }, user: { photo_attachment: :blob }, reactions: :user, poll: [ :options, :votes ],
            forwarded_message: [ :user, :channel ])
          .order(created_at: :desc, id: :desc)
          .limit(ApplicationConstants::MESSAGE_PAGE_SIZE)
          .reverse
      end

      def has_more_messages?(channel, oldest_id)
        oldest_id.present? && channel.messages.in_channel_timeline.where("id < ?", oldest_id).exists?
      end

      # Tells each user over their NotificationsChannel stream that they are now
      # in this channel or DM, so their sidebar picks it up without a reload.
      def broadcast_new_channel_to(channel, users)
        users.each do |user|
          payload = {
            type: "new_channel",
            channel_id: channel.id,
            channel_name: channel.name,
            channel_kind: channel.kind,
            organization_id: channel.organization_id,
            created_at: channel.created_at.iso8601
          }

          if channel.dm?
            other_users = channel.users.where.not(id: user.id)
            payload[:dm_display_name] = if other_users.size == 1
              other_users.first.name
            else
              other_users.limit(3).map(&:name).join(", ") + (other_users.count > 3 ? ", …" : "")
            end
          end

          NotificationBroadcaster.deliver(user: user, payload: payload)
        end
      end

      # Tells +user+, just removed from +channel+, so their sidebar drops it
      # and an open copy of it closes
      def broadcast_channel_removed_to(channel, user)
        NotificationBroadcaster.deliver(user: user, payload: {
          type: "channel_removed",
          channel_id: channel.id,
          channel_name: channel.name,
          channel_kind: channel.kind,
          organization_id: channel.organization_id
        })
      end

      # Tells everyone who can see the channel that it was renamed or got a new
      # topic, so their sidebar and channel header update without a reload.
      # Beyond MessageNotificationService.inline_recipient_limit of them it goes
      # from ChannelFanoutJob (PCORE-501).
      def broadcast_channel_updated(channel, as_public: nil)
        channel.broadcast_to_recipients({
          type: "channel_updated",
          channel_id: channel.id,
          channel_name: channel.name,
          channel_description: channel.description,
          channel_kind: channel.kind,
          only_owners_can_post: channel.only_owners_can_post,
          join_leave_messages_enabled: channel.join_leave_messages_enabled,
          organization_id: channel.organization_id
        }, as_public: as_public)
      end
    end
  end
end
