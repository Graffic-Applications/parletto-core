module Api
  module V1
    # Custom emoji of the current organization (PCORE-239). Every member lists
    # them, to show :name: in messages and reactions and to pick them; only
    # owners, shown as admins, add and delete them.
    class CustomEmojisController < BaseController
      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :require_owner, only: [ :create, :destroy ]

      def index
        emojis = current_organization.custom_emojis.includes(:created_by, image_attachment: :blob).order(:name)
        render json: { success: true, custom_emojis: emojis.map { |emoji| emoji_json(emoji) } }
      end

      # POST multipart with name and image: a PNG, GIF or WebP of at most 256 KB.
      # The name is checked first, so a taken name doesn't upload anything.
      def create
        emoji = current_organization.custom_emojis.build(name: params[:name], created_by: current_user)
        emoji.validate!

        image = params[:image]
        error = image_error(image)
        return render json: { errors: [ error ] }, status: :unprocessable_entity if error

        emoji.save!
        begin
          ActiveStorageUploadService.new(
            record: emoji,
            attachment_name: :image,
            file: image,
            max_size: CustomEmoji::MAX_IMAGE_SIZE,
            allowed_content_types: CustomEmoji::IMAGE_CONTENT_TYPES,
            key_prefix: "organizations/#{current_organization.id}",
            # The icons folder: served to members only, like the organization icon
            key_folder: "icons",
            key_suffix: "emoji-#{SecureRandom.alphanumeric(28)}"
          ).upload
        rescue ActiveStorageUploadService::UploadError => e
          emoji.destroy
          Rails.logger.error "Failed to upload custom emoji: #{e.message}"
          return render json: { errors: [ "Failed to upload the image" ] }, status: :unprocessable_entity
        end

        render json: { success: true, custom_emoji: emoji_json(emoji) }, status: :created
      rescue ActiveRecord::RecordNotUnique
        render json: { errors: [ "Name is already used by another emoji" ] }, status: :unprocessable_entity
      end

      # Messages and reactions that used it show :name: as text from now on
      def destroy
        current_organization.custom_emojis.find(params[:id]).destroy!
        render json: { success: true }
      end

      private

      def require_owner
        return if current_user.owner_of?(current_organization)

        render json: { success: false, errors: [ "Only organization admins can manage custom emoji" ] }, status: :forbidden
      end

      def image_error(image)
        return "Choose an image" unless image.respond_to?(:read) && image.respond_to?(:content_type)
        return "The image must be 256 KB or smaller" if image.size > CustomEmoji::MAX_IMAGE_SIZE
        "The image must be a PNG, GIF or WebP" unless CustomEmoji.allowed_image?(image)
      end

      def emoji_json(emoji)
        {
          id: emoji.id,
          name: emoji.name,
          url: emoji.image_url,
          created_by: { id: emoji.created_by.id, name: emoji.created_by.name },
          created_at: emoji.created_at.iso8601
        }
      end
    end
  end
end
