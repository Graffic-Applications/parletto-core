module Api
  module V1
    # Single-choice polls. A poll is posted as a normal message by its creator
    # (the text is the question, so previews and notifications work unchanged)
    # with the Poll attached. Only channel members can create or vote.
    # A poll created with a duration is closed by ClosePollsJob; voting on a
    # closed poll answers 422.
    class PollsController < BaseController
      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :set_channel
      before_action :require_channel_membership

      def create
        poll = Poll.build_from(question: poll_params[:question], option_texts: poll_params[:options],
          duration_minutes: poll_params[:duration_minutes])

        message = MessageCreationService.create(
          params: { content: "<div>📊 Poll: #{ERB::Util.html_escape(poll.question)}</div>" },
          user: current_user,
          channel: @channel,
          organization: current_organization,
          poll: poll
        )

        if message.persisted?
          ClosePollsJob.set(wait_until: poll.closes_at).perform_later(poll) if poll.closes_at
          render json: { success: true, message: MessagePresenter.present(message, organization: current_organization) }
        else
          errors = message.errors.full_messages
          errors = [ "Poll could not be created." ] if errors.empty?
          status = MessageCreationService.forbidden?(message) ? :forbidden : :unprocessable_entity
          render json: { errors: errors }, status: status
        end
      end

      def vote
        poll = Poll.joins(:message).where(messages: { channel_id: @channel.id }).find(params[:id])

        if poll.message.deleted?
          return render json: { errors: [ "This poll is no longer available." ] }, status: :unprocessable_entity
        end

        option = poll.options.find(params[:option_id])
        begin
          poll.vote!(user: current_user, option: option)
        rescue Poll::ClosedError
          return render json: { errors: [ "This poll is closed." ], poll: poll.as_json_for(current_user) },
            status: :unprocessable_entity
        end

        PollBroadcastService.broadcast(poll.reload)

        render json: { success: true, poll: poll.as_json_for(current_user) }
      end

      private

      def poll_params
        params.require(:poll).permit(:question, :duration_minutes, options: [])
      end
    end
  end
end
