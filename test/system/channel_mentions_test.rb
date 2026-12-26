require "application_system_test_case"

# A channel's mention suggestions list the people first, with their photos,
# then @channel and @here; the first person is preselected, so one Enter or
# a stray tap doesn't notify everyone (PCORE-763). Picking @channel posts a
# highlighted mention of every member.
class ChannelMentionsTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze
  LIST = "[role='listbox'][aria-label='Mention suggestions']".freeze

  def setup
    @created_objects = []
    @user = create_user("channel-mention-system@example.com", "Channel Mention Author")
    @other = create_user("channel-mention-other@example.com", "Mention Other")
    @organization = create_organization("Channel Mention Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("mention-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "picking @channel from the suggestions posts a highlighted mention of every member" do
    visit organization_organization_channel_path(@organization, @channel)
    # The desktop channel pane slides in; click the composer once it is still
    assert_selector "main", style: { transform: "none" }

    composer = find("trix-editor[aria-label^='Message']")
    composer.click
    composer.send_keys("Standup ", "@")

    within(LIST) do
      assert_selector "[role='option']", count: 3
      assert_equal [ "Mention Other", "channel", "here" ], option_labels
      assert_selector "[role='option'][aria-selected='true']", text: "Mention Other"
      assert_text "Notify everyone in this channel"
      assert_text "Notify everyone online"
      find("[role='option'][data-mention-keyword='channel']").click
    end
    assert_no_selector "[role='listbox']"

    composer.send_keys("now", :enter)

    within("#messages") do
      assert_selector "span.mention[data-mention-keyword='channel']", text: "@channel"
      assert_text "now"
    end
    message = @channel.messages.where(user: @user).last
    assert_equal [ @other.id ], message.mentions.pluck(:user_id)
  end

  test "on a phone the people come first with their photos, and Enter picks the first person" do
    @other.photo.attach(io: file_fixture("avatar.png").open, filename: "avatar.png", content_type: "image/png",
                        key: "users/#{@other.id}/photos/#{SecureRandom.hex(8)}")
    # No photo: their initial
    zoe = create_user("channel-mention-zoe@example.com", "Zoe Zhang")
    OrganizationMembership.create!(user: zoe, organization: @organization, role: "member")
    ChannelMembership.find_or_create_by!(user: zoe, channel: @channel)
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
    visit organization_organization_channel_path(@organization, @channel)
    # The list is placed from the composer: type once the channel has slid in
    assert_selector "main", style: { transform: "none" }

    composer = find("trix-editor[aria-label^='Message']")
    composer.click
    composer.send_keys("Hi ", "@")

    within(LIST) do
      assert_selector "[role='option']", count: 4
      assert_equal [ "Mention Other", "Zoe Zhang", "channel", "here" ], option_labels
      assert_selector "[role='option'] [aria-hidden='true']", exact_text: "Z"
      first_person = find("[role='option'][aria-selected='true']", text: "Mention Other")
      photo = first_person.find("img", visible: :all)
      Timeout.timeout(Capybara.default_max_wait_time) do
        sleep 0.05 until evaluate_script("arguments[0].complete && arguments[0].naturalWidth > 0", photo)
      end
      # The keywords have an icon in the same place
      assert_selector "[role='option'][data-mention-keyword='channel'] svg"
    end
    save_screenshot_if_requested("mention-list-phone")

    # Typing a keyword's start still puts it first
    composer.send_keys("cha")
    within(LIST) { assert_selector "[role='option'][aria-selected='true'][data-mention-keyword='channel']" }
    3.times { composer.send_keys(:backspace) }
    within(LIST) { assert_selector "[role='option'][aria-selected='true']", text: "Mention Other" }

    composer.send_keys(:enter)
    assert_no_selector "[role='listbox']"
    find("button[aria-label='Send message']").click

    within("#messages") { assert_selector "span.mention", text: "@Mention Other" }
    assert_no_selector "span.mention[data-mention-keyword]"
    message = @channel.messages.where(user: @user).last
    assert_equal [ @other.id ], message.mentions.pluck(:user_id)
  end

  private

  # Each option's keyword, or its text without the avatar's initial
  def option_labels
    evaluate_script(<<~JS)
      Array.from(document.querySelectorAll("#{LIST} [role='option']")).map((option) => {
        if (option.dataset.mentionKeyword) return option.dataset.mentionKeyword;
        const copy = option.cloneNode(true);
        copy.querySelectorAll("[aria-hidden='true']").forEach((node) => node.remove());
        return copy.textContent.trim();
      })
    JS
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def save_screenshot_if_requested(name)
    return unless (dir = ENV["SCREENSHOT_DIR"])

    FileUtils.mkdir_p(dir)
    page.save_screenshot(File.join(dir, "#{name}.png"))
  end
end
