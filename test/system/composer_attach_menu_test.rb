require "application_system_test_case"

# PCORE-618: on Android the attach button opened the Files app. On a touch
# screen it now opens a menu: Photos & videos (the Android Photo Picker),
# Camera and File. A mouse keeps Trix's plain file dialog. A picked GIF is
# sent as it is, so it keeps animating.
class ComposerAttachMenuTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze
  ATTACH = "trix-toolbar .trix-button--icon-attach".freeze
  MENU = "[role='menu'][aria-label='Attach']".freeze

  def setup
    @created_objects = []
    @user = create_user("attach-menu@example.com", "Attach Menu")
    @organization = create_organization("Attach Menu Org")
    @channel = create_channel("attach-menu")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
  end

  test "on a touch screen a GIF picked from Photos & videos is sent as it is" do
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    open_channel
    assert evaluate_script("matchMedia('(pointer: coarse)').matches")

    find(ATTACH).click
    within(MENU) do
      # Record video clip (PCORE-893) has no room in a phone's toolbar
      assert_equal [ "Photos & videos", "Camera", "Record video clip", "File" ], all("[role='menuitem']").map(&:text)
      find("[role='menuitem']", text: "Photos & videos").click
    end
    assert_no_selector MENU

    media = find("input[data-attach-input='media']", visible: false)
    assert_equal "image/*,video/*", media[:accept]
    media.attach_file(file_fixture("tiny.gif"), make_visible: true)

    assert_selector "#{COMPOSER} figure.attachment--preview[data-trix-attachment*='data-trix-blob-id']"
    find(COMPOSER).send_keys(:enter)
    assert_no_selector "#{COMPOSER} figure"
    message = nil
    wait_until { (message = @channel.messages.order(:id).last) && message.content.embeds.any? }
    blob = message.content.embeds.sole.blob
    assert_equal "image/gif", blob.content_type
    assert_equal file_fixture("tiny.gif").binread, blob.download
  end

  test "with a mouse the attach button opens Trix's file dialog, no menu" do
    open_channel
    assert_not evaluate_script("matchMedia('(pointer: coarse)').matches")

    find(ATTACH).click
    # Trix's own input, which it adds to the body and clicks
    assert_selector "body > input[type='file'][multiple]:not([accept])", visible: false
    assert_no_selector MENU
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def open_channel
    visit organization_organization_channel_path(@organization, @channel)
    # A touch screen doesn't focus the composer on open (PCORE-682)
    assert_selector COMPOSER
    assert_selector "main", style: { transform: "none" }
  end

  def wait_until(timeout: 10)
    deadline = Time.current + timeout
    until yield
      flunk "timed out waiting" if Time.current > deadline
      sleep 0.1
    end
  end
end
