module Api
  module V1
    # The Files page: files shared in the channels and DMs the current user
    # belongs to in the current organization, newest first, filtered by
    # channel, person or type. See Message::SharedFiles for the scoping.
    class FilesController < BaseController
      include ChannelSummaries

      PAGE_SIZE = 50

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership

      # GET /api/v1/files?channel_id=&user_id=&type=&before=
      def index
        type = params[:type].presence
        if type && !Message::SharedFiles::TYPES.include?(type)
          return render(json: { error: "Unknown type" }, status: :bad_request)
        end
        channel_id, user_id, before = id_param(:channel_id), id_param(:user_id), id_param(:before)
        if [ channel_id, user_id, before ].include?(false)
          return render(json: { error: "Invalid id" }, status: :bad_request)
        end

        page = Message::SharedFiles.call(user: current_user, organization: current_organization,
          channel_id: channel_id, author_id: user_id, type: type,
          before: before, limit: PAGE_SIZE + 1).includes(:blob).to_a
        has_more = page.length > PAGE_SIZE
        page = page.first(PAGE_SIZE)

        messages = Message.where(id: page.map(&:message_id)).includes(:user, :channel).index_by(&:id)
        preload_summary_members(messages.values.map(&:channel))

        render json: {
          files: page.map { |attachment| file_json(attachment, messages.fetch(attachment.message_id)) },
          has_more: has_more,
          next_before: has_more ? page.last.id.to_s : nil
        }
      end

      private

      # nil when missing, false when not a whole number
      def id_param(name)
        value = params[name].presence
        return nil unless value
        return false unless value.to_s.match?(/\A\d+\z/)

        value.to_i
      end

      def file_json(attachment, message)
        blob = attachment.blob
        {
          id: attachment.id,
          filename: blob.filename.to_s,
          content_type: blob.content_type,
          byte_size: blob.byte_size,
          url: PresignedUrlService.url_for_blob(blob),
          # The app's own link, which redirects to a signed storage URL: what
          # a download, a share or a copied link uses (the assets CDN needs a
          # cookie only the app's web view has)
          download_url: PresignedUrlService.generate_app_url(key: blob.key),
          shared_at: message.created_at.iso8601,
          message_id: message.id,
          thread_root_id: message.thread_root_id,
          channel: channel_summary(message.channel),
          user: message.author_summary
        }
      end
    end
  end
end
