module Api
  module V1
    # Organization dashboard shown on the /channels landing page: a fixed set of
    # widgets (unread channels, recent mentions, recent threads) for the current user.
    class DashboardController < BaseController
      include ChannelSummaries

      WIDGET_LIMIT = 5
      EXCERPT_LENGTH = 140
      LAST_REPLY_AT_SQL = "(SELECT MAX(replies.created_at) FROM messages replies " \
        "WHERE replies.thread_root_id = messages.id AND replies.deleted_at IS NULL) AS last_reply_at".freeze

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership

      def show
        memberships = unread_memberships.to_a
        mentions = mentions_with_messages.to_a
        roots = thread_roots.to_a
        # One preload of DM members for the three widgets' channels
        preload_summary_members(memberships.map(&:channel) + mentions.map { |mention| mention.message.channel } + roots.map(&:channel))

        render json: {
          unread_channels: unread_channels(memberships),
          recent_mentions: recent_mentions(mentions),
          recent_threads: recent_threads(roots),
          get_started: get_started,
          welcome_message: welcome_message
        }
      end

      # The owner hides the "Get started" card for good in this organization.
      def dismiss_get_started
        membership = current_user.organization_membership_for(current_organization)
        return render json: { error: "Only owners have a Get started card" }, status: :forbidden unless membership&.owner?

        membership.update!(get_started_dismissed_at: Time.current) unless membership.get_started_dismissed_at
        head :no_content
      end

      # The member hides the welcome message. Kept per membership,
      # so it stays hidden on every device.
      def dismiss_welcome_message
        membership.update!(welcome_message_dismissed_at: Time.current) unless membership.welcome_message_dismissed_at
        head :no_content
      end

      private

      def membership
        @membership ||= current_user.organization_membership_for(current_organization)
      end

      # The owner's welcome note, nil when off. Every member gets the
      # text, since it can be reopened from the org menu; unseen shows the card
      # unasked to people who joined after it was turned on, until they dismiss it.
      def welcome_message
        text = current_organization.welcome_message
        return unless text

        { text: text, unseen: current_organization.welcome_message_for(membership).present? }
      end

      # The owner's "Get started" checklist, each step ticked from a real
      # outcome, and recorded in OrganizationGetStartedStep. Nil for members,
      # once dismissed, or once every step is done.
      #
      # set_up_email is only in the list while the server has no SMTP (the
      # same check as parletto:doctor), and stays, ticked, once SMTP is set up;
      # a server that always had mail (pro) never shows it. notifications is
      # whether the owner has a push subscription on any device: the card
      # ticks it from this browser's own subscription.
      def get_started
        membership = current_user.organization_membership_for(current_organization)
        return unless membership&.owner? && membership.get_started_dismissed_at.nil?

        completed_at = get_started_completed_at
        OrganizationGetStartedStep.record(current_organization, completed_at)
        return if completed_at.values.all?

        steps = completed_at.transform_values(&:present?)
        steps.merge(
          set_up_email: steps[:set_up_email], # null: not in the list
          pending_invitations: current_organization.pending_invitations.count,
          channel_id: member_channels.non_direct.order(:id).pick(:id)
        )
      end

      # When each step's outcome happened, nil while it is open
      def get_started_completed_at
        mail_configured = ApplicationMailer.configured?
        email_step = current_organization.get_started_steps.find_by(step: "set_up_email")
        channel_ids = current_organization.channels.select(:id)

        {
          # Someone else joined: an accepted invitation or an invite link
          invite_team: current_organization.organization_memberships.where.not(user_id: current_user.id).minimum(:created_at),
          set_up_email: (email_step&.completed_at || Time.current if mail_configured),
          # General comes with the organization: the next one is the owner's
          create_channel: current_organization.channels.non_direct.order(:created_at, :id).offset(1).pick(:created_at),
          send_message: Message.where(user: current_user, channel_id: channel_ids).minimum(:created_at),
          notifications: current_user.push_subscriptions.minimum(:created_at),
          organization_icon: current_organization.icon.attachment&.created_at
        }.tap do |steps|
          steps.delete(:set_up_email) if mail_configured && email_step.nil?
        end
      end

      def member_channels
        current_organization.channels.active.where(id: current_user.channel_memberships.select(:channel_id))
      end

      def unread_memberships
        current_user.channel_memberships
          .joins(:channel)
          .merge(member_channels)
          .unmuted
          .where("channel_memberships.unread_count > 0")
          .includes(:channel)
          .order(Arel.sql("channels.last_message_at DESC NULLS LAST"))
          .limit(WIDGET_LIMIT)
      end

      def unread_channels(memberships)
        memberships.map do |membership|
          channel_summary(membership.channel).merge(unread_count: membership.unread_count)
        end
      end

      def mentions_with_messages
        current_user.mentions
          .joins(:message)
          .merge(Message.not_deleted)
          .where(messages: { channel_id: member_channels.select(:id) })
          .includes(message: [ :user, :rich_text_content, :channel ])
          .order(created_at: :desc)
          .limit(WIDGET_LIMIT)
      end

      def recent_mentions(mentions)
        mentions.map do |mention|
          message = mention.message
          {
            id: mention.id,
            created_at: mention.created_at.iso8601,
            thread_root_id: message.thread_root_id || message.id,
            channel: channel_summary(message.channel),
            message: message_summary(message)
          }
        end
      end

      def thread_roots
        Message.not_deleted
          .where(id: ThreadParticipation.where(user: current_user).select(:root_message_id))
          .where(channel_id: member_channels.select(:id))
          .where("messages.replies_count > 0")
          .includes(:user, :rich_text_content, :channel)
          .select("messages.*", LAST_REPLY_AT_SQL)
          .order(Arel.sql("last_reply_at DESC NULLS LAST"))
          .limit(WIDGET_LIMIT)
      end

      def recent_threads(roots)
        unread_by_root = ThreadParticipation.where(user: current_user, root_message_id: roots.map(&:id))
          .pluck(:root_message_id, :unread_count).to_h

        roots.map do |root|
          last_reply_at = root.read_attribute(:last_reply_at)
          {
            id: root.id,
            reply_count: root.replies_count,
            unread_count: unread_by_root.fetch(root.id, 0),
            last_reply_at: last_reply_at && Time.zone.parse(last_reply_at.to_s).iso8601,
            channel: channel_summary(root.channel),
            message: message_summary(root)
          }
        end
      end

      def message_summary(message)
        {
          id: message.id,
          excerpt: message.plain_text.squish.truncate(EXCERPT_LENGTH),
          created_at: message.created_at.iso8601,
          user: message.author_summary
        }
      end
    end
  end
end
