module Api
  module V1
    # The current user's own messages in the current organization, newest
    # first, replies included: the Drafts page's Sent tab, like Slack's
    # "Drafts & sent" (PCORE-816). Only in the channels and DMs search
    # covers (Message.searchable_channels), so not in ones they left; no
    # deleted messages, system lines or incoming-webhook posts (those carry
    # their creator's user_id but aren't theirs). A bot lists its own, as
    # search scopes it: no archived channels.
    class SentMessagesController < BaseController
      include ChannelSummaries

      PAGE_SIZE = 30
      EXCERPT_LENGTH = 160

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership

      # GET /messages/sent, with before=<id> for the page after next_before
      def index
        channel_ids = Message.searchable_channels(user: current_user, organization: current_organization,
          archived: current_bot.nil?).ids
        # Loaded ids as an IN list, as search does, so PostgreSQL plans each
        # run for its own values
        messages = Message.not_deleted.written
          .where(user_id: current_user.id, app_name: nil)
          .where(Message.arel_table[:channel_id].in(channel_ids))
          .order(id: :desc)

        if params[:before].present?
          return render(json: { error: "Invalid cursor" }, status: :bad_request) unless params[:before].to_s.match?(/\A\d+\z/)

          messages = messages.where(Message.arel_table[:id].lt(params[:before].to_i))
        end

        page = messages.limit(PAGE_SIZE + 1).includes(:channel).to_a
        has_more = page.length > PAGE_SIZE
        page = page.first(PAGE_SIZE)
        preload_summary_members(page.map(&:channel))

        render json: {
          success: true,
          messages: page.map { |message| message_json(message) },
          has_more: has_more,
          next_before: has_more ? page.last.id.to_s : nil
        }
      end

      private

      def message_json(message)
        {
          id: message.id,
          created_at: message.created_at.iso8601,
          thread_root_id: message.thread_root_id,
          # The stored plain text, so no rich text loads per row
          excerpt: message.plain_text.squish.truncate(EXCERPT_LENGTH),
          channel: channel_summary(message.channel)
        }
      end
    end
  end
end
