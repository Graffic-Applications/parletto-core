# MessagesController handles legacy message endpoints.
# Most functionality has been migrated to Api::V1::MessagesController.
# This controller retains only specialized endpoints not covered by the API.
class MessagesController < ApplicationController
  include MessagesHelper

  before_action :require_login
  before_action :require_organization
  before_action :require_organization_membership

  # GET /channels/:channel_id/messages/:id
  # Admin-only endpoint to view deleted message content
  def show
    @channel = current_organization.channels.find(params[:channel_id])
    @message = @channel.messages.find(params[:id])

    # Verify user has access to this channel
    unless current_user.channel_memberships.exists?(channel: @channel)
      return render_error(errors: "You don't have access to this channel.", status: :forbidden)
    end

    # Only allow organization owners to view deleted message content
    unless current_user.owner_of?(current_organization)
      return render_error(errors: "Only organization owners can view deleted message content.", status: :forbidden)
    end

    respond_to do |format|
      format.json do
        content_html = ApplicationController.helpers.highlight_mentions(@message.content, organization: current_organization, message: @message)

        render json: {
          success: true,
          message: {
            id: @message.id,
            content: content_html,
            user: {
              name: @message.user.shown_name
            },
            created_at: @message.created_at.iso8601
          }
        }
      end
    end
  end
end
