require "application_system_test_case"

# PCORE-906: a message's video has the voice clips' speed button (PCORE-883)
# over its top-right corner, clear of the native controls. 1× → 1.5× → 2×,
# set on the <video>, one speed on this device shared with the voice clips
# and kept across a reload. On a desktop and on a 390px phone, where the
# native controls have no speed of their own.
class VideoSpeedTest < ApplicationSystemTestCase
  ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36".freeze
  PILL = "[data-video-speed]".freeze

  def setup
    @created_objects = []
    @user = create_user("video-speed@example.com", "Vida Speed")
    @organization = create_organization("Video Speed Org")
    @channel = Channel.create!(name: "video-speed", kind: :private_channel,
      organization: @organization, created_by: @user)
    ChannelMembership.create!(user: @user, channel: @channel)
    @voice_message = share("Voice clip 2026-12-30 at 09.00.00.webm", "audio/webm", text: "Listen")
    @video_message = share("demo.mp4", "video/mp4", text: "Watch")
  end

  # The base resets the window, touch and network, not the user agent
  def teardown
    cdp("Emulation.setUserAgentOverride", userAgent: "")
  end

  test "on a desktop the video's speed button sets its rate, kept on a reload and shared with voice clips" do
    log_in_as(@user)
    check_speed_button
  end

  test "on a phone the speed button is a finger's size and clear of the native controls" do
    cdp("Emulation.setUserAgentOverride", userAgent: ANDROID_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
    log_in_as(@user)
    check_speed_button(phone: true)
  end

  private

  def check_speed_button(phone: false)
    visit organization_organization_channel_path(@organization, @channel)
    video = "[data-message-id='#{@video_message.id}'] video"
    pill = "[data-message-id='#{@video_message.id}'] #{PILL}"
    voice_speed = "[data-message-id='#{@voice_message.id}'] [data-voice-clip-speed]"
    assert_selector pill, text: "1×"
    assert_selector voice_speed, text: "1×"
    assert evaluate_script("document.querySelector(#{video.to_json}).controls"), "native controls stay"

    # Over the video's top-right corner, in its top half: the native play
    # button sits in the middle and the seek bar along the bottom
    box, frame = evaluate_script(<<~JS)
      (() => {
        const r = (el) => { const b = el.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; };
        return [r(document.querySelector(#{pill.to_json})), r(document.querySelector(#{video.to_json}))];
      })()
    JS
    left, top, right, bottom = box
    v_left, v_top, v_right, v_bottom = frame
    assert_operator right, :<=, v_right, "inside the video: #{box} in #{frame}"
    assert_operator v_right - right, :<, 12, "at its right edge: #{box} in #{frame}"
    assert_operator top - v_top, :<, 12, "at its top edge: #{box} in #{frame}"
    assert_operator top, :>=, v_top
    assert_operator bottom, :<, (v_top + v_bottom) / 2, "clear of the play button and seek bar: #{box} in #{frame}"
    assert_operator left, :>, v_left
    assert_operator bottom - top, :>=, 40, "a finger's height: #{box}" if phone

    find(pill).click
    assert_selector "#{pill}[aria-label='Playback speed, 1.5×']", text: "1.5×"
    assert_equal 1.5, evaluate_script("document.querySelector(#{video.to_json}).playbackRate")
    assert_equal "1.5", evaluate_script("localStorage.getItem('parletto:audio-speed')")
    # One speed on this device: the voice clip follows
    assert_selector voice_speed, text: "1.5×"

    visit organization_organization_channel_path(@organization, @channel)
    assert_selector pill, text: "1.5×"
    assert_selector voice_speed, text: "1.5×"
    assert_equal 1.5, evaluate_script("document.querySelector(#{video.to_json}).playbackRate")
  end

  def share(filename, content_type, text:)
    blob = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("not really #{filename}"), filename: filename,
      content_type: content_type, key: "organizations/#{@organization.id}/files/#{SecureRandom.alphanumeric(28)}")
    Message.create!(user: @user, channel: @channel,
      content: %(<div>#{text}</div><action-text-attachment sgid="#{blob.attachable_sgid}"></action-text-attachment>))
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end
end
