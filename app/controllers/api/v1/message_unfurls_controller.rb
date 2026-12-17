module Api
  module V1
    # The card under a message whose first link is a link to another message
    # (a message unfurl, like Slack's). A message carries only the link
    # (message_unfurl_url), also over cable; each viewer fetches the card here
    # under their own access. It is a 404, as for a missing message, unless
    # the viewer can read the channel right now (Channel#visible_to?: a public
    # one unless they are a guest, else a member), and the channel is looked
    # up in the current organization only, so a link to another
    # organization's message is never resolved. A deleted message answers
    # just deleted: true. Nothing is fetched over HTTP.
    class MessageUnfurlsController < BaseController
      include ChannelSummaries

      # The client shows about four lines of it
      EXCERPT_LENGTH = 600

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :set_channel
      before_action :require_channel_visibility

      def show
        message = @channel.messages.find(params[:id])
        unfurl = { id: message.id, channel_id: message.channel_id, thread_root_id: message.thread_root_id }

        if message.deleted?
          return render json: { success: true, unfurl: unfurl.merge(deleted: true) }
        end

        render json: {
          success: true,
          unfurl: unfurl.merge(
            deleted: false,
            channel: channel_summary(@channel),
            created_at: message.created_at.iso8601,
            excerpt: excerpt(message),
            file_count: file_count(message),
            user: user_attributes(message)
          )
        }
      end

      private

      # The text with its line breaks, without the "[photo.png]" of each
      # file (file_count says how many) but with mentions as "@Name"
      def excerpt(message)
        fragment = Nokogiri::HTML::DocumentFragment.parse(message.content.body.to_html)
        fragment.css(ActionText::Attachment.tag_name).each do |node|
          node.remove unless node["content-type"] == "text/x-mention"
        end
        Message.plain_text_for(fragment.to_html).strip.gsub(/\n{3,}/, "\n\n").truncate(EXCERPT_LENGTH)
      end

      # The organization's files in it, as the message JSON counts them
      def file_count(message)
        message.content.embeds.count do |attachment|
          attachment.blob.key.start_with?("organizations/#{@channel.organization_id}/files/")
        end
      end

      # An app (webhook) message has a name only
      def user_attributes(message)
        author = message.author
        photo_url = PresignedUrlService.generate_for_user_photo(user: author)&.dig(:url) if author&.photo&.attached?
        { id: author&.id, name: message.author_name, photo_url: photo_url }
      end
    end
  end
end
