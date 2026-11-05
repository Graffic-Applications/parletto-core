require "application_system_test_case"
require "net/http"

# PCORE-348: with a thread open, a reply a bot posts through the bot API
# shows in the panel without a reload, whether the viewer wrote in the
# thread or not (or muted it).
class BotThreadReplyLiveSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("bot-thread-live@example.com", "Thread Viewer")
    @organization = create_organization("Bot Thread Live Org")
    @author = create_user("bot-thread-author@example.com", "Thread Author")
    OrganizationMembership.create!(user: @author, organization: @organization, role: "member")
    @channel = create_channel("bot-thread-room")
    [ @user, @author ].each { |user| user.ensure_membership_in(@channel) }

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Ticket bot")
    @bot.save!
    @bot.user.ensure_membership_in(@channel)
  end

  def post_bot_reply(text)
    uri = URI("#{Capybara.current_session.server.base_url}/api/v1/channels/#{@channel.id}/messages/#{@root.id}/replies")
    request = Net::HTTP::Post.new(uri)
    request.body = { message: { content: "<div>#{text}</div>" } }.to_json
    request["Authorization"] = "Bearer #{@bot.token}"
    request["Accept"] = "application/json"
    request["Content-Type"] = "application/json"
    response = Net::HTTP.start(uri.host, uri.port) { |http| http.request(request) }
    assert_equal "200", response.code
    JSON.parse(response.body).dig("message", "id")
  end

  def start_thread(root_user:)
    @root = MessageCreationService.create(params: { content: "<div>Can the bot look at PCORE-12?</div>" },
      user: root_user, channel: @channel, organization: @organization)
    ThreadReplyService.create(message: Message.new(content: "<div>Seconded</div>"), user: @author,
      channel: @channel, root_message: @root, organization: @organization)
  end

  def open_thread
    log_in_as(@user)
    visit organization_organization_channel_thread_path(@organization, @channel, @root)
    assert_selector "main", style: { transform: "none" }
    within("[aria-label='Thread']") { assert_text "Seconded" }
  end

  def assert_bot_reply_shows_live
    reply_id = post_bot_reply("On it, opening a PR")
    within("[aria-label='Thread']") do
      assert_selector "[data-message-id='#{reply_id}']", text: "On it, opening a PR"
      assert_text "Ticket bot"
    end
  end

  test "a viewer who wrote in the thread sees the bot's reply live" do
    start_thread(root_user: @user)
    open_thread
    assert_bot_reply_shows_live
  end

  test "a viewer who never wrote in the thread sees the bot's reply live" do
    start_thread(root_user: @author)
    open_thread
    assert_bot_reply_shows_live
  end

  test "a viewer who muted the thread still sees the bot's reply live" do
    start_thread(root_user: @user)
    ThreadParticipation.find_by!(user: @user, root_message: @root).update!(muted: true)
    open_thread
    assert_bot_reply_shows_live
  end

  test "replies arriving one after another all show, in order" do
    start_thread(root_user: @author)
    open_thread
    first = post_bot_reply("First update")
    second = post_bot_reply("Second update")
    within("[aria-label='Thread']") do
      assert_selector "[data-message-id='#{first}']", text: "First update"
      assert_selector "[data-message-id='#{second}']", text: "Second update"
      ids = all("[data-message-id]").map { |el| el["data-message-id"].to_i }
      assert_operator ids.index(first), :<, ids.index(second)
      assert_equal 1, ids.count(second)
    end
  end
end
