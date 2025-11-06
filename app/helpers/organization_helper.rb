module OrganizationHelper
  # Generate presigned URL for organization icon
  #
  # @param organization [Organization] The organization to generate icon URL for
  # @return [String, nil] The presigned URL or nil if organization has no icon
  def organization_icon_url(organization)
    return nil unless organization&.icon&.attached?

    result = PresignedUrlService.generate_for_organization_icon(organization: organization)
    result&.dig(:url)
  end
end
