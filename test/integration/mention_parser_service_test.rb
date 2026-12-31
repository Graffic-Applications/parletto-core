require "test_helper"

class MentionParserServiceTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("mention-parser-author@example.com", "Parser Author")
    @organization = create_organization("Mention Parser Org")
    @channel = create_channel("mention-parser")
    ChannelMembership.create!(user: @user, channel: @channel)
    @ana = create_user("mention-parser-ana@example.com", "Ana")
    OrganizationMembership.create!(user: @ana, organization: @organization, role: "member")
    @message = Message.create!(user: @user, channel: @channel, content: "<div>Hi #{mention('@Ana')}</div>")
    @created_objects << @message
  end

  test "default parsers find the mention without logging an unknown strategy warning" do
    mentions = nil
    log = capture_log { mentions = MentionParserService.parse_and_create(message: @message, organization: @organization, sender_user: @user) }

    assert_equal [ @ana ], mentions.map(&:user)
    assert_no_match(/Unknown parser strategy/, log)
  end

  test "an unknown parser passed in explicitly still logs a warning" do
    log = capture_log do
      MentionParserService.parse_and_create(message: @message, organization: @organization, sender_user: @user, parsers: [ :html, :bogus ])
    end

    assert_match(/Unknown parser strategy: bogus/, log)
  end

  test "an email address, a lone @, an unknown @word and a typed name mention nobody" do
    message = Message.create!(user: @user, channel: @channel,
      content: "<div>Spar (noreply@parletto.com), @ here @ 10am, @notauser and @Ana</div>")
    @created_objects << message

    mentions = MentionParserService.parse_and_create(message: message, organization: @organization, sender_user: @user)

    assert_empty mentions
  end

  # What gets a Mention is what gets a chip
  test "a message renders a chip exactly when it mentions someone" do
    UserGroup.create!(organization: @organization, handle: "designers", name: "Design team")
    UserGroupMembership.create!(user_group: UserGroup.find_by!(handle: "designers"), user: @ana)
    ChannelMembership.create!(user: @ana, channel: @channel)
    helper = ApplicationController.helpers

    {
      "<div>Spar (noreply@parletto.com)</div>" => false,
      "<div>@ 10am, @</div>" => false,
      "<div>@notauser hello</div>" => false,
      "<div>@Ana typed</div>" => false,
      "<div>Hi #{mention('@Ana')}</div>" => true,
      "<div>@channel</div>" => true,
      "<div>@designers</div>" => true
    }.each do |content, mentioned|
      message = Message.create!(user: @user, channel: @channel, content: content)
      @created_objects << message
      mentions = MentionParserService.parse_and_create(message: message, organization: @organization, sender_user: @user)
      html = helper.highlight_mentions(message.get_html_content, organization: @organization, message: message)

      assert_equal mentioned, mentions.any?, "mentions for #{content}"
      assert_equal mentioned, html.include?(%(class="mention")), "chip for #{content}"
    end
  end

  # PCORE-917: the sender is told who the mention left out
  test "a sender who can't add members to a private channel gets the non-member back as unresolved" do
    @channel.update!(kind: :private_channel)
    sender = create_user("mention-parser-sender@example.com", "Plain Sender")
    OrganizationMembership.create!(user: sender, organization: @organization, role: "member")
    ChannelMembership.create!(user: sender, channel: @channel)
    message = Message.create!(user: sender, channel: @channel, content: "<div>Hi #{mention('@Ana')}</div>")
    @created_objects << message

    mentions = MentionParserService.parse_and_create(message: message, organization: @organization, sender_user: sender)

    assert_empty mentions
    assert_equal [ @ana ], message.unresolved_mentions
    assert_not @channel.channel_memberships.exists?(user: @ana)
  end

  test "a sender who can add members adds the non-member and has nothing unresolved" do
    mentions = MentionParserService.parse_and_create(message: @message, organization: @organization, sender_user: @user)

    assert_equal [ @ana ], mentions.map(&:user)
    assert_empty @message.unresolved_mentions
    assert @channel.channel_memberships.exists?(user: @ana)
  end

  test "mentioning members or yourself leaves nothing unresolved, even in a private channel" do
    @channel.update!(kind: :private_channel)
    sender = create_user("mention-parser-sender@example.com", "Plain Sender")
    OrganizationMembership.create!(user: sender, organization: @organization, role: "member")
    ChannelMembership.create!(user: sender, channel: @channel)
    ChannelMembership.create!(user: @ana, channel: @channel)
    message = Message.create!(user: sender, channel: @channel,
      content: "<div>#{mention('@Ana')} #{mention('@Plain Sender')} #{mention('@Nobody Here')}</div>")
    @created_objects << message

    mentions = MentionParserService.parse_and_create(message: message, organization: @organization, sender_user: sender)

    assert_equal [ @ana ], mentions.map(&:user)
    assert_empty message.unresolved_mentions
  end

  test "a guest outside the channel isn't pulled in by a mention, and is unresolved" do
    @ana.organization_memberships.find_by!(organization: @organization).update!(role: "guest")

    mentions = MentionParserService.parse_and_create(message: @message, organization: @organization, sender_user: @user)

    assert_empty mentions
    assert_equal [ @ana ], @message.unresolved_mentions
  end

  private

  def capture_log
    io = StringIO.new
    original = Rails.logger
    Rails.logger = ActiveSupport::Logger.new(io)
    yield
    io.string
  ensure
    Rails.logger = original
  end

  def mention(name)
    %(<figure data-trix-attachment='{"content":"<span class=\\"mention\\">#{name}</span>","contentType":"text/x-mention"}'></figure>)
  end
end
