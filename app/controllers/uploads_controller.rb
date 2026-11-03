# Serves uploaded files (attachments, organization icons, user photos) when there
# is no assets CDN (asset_cookie.cdn_host unset) or files live on local disk.
# This is the self-host path; with R2 + the asset Worker, files are served from
# the CDN instead (see PresignedUrlService).
#
# GET /uploads/*key, where key is the blob key stored in the database, e.g.
#   /uploads/organizations/1/files/abc.png
#   /uploads/organizations/1/icons/abc
#   /uploads/users/8/photos/abc
#
# Authorization:
#   - organization files and icons: the current user must be a member of that organization
#   - organization files embedded in a message (or an earlier version of one): the
#     current user must also be a member of that message's channel
#   - user photos: the current user is that user or shares an organization with
#     them, or the user is a bot of one of the current user's organizations (PCORE-254)
# Anything else, or a missing file, is a 404 so file existence isn't revealed.
class UploadsController < ApplicationController
  include ActiveStorage::SetCurrent
  include OrganizationFileAccess

  # Signed-out requests get a plain 404 below instead of the login redirect.
  allow_unauthenticated_access
  skip_before_action :load_channels_for_sidebar, :load_organizations_for_sidebar, :set_current_organization,
    :require_two_factor_setup

  ORGANIZATION_KEY = %r{\Aorganizations/(\d+)/(?:files|icons)/[^/]+\z}
  ORGANIZATION_FILE_KEY = %r{\Aorganizations/\d+/files/}
  USER_PHOTO_KEY = %r{\Ausers/(\d+)/photos/[^/]+\z}

  def show
    return head(:not_found) unless logged_in?

    key = params[:key].to_s
    return head(:not_found) unless authorized_key?(key)

    blob = ActiveStorage::Blob.find_by(key: key)
    return head(:not_found) unless blob
    return head(:not_found) if blob.key.match?(ORGANIZATION_FILE_KEY) && !file_readable_by?(blob, current_user)

    storage_key = PresignedUrlService.storage_key_for(blob)
    return head(:not_found) unless blob.service.exist?(storage_key)

    redirect_to service_url(blob, storage_key), allow_other_host: true
  end

  private

  def authorized_key?(key)
    if (match = key.match(ORGANIZATION_KEY))
      organization = current_user.organizations.find_by(id: match[1].to_i)
      # Not until two-factor sign-in is on, if the organization requires it (PCORE-276)
      organization.present? && !current_user.two_factor_missing_for?(organization)
    elsif (match = key.match(USER_PHOTO_KEY))
      user_id = match[1].to_i
      organization_ids = current_user.organization_memberships.select(:organization_id)
      user_id == current_user.id ||
        OrganizationMembership.where(user_id: user_id, organization_id: organization_ids).exists? ||
        Bot.where(user_id: user_id, organization_id: organization_ids).exists?
    else
      false
    end
  end

  # Short-lived signed URL from the storage service. Disk service URLs point back at
  # this app (ActiveStorage::DiskController, which supports Range requests for video),
  # so keep only the path to stay on whatever host and scheme the browser used.
  def service_url(blob, storage_key)
    url = blob.service.url(
      storage_key,
      expires_in: 5.minutes,
      filename: blob.filename,
      disposition: disposition_for(blob),
      content_type: content_type_for(blob)
    )
    blob.service.is_a?(ActiveStorage::Service::DiskService) ? URI(url).request_uri : url
  end

  # Same rules as ActiveStorage::Blob#url: only safe types are shown inline,
  # anything that a browser could execute (HTML, SVG, ...) is downloaded.
  def disposition_for(blob)
    if ActiveStorage.content_types_allowed_inline.include?(blob.content_type) &&
        !ActiveStorage.content_types_to_serve_as_binary.include?(blob.content_type)
      :inline
    else
      :attachment
    end
  end

  def content_type_for(blob)
    if ActiveStorage.content_types_to_serve_as_binary.include?(blob.content_type)
      ActiveStorage.binary_content_type
    else
      blob.content_type
    end
  end
end
