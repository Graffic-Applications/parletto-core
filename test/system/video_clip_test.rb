require "application_system_test_case"

# PCORE-893: the composer's camera button records a video clip and sends it
# as a video attachment, through the same upload as a picked video. The
# browser's real MediaRecorder records; only the camera is stubbed, with a
# canvas's stream and an oscillator's tone. The message shows the video
# player, and the camera is released once the clip is recorded.
class VideoClipTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze
  CAMERA = "button[aria-label='Record video clip']".freeze
  ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36".freeze

  # getUserMedia answers with a drawn canvas and a tone instead of a camera
  # and microphone; window.fakeCameraTracks keeps them, to check they stop
  def fake_camera(width: 320, height: 240)
    <<~JS
      navigator.mediaDevices.getUserMedia = async () => {
        const canvas = document.createElement("canvas");
        canvas.width = #{width};
        canvas.height = #{height};
        const context2d = canvas.getContext("2d");
        let frame = 0;
        setInterval(() => {
          context2d.fillStyle = `hsl(${(frame += 10) % 360}, 80%, 50%)`;
          context2d.fillRect(0, 0, #{width}, #{height});
        }, 40);
        const video = canvas.captureStream(25);
        const audio = new AudioContext();
        const oscillator = audio.createOscillator();
        const destination = audio.createMediaStreamDestination();
        oscillator.connect(destination);
        oscillator.start();
        const stream = new MediaStream([...video.getVideoTracks(), ...destination.stream.getAudioTracks()]);
        window.fakeCameraTracks = stream.getTracks();
        return stream;
      };
    JS
  end

  def setup
    @created_objects = []
    @user = create_user("video-sender@example.com", "Video Sender")
    @organization = create_organization("Video Clip Org")
    @channel = Channel.create!(name: "video-clips", kind: :private_channel,
      organization: @organization, created_by: @user)
    ChannelMembership.create!(user: @user, channel: @channel)
  end

  # The base resets the window, touch and network, not the user agent
  def teardown
    cdp("Emulation.setUserAgentOverride", userAgent: "")
  end

  test "a recorded clip is reviewed, sent as a video attachment and the camera released" do
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "#{COMPOSER}:focus"
    execute_script(fake_camera)

    find(CAMERA).click
    within("[data-video-recorder]") do
      assert_text "Record video clip"
      assert_selector "[data-video-recorder-preview]"
      find("button[aria-label='Start recording']").click
      assert_selector "[data-video-recording-time]", text: "0:01", wait: 5
      find("button[aria-label='Stop recording']").click
      assert_selector "video[data-video-recorder-review]"
    end
    assert evaluate_script("window.fakeCameraTracks.every((track) => track.readyState === 'ended')"),
      "every track stopped once recorded"
    # The clip says how long it is before it is played (PCORE-904)
    review_duration = loaded_duration("video[data-video-recorder-review]")
    assert_in_delta 1.5, review_duration, 1.0, "the review knows the length: #{review_duration}"

    find("button[aria-label='Send video clip']").click
    assert_no_selector "[data-video-recorder]"

    message = nil
    wait_until { (message = @channel.messages.order(:id).last) && message.content.embeds.any? }
    blob = message.content.embeds.sole.blob
    assert_equal "video/webm", blob.content_type
    assert_match(/\AVideo clip \d{4}-\d{2}-\d{2} at [\d.]+\.webm\z/, blob.filename.to_s)
    assert_operator blob.byte_size, :>, 0
    # The stored file has a Duration, in milliseconds (the default timecode
    # scale), as long as the review said (PCORE-904). This Chrome finishes
    # the file itself; older Chrome's, written without one, is patched
    # (webmDuration.test.ts, on a Chrome recording of that kind).
    assert_in_delta review_duration * 1000, webm_duration_ms(blob.download), 1
    assert blob.key.start_with?("organizations/#{@organization.id}/files/"), "stored like any attachment: #{blob.key}"
    assert_no_selector "#{COMPOSER} figure"
    assert_selector "[data-message-id='#{message.id}'] video", visible: :all
    # The stored file has the Duration too: the message's player shows it
    assert_in_delta review_duration, loaded_duration("[data-message-id='#{message.id}'] video"), 0.01
  end

  # A phone records portrait: the clip in the message is capped at half the
  # screen's height, keeping its shape, letterboxed to 300px so Chrome's
  # controls keep the total time (PCORE-904)
  test "a portrait clip in a message takes at most half a phone's height" do
    cdp("Emulation.setUserAgentOverride", userAgent: ANDROID_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector COMPOSER
    execute_script(fake_camera(width: 720, height: 1280))

    find("trix-toolbar .trix-button--icon-attach").click
    find("[role='menu'][aria-label='Attach'] [role='menuitem']", text: "Record video clip").click
    within("[data-video-recorder]") do
      find("button[aria-label='Start recording']").click
      assert_selector "[data-video-recording-time]", text: "0:01", wait: 5
      find("button[aria-label='Stop recording']").click
      assert_selector "video[data-video-recorder-review]"
    end
    find("button[aria-label='Send video clip']").click
    assert_no_selector "[data-video-recorder]"

    message = nil
    wait_until { (message = @channel.messages.order(:id).last) && message.content.embeds.any? }
    video = "[data-message-id='#{message.id}'] video"
    loaded_duration(video)
    width, height, video_width, video_height, fit = evaluate_script(<<~JS)
      (() => { const v = document.querySelector(#{video.to_json}); const r = v.getBoundingClientRect(); return [r.width, r.height, v.videoWidth, v.videoHeight, getComputedStyle(v).objectFit]; })()
    JS
    assert_equal [ 720, 1280 ], [ video_width, video_height ]
    assert_operator height, :<=, 844 * 0.55, "at most about half the screen: #{width}×#{height}"
    assert_operator height, :>, 300, "not shrunk to nothing: #{width}×#{height}"
    # The picture is 9:16 within the box, letterboxed, not cropped
    assert_equal "contain", fit
    assert_in_delta 300, width, 1, "letterboxed to Chrome's width for the total time: #{width}×#{height}"
  end

  # A phone's toolbar has no room for another button: the attach menu has
  # it, and the sheet fills the screen. Discard turns the camera off.
  test "on a phone the attach menu opens the full-screen recorder, and Discard releases the camera" do
    cdp("Emulation.setUserAgentOverride", userAgent: ANDROID_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector COMPOSER
    execute_script(fake_camera)

    assert_no_selector CAMERA
    find("trix-toolbar .trix-button--icon-attach").click
    find("[role='menu'][aria-label='Attach'] [role='menuitem']", text: "Record video clip").click

    sheet = find("[data-video-recorder]")
    assert_selector "[data-video-recorder-preview]"
    assert_equal [ 390, 844 ], evaluate_script(<<~JS)
      (() => { const r = document.querySelector("[data-video-recorder]").getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })()
    JS
    within(sheet) do
      find("button[aria-label='Start recording']").click
      assert_selector "[data-video-recording-time]", text: "0:01", wait: 5
      find("button[aria-label='Stop recording']").click
      click_button "Discard"
    end
    assert_no_selector "[data-video-recorder]"
    assert evaluate_script("window.fakeCameraTracks.every((track) => track.readyState === 'ended')"),
      "every track stopped"
    assert_no_selector "#{COMPOSER} figure"
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  # The video's duration once its metadata is in, before it is played
  def loaded_duration(selector)
    wait_until { evaluate_script("document.querySelector(#{selector.to_json})?.readyState >= 1") }
    evaluate_script(<<~JS)
      (() => { const v = document.querySelector(#{selector.to_json}); return Number.isFinite(v.duration) && v.currentTime === 0 ? v.duration : String(v.duration); })()
    JS
  end

  # The Segment Info's Duration in a WebM file, walking its elements
  def webm_duration_ms(data)
    data = data.b
    vint = lambda do |at, keep_marker|
      length = 8 - Math.log2(data.getbyte(at)).floor
      bytes = data.byteslice(at, length).bytes
      bytes[0] &= 0xFF >> length unless keep_marker
      [ bytes.inject(0) { |value, byte| (value << 8) | byte }, length ]
    end
    element = lambda do |at|
      id, id_length = vint.call(at, true)
      size, size_length = vint.call(at + id_length, false)
      [ id, at + id_length + size_length, size ]
    end
    _, start, size = element.call(0)
    _, at, = element.call(start + size) # the Segment
    loop do
      id, start, size = element.call(at)
      break if id == 0x1549A966
      flunk "no Info before the clusters" if id == 0x1F43B675
      at = start + size
    end
    finish = start + size
    at = start
    while at < finish
      id, start, size = element.call(at)
      return data.byteslice(start, size).unpack1(size == 8 ? "G" : "g") if id == 0x4489
      at = start + size
    end
    flunk "no Duration in the Info"
  end

  def wait_until(timeout: 10)
    deadline = Time.current + timeout
    until yield
      flunk "timed out waiting" if Time.current > deadline
      sleep 0.1
    end
  end
end
