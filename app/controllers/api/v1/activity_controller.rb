module Api
  module V1
    # The Activity view on the Mentions page, like Slack's Activity tab: the
    # mentions of the current user and the reactions others added to their
    # messages (Reaction::Received), in the current organization, newest
    # first. `type` is all (both, merged), mentions or reactions.
    class ActivityController < BaseController
      include MessagesHelper
      include ChannelSummaries

      PAGE_SIZE = 50
      TYPES = %w[all mentions reactions].freeze
      # The order of the two kinds among items with the same timestamp, newest
      # first: a reaction before a mention
      KIND_RANK = { "mention" => 0, "reaction" => 1 }.freeze

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership

      # GET /api/v1/activity?type=&before=
      def index
        type = params[:type].presence || "all"
        return render(json: { error: "Unknown type" }, status: :bad_request) unless TYPES.include?(type)

        cursor = nil
        if params[:before].present?
          cursor = parse_cursor(params[:before])
          return render(json: { error: "Invalid cursor" }, status: :bad_request) unless cursor
        end

        items = []
        items += mentions(cursor).limit(PAGE_SIZE + 1).map { |m| [ "mention", m ] } if type != "reactions"
        items += reactions(cursor).limit(PAGE_SIZE + 1).map { |r| [ "reaction", r ] } if type != "mentions"
        items.sort_by! { |kind, record| [ record.created_at, KIND_RANK.fetch(kind), record.id ] }.reverse!

        has_more = items.length > PAGE_SIZE
        page = items.first(PAGE_SIZE)
        preload_summary_members(page.map { |_, record| record.message.channel })

        render json: {
          items: page.map { |kind, record| kind == "mention" ? mention_json(record) : reaction_json(record) },
          has_more: has_more,
          next_before: has_more ? cursor_for(*page.last) : nil
        }
      end

      private

      # As MentionsController: the user's active channels here, live messages
      def mentions(cursor)
        member_channels = current_organization.channels.active
          .where(id: current_user.channel_memberships.select(:channel_id))
        after_cursor(current_user.mentions
          .joins(:message)
          .merge(Message.not_deleted)
          .where(messages: { channel_id: member_channels.select(:id) })
          .includes(message: [ :rich_text_content, :channel, :user ])
          .order(created_at: :desc, id: :desc), "mention", cursor)
      end

      def reactions(cursor)
        after_cursor(Reaction::Received.call(user: current_user, organization: current_organization)
          .includes(:user, message: [ :rich_text_content, :channel, :user ]), "reaction", cursor)
      end

      # The records of `kind` that come after the cursor's item, in the order
      # newest first, then KIND_RANK, then id, both descending
      def after_cursor(scope, kind, cursor)
        return scope unless cursor

        table = scope.klass.table_name
        if kind == cursor[:kind]
          scope.where("#{table}.created_at < :created_at OR (#{table}.created_at = :created_at AND #{table}.id < :id)", cursor)
        elsif KIND_RANK.fetch(kind) < KIND_RANK.fetch(cursor[:kind])
          scope.where("#{table}.created_at <= :created_at", cursor)
        else
          scope.where("#{table}.created_at < :created_at", cursor)
        end
      end

      # "<created_at, ISO 8601 with microseconds>_<kind>_<id>", so pages stay
      # stable when several items share a timestamp
      def cursor_for(kind, record)
        "#{record.created_at.utc.iso8601(6)}_#{kind}_#{record.id}"
      end

      def parse_cursor(value)
        time, kind, id = value.to_s.split("_", 3)
        return nil unless KIND_RANK.key?(kind) && id&.match?(/\A\d+\z/)

        { created_at: Time.iso8601(time), kind: kind, id: id.to_i }
      rescue ArgumentError
        nil
      end

      def mention_json(mention)
        {
          kind: "mention",
          id: mention.id,
          created_at: mention.created_at.iso8601,
          user: mention.message.author_summary,
          message: message_json(mention.message)
        }
      end

      def reaction_json(reaction)
        {
          kind: "reaction",
          id: reaction.id,
          created_at: reaction.created_at.iso8601,
          emoji: reaction.emoji,
          user: { id: reaction.user.id, name: reaction.user.shown_name },
          message: message_json(reaction.message)
        }
      end

      def message_json(message)
        {
          id: message.id,
          thread_root_id: message.thread_root_id,
          content: highlight_mentions(message.get_html_content, organization: current_organization, message: message),
          created_at: message.created_at.iso8601,
          channel: channel_summary(message.channel)
        }
      end
    end
  end
end
