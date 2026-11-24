module Api
  module V1
    # Forwarding a message to another channel or DM. The user must
    # be able to read the message (a member of its channel in the current
    # organization, not deleted) and be a member of the destination, which
    # must not be archived or deleted; anything else is a 404, as for saves.
    # The forward is a new message in the destination with the optional
    # comment as its text and a forwarded_message_id. Its card is presented
    # per viewer (MessagePresenter), so it never shows the original to anyone
    # who can't read it.
    class MessageForwardsController < BaseController
      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :set_message
      before_action :set_destination

      # POST /messages/:message_id/forward with { channel_id, comment }
      def create
        forward = MessageCreationService.create(
          params: { content: comment_html, forwarded_message: @message },
          user: current_user,
          channel: @destination,
          organization: current_organization
        )

        if forward.persisted?
          render json: { success: true, message: MessagePresenter.present(forward, organization: current_organization) },
            status: :created
        else
          errors = forward.errors.full_messages.presence || [ "Message could not be forwarded." ]
          status = MessageCreationService.forbidden?(forward) ? :forbidden : :unprocessable_entity
          render json: { errors: errors }, status: status
        end
      end

      private

      def member_channels
        current_organization.channels.not_deleted
          .where(id: current_user.channel_memberships.select(:channel_id))
      end

      def set_message
        # A join line can't be saved, forwarded or remembered
        @message = Message.not_deleted.written
          .where(channel_id: member_channels.select(:id))
          .find(params[:message_id])
      end

      def set_destination
        @destination = member_channels.not_archived.find(params[:channel_id])
      end

      # The comment is plain text from the forward dialog, one line per <br>
      def comment_html
        lines = params[:comment].to_s.strip.split(/\r?\n/)
        return "" if lines.empty?

        "<div>#{lines.map { |line| ERB::Util.html_escape(line) }.join("<br>")}</div>"
      end
    end
  end
end
