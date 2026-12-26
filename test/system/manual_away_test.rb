require "application_system_test_case"

# Set yourself as away / active from the user menu (PCORE-729): the
# user's presence_visible, the same as /away and /active. Others stop
# seeing the green dot at once, and see it again when set back to active.
class ManualAwayTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("away-owner@example.com", "Org Owner")
    @olive = create_user("away-olive@example.com", "Olive Watcher")
    @bruno = create_user("away-bruno@example.com", "Bruno Away")
    @organization = create_organization("Away Org")
    [ @olive, @bruno ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end
    @channel = Channel.create!(name: "away-presence", kind: :public_channel, organization: @organization, created_by: @olive)
    [ @olive, @bruno ].each { |user| ChannelMembership.create!(user: user, channel: @channel) }
    @cache = Rails.cache
    Rails.cache = ActiveSupport::Cache::MemoryStore.new
  end

  def teardown
    Rails.cache = @cache
  end

  def open_user_menu
    find("aside button[aria-haspopup='menu'][aria-label='User menu']").click
  end

  def bruno_row
    find("ul[aria-label='Channel members'] li", text: "Bruno Away")
  end

  test "set yourself as away hides your dot from others until set active" do
    using_session(:olive) do
      log_in_as(@olive)
      visit organization_organization_channel_path(@organization, @channel)
      find("button[aria-label='Channel actions']").click
      click_button "Members"
      assert bruno_row.has_no_css?(".bg-green-500", visible: :all)
    end

    log_in_as(@bruno)
    await_cable_subscription { visit organization_organization_channel_path(@organization, @channel) }

    using_session(:olive) do
      assert bruno_row.has_css?(".bg-green-500 .sr-only", text: "Online", visible: :all)
    end

    open_user_menu
    find("[role='menuitem']", text: "Set yourself as away").click
    assert_text "You appear away"
    assert_not @bruno.reload.presence_visible

    using_session(:olive) do
      assert bruno_row.has_no_css?(".bg-green-500", visible: :all)
    end

    # It's on the user, not the page: a reload still offers active
    await_cable_subscription { visit organization_organization_channel_path(@organization, @channel) }
    open_user_menu
    find("[role='menuitem']", text: "Set yourself as active").click
    assert_text "Others can see when you're online"
    assert @bruno.reload.presence_visible

    using_session(:olive) do
      assert bruno_row.has_css?(".bg-green-500 .sr-only", text: "Online", visible: :all)
    end

    open_user_menu
    assert_selector "[role='menuitem']", text: "Set yourself as away"
  end
end
