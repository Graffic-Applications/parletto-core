require "application_system_test_case"

# PCORE-260: "Download my data" in Settings → About Me downloads the member's
# own data as a JSON file.
class DownloadMyDataTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("download-owner@example.com", "Olive Owner")
    @member = create_user("download-member@example.com", "Bruno Member")
    @organization = create_organization("Download Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = Channel.create!(name: "download-room", kind: :public_channel, organization: @organization, created_by: @user)
    [ @user, @member ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @channel) }
    Message.create!(user: @member, channel: @channel, content: "<div>Bruno's own words</div>")
    Message.create!(user: @user, channel: @channel, content: "<div>Olive's words</div>")

    @download_dir = Dir.mktmpdir("download-my-data")
    page.driver.browser.download_path = @download_dir
  end

  def teardown
    FileUtils.remove_entry(@download_dir) if @download_dir
  end

  test "a member clicks Download my data and gets their JSON file" do
    log_in_as(@member)
    visit user_settings_about_path
    assert_selector "main", style: { transform: "none" }

    within("section", text: "Your data") do
      click_link "Download my data"
    end

    # Named after the date in the request's time zone
    pattern = File.join(@download_dir, "parletto-my-data-*.json")
    Timeout.timeout(Capybara.default_max_wait_time) { sleep 0.1 while Dir.glob(pattern).empty? }
    file = Dir.glob(pattern).sole
    data = JSON.parse(File.read(file))

    assert_equal "Bruno Member", data["profile"]["name"]
    assert_equal [ "Bruno's own words" ], data["organizations"].sole["messages"].map { |message| message["body"] }
    refute_includes File.read(file), "Olive's words"
  end
end
