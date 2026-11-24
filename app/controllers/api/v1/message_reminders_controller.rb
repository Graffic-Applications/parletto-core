module Api
  module V1
    # "Remind me about this" on a message, private to the current
    # user. A member of the message's channel in the current organization can
    # set one; everyone else gets a 404, as for saves. The client picks the
    # time (in 20 minutes, 1 hour, 3 hours, or tomorrow at 9 AM in its own
    # time zone) and DeliverMessageRemindersJob sends it then. The list shows
    # pending reminders for messages the user can still read, soonest first.
    # Bots use it too, in the channels and DMs they are in; theirs
    # come back fired in BotEventsController.
    class MessageRemindersController < BaseController
      include ChannelSummaries

      LIST_LIMIT = 100

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :set_message, only: [ :create ]

      def index
        reminders = visible_reminders.soonest_first.limit(LIST_LIMIT)
          .includes(message: [ :user, :channel ]).to_a
        preload_summary_members(reminders.map { |reminder| reminder.message.channel })

        render json: {
          success: true,
          reminders: reminders.map { |reminder| reminder.as_client_json(channel: channel_summary(reminder.message.channel)) }
        }
      end

      # POST /messages/:message_id/reminders with { remind_at }
      def create
        reminder = current_user.message_reminders.create!(message: @message, remind_at: parse_time(params[:remind_at]))
        DeliverMessageRemindersJob.set(wait_until: reminder.remind_at).perform_later(reminder)
        render json: { success: true, reminder: reminder.as_client_json(channel: channel_summary(@message.channel)) }, status: :created
      end

      # DELETE /message_reminders/:id cancels a pending reminder
      def destroy
        current_user.message_reminders.pending.find(params[:id]).destroy!
        render json: { success: true }
      end

      private

      def member_channels
        current_organization.channels.not_deleted
          .where(id: current_user.channel_memberships.select(:channel_id))
      end

      def visible_reminders
        current_user.message_reminders.pending
          .joins(:message).merge(Message.not_deleted)
          .where(messages: { channel_id: member_channels.select(:id) })
      end

      def set_message
        # A join line can't be saved, forwarded or remembered
        @message = Message.not_deleted.written
          .where(channel_id: member_channels.select(:id))
          .find(params[:message_id])
      end

      def parse_time(value)
        Time.iso8601(value.to_s)
      rescue ArgumentError
        nil
      end
    end
  end
end
