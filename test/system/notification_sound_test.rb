require "application_system_test_case"

# A message that notifies the user plays the notification sound in a
# desktop/web tab, like Slack's (PCORE-846): a DM in a background tab does,
# the user's own message doesn't, and turning off "Play a sound for
# notifications" in Settings → Notifications silences it. The page records
# each play() of an audio element; the tab is made hidden by overriding
# document.visibilityState.
class NotificationSoundTest < ApplicationSystemTestCase
  SOUND = "/sounds/notification.mp3"

  def setup
    @created_objects = []
    @sender = @user = create_user("sound-sender@example.com", "Ada Sender")
    @organization = create_organization("Sound Org")
    @user = create_user("sound-member@example.com", "Bea Browser")
    OrganizationMembership.create!(user: @user, organization: @organization, role: "member")
    @dm = Channel.find_or_create_dm([ @sender.id, @user.id ], @organization)
    @created_objects << @dm

    @recorder = page.driver.browser.execute_cdp("Page.addScriptToEvaluateOnNewDocument", source: <<~JS)["identifier"]
      window.__plays = [];
      window.__hidden = false;
      Object.defineProperty(document, "visibilityState", {
        configurable: true, get: () => (window.__hidden ? "hidden" : "visible"),
      });
      HTMLMediaElement.prototype.play = function () {
        window.__plays.push(new URL(this.src).pathname);
        return Promise.resolve();
      };
    JS
  end

  def teardown
    page.driver.browser.execute_cdp("Page.removeScriptToEvaluateOnNewDocument", identifier: @recorder) if @recorder
    super
  end

  test "a DM in a background tab plays the sound, the user's own message doesn't" do
    log_in_as(@user)
    await_cable_subscription { visit organization_path(@organization) }
    assert_selector "nav[aria-label='Channels and direct messages'] a", text: "General"
    execute_script("window.__hidden = true")

    post("Mine, from my phone", user: @user)
    post("Got a minute?")

    assert_plays [ SOUND ]
    sleep 0.5
    assert_equal [ SOUND ], plays
  end

  test "the chime is served as audio" do
    log_in_as(@user)
    visit organization_path(@organization)

    response = evaluate_async_script(<<~JS, SOUND)
      const [url, done] = arguments;
      fetch(url).then((r) => done([r.status, r.headers.get("content-type")]));
    JS
    assert_equal 200, response[0]
    assert_equal "audio/mpeg", response[1]
  end

  test "Settings turns the sound off and back on, and Preview plays it" do
    log_in_as(@user)
    await_cable_subscription { visit "/user/settings/notifications" }

    sound = find_field("Play a sound for notifications")
    assert sound.checked?
    click_button "Preview"
    assert_plays [ SOUND ]

    sound.uncheck
    assert_text "Notifications won't play a sound"
    assert_equal false, @user.reload.notification_sound

    execute_script("window.__hidden = true")
    post("Quiet please")
    sleep 1
    assert_equal [ SOUND ], plays

    execute_script("window.__hidden = false")
    find_field("Play a sound for notifications").check
    assert_text "Notifications will play a sound"
    assert_equal true, @user.reload.notification_sound

    execute_script("window.__hidden = true")
    post("Loud again")
    assert_plays [ SOUND, SOUND ]
  end

  private

  def post(text, user: @sender)
    MessageCreationService.create(params: { content: "<div>#{text}</div>" },
      user: user, channel: @dm, organization: @organization)
  end

  def plays
    evaluate_script("window.__plays")
  end

  def assert_plays(expected)
    deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + Capybara.default_max_wait_time
    until plays == expected
      flunk "Expected plays #{expected.inspect}; got #{plays.inspect}" if Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
      sleep 0.1
    end
  end
end
