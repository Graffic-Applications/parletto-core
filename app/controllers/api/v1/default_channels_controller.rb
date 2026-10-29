module Api
  module V1
    # Default channels of the current organization (PCORE-247). Owners, shown
    # as admins, mark public channels that every new member joins on top of
    # General. Existing members are not added.
    class DefaultChannelsController < BaseController
      before_action :require_login
      before_action :require_organization
      before_action :require_organization_owner

      # The public channels that are not archived, General first, each with its flag
      def index
        channels = current_organization.channels.public_channels.active.order(:name).to_a
        channels = channels.partition(&:general?).flatten
        render json: { success: true, channels: channels.map { |channel| channel_json(channel) } }
      end

      # PATCH with default: true | false. General is always joined, so it can't
      # be changed; private channels, DMs and archived channels can't be default.
      def update
        channel = current_organization.channels.not_deleted.find(params[:id])
        if channel.general?
          return render json: { success: false, errors: [ "Everyone joins General" ] }, status: :unprocessable_entity
        end

        default = ActiveModel::Type::Boolean.new.cast(params[:default]) || false
        if default && channel.archived?
          return render json: { success: false, errors: [ "Archived channels can't be default channels" ] }, status: :unprocessable_entity
        end

        if channel.update(default_for_new_members: default)
          render json: { success: true, channel: channel_json(channel) }
        else
          render json: { success: false, errors: channel.errors.full_messages }, status: :unprocessable_entity
        end
      end

      private

      def channel_json(channel)
        {
          id: channel.id,
          name: channel.name,
          description: channel.description,
          general: channel.general?,
          default: channel.general? || channel.default_for_new_members
        }
      end
    end
  end
end
