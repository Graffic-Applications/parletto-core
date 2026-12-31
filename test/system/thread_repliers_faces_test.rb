require "application_system_test_case"

# A root's reply row shows the faces of who replied, whoever replied last
# first, as in Slack, and they follow replies arriving or being deleted
# without a reload (PCORE-925).
class ThreadRepliersFacesSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("faces-reader@example.com", "Faces Reader")
    @organization = create_organization("Faces Org")
    @channel = create_channel("faces-room")
    @sender = create_user("faces-sender@example.com", "Avatar Sender")
    @other = create_user("faces-other@example.com", "Other Replier")
    [ @sender, @other ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end
    [ @user, @sender, @other ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @channel) }
    @sender.photo.attach(io: file_fixture("avatar.png").open, filename: "avatar.png", content_type: "image/png",
      key: "users/#{@sender.id}/photos/#{SecureRandom.hex(8)}")
    @root = MessageCreationService.create(params: { content: "<div>Who has the notes?</div>" },
      user: @user, channel: @channel, organization: @organization)
    reply(@sender, "Me")
    log_in_as(@user)
  end

  def reply(user, text)
    ThreadReplyService.create(message: Message.new(content: "<div>#{text}</div>"), user: user,
      channel: @channel, root_message: @root, organization: @organization).message
  end

  def faces
    find("#messages [data-message-id='#{@root.id}'] [data-thread-replies] [data-thread-repliers]")
  end

  def face_texts
    faces.all("[data-testid='user-avatar']").map { |avatar| avatar.text(:all) }
  end

  test "the reply row shows the repliers' faces and follows new and deleted replies" do
    await_cable_subscription do
      visit organization_organization_channel_path(@organization, @channel)
    end
    assert_selector "main", style: { transform: "none" }

    img = faces.find("img", visible: :all)
    natural_width = page.evaluate_async_script(<<~JS, img)
      const [img, done] = arguments;
      if (img.complete) done(img.naturalWidth);
      else {
        img.addEventListener("load", () => done(img.naturalWidth));
        img.addEventListener("error", () => done(0));
      }
    JS
    assert_operator natural_width, :>, 0

    live = reply(@other, "Me too")
    within("#messages [data-message-id='#{@root.id}'] [data-thread-replies]") { assert_text "2 replies" }
    assert_equal 2, faces.all("[data-testid='user-avatar']").size
    # The newest replier first: Other's initial, then the sender's photo
    assert_equal [ "O", "" ], face_texts

    MessageDeletionService.delete(message: live, user: @other, organization: @organization)
    assert_selector "#messages [data-message-id='#{@root.id}'] [data-thread-repliers] [data-testid='user-avatar']", count: 1
    assert_selector "#messages [data-message-id='#{@root.id}'] [data-thread-repliers] img", visible: :all
  end
end
