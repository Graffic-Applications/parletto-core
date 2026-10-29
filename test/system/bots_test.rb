require "application_system_test_case"
require "net/http"

# PCORE-254: an admin creates a bot in organization settings and sees its
# token once, adds it to a channel, a script posts with the token and the
# message appears under the bot's name with a BOT badge. Revoking stops the
# token.
class BotsSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("bots-system@example.com", "Bots Admin")
    @organization = create_organization("Bots System Org")
    @channel = create_channel("deploys")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    log_in_as(@user)
  end

  def post_message(token, text)
    url = "#{Capybara.current_session.server.base_url}/api/v1/channels/#{@channel.id}/messages"
    uri = URI(url)
    request = Net::HTTP::Post.new(uri)
    request.body = { message: { content: "<div>#{text}</div>" } }.to_json
    request["Authorization"] = "Bearer #{token}"
    request["Accept"] = "application/json"
    request["Content-Type"] = "application/json"
    Net::HTTP.start(uri.host, uri.port) { |http| http.request(request) }
  end

  test "create a bot, see its token once, post with it and revoke it" do
    visit organization_organization_settings_integrations_path(@organization)
    assert_text "let a bot read and post through the API"
    click_button "New bot"

    token = nil
    within("[role='dialog']") do
      fill_in "Bot name", with: "Deploy bot"
      attach_file "Avatar (optional)", file_fixture("avatar.png")
      click_button "Create bot"
      assert_text "It won't be shown again"
      token = find("input[aria-label='Bot token']").value
      click_button "Done"
    end
    assert_match(/\Apbot_[\w-]+\z/, token)

    within("ul[aria-label='Bots']") do
      assert_text "Deploy bot"
      assert_text "#{token.first(Bot::SHOWN_PREFIX_LENGTH)}…"
      assert_text "In no channels yet."
      find("select[aria-label='Add Deploy bot to a channel']").select("#deploys")
      click_button "Add"
      assert_selector "button[aria-label='Remove Deploy bot from #deploys']"
    end
    # Shown once: not on the page any more, nor after a reload
    assert_no_text token
    visit organization_organization_settings_integrations_path(@organization)
    within("ul[aria-label='Bots']") { assert_text "Deploy bot" }
    assert_no_text token

    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }

    response = post_message(token, "Deployed v1.2 to production")
    assert_equal "200", response.code

    within("#messages") do
      article = find("article", text: "Deployed v1.2 to production")
      within(article) do
        assert_text "Deploy bot"
        assert_selector "[data-testid='bot-badge']", text: "BOT"
      end
    end

    visit organization_organization_settings_integrations_path(@organization)
    find("button[aria-label='Revoke Deploy bot']").click
    within("[role='dialog']") { click_button "Revoke" }
    assert_text "No bots yet."
    assert_equal "401", post_message(token, "after revoke").code
  end
end
