module Api
  module V1
    # Custom emoji of the current organization. Every member lists
    # them, to show :name: in messages and reactions and to pick them; only
    # owners, shown as admins, add and delete them. A bot lists its
    # organization's; adding and deleting are a 403 for it.
    #
    # An alias (alias_for "👍" or ":shipit:") is listed with the others. One
    # of a custom emoji has that emoji's url, so a client that doesn't know
    # aliases still shows it as an image.
    class CustomEmojisController < BaseController
      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :require_owner, only: [ :create, :destroy ]

      def index
        emojis = current_organization.custom_emojis
          .includes(:created_by, image_attachment: :blob, alias_target: { image_attachment: :blob }).order(:name)
        render json: { success: true, custom_emojis: emojis.map { |emoji| emoji_json(emoji) } }
      end

      # POST multipart with name and image: a PNG, GIF or WebP of at most 256 KB.
      # The name is checked first, so a taken name doesn't upload anything.
      # With alias_for ("👍" or ":shipit:") instead of an image, it adds an
      # alias.
      def create
        emoji = current_organization.custom_emojis.build(name: params[:name], created_by: current_user)
        return create_alias(emoji) if params.key?(:alias_for)

        emoji.validate!

        image = params[:image]
        error = image_error(image)
        return render json: { errors: [ error ] }, status: :unprocessable_entity if error

        emoji.save!
        begin
          emoji.store_image!(image)
        rescue ActiveStorageUploadService::UploadError => e
          emoji.destroy
          Rails.logger.error "Failed to upload custom emoji: #{e.message}"
          return render json: { errors: [ "Failed to upload the image" ] }, status: :unprocessable_entity
        end

        render json: { success: true, custom_emoji: emoji_json(emoji) }, status: :created
      rescue ActiveRecord::RecordNotUnique
        render json: { errors: [ "Name is already used by another emoji" ] }, status: :unprocessable_entity
      end

      # Messages and reactions that used it show :name: as text from now on,
      # and its aliases are deleted with it
      def destroy
        current_organization.custom_emojis.find(params[:id]).destroy!
        render json: { success: true }
      end

      private

      def create_alias(emoji)
        emoji.alias_for = params[:alias_for]
        emoji.save!
        render json: { success: true, custom_emoji: emoji_json(emoji) }, status: :created
      rescue ActiveRecord::RecordNotUnique
        render json: { errors: [ "Name is already used by another emoji" ] }, status: :unprocessable_entity
      end

      def require_owner
        return if current_user.owner_of?(current_organization)

        render json: { success: false, errors: [ "Only organization admins can manage custom emoji" ] }, status: :forbidden
      end

      def image_error(image)
        return "Choose an image" unless image.respond_to?(:read) && image.respond_to?(:content_type)
        return "The image must be 256 KB or smaller" if image.size > CustomEmoji::MAX_IMAGE_SIZE
        "The image must be a PNG, GIF or WebP" unless CustomEmoji.allowed_image?(image)
      end

      # A guest learns who added an emoji only if they share a channel with
      # them. alias_for is nil for an emoji with an image.
      def emoji_json(emoji)
        creator = emoji.created_by
        {
          id: emoji.id,
          name: emoji.name,
          url: (emoji.alias_target || emoji).image_url,
          alias_for: emoji.alias_for,
          created_by: (user_visible?(creator.id) ? { id: creator.id, name: creator.name } : nil),
          created_at: emoji.created_at.iso8601
        }
      end
    end
  end
end
