require "application_system_test_case"

# A member opens Files from the sidebar, sees the files shared in their
# channels (not those of a private channel they aren't in), narrows the list
# to images and jumps to the message a file was shared in.
class FilesBrowserSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("files-system-me@example.com", "Fran Files")
    @organization = create_organization("Files Org")
    @other = create_user("files-system-other@example.com", "Olu Other")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("design")
    [ @user, @other ].each { |user| ChannelMembership.create!(user: user, channel: @channel) }
    closed = Channel.create!(name: "leadership", kind: :private_channel, organization: @organization, created_by: @other)
    ChannelMembership.create!(user: @other, channel: closed)

    @photo_message = share(@channel, "mockup.png", "image/png", text: "The new mockup")
    share(@channel, "spec.pdf", "application/pdf", text: "And the spec")
    share(closed, "salaries.pdf", "application/pdf", text: "Do not share")
    log_in_as(@user)
  end

  def share(channel, filename, content_type, text:)
    blob = ActiveStorage::Blob.create_and_upload!(io: file_fixture_io(content_type), filename: filename,
      content_type: content_type, key: "organizations/#{@organization.id}/files/#{SecureRandom.alphanumeric(28)}")
    Message.create!(user: @other, channel: channel,
      content: %(<div>#{text}</div><action-text-attachment sgid="#{blob.attachable_sgid}"></action-text-attachment>))
  end

  # A real 1×1 PNG, so the thumbnail loads
  def file_fixture_io(content_type)
    return StringIO.new("%PDF-1.4 spec") unless content_type == "image/png"

    StringIO.new(Base64.decode64("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="))
  end

  def files_link
    find("nav[aria-label='Channels and direct messages'] a[href='#{organization_files_path(@organization)}']")
  end

  test "a member browses the files of their channels, filters to images and jumps to the message" do
    visit organization_organization_home_path(@organization)
    # The desktop pane slides in after a page load; wait before clicking
    assert_selector "main", style: { transform: "none" }
    files_link.click
    assert_current_path organization_files_path(@organization)

    assert_selector "[data-file-row]", count: 2
    rows = all("[data-file-row]")
    assert_text "spec.pdf"
    within(rows.first) do
      assert_text "spec.pdf"
      assert_text "Olu Other"
      assert_text "#design"
    end
    within(rows.last) { assert_selector "img" }
    assert_no_text "salaries.pdf"

    find("select[aria-label='Type']").select("Images")
    assert_selector "[data-file-row]", count: 1
    # The image opens in the app's viewer, not a new tab
    within("[data-file-row]") { click_button "mockup.png" }
    assert_selector "[data-image-viewer-card] img[src*='/uploads/']"
    assert_equal 1, windows.size
    find("button[aria-label='Close']").click
    assert_no_selector "[data-image-viewer-card]"

    within("[data-file-row]") do
      assert_text "mockup.png"
      click_link "#design"
    end

    assert_current_path "#{organization_organization_channel_path(@organization, @channel)}?message=#{@photo_message.id}"
    assert_text "The new mockup"
  end
end
