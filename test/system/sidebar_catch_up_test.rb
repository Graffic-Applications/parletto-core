require "application_system_test_case"

# The sidebar of a page left open (a phone that was asleep) shows channels
# added and renamed while it missed the pushes, without a reload: after the
# cable reconnects, and when the user comes back with the cable still up
# (PCORE-655).
class SidebarCatchUpTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("sidebar-catch-up-ada@example.com", "Ada Sidebar")
    @organization = create_organization("Sidebar Catch Up Org")
    @owner = create_user("sidebar-catch-up-otto@example.com", "Otto Owner")
    OrganizationMembership.create!(user: @owner, organization: @organization, role: "member")
    @general = create_channel("catch-up-general")
    @old = create_channel("catch-up-old-name")
    [ @user, @owner ].each { |user| [ @general, @old ].each { |channel| user.ensure_membership_in(channel) } }
  end

  # What the user would have been sent goes nowhere
  def while_missing_pushes(&block)
    NotificationBroadcaster.stub(:deliver, nil) do
      NotificationBroadcaster.stub(:deliver_to_users, nil, &block)
    end
  end

  def open_general
    log_in_as(@user)
    await_cable_subscription { visit organization_organization_channel_path(@organization, @general) }
    assert_selector "main", style: { transform: "none" }
    assert_selector sidebar_link(@old), text: "catch-up-old-name"
    execute_script("window.__notReloaded = true")
  end

  def change_the_sidebar
    while_missing_pushes do
      @new = Channel.create!(name: "catch-up-added", organization: @organization, created_by: @owner)
      @created_objects << @new
      @user.ensure_membership_in(@new)
      @old.update!(name: "catch-up-new-name")
    end
  end

  def assert_sidebar_changed
    assert_selector sidebar_link(@new), text: "catch-up-added"
    assert_selector sidebar_link(@old), text: "catch-up-new-name"
    assert_no_text "catch-up-old-name"
    assert evaluate_script("window.__notReloaded"), "the page should not have reloaded"
  end

  def sidebar_link(channel)
    "nav a[href='#{organization_organization_channel_path(@organization, channel)}']"
  end

  test "channels added and renamed while the cable was down show after it reconnects" do
    open_general
    change_the_sidebar
    assert_no_selector sidebar_link(@new)

    drop_cable_connections

    assert_sidebar_changed
  end

  test "a push lost with the cable up is caught up when the user comes back" do
    open_general
    change_the_sidebar
    assert_no_selector sidebar_link(@new)

    # Back more than 30 seconds later, the cable never dropped
    execute_script(<<~JS)
      const realNow = Date.now.bind(Date);
      Date.now = () => realNow() + 31000;
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
    JS

    assert_sidebar_changed
    assert_equal 1, evaluate_script("window.__cableConnects"), "the cable should not have reconnected"
  end
end
