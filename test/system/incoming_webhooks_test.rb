require "application_system_test_case"
require "net/http"

# An admin creates an incoming webhook in organization settings,
# a script posts to its URL, and the message appears in the channel under the
# webhook's name with an APP badge. Revoking stops the URL.
class IncomingWebhooksSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("hooks-system@example.com", "Hooks Admin")
    @organization = create_organization("Hooks System Org")
    @channel = create_channel("deploys")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    log_in_as(@user)
  end

  def post_text(url, text)
    Net::HTTP.post(URI(url), { text: text }.to_json, "Content-Type" => "application/json")
  end

  test "create a webhook, post to it and see the message with the APP badge" do
    visit organization_organization_settings_integrations_path(@organization)
    assert_text "Post into a channel from scripts, CI or monitoring"
    click_button "New webhook"

    url = nil
    within("[role='dialog']") do
      fill_in "Display name", with: "Deploy bot"
      select "#deploys", from: "Channel"
      click_button "Create webhook"
      assert_text "It won't be shown again"
      url = find("input[aria-label='Webhook URL']").value
      click_button "Done"
    end
    assert_match %r{/hooks/[\w-]+\z}, url
    within("ul[aria-label='Incoming webhooks']") do
      assert_text "Deploy bot"
      assert_text "#deploys"
    end
    assert_no_text url

    # The channel is empty, so the message only shows up through its live
    # broadcast. Posted before the page has subscribed, after its history
    # fetch came back empty, the broadcast reached no one and "#messages"
    # never rendered (PCORE-507).
    await_cable_subscription { visit organization_organization_channel_path(@organization, @channel) }

    response = post_text(url, "Deployed <b>v1.2</b> to production")
    assert_equal "201", response.code

    within("#messages") do
      article = find("article", text: "Deployed <b>v1.2</b> to production")
      within(article) do
        assert_text "Deploy bot"
        assert_selector "[data-testid='app-badge']", text: "APP"
      end
    end

    visit organization_organization_settings_integrations_path(@organization)
    find("button[aria-label='Revoke Deploy bot']").click
    within("[role='dialog']") { click_button "Revoke" }
    assert_text "No webhooks yet."
    assert_equal "404", post_text(url, "after revoke").code
  end
end
