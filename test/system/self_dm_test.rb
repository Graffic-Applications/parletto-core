require "application_system_test_case"

# "Message yourself" (PCORE-730): the rail button opens your DM with
# yourself, made the first time, listed in the sidebar as "<Name> (you)".
# What you send there shows, leaves no badge and is still there after a
# reload. The New DM picker lists you first.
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

  test "Message yourself opens your own DM; a note sent there has no badge and stays after a reload" do
    visit organization_path(@organization)
    assert_selector "main", style: { transform: "none" }

    find("aside button[aria-label='Message yourself']").click
    assert_selector COMPOSER
    assert_current_path organization_organization_channel_path(@organization, self_dm)

    find(COMPOSER).send_keys("Buy oat milk", :enter)
    assert_selector "#messages [data-message-id]", text: "Buy oat milk"

    dm_link = "#{SIDEBAR} a[href='#{organization_organization_channel_path(@organization, self_dm)}']"
    assert_selector dm_link, text: "Ana Notes (you)"
    within(dm_link) { assert_no_selector "span.sr-only", text: "unread", visible: :all }
    assert_equal 0, self_dm.channel_memberships.sole.unread_count

    refresh
    assert_selector "#messages [data-message-id]", text: "Buy oat milk"
    assert_selector dm_link, text: "Ana Notes (you)"

    # Once only: the rail button brings back the same DM
    visit organization_path(@organization)
    find("aside button[aria-label='Message yourself']").click
    assert_selector "#messages [data-message-id]", text: "Buy oat milk"
    assert_equal 1, @organization.channels.where(self_dm_user_id: @user.id).count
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
