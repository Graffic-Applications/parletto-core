require "application_system_test_case"

# A message that arrives live shows its sender's photo, not only after a
# reload (PCORE-604).
class LiveMessageAvatarSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("live-avatar-reader@example.com", "Avatar Reader")
    @organization = create_organization("Live Avatar Org")
    @channel = create_channel("live-avatar-room")
    @sender = create_user("live-avatar-sender@example.com", "Avatar Sender")
    OrganizationMembership.create!(user: @sender, organization: @organization, role: "member")
    [ @user, @sender ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @channel) }
    @sender.photo.attach(io: file_fixture("avatar.png").open, filename: "avatar.png", content_type: "image/png",
      key: "users/#{@sender.id}/photos/#{SecureRandom.hex(8)}")
    # Well outside the 5-minute grouping window (PCORE-606), so the live
    # message gets its own header and avatar (PCORE-611)
    Message.create!(user: @sender, channel: @channel, created_at: 30.minutes.ago, content: "<div>Earlier</div>")
    log_in_as(@user)
  end

  def assert_avatar_loaded(message_id)
    avatar = find("#messages [data-message-id='#{message_id}'] img[alt='Avatar Sender']")
    assert_predicate avatar[:src], :present?
    # Loaded, not a broken image; under load it may still be on its way
    natural_width = page.evaluate_async_script(<<~JS, avatar)
      const [img, done] = arguments;
      if (img.complete) done(img.naturalWidth);
      else {
        img.addEventListener("load", () => done(img.naturalWidth));
        img.addEventListener("error", () => done(0));
      }
    JS
    assert_operator natural_width, :>, 0
  end

  test "a live message shows the sender's photo, like one loaded with the channel" do
    await_cable_subscription do
      visit organization_organization_channel_path(@organization, @channel)
    end
    assert_selector "main", style: { transform: "none" }
    earlier = Message.find_by!(channel: @channel, user: @sender)
    assert_avatar_loaded(earlier.id)

    live = MessageCreationService.create(params: { content: "<div>Just arrived</div>" }, user: @sender,
      channel: @channel, organization: @organization)
    within("#messages") { assert_text "Just arrived" }
    assert_avatar_loaded(live.id)
  end
end
