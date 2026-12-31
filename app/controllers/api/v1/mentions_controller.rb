module Api
  module V1
    class MentionsController < BaseController
      include MessagesHelper

      PAGE_SIZE = 50

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership

      def index
        member_channels = current_organization.channels.active
          .where(id: current_user.channel_memberships.select(:channel_id))
        mentions = current_user.mentions
          .joins(:message)
          .merge(Message.not_deleted)
          .where(messages: { channel_id: member_channels.select(:id) })
          # The rich text too, or each mention loads its own
          .includes(message: [ :rich_text_content, :channel, :user ])
          .order(created_at: :desc, id: :desc)

        if params[:before].present?
          cursor = parse_cursor(params[:before])
          return render(json: { error: "Invalid cursor" }, status: :bad_request) unless cursor

          mentions = mentions.where(
            "mentions.created_at < :created_at OR (mentions.created_at = :created_at AND mentions.id < :id)",
            cursor
          )
        end

        page = mentions.limit(PAGE_SIZE + 1).to_a
        has_more = page.length > PAGE_SIZE
        page = page.first(PAGE_SIZE)

        render json: {
          mentions: page.map { |m| mention_json(m) },
          has_more: has_more,
          next_before: has_more ? cursor_for(page.last) : nil
        }
      end

      private

      # The cursor is "<created_at, ISO 8601 with microseconds>_<mention id>",
      # so pages stay stable when several mentions share a timestamp.
      def cursor_for(mention)
        "#{mention.created_at.utc.iso8601(6)}_#{mention.id}"
      end

      def parse_cursor(value)
        time, id = value.to_s.split("_", 2)
        return nil unless id&.match?(/\A\d+\z/)

        { created_at: Time.iso8601(time), id: id.to_i }
      rescue ArgumentError
        nil
      end

      def mention_json(mention)
        {
          id: mention.id,
          message_id: mention.message_id,
          channel_id: mention.message.channel_id,
          user_id: mention.user_id,
          created_at: mention.created_at.iso8601,
          message: {
            id: mention.message.id,
            thread_root_id: mention.message.thread_root_id,
            content: highlight_mentions(mention.message.get_html_content, organization: current_organization, message: mention.message),
            created_at: mention.message.created_at.iso8601,
            channel: {
              id: mention.message.channel.id,
              name: mention.message.channel.name
            },
            user: {
              id: mention.message.user.id,
              name: mention.message.user.shown_name
            }
          }
        }
      end
    end
  end
end
