require "test_helper"

class MentionParserServiceTest < ActiveSupport::TestCase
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

  # What gets a Mention is what gets a chip (PCORE-397)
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
      html = helper.highlight_mentions(message.get_html_content, organization: @organization, channel: @channel)

      assert_equal mentioned, mentions.any?, "mentions for #{content}"
      assert_equal mentioned, html.include?(%(class="mention")), "chip for #{content}"
    end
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
