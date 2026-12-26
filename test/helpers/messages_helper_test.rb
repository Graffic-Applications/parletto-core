require "test_helper"

# A chip only where MentionParserService makes a Mention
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

  # PCORE-608: in the apps a click opens a Custom Tab or Safari sheet without
  # the CDN cookie, so the link goes through the app, which checks the session
  test "with an assets CDN, clicking a document or image opens the app URL; the image still loads from the CDN" do
    AssetCookieService.stub(:cdn_host, "assets.example.com") do
      pdf = attachment_html("organizations/#{@organization.id}/files/abc.pdf", "plan.pdf", "application/pdf")
      png = attachment_html("organizations/#{@organization.id}/files/def.png", "photo.png", "image/png")
      html = Nokogiri::HTML::DocumentFragment.parse(render_message("<div>#{pdf}#{png}</div>"))

      assert_equal [ "/uploads/organizations/#{@organization.id}/files/abc.pdf",
        "/uploads/organizations/#{@organization.id}/files/def.png" ], html.css("a.attachment-link").map { |a| a["href"] }
      assert_equal "https://assets.example.com/organizations/#{@organization.id}/files/def.png",
        html.at_css("img.attachment__preview-image")["src"]
    end
  end

  # PCORE-672: voice clips are stored in the container the browser recorded
  test "voice clips in WebM or MP4, with or without a codecs parameter, get an audio player" do
    [ "audio/webm", "audio/webm;codecs=opus", "audio/mp4", "audio/x-m4a", "audio/mpeg" ].each_with_index do |type, index|
      clip = attachment_html("organizations/#{@organization.id}/files/clip#{index}", "Voice clip.webm", type)
      html = Nokogiri::HTML::DocumentFragment.parse(render_message("<div>#{clip}</div>"))

      assert html.at_css("figure.attachment audio source"), "#{type} has no <audio>"
    end
    other = attachment_html("organizations/#{@organization.id}/files/x.mid", "song.mid", "audio/midi")
    assert_nil Nokogiri::HTML::DocumentFragment.parse(render_message("<div>#{other}</div>")).at_css("audio")
  end

  test "links that aren't organization files on the assets CDN are left alone" do
    AssetCookieService.stub(:cdn_host, "assets.example.com") do
      assert_equal "https://elsewhere.example.com/organizations/1/files/a.pdf",
        attachment_link_url("https://elsewhere.example.com/organizations/1/files/a.pdf")
      assert_equal "https://assets.example.com/users/1/photos/a.png", attachment_link_url("https://assets.example.com/users/1/photos/a.png")
      assert_equal "/uploads/organizations/1/files/a.pdf", attachment_link_url("/uploads/organizations/1/files/a.pdf")
      assert_equal "#", attachment_link_url("#")
      assert_equal "http://[bad", attachment_link_url("http://[bad")
    end
    assert_equal "https://assets.example.com/organizations/1/files/a.pdf",
      attachment_link_url("https://assets.example.com/organizations/1/files/a.pdf")
  end

  test "links open in a new tab, but a path in the app, as in Parletto's welcome, opens in place" do
    html = render_message(%(<div><a href="https://example.com/x">out</a> <a href="//example.com/y">also out</a> ) +
      %(<a href="/organizations/1/settings/members">Invite your team</a></div>))
    links = Nokogiri::HTML::DocumentFragment.parse(html).css("a").to_h { |a| [ a.text, a["target"] ] }

    assert_equal({ "out" => "_blank", "also out" => "_blank", "Invite your team" => nil }, links)
  end

  # PCORE-779: a URL sent with the Send button, or typed on a phone keyboard,
  # was stored as plain text
  test "a bare URL in the text becomes a link that opens in a new tab" do
    html = render_message("<div>see https://app.parletto.com/organizations/19/channels/51?message=2302</div>")

    assert_equal [ [ "https://app.parletto.com/organizations/19/channels/51?message=2302",
      "https://app.parletto.com/organizations/19/channels/51?message=2302", "_blank" ] ], links(html)
    assert_includes html, "see <a"
  end

  test "www. URLs get https and trailing punctuation stays outside the link" do
    html = render_message("<div>Try www.example.com/a, or (https://example.com/b). And https://en.wikipedia.org/wiki/Foo_(bar)!</div>")

    assert_equal [
      [ "www.example.com/a", "https://www.example.com/a" ],
      [ "https://example.com/b", "https://example.com/b" ],
      [ "https://en.wikipedia.org/wiki/Foo_(bar)", "https://en.wikipedia.org/wiki/Foo_(bar)" ]
    ], links(html).map { |text, href, _| [ text, href ] }
    text = Nokogiri::HTML::DocumentFragment.parse(html).text
    assert_includes text, "Try www.example.com/a, or (https://example.com/b). And https://en.wikipedia.org/wiki/Foo_(bar)!"
  end

  test "several URLs and an & in the query are linked, the text escaped" do
    html = render_message("<div>a https://example.com/?a=1&amp;b=2 &lt;b&gt; http://example.org</div>")

    assert_equal [ "https://example.com/?a=1&b=2", "http://example.org" ], links(html).map { |_, href, _| href }
    assert_includes html, "&lt;b&gt;"
    assert_not_includes html, "<b>"
  end

  test "existing links, code and non-URLs are left alone" do
    html = render_message(%(<div><a href="https://example.com/x">https://example.com/y</a> ) +
      "<code>https://example.com/code</code> <pre>https://example.com/pre</pre> " +
      "someone@www.example.com https://localhost foo.https://example.com wwwexample.com</div>")

    assert_equal [ [ "https://example.com/y", "https://example.com/x", "_blank" ] ], links(html)
  end

  private

  def links(html)
    Nokogiri::HTML::DocumentFragment.parse(html).css("a").map { |a| [ a.text, a["href"], a["target"] ] }
  end

  def attachment_html(key, filename, content_type)
    blob = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("file"), filename: filename,
      content_type: content_type, key: key)
    %(<action-text-attachment sgid="#{blob.attachable_sgid}" content-type="#{content_type}" filename="#{filename}" ) +
      %(url="https://assets.example.com/#{key}"></action-text-attachment>)
  end

  def render_message(content, channel: @channel)
    message = Message.create!(user: @user, channel: channel, content: content)
    highlight_mentions(message.get_html_content, organization: @organization, message: message)
  end

  def chips(html)
    Nokogiri::HTML::DocumentFragment.parse(html).css("span.mention").map { |span| span.text.strip }
  end

  def mention_attachment(name)
    %(<figure data-trix-attachment='{"content":"<span class=\\"mention\\">#{name}</span>","contentType":"text/x-mention"}'></figure>)
  end
end
