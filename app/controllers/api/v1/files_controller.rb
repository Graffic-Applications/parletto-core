module Api
  module V1
    class FilesController < BaseController
      before_action :require_login
      before_action :require_organization
      before_action :set_organization

      def create
        if params[:file].present?
          blob = ActiveStorage::Blob.create_and_upload!(
            io: params[:file],
            filename: params[:file].original_filename,
            content_type: params[:file].content_type
          )
          
          url = PresignedUrlService.generate_for_file(blob: blob)&.dig(:url)
          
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
          render json: { errors: ["No file provided"] }, status: :unprocessable_entity
        end
      end

      def destroy
        blob = ActiveStorage::Blob.find(params[:id])
        blob.purge
        render json: { success: true }
      end

      def download
        blob = ActiveStorage::Blob.find(params[:id])
        url = blob.url(expires_in: 1.hour)
        render json: { success: true, url: url }
      end

      private

      def set_organization
        @organization = current_organization
      end
    end
  end
end

