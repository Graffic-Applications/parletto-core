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
