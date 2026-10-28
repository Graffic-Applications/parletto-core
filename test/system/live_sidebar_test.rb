require "application_system_test_case"

# PCORE-112: being added to a channel or DM shows up in the other user's
# sidebar live, over their NotificationsChannel stream, without a reload.
class LiveSidebarTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("olive-live-sidebar@example.com", "Olive Owner")
    @bruno = create_user("bruno-live-sidebar@example.com", "Bruno Member")
    @organization = create_organization("Live Sidebar Org")
    @created_objects << OrganizationMembership.create!(user: @bruno, organization: @organization, role: "member")
  end

  test "a channel and a DM appear in the added user's sidebar without a reload" do
    using_session(:bruno) do
      log_in_as(@bruno)
      visit "/organizations/#{@organization.id}"
      assert_text "No recent DMs"
      assert_no_text "release-planning"
    end

    log_in_as(@user)
    visit "/organizations/#{@organization.id}"
    assert_text "No recent DMs"

    api_post("/api/v1/channels", channel: { name: "release-planning" }, member_ids: [ @bruno.id ])
    api_post("/api/v1/channels/create_dm", member_ids: [ @bruno.id ], message: { content: "Hi Bruno" })

    using_session(:bruno) do
      assert_text "release-planning"
      assert_text "Olive Owner"
      assert_no_text "No recent DMs"

      # PCORE-195: a named navigation, and the unread badge reads as a count
      nav = "nav[aria-label='Channels and direct messages']"
      assert_selector "#{nav} a", text: "Olive Owner"
      assert_selector "#{nav} a span.sr-only", text: "unread message", visible: :all
    end

    channel = @organization.channels.find_by!(name: "release-planning")
    visit "/organizations/#{@organization.id}/channels/#{channel.id}"
    assert_selector "nav[aria-label='Channels and direct messages'] a[aria-current='page']", text: "release-planning"
    assert_selector "main"
  ensure
    @created_objects.concat(@organization.channels.where.not(name: "General").to_a) if @organization
  end

  private

  # Posts as the signed-in user from their browser, like the app's API client does
  def api_post(path, body)
    status = page.evaluate_async_script(<<~JS, path, body.to_json)
      const [path, body, done] = arguments;
      fetch(path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "X-CSRF-Token": document.querySelector('meta[name="csrf-token"]')?.content || "",
        },
        body,
      }).then((response) => done(response.status), () => done(0));
    JS
    assert_equal 200, status, "POST #{path} failed"
  end
end
