module Api
  module V1
    # Single-choice polls. A poll is posted as a normal message by its creator
    # (the text is the question, so previews and notifications work unchanged)
    # with the Poll attached. Only channel members can create or vote.
    class PollsController < BaseController
      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :set_channel
      before_action :require_channel_membership

      def create
        poll = Poll.build_from(question: poll_params[:question], option_texts: poll_params[:options])

        message = MessageCreationService.create(
          params: { content: "<div>📊 Poll: #{ERB::Util.html_escape(poll.question)}</div>" },
          user: current_user,
          channel: @channel,
          organization: current_organization,
          poll: poll
        )

        if message.persisted?
          render json: { success: true, message: MessagePresenter.present(message, organization: current_organization) }
        else
          errors = message.errors.full_messages
          errors = [ "Poll could not be created." ] if errors.empty?
          render json: { errors: errors }, status: :unprocessable_entity
        end
      end

      def vote
        poll = Poll.joins(:message).where(messages: { channel_id: @channel.id }).find(params[:id])

        if poll.message.deleted?
          return render json: { errors: [ "This poll is no longer available." ] }, status: :unprocessable_entity
        end

        option = poll.options.find(params[:option_id])
        poll.vote!(user: current_user, option: option)

        PollBroadcastService.broadcast(poll.reload)

        render json: { success: true, poll: poll.as_json_for(current_user) }
      end

      private

      def set_channel
        @channel = current_organization.channels.find(params[:channel_id])
      end

      def require_channel_membership
        return if current_user.channel_memberships.exists?(channel: @channel)

        render json: { errors: [ "You don't have access to this channel." ] }, status: :forbidden
      end

      def poll_params
        params.require(:poll).permit(:question, options: [])
      end
    end
  end
end
