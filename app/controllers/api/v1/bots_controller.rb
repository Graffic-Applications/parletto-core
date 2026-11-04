module Api
  module V1
    # Bots of the current organization (PCORE-254). Only owners, shown as
    # admins, list, create and revoke them and add them to channels. The token
    # is in the create response and nowhere else: only its digest is stored.
    class BotsController < BaseController
      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :require_owner
      before_action :set_bot, only: [ :destroy, :add_channel, :remove_channel ]

      AVATAR_MAX_SIZE = 5.megabytes

      def index
        bots = current_organization.bots.active.includes(:created_by, user: { photo_attachment: :blob }).order(:created_at, :id)
        render json: { success: true, bots: bots.map { |bot| bot_json(bot) } }
      end

      # POST with bot: { name, avatar }, as multipart when there is an avatar
      def create
        bot = Bot.build_for(organization: current_organization, created_by: current_user, name: bot_params[:name])
        avatar = bot_params[:avatar]
        if avatar.present? && !valid_avatar?(avatar)
          return render json: { errors: [ "Avatar must be an image of up to 5 MB" ] }, status: :unprocessable_entity
        end

        Bot.transaction do
          bot.save!
          AuditEvent.record!(organization: current_organization, actor: current_user, action: "bot_created",
            target: bot, metadata: { name: bot.name })
        end
        attach_avatar(bot, avatar) if avatar.present?

        render json: { success: true, bot: bot_json(bot).merge(token: bot.token) }, status: :created
      rescue ActiveRecord::RecordInvalid
        render json: { errors: bot.errors.full_messages }, status: :unprocessable_entity
      end

      # Revoking keeps the bot, so its messages keep their name, but the token
      # stops working at once and the bot leaves its channels
      def destroy
        Bot.transaction do
          @bot.revoke!
          AuditEvent.record!(organization: current_organization, actor: current_user, action: "bot_revoked",
            target: @bot, metadata: { name: @bot.name })
        end
        render json: { success: true }
      end

      # POST with channel_id: one of the organization's channels (not a DM)
      # the owner is a member of
      def add_channel
        channel = @bot.addable_channels
          .where(id: current_user.channel_memberships.select(:channel_id))
          .find_by(id: params[:channel_id])
        return render json: { errors: [ "Pick a channel you are in" ] }, status: :unprocessable_entity unless channel

        # Like a person, a bot added to a private channel is logged (PCORE-307)
        ChannelMembership.transaction do
          membership = @bot.user.ensure_membership_in(channel)
          if membership.previously_new_record?
            AuditEvent.record_channel_membership!("channel_member_added", channel: channel, actor: current_user, user: @bot.user)
          end
        end
        render json: { success: true, bot: bot_json(@bot) }
      end

      def remove_channel
        membership = @bot.user.channel_memberships.find_by!(channel_id: params[:channel_id])
        ChannelMembership.transaction do
          membership.destroy!
          AuditEvent.record_channel_membership!("channel_member_removed", channel: membership.channel, actor: current_user, user: @bot.user)
        end
        render json: { success: true, bot: bot_json(@bot) }
      end

      private

      def require_owner
        return if current_user.owner_of?(current_organization)

        render json: { success: false, errors: [ "Only organization admins can manage bots" ] }, status: :forbidden
      end

      def set_bot
        @bot = current_organization.bots.active.find(params[:id])
      end

      def bot_params
        params.fetch(:bot, {}).permit(:name, :avatar)
      end

      def valid_avatar?(avatar)
        avatar.respond_to?(:content_type) && avatar.content_type.to_s.start_with?("image/") && avatar.size <= AVATAR_MAX_SIZE
      end

      def attach_avatar(bot, avatar)
        ActiveStorageUploadService.new(
          record: bot.user,
          attachment_name: :photo,
          file: avatar,
          max_size: AVATAR_MAX_SIZE,
          allowed_content_types: [ "image/*" ],
          key_prefix: "users/#{bot.user.id}",
          key_folder: "photos",
          wait_for_upload: true
        ).upload
      rescue ActiveStorageUploadService::ValidationError, ActiveStorageUploadService::UploadError => e
        # The bot works without one; the owner can't fix it now anyway
        Rails.logger.error "Failed to upload a bot avatar: #{e.message}"
      end

      def bot_json(bot)
        photo = bot.user.photo
        {
          id: bot.id,
          name: bot.name,
          user_id: bot.user_id,
          token_prefix: bot.token_prefix,
          photo_url: photo.attached? ? PresignedUrlService.generate_for_user_photo(user: bot.user)&.dig(:url) : nil,
          channels: bot.channels.order(:name).map { |channel| { id: channel.id, name: channel.name } },
          created_by: { id: bot.created_by.id, name: bot.created_by.name },
          created_at: bot.created_at.iso8601,
          last_used_at: bot.last_used_at&.iso8601
        }
      end
    end
  end
end
