module Api
  module V1
    class FilesController < BaseController
      include OrganizationFileAccess

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :set_organization
      before_action :set_blob, only: [ :destroy, :download ]

      def create
        if params[:file].present?
          blob = ActiveStorage::Blob.create_and_upload!(
            io: params[:file],
            filename: params[:file].original_filename,
            content_type: params[:file].content_type
          )

          url = PresignedUrlService.generate_for_blob(blob: blob)&.dig(:url)

          render json: {
            success: true,
            file: {
              id: blob.id,
              filename: blob.filename.to_s,
              content_type: blob.content_type,
              byte_size: blob.byte_size,
              url: url,
              created_at: blob.created_at.iso8601
            },
            url: url
          }
        else
          render json: { errors: [ "No file provided" ] }, status: :unprocessable_entity
        end
      end

      def destroy
        return not_found unless file_deletable?(@blob)

        @blob.purge
        render json: { success: true }
      end

      def download
        return not_found unless file_readable_by?(@blob, current_user)

        url = @blob.url(expires_in: 1.hour)
        render json: { success: true, url: url }
      end

      private

      def set_organization
        @organization = current_organization
      end

      # Only this organization's files; anything else is a 404 so other
      # organizations' file ids aren't confirmed.
      def set_blob
        @blob = ActiveStorage::Blob.find(params[:id])
        not_found unless organization_file?(@blob, @organization)
      end
    end
  end
end
