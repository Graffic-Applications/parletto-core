# Active Storage's direct upload (POST /rails/active_storage/direct_uploads),
# in place of Rails' own controller, which creates a blob for anyone. The app
# doesn't use it (the composer posts to FilesController), but the route is
# there, so it takes a signed-in member of the current organization, the
# usual size limit and the host's UploadPolicy (PCORE-703), asked with the
# size and type the client declares. The file itself then goes to the
# storage service with the signed URL this answers, as with Rails'.
class DirectUploadsController < ApplicationController
  before_action :require_login
  before_action :require_organization
  before_action :require_organization_membership

  def create
    args = blob_args
    if args[:byte_size].to_i > ApplicationConstants::MAX_FILE_SIZE
      return render json: { success: false, errors: [ OrganizationFileUpload.too_large_error ] }, status: :unprocessable_entity
    end

    UploadPolicy.check!(organization: current_organization, user: current_user, byte_size: args[:byte_size],
      content_type: args[:content_type], kind: :direct_upload)

    blob = ActiveStorage::Blob.create_before_direct_upload!(**args)
    render json: direct_upload_json(blob)
  end

  private

  # As ActiveStorage::DirectUploadsController
  def blob_args
    params.expect(blob: [ :filename, :byte_size, :checksum, :content_type, metadata: {} ]).to_h.symbolize_keys
  end

  def direct_upload_json(blob)
    blob.as_json(root: false, methods: :signed_id).merge(direct_upload: {
      url: blob.service_url_for_direct_upload,
      headers: blob.service_headers_for_direct_upload
    })
  end
end
