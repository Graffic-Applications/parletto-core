require "application_system_test_case"

# A mention of someone who isn't in the channel, when the sender can't add
# them, notifies nobody. The sender sees so under their message, as
# Slack's not-in-channel notice; nobody else does (PCORE-917). When the
# sender can add them they are added, with no notice.
class UnresolvedMentionsNoticeTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("unresolved-notice-owner@example.com", "Olga Owner")
    @sender = create_user("unresolved-notice-sam@example.com", "Sam Sender")
    @bo = create_user("unresolved-notice-bo@example.com", "Bo Leaving")
    @organization = create_organization("Unresolved Notice Org")
    [ @sender, @bo ].each do |u|
      @created_objects << OrganizationMembership.create!(user: u, organization: @organization, role: "member")
    end
  end

  def suggestions
    find("[role='listbox'][aria-label='Mention suggestions']")
  end

  def notice
    "[data-testid='unresolved-mentions-notice']"
  end

  def open_channel(channel)
    await_cable_subscription { visit organization_organization_channel_path(@organization, channel) }
    # The desktop channel pane slides in; click the composer once it is still
    assert_selector "main", style: { transform: "none" }
    find("trix-editor[aria-label^='Message']")
  end

  test "a private channel the sender doesn't own: the mention posts and only the sender is told" do
    channel = Channel.create!(name: "leadership", kind: :private_channel, organization: @organization, created_by: @user)
    @created_objects << channel
    [ @user, @sender, @bo ].each { |u| ChannelMembership.find_or_create_by!(user: u, channel: channel) }

    log_in_as(@sender)
    composer = open_channel(channel)
    composer.click
    composer.send_keys("Heads up ", "@Bo")
    find("[role='option']", text: "Bo Leaving").click
    assert_no_selector "[role='listbox']"
    # Bo leaves before the message goes: the chip stays, and Sam, a plain
    # member of a private channel, can't add Bo back
    channel.channel_memberships.find_by!(user: @bo).destroy!
    composer.send_keys(:enter)

    message = find("#messages article[data-message-id]", text: "Heads up")
    within(message) { assert_selector "span.mention", text: "@Bo Leaving" }
    assert_selector notice, text: "Bo Leaving isn't in #leadership and won't be notified."
    assert_not channel.channel_memberships.exists?(user: @bo)
    assert_not Mention.exists?(user: @bo)

    # Its × (it also goes by itself after 10 s)
    find(notice).find("button[aria-label='Dismiss']").click
    assert_no_selector notice

    # The channel's owner, in another browser, sees the message, not the notice
    using_session(:owner) do
      log_in_as(@user)
      visit organization_organization_channel_path(@organization, channel)
      within(find("#messages article[data-message-id]", text: "Heads up")) do
        assert_selector "span.mention", text: "@Bo Leaving"
      end
      assert_no_selector notice
    end
  end

  test "a public channel: the person is added and there is no notice" do
    channel = create_channel("open-plan")
    [ @user, @sender ].each { |u| ChannelMembership.find_or_create_by!(user: u, channel: channel) }

    log_in_as(@sender)
    composer = open_channel(channel)
    composer.click
    composer.send_keys("Join us ", "@Bo")
    within(suggestions) { assert_text "Not in channel, will be added" }
    find("[role='option']", text: "Bo Leaving").click
    assert_no_selector "[role='listbox']"
    composer.send_keys(:enter)

    within("#messages") { assert_selector "span.mention", text: "@Bo Leaving" }
    assert_selector "#messages [data-message-id]", text: "Join us"
    assert_no_selector notice
    assert channel.channel_memberships.exists?(user: @bo)
  end
end
