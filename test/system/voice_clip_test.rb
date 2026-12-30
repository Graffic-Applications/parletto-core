require "application_system_test_case"

# PCORE-672: the composer's mic button records a voice clip and sends it as
# an attachment, through the same upload, size limit and access checks as any
# file. The browser's real MediaRecorder records; only the microphone is
# stubbed, with a tone from an oscillator. Another member of the channel gets
# a player with the clip's duration; someone outside the channel gets 404 for
# the file.
class VoiceClipTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze
  MIC = "button[aria-label='Record voice clip']".freeze
  PLAYER = "[data-voice-clip-player]".freeze

  # getUserMedia answers with an oscillator's stream instead of a microphone
  FAKE_MICROPHONE = <<~JS.freeze
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      const oscillator = context.createOscillator();
      const destination = context.createMediaStreamDestination();
      oscillator.connect(destination);
      oscillator.start();
      return destination.stream;
    };
  JS

  def setup
    @created_objects = []
    @user = create_user("voice-sender@example.com", "Voice Sender")
    @member = create_user("voice-member@example.com", "Voice Member")
    @teammate = create_user("voice-teammate@example.com", "Voice Teammate")
    @organization = create_organization("Voice Clip Org")
    [ @member, @teammate ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end
    @channel = Channel.create!(name: "voice-private", kind: :private_channel,
      organization: @organization, created_by: @user)
    [ @user, @member ].each { |user| ChannelMembership.create!(user: user, channel: @channel) }
  end

  test "a recorded clip is sent as an attachment, plays for another member and is 404 outside the channel" do
    log_in_as(@user)
    open_channel
    execute_script(FAKE_MICROPHONE)

    find(MIC).click
    assert_selector "[data-voice-recording-bar]"
    assert_selector "[role='status']", text: "Recording voice clip", visible: :all
    # Two seconds of tone
    assert_selector "[data-voice-recording-time]", text: "0:02", wait: 5
    find("button[aria-label='Send voice clip']").click
    assert_no_selector "[data-voice-recording-bar]"

    message = nil
    wait_until { (message = @channel.messages.order(:id).last) && message.content.embeds.any? }
    blob = message.content.embeds.sole.blob
    assert_equal "audio/webm", blob.content_type
    assert_match(/\AVoice clip .+\.webm\z/, blob.filename.to_s)
    assert_operator blob.byte_size, :>, 0
    assert blob.key.start_with?("organizations/#{@organization.id}/files/"), "stored like any attachment: #{blob.key}"
    assert_no_selector "#{COMPOSER} figure"
    # The sender's own message shows the player
    assert_selector "[data-message-id='#{message.id}'] #{PLAYER}"
    url = "/uploads/#{blob.key}"

    using_session(:member) do
      log_in_as(@member)
      open_channel
      within("[data-message-id='#{message.id}']") do
        assert_selector PLAYER
        assert_no_selector "audio.plyr-audio", visible: true
        # Decoded: its duration (MediaRecorder's WebM alone reports Infinity)
        assert_selector "[data-voice-clip-time]", text: /\A0:0[2-3]\z/
        # Invisible over the waveform, but focusable
        assert_selector "[data-voice-clip-seek]:not([disabled])", visible: :all
        play = find("[data-voice-clip-play]")
        assert_equal "Play voice clip", play["aria-label"]
        assert_no_selector "figcaption"
        play.click
        assert_selector "[data-voice-clip-play][aria-label^='Pause']"

        # PCORE-883: speed 1× → 1.5× → 2× → 1×, mid-playback, kept on the device
        speed = find("[data-voice-clip-speed]")
        assert_equal "1×", speed.text
        speed.click
        assert_selector "[data-voice-clip-speed][aria-label='Playback speed, 1.5×']", text: "1.5×"
        assert_equal 1.5, evaluate_script("document.querySelector('#{PLAYER} audio').playbackRate")
        assert_equal "1.5", evaluate_script("localStorage.getItem('parletto:audio-speed')")
        speed.click
        assert_selector "[data-voice-clip-speed]", text: "2×"
        assert_equal 2, evaluate_script("document.querySelector('#{PLAYER} audio').playbackRate")
        speed.click
        assert_selector "[data-voice-clip-speed]", text: "1×"
        assert_equal 1, evaluate_script("document.querySelector('#{PLAYER} audio').playbackRate")
      end
      assert_equal 200, fetch_status(url)
    end

    using_session(:teammate) do
      log_in_as(@teammate)
      assert_equal 404, fetch_status(url)
    end
  end

  private

  def open_channel
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "#{COMPOSER}:focus"
  end

  # The file as the page fetches it, following /uploads' redirect
  def fetch_status(url)
    evaluate_async_script(<<~JS, url)
      const [url, done] = arguments;
      fetch(url, { credentials: "include" }).then((response) => done(response.status), () => done(0));
    JS
  end

  def wait_until(timeout: 10)
    deadline = Time.current + timeout
    until yield
      flunk "timed out waiting" if Time.current > deadline
      sleep 0.1
    end
  end
end
