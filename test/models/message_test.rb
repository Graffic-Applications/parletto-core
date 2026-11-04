require "test_helper"

class MessageTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("test1-message-test@example.com", "Test User One")
    @organization = create_organization("Test Organization")
    @channel = create_channel("Test Channel")
  end

  # Validations
  test "should be valid with valid content" do
    message = Message.new(
      user: @user,
      channel: @channel,
      content: "<div>Test message</div>"
    )
    assert message.valid?
  end

  test "should require content" do
    message = Message.new(user: @user, channel: @channel, content: "")
    assert_not message.valid?
    assert_includes message.errors[:content], "can't be blank"
  end

  test "should require content with whitespace only" do
    message = Message.new(user: @user, channel: @channel, content: "<div>   </div>")
    assert_not message.valid?
    assert_includes message.errors[:content], "can't be blank"
  end

  test "should validate content length" do
    long_content = "<div>#{'a' * 4001}</div>"
    message = Message.new(user: @user, channel: @channel, content: long_content)
    assert_not message.valid?
    assert_includes message.errors[:content], "is too long (maximum is 4000 characters)"
  end

  test "should accept content at max length" do
    max_content = "<div>#{'a' * 4000}</div>"
    message = Message.new(user: @user, channel: @channel, content: max_content)
    assert message.valid?
  end

  test "should reject an attachment that has not finished uploading" do
    content = %(<figure data-trix-attachment='{"contentType":"image/png","filename":"cat.png","filesize":1234}'></figure>)
    message = Message.new(user: @user, channel: @channel, content: content)
    assert_not message.valid?
    assert message.errors[:content].any? { |e| e.include?("hasn't finished uploading") }
  end

  test "should accept an uploaded attachment with an sgid" do
    blob = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("png"), filename: "cat.png", content_type: "image/png")
    attachment = ActionText::Attachment.from_attachable(blob)
    message = Message.new(user: @user, channel: @channel, content: "<div>Look</div>#{attachment.to_html}")
    assert message.valid?, message.errors.full_messages.to_sentence
  ensure
    blob&.purge
  end

  test "should accept a remote attachment with only a url" do
    content = %(<figure data-trix-attachment='{"contentType":"image/png","url":"https://example.com/cat.png","filename":"cat.png"}'></figure>)
    message = Message.new(user: @user, channel: @channel, content: content)
    assert message.valid?, message.errors.full_messages.to_sentence
  end

  test "should accept a mention content attachment" do
    content = %(<div>Hi <figure data-trix-attachment='{"content":"<span class=\\"mention\\">@Test User One</span>","contentType":"text/x-mention"}'></figure></div>)
    message = Message.new(user: @user, channel: @channel, content: content)
    assert message.valid?, message.errors.full_messages.to_sentence
  end

  # Plain text
  test "plain_text keeps the mentioned name" do
    content = %(<div>Hey <figure data-trix-attachment='{"content":"<span class=\\"mention\\">@Olive Owner</span>","contentType":"text/x-mention"}'></figure> can you review the plan?</div>)
    message = Message.create!(user: @user, channel: @channel, content: content)
    @created_objects << message

    assert_equal "Hey @Olive Owner can you review the plan?", message.reload.plain_text.squish
  end

  test "plain_text keeps a markup-like name as text" do
    mention = %(<action-text-attachment content-type="text/x-mention" content="&lt;span class=&quot;mention&quot;&gt;@A &amp;lt;b&amp;gt;&lt;/span&gt;"></action-text-attachment>)
    assert_equal "Hi @A <b>", Message.plain_text_for("<div>Hi #{mention}</div>").squish
  end

  test "plain_text of a blank message is empty" do
    assert_equal "", Message.new.content_plain_text
  end

  # Associations
  test "should belong to user" do
    assert_respond_to Message.new, :user
  end

  test "should belong to channel" do
    assert_respond_to Message.new, :channel
  end

  test "should belong to thread_root" do
    assert_respond_to Message.new, :thread_root
  end

  test "should have many mentions" do
    assert_respond_to Message.new, :mentions
  end

  test "should have many mentioned_users through mentions" do
    assert_respond_to Message.new, :mentioned_users
  end

  test "should have many replies" do
    assert_respond_to Message.new, :replies
  end

  test "should have many thread_participations" do
    assert_respond_to Message.new, :thread_participations
  end

  test "should have many reactions" do
    assert_respond_to Message.new, :reactions
  end

  test "should have many message_edits" do
    assert_respond_to Message.new, :message_edits
  end

  # Methods
  test "has_attachments? should return false for plain text" do
    message = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Plain text message</div>"
    )
    @created_objects << message
    assert_not message.has_attachments?
  end

  test "get_html_content should return HTML content" do
    html = "<div>Test content</div>"
    message = Message.create!(user: @user, channel: @channel, content: html)
    @created_objects << message
    assert_includes message.get_html_content, "Test content"
  end

  test "get_html_content should return empty string if no content" do
    message = Message.new(user: @user, channel: @channel)
    assert_equal "", message.get_html_content
  end

  test "plain_text_length should return length of plain text" do
    message = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Hello World</div>"
    )
    @created_objects << message
    assert message.plain_text_length > 0
  end

  test "plain_text_length should return 0 if no content" do
    message = Message.new(user: @user, channel: @channel)
    assert_equal 0, message.plain_text_length
  end

  test "root? should return true for root messages" do
    message = Message.create!(user: @user, channel: @channel, content: "<div>Root</div>")
    @created_objects << message
    assert message.root?
  end

  test "root? should return false for thread replies" do
    root = Message.create!(user: @user, channel: @channel, content: "<div>Root</div>")
    @created_objects << root
    reply = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Reply</div>",
      thread_root: root
    )
    @created_objects << reply
    assert_not reply.root?
  end

  # PCORE-230
  test "in_channel_timeline holds roots and replies also sent to the channel" do
    root = Message.create!(user: @user, channel: @channel, content: "<div>Root</div>")
    plain = Message.create!(user: @user, channel: @channel, content: "<div>Reply</div>", thread_root: root)
    flagged = Message.create!(user: @user, channel: @channel, content: "<div>Also</div>", thread_root: root,
      also_in_channel: true)
    @created_objects.push(flagged, plain, root)

    assert_equal [ root.id, flagged.id ], @channel.messages.in_channel_timeline.order(:id).pluck(:id)
    assert root.in_channel_timeline?
    assert flagged.in_channel_timeline?
    assert_not plain.in_channel_timeline?
    assert_not plain.also_in_channel?
  end

  test "thread_root_or_self should return self for root messages" do
    message = Message.create!(user: @user, channel: @channel, content: "<div>Root</div>")
    @created_objects << message
    assert_equal message, message.thread_root_or_self
  end

  test "thread_root_or_self should return thread_root for replies" do
    root = Message.create!(user: @user, channel: @channel, content: "<div>Root</div>")
    @created_objects << root
    reply = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Reply</div>",
      thread_root: root
    )
    @created_objects << reply
    assert_equal root, reply.thread_root_or_self
  end

  test "reactions_grouped_by_emoji should group reactions by emoji" do
    message = Message.create!(user: @user, channel: @channel, content: "<div>Test</div>")
    @created_objects << message
    user2 = create_user("test2-message-test@example.com", "Test User Two")

    reaction1 = Reaction.create!(message: message, user: @user, emoji: "👍")
    reaction2 = Reaction.create!(message: message, user: user2, emoji: "👍")
    reaction3 = Reaction.create!(message: message, user: @user, emoji: "❤️")
    @created_objects << reaction1 << reaction2 << reaction3

    grouped = message.reactions_grouped_by_emoji
    assert_equal 2, grouped.length

    thumbs_up = grouped.find { |g| g[:emoji] == "👍" }
    assert_equal 2, thumbs_up[:count]
    assert_equal 2, thumbs_up[:users].length

    heart = grouped.find { |g| g[:emoji] == "❤️" }
    assert_equal 1, heart[:count]
  end

  test "edited? should return false for new messages" do
    message = Message.create!(user: @user, channel: @channel, content: "<div>Test</div>")
    @created_objects << message
    assert_not message.edited?
  end

  test "edited? should return true if edited_at is present" do
    message = Message.create!(user: @user, channel: @channel, content: "<div>Test</div>")
    @created_objects << message
    message.update_column(:edited_at, Time.current)
    assert message.edited?
  end

  test "edit_count should return number of message_edits" do
    message = Message.create!(user: @user, channel: @channel, content: "<div>Test</div>")
    @created_objects << message
    assert_equal 0, message.edit_count

    edit = MessageEdit.create!(message: message, content: "<div>Edited</div>", edited_at: Time.current)
    @created_objects << edit
    assert_equal 1, message.edit_count
  end

  # Callbacks
  test "should update channel last_message_at after creation" do
    channel = Channel.create!(name: "Last Message Channel", organization: @organization)
    @created_objects << channel
    old_time = channel.last_message_at || Time.at(0)

    travel 1.second do
      message = Message.create!(user: @user, channel: channel, content: "<div>Test</div>")
      @created_objects << message
    end

    channel.reload
    assert channel.last_message_at > old_time
  end

  # Scopes
  test "recent scope should order by created_at desc" do
    msg1 = Message.create!(user: @user, channel: @channel, content: "<div>First</div>")
    @created_objects << msg1
    travel 1.second do
      msg2 = Message.create!(user: @user, channel: @channel, content: "<div>Second</div>")
      @created_objects << msg2
      recent = Message.recent.limit(2)
      assert_equal msg2.id, recent.first.id
      assert_equal msg1.id, recent.second.id
    end
  end
end
