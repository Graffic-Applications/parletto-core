require "application_system_test_case"

# PCORE-608: a channel member clicks a document someone else posted and it
# opens. With an assets CDN, the stored URL is the CDN's; a click used to open
# it directly, which in the apps (Custom Tab, Safari sheet) has no CDN cookie
# and showed "Unauthorized". The link now goes through the app.
class ChannelAttachmentOpenTest < ApplicationSystemTestCase
  CDN_HOST = "assets.parletto.invalid".freeze

  def setup
    @created_objects = []
    @user = create_user("attachment-open-uploader@example.com", "Uploader")
    @member = create_user("attachment-open-member@example.com", "Reader")
    @organization = create_organization("Attachment Open Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("attachment-open")
    [ @user, @member ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @channel) }

    blob = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("%PDF-1.4 quarterly plan"), filename: "plan.pdf",
      content_type: "application/pdf", key: "organizations/#{@organization.id}/files/#{SecureRandom.alphanumeric(28)}.pdf")
    @blob = blob
    Message.create!(user: @user, channel: @channel,
      content: %(<div>the plan</div><action-text-attachment sgid="#{blob.attachable_sgid}" content-type="application/pdf" ) +
        %(filename="plan.pdf" filesize="23" url="https://#{CDN_HOST}/#{blob.key}"></action-text-attachment>))
  end

  test "another member clicks a document in the channel and it opens" do
    AssetCookieService.stub(:cdn_host, CDN_HOST) do
      log_in_as(@member)
      visit organization_organization_channel_path(@organization, @channel)

      link = find("figure.attachment--file a.attachment-link", text: "plan.pdf")
      assert_equal "/uploads/#{@blob.key}", URI(link[:href]).path

      opened = window_opened_by { link.click }
      within_window(opened) do
        # /uploads checked the session and sent the browser to the file
        assert_current_path %r{/rails/active_storage/disk/}
        assert_no_text "Unauthorized"
        assert_no_text "Not Found"
      end
    end
  end
end
