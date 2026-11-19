require "test_helper"

class AwayDigestMailerTest < ActionMailer::TestCase
  setup do
    @created_objects = []
    @user = create_user("digest-mailer-author@example.com", "Pat Author")
    @organization = create_organization("Mailer Org")
    @channel = create_channel("launch")
    ChannelMembership.create!(user: @user, channel: @channel)
    @ana = create_user("digest-mailer-ana@example.com", "Ana Member")
    OrganizationMembership.create!(user: @ana, organization: @organization, role: "member")
    ChannelMembership.create!(user: @ana, channel: @channel)
    @ana.update_column(:last_active_at, 2.hours.ago)
    travel_to(1.hour.ago) do
      MessageCreationService.create(params: { content: "<div>#{chip} <b>review</b> &amp; ship</div>" }, user: @user,
        channel: @channel, organization: @organization)
    end
    @digest = AwayDigest.build(OrganizationMembership.find_by!(user: @ana, organization: @organization))
  end

  def chip
    %(<figure data-trix-attachment='{"content":"<span class=\\"mention\\">@Ana Member</span>","contentType":"text/x-mention"}'></figure>)
  end

  test "text and HTML parts with the sender, the snippet, the link and the unsubscribe footer" do
    email = AwayDigestMailer.digest(@digest)
    assert_emails(1) { email.deliver_now }

    assert_equal [ @ana.email ], email.to
    assert_equal "New messages in Mailer Org: 1 mention", email.subject
    message = @channel.messages.last
    link = "http://example.com/organizations/#{@organization.id}/channels/#{@channel.id}?message=#{message.id}"
    unsubscribe = "http://example.com/email/unsubscribe/#{@ana.away_digest_unsubscribe_token}"

    text = email.text_part.body.to_s
    assert_includes text, "#launch"
    assert_includes text, "- Pat Author: @Ana Member review & ship"
    assert_includes text, link
    assert_includes text, "Stop these emails: #{unsubscribe}"
    assert_includes text, "At most one every 24 hours per organization."

    html = email.html_part.body.to_s
    assert_includes html, "@Ana Member review &amp; ship"
    assert_includes html, %(href="#{link.gsub("&", "&amp;")}")
    assert_includes html, %(href="#{unsubscribe}")
  end

  test "mail clients get a one-click unsubscribe" do
    email = AwayDigestMailer.digest(@digest)

    assert_equal "<http://example.com/email/unsubscribe/#{@ana.away_digest_unsubscribe_token}>", email["List-Unsubscribe"].value
    assert_equal "List-Unsubscribe=One-Click", email["List-Unsubscribe-Post"].value
  end

  test "the subject counts DMs and mentions, singular and plural" do
    digest = AwayDigest::Digest.new(membership: @digest.membership, items: [], dm_count: 2, mention_count: 1)
    assert_equal "New messages in Mailer Org: 2 DMs, 1 mention", AwayDigest.subject(digest)

    digest = AwayDigest::Digest.new(membership: @digest.membership, items: [], dm_count: 1, mention_count: 0)
    assert_equal "New messages in Mailer Org: 1 DM", AwayDigest.subject(digest)
  end
end
