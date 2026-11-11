require "test_helper"

# A chip only where MentionParserService makes a Mention (PCORE-397)
class MessagesHelperTest < ActionView::TestCase
  include MessagesHelper

  setup do
    @created_objects = []
    @user = create_user("helper-author@example.com", "Helper Author")
    @organization = create_organization("Messages Helper Org")
    @channel = create_channel("helper")
    ChannelMembership.create!(user: @user, channel: @channel)
    @ana = create_user("helper-ana@example.com", "Ana")
    OrganizationMembership.create!(user: @ana, organization: @organization, role: "member")
    UserGroup.create!(organization: @organization, handle: "designers", name: "Design team")
  end

  test "an email address in parentheses, as in a bot's message, is not a chip" do
    html = render_message("<div>Pushed by Spar (noreply@parletto.com) to the branch</div>")

    assert_empty chips(html)
    assert_includes html, "(noreply@parletto.com)"
  end

  test "an email address, a lone @ and an @ before a space are not chips" do
    html = render_message("<div>mail me at someone@example.com, @ the desk @ 10am</div>")

    assert_empty chips(html)
    assert_includes html, "someone@example.com, @ the desk @ 10am"
  end

  test "an unknown @word and a member's name typed but not picked are not chips" do
    html = render_message("<div>@notauser hello, @Ana</div>")

    assert_empty chips(html)
    assert_includes html, "@notauser hello, @Ana"
  end

  test "a picked mention and a bot's mention span stay chips" do
    html = render_message("<div>Hi #{mention_attachment('@Ana')} and <span class=\"mention\">@Deploy bot</span></div>")

    assert_equal [ "@Ana", "@Deploy bot" ], chips(html)
  end

  test "typed @channel, @here and a group handle are chips, an unknown handle is not" do
    html = render_message("<div>@channel @here, ask @designers or @devs</div>")

    assert_equal [ "@channel", "@here", "@designers" ], chips(html)
  end

  test "in a DM typed @channel and a group handle are plain text" do
    dm = Channel.create!(organization: @organization, created_by: @user, kind: :dm, name: "dm-helper")
    ChannelMembership.create!(user: @user, channel: dm)

    html = render_message("<div>@channel @designers</div>", channel: dm)

    assert_empty chips(html)
  end

  test "text around a chip stays text" do
    html = render_message("<div>&lt;b&gt;bold&lt;/b&gt; @channel</div>")
    doc = Nokogiri::HTML::DocumentFragment.parse(html)

    assert_empty doc.css("b")
    assert_includes doc.text, "<b>bold</b>"
    assert_equal [ "@channel" ], chips(html)
  end

  private

  def render_message(content, channel: @channel)
    message = Message.create!(user: @user, channel: channel, content: content)
    highlight_mentions(message.get_html_content, organization: @organization, channel: channel)
  end

  def chips(html)
    Nokogiri::HTML::DocumentFragment.parse(html).css("span.mention").map { |span| span.text.strip }
  end

  def mention_attachment(name)
    %(<figure data-trix-attachment='{"content":"<span class=\\"mention\\">#{name}</span>","contentType":"text/x-mention"}'></figure>)
  end
end
