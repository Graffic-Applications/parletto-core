require "application_system_test_case"

# Your DM with yourself (PCORE-730), listed in the sidebar as
# "<Name> (you)". What you send there shows, leaves no badge and is still
# there after a reload. The New DM picker lists you first; there is no
# "Message yourself" button in the rail (PCORE-778).
class SelfDmSystemTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze
  SIDEBAR = "nav[aria-label='Channels and direct messages']".freeze

  def setup
    @created_objects = []
    @user = create_user("self-dm-system@example.com", "Ana Notes")
    @organization = create_organization("Self DM System Org")
    log_in_as(@user)
  end

  def self_dm
    @organization.channels.find_by(self_dm_user_id: @user.id)
  end

  test "the rail has no Message yourself button" do
    visit organization_path(@organization)
    assert_selector "main", style: { transform: "none" }
    assert_selector "aside a[title='Organization Settings']"
    assert_no_selector "[aria-label='Message yourself']"
  end

  test "a note sent to yourself has no badge and stays after a reload" do
    open_self_dm_from_picker
    find(COMPOSER).send_keys("Buy oat milk", :enter)
    assert_selector "#messages [data-message-id]", text: "Buy oat milk"
    assert_current_path organization_organization_channel_path(@organization, self_dm)

    dm_link = "#{SIDEBAR} a[href='#{organization_organization_channel_path(@organization, self_dm)}']"
    assert_selector dm_link, text: "Ana Notes (you)"
    within(dm_link) { assert_no_selector "span.sr-only", text: "unread", visible: :all }
    assert_equal 0, self_dm.channel_memberships.sole.unread_count

    refresh
    assert_selector "#messages [data-message-id]", text: "Buy oat milk"
    assert_selector dm_link, text: "Ana Notes (you)"

    # Once only: picking yourself again brings back the same DM
    open_self_dm_from_picker
    assert_selector "#messages [data-message-id]", text: "Buy oat milk"
    assert_equal 1, @organization.channels.where(self_dm_user_id: @user.id).count
  end

  def open_self_dm_from_picker
    visit organization_organization_new_dm_path(@organization)
    find("input[placeholder='Type a name…']").click
    within("[aria-label='People to message']") { click_on "Ana Notes (you)" }
  end

  test "the New DM picker lists you first and sends to your own DM" do
    visit organization_organization_new_dm_path(@organization)
    find("input[placeholder='Type a name…']").click
    within("[aria-label='People to message']") do
      assert_selector "button:first-child", text: "Ana Notes (you)"
      click_on "Ana Notes (you)"
    end

    find(COMPOSER).send_keys("Call the dentist", :enter)
    assert_selector "#messages [data-message-id]", text: "Call the dentist"
    assert_current_path organization_organization_channel_path(@organization, self_dm)
    assert_selector "#{SIDEBAR} a", text: "Ana Notes (you)"
  end
end
