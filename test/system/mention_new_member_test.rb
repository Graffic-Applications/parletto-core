require "application_system_test_case"

# Someone who joins the organization, then the channel, while a composer is
# open can be @-mentioned at once: the "@" suggestions used to be fetched
# once when the composer mounted, so they showed "No members found" until a
# reload (PCORE-652).
class MentionNewMemberTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("mention-new-ada@example.com", "Ada Owner")
    @organization = create_organization("Mention New Org")
    @channel = create_channel("launch")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @brigitte = create_user("mention-new-brigitte@example.com", "Brigitte Newcomer")
    log_in_as(@user)
  end

  def suggestions
    find("[role='listbox'][aria-label='Mention suggestions']")
  end

  test "a person who joins the organization and then the channel shows up in the open @ list" do
    await_cable_subscription { visit organization_organization_channel_path(@organization, @channel) }
    # The desktop channel pane slides in; click the composer once it is still
    assert_selector "main", style: { transform: "none" }

    composer = find("trix-editor[aria-label^='Message']")
    composer.click
    composer.send_keys("Welcome ", "@Brig")
    within(suggestions) { assert_text "No members found" }

    # Joins the organization (an invitation or invite link does this): not
    # in #launch yet, so offered as someone the mention adds
    OrganizationMembership.create!(user: @brigitte, organization: @organization, role: "member")
    within(suggestions) do
      assert_selector "[role='option']", text: "Brigitte Newcomer"
      assert_text "Not in channel, will be added"
    end

    # Then joins #launch
    ChannelMembership.create!(user: @brigitte, channel: @channel)
    within(suggestions) do
      assert_selector "[role='option']", text: "Brigitte Newcomer"
      assert_no_text "Not in channel, will be added"
    end

    find("[role='option']", text: "Brigitte Newcomer").click
    assert_no_selector "[role='listbox']"
    composer.send_keys(:enter)

    within("#messages") { assert_selector "span.mention", text: "@Brigitte Newcomer" }
    assert_equal [ @brigitte.id ], @channel.messages.where(user: @user).last.mentions.pluck(:user_id)
  end
end
