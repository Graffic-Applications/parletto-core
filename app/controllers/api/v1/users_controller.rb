module Api
  module V1
    class UsersController < BaseController
      include CurrentPasswordConfirmation

      # JSON bodies are flat. The default wrapper only picks up columns, so
      # name the virtual password attributes too.
      wrap_parameters :user, include: %i[name display_name email description show_link_previews presence_visible away_digest_enabled theme time_format skin_tone notification_sound notification_previews message_display convert_emoticons quick_reactions time_zone title pronouns status_emoji status_text status_expires_at notifications_paused_until notification_schedule_days notification_schedule_start_minute notification_schedule_end_minute notification_schedule_hours password password_confirmation]

      before_action :require_login, only: [ :current, :update, :upload_photo, :destroy, :record_recent_emoji ]
      # The account itself, read by every page and edited in Settings → About Me
      skip_before_action :require_two_factor_setup

      def current
        render json: { user: user_json(current_user) }
      end

      def update
        attributes = user_params
        if credential_change?(attributes) && !current_password_confirmed?
          return render json: { errors: [ CURRENT_PASSWORD_INCORRECT ] }, status: :unprocessable_entity
        end

        if update_current_user(attributes)
          password_changed = attributes[:password].present?
          sign_out_other_sessions if password_changed
          render json: { success: true, user: user_json(current_user), password_changed: password_changed }
        else
          render json: { errors: current_user.errors.full_messages }, status: :unprocessable_entity
        end
      end

      # "Delete account": anonymizes the user rather than destroying the row,
      # so their messages stay in the conversations. See User#anonymize!.
      def destroy
        unless current_password_confirmed?
          return render json: { errors: [ CURRENT_PASSWORD_INCORRECT ] }, status: :unprocessable_entity
        end

        current_user.anonymize!
        Current.session = nil
        cookies.delete(:session_id)
        AssetCookieService.delete_cookie(cookies)
        reset_session
        flash[:notice] = "Your account has been deleted."
        render json: { success: true, redirect_url: login_path }
      rescue User::SoleOwnerError => e
        render json: { errors: [ e.message ] }, status: :unprocessable_entity
      end

      def upload_photo
        if params[:photo].blank?
          return render json: { errors: [ "No photo provided" ] }, status: :unprocessable_entity
        end

        service = ActiveStorageUploadService.new(
          record: current_user,
          attachment_name: :photo,
          file: params[:photo],
          max_size: 5.megabytes,
          allowed_content_types: [ "image/*" ],
          key_prefix: "users/#{current_user.id}",
          key_folder: "photos",
          generate_url: true,
          url_service: PresignedUrlService,
          wait_for_upload: true
        )

        result = service.upload

        render json: { success: true, photo_url: result[:url] }
      rescue ActiveStorageUploadService::ValidationError => e
        render json: { errors: [ e.message ] }, status: :unprocessable_entity
      rescue ActiveStorageUploadService::UploadError => e
        Rails.logger.error "Failed to upload photo: #{e.message}"
        Rails.logger.error e.backtrace.join("\n")
        render json: { errors: [ e.message ] }, status: :unprocessable_entity
      end

      # An emoji picked in the composer's picker goes first in the quick
      # reactions, as a reaction does (MessagesController#reactions)
      def record_recent_emoji
        unless current_user.record_recent_emoji!(params[:emoji])
          return render json: { errors: [ "Emoji is required" ] }, status: :unprocessable_entity
        end

        render json: { recent_emoji: current_user.recent_emoji }
      end

      private

      def user_params
        attributes = params.require(:user).permit(:name, :display_name, :email, :description, :show_link_previews, :presence_visible, :away_digest_enabled, :theme, :time_format, :skin_tone, :notification_sound, :notification_previews, :message_display, :convert_emoticons, :time_zone, :title, :pronouns, :status_emoji, :status_text, :status_expires_at, :notifications_paused_until, :notification_schedule_days, :notification_schedule_start_minute, :notification_schedule_end_minute, :password, :password_confirmation, notification_schedule_hours: %i[day start_minute end_minute])
        # Taken as sent, so the model can refuse a string or a hash instead
        # of permit dropping it: an array of emoji, or null for "Most recent"
        if params[:user].key?(:quick_reactions)
          attributes[:quick_reactions] = plain_param(params[:user][:quick_reactions])
        end
        attributes
      end

      # A parameter as plain Ruby: hashes, arrays and scalars
      def plain_param(value)
        case value
        when ActionController::Parameters then value.to_unsafe_h
        when Array then value.map { |item| plain_param(item) }
        else value
        end
      end

      def user_json(user)
        # An expired status reads as none
        status = user.custom_status
        {
          id: user.id,
          name: user.name,
          # Slack's display name (PCORE-981), null unless set; shown_name is the
          # one next to their messages: it, or else the full name
          display_name: user.display_name,
          shown_name: user.shown_name,
          email: user.email,
          description: user.description,
          show_link_previews: user.show_link_previews,
          presence_visible: user.presence_visible,
          # The away email about unread DMs and mentions (AwayDigest)
          away_digest_enabled: user.away_digest_enabled,
          # False when the server has no SMTP, so the away email is never sent
          mail_configured: ApplicationMailer.configured?,
          theme: user.theme,
          # "12h", "24h" or nil (the device's locale)
          time_format: user.time_format,
          # A tone code ("1f3fb" to "1f3ff") or "neutral": every picker and the
          # quick reactions use it
          skin_tone: user.skin_tone || User::SKIN_TONE_NEUTRAL,
          # A desktop/web tab plays a sound for a message that notifies (PCORE-846):
          # on unless turned off
          notification_sound: user.notification_sound != false,
          # "Include a preview of the message in each notification" (PCORE-976):
          # off, pushes and in-app notifications leave out the text
          notification_previews: user.notification_previews,
          # "clean" (the default) or "compact": no avatars, the name inline (PCORE-864)
          message_display: user.message_display || User::MESSAGE_DISPLAY_DEFAULT,
          # The composer turns ":)" into 🙂 (PCORE-865): on unless turned off
          convert_emoticons: user.convert_emoticons != false,
          # The one-click reactions the user chose, or null for the most recent
          # ones (PCORE-866)
          quick_reactions: user.quick_reactions,
          time_zone: user.time_zone,
          title: user.title,
          pronouns: user.pronouns,
          status_emoji: status&.dig(:emoji),
          status_text: status&.dig(:text),
          status_expires_at: status&.dig(:expires_at),
          # An expired pause reads as none
          notifications_paused_until: user.notifications_paused_until_active&.iso8601,
          # Notification schedule: days Monday bit 0, minutes from local
          # midnight in time_zone. paused_by_schedule: the pause above is
          # the schedule's; closes_at is when to ask again for the pause the
          # window's end starts.
          notifications_paused_by_schedule: user.notifications_paused_by_schedule?,
          notification_schedule_days: user.notification_schedule_days,
          notification_schedule_start_minute: user.notification_schedule_start_minute,
          notification_schedule_end_minute: user.notification_schedule_end_minute,
          notification_schedule_hours: user.notification_schedule_hours,
          notification_schedule_closes_at: user.notification_schedule_closes_at&.iso8601,
          # Highlighted in messages
          notification_keywords: user.notification_keywords.order(:keyword).pluck(:keyword),
          # Newest first: the quick reactions, the same on every device
          recent_emoji: Array(user.recent_emoji),
          # Two-factor sign-in
          two_factor_enabled: user.two_factor_enabled?,
          recovery_codes_remaining: user.recovery_codes_remaining,
          can_create_organization: SignupPolicy.can_create_organization?(user),
          photo_url: user.photo.attached? ? PresignedUrlService.generate_for_user_photo(user: user)&.dig(:url) : nil,
          created_at: user.created_at.iso8601,
          updated_at: user.updated_at.iso8601
        }
      end
    end
  end
end
