require "test_helper"

# Every action in BOT_ACTIONS keeps the bot contract on failure
# (322, 323, 325, 326): JSON, {"success":false,"errors":[...]},
# X-Request-Id and the X-RateLimit-* headers. The actions come from
# BOT_ACTIONS and their paths from the route set, so a new bot endpoint fails
# here until it has a scenario below.
class BotApiContractTest < ActionDispatch::IntegrationTest
  # "controller#action" => how to make it fail with a valid bot token.
  # path: the route's parameters, as symbols resolved by #path_value;
  # params: the request body or query; json: false sends no Accept header,
  # for actions that can't fail otherwise (a 406).
  SCENARIOS = {
    "api/v1/bot#show" => { status: :not_acceptable, json: false },
    "api/v1/bot_events#index" => { status: :bad_request },
    "api/v1/bot_commands#index" => { status: :not_acceptable, json: false },
    "api/v1/bot_commands#update" => { status: :unprocessable_content, params: { commands: "deploy" } },
    "api/v1/bot_commands#destroy" => { status: :not_found, path: { name: :unknown_command } },
    "api/v1/channels#index" => { status: :not_acceptable, json: false },
    "api/v1/channels#show" => { status: :not_found, path: { id: :other_channel } },
    "api/v1/channels#members" => { status: :not_found, path: { id: :other_channel } },
    # A name already taken in the organization
    "api/v1/channels#create" => { status: :unprocessable_content, params: { channel: { name: "contract-room" } } },
    "api/v1/channels#join" => { status: :forbidden, path: { id: :private_channel } },
    "api/v1/channels#search" => { status: :not_acceptable, json: false },
    "api/v1/channels#leave" => { status: :not_found, path: { id: :other_channel } },
    "api/v1/channels#update" => { status: :not_found, path: { id: :other_channel },
      params: { channel: { description: "Status" } } },
    "api/v1/channels#toggle_mute" => { status: :not_found, path: { id: :other_channel } },
    "api/v1/channels#notification_level" => { status: :not_found, path: { id: :other_channel }, params: { level: "muted" } },
    "api/v1/channels#star" => { status: :not_found, path: { id: :other_channel }, params: { starred: true } },
    "api/v1/channels#sidebar_section" => { status: :not_found, path: { id: :other_channel }, params: { sidebar_section_id: nil } },
    "api/v1/messages#index" => { status: :not_found, path: { channel_id: :other_channel } },
    "api/v1/messages#search" => { status: :not_found, path: { channel_id: :other_channel }, params: { q: "bots" } },
    "api/v1/messages#show" => { status: :not_found, path: { channel_id: :other_channel, id: :other_message } },
    "api/v1/messages#thread" => { status: :not_found, path: { channel_id: :other_channel, id: :other_message } },
    "api/v1/messages#create" => { status: :not_found, path: { channel_id: :other_channel },
      params: { message: { content: "<div>hi</div>" } } },
    "api/v1/messages#update" => { status: :not_found, path: { channel_id: :other_channel, id: :other_message },
      params: { message: { content: "<div>hi</div>" } } },
    "api/v1/messages#destroy" => { status: :not_found, path: { channel_id: :other_channel, id: :other_message } },
    "api/v1/messages#replies" => { status: :not_found, path: { channel_id: :other_channel, id: :other_message },
      params: { message: { content: "<div>hi</div>" } } },
    "api/v1/messages#reactions" => { status: :not_found, path: { channel_id: :other_channel, id: :other_message },
      params: { emoji: "👀" } },
    "api/v1/messages#destroy_reaction" => { status: :not_found,
      path: { channel_id: :other_channel, id: :other_message, emoji: :emoji } },
    "api/v1/messages#attachment" => { status: :not_found,
      path: { channel_id: :other_channel, id: :other_message, attachment_id: :other_message } },
    "api/v1/messages#edit_history" => { status: :not_found, path: { channel_id: :other_channel, id: :other_message } },
    "api/v1/messages#mark_read" => { status: :not_found, path: { channel_id: :other_channel, id: :other_message } },
    "api/v1/messages#mark_unread" => { status: :not_found, path: { channel_id: :other_channel, id: :other_message } },
    "api/v1/messages#toggle_thread_mute" => { status: :not_found, path: { channel_id: :other_channel, id: :other_message } },
    "api/v1/messages#destroy_link_preview" => { status: :not_found, path: { channel_id: :other_channel, id: :other_message } },
    "api/v1/pins#index" => { status: :not_found, path: { channel_id: :other_channel } },
    "api/v1/pins#create" => { status: :not_found, path: { channel_id: :other_channel }, params: { message_id: 1 } },
    "api/v1/pins#destroy" => { status: :not_found, path: { channel_id: :other_channel, message_id: :other_message } },
    "api/v1/channel_bookmarks#index" => { status: :not_found, path: { channel_id: :other_channel } },
    "api/v1/channel_bookmarks#create" => { status: :not_found, path: { channel_id: :other_channel },
      params: { title: "Runbook", url: "https://example.com/runbook" } },
    "api/v1/channel_bookmarks#update" => { status: :not_found, path: { channel_id: :other_channel, id: :other_message },
      params: { title: "Runbook" } },
    "api/v1/channel_bookmarks#destroy" => { status: :not_found, path: { channel_id: :other_channel, id: :other_message } },
    "api/v1/channel_canvases#show" => { status: :not_found, path: { channel_id: :other_channel } },
    "api/v1/channel_canvases#update" => { status: :not_found, path: { channel_id: :other_channel },
      params: { body: "<div>Runbook</div>", version: 0 } },
    "api/v1/channel_canvases#revisions" => { status: :not_found, path: { channel_id: :other_channel } },
    "api/v1/channel_canvases#revision" => { status: :not_found,
      path: { channel_id: :other_channel, revision_id: :other_message } },
    "api/v1/channel_documents#index" => { status: :not_found, path: { channel_id: :other_channel } },
    "api/v1/channel_documents#show" => { status: :not_found, path: { channel_id: :other_channel, id: :other_message } },
    "api/v1/channel_documents#create" => { status: :not_found, path: { channel_id: :other_channel },
      params: { title: "Runbook", body_markdown: "# Runbook" } },
    "api/v1/channel_documents#update" => { status: :not_found, path: { channel_id: :other_channel, id: :other_message },
      params: { body: "<div>Runbook</div>", version: 1 } },
    "api/v1/channel_documents#destroy" => { status: :not_found, path: { channel_id: :other_channel, id: :other_message } },
    "api/v1/channel_documents#revisions" => { status: :not_found, path: { channel_id: :other_channel, id: :other_message } },
    "api/v1/channel_documents#revision" => { status: :not_found,
      path: { channel_id: :other_channel, id: :other_message, revision_id: :other_message } },
    "api/v1/document_comments#index" => { status: :not_found,
      path: { channel_id: :other_channel, document_id: :other_message } },
    "api/v1/document_comments#create" => { status: :not_found,
      path: { channel_id: :other_channel, document_id: :other_message },
      params: { quoted_text: "Runbook", start_offset: 0, end_offset: 7, body: "Hi" } },
    "api/v1/document_comments#replies" => { status: :not_found,
      path: { channel_id: :other_channel, document_id: :other_message, thread_id: :other_message }, params: { body: "Hi" } },
    "api/v1/document_comments#update" => { status: :not_found,
      path: { channel_id: :other_channel, document_id: :other_message, thread_id: :other_message }, params: { resolved: true } },
    "api/v1/message_forwards#create" => { status: :not_found, path: { message_id: :other_message },
      params: { channel_id: 1 } },
    "api/v1/polls#create" => { status: :not_found, path: { channel_id: :other_channel },
      params: { poll: { question: "Lunch?", options: %w[Pizza Sushi] } } },
    "api/v1/polls#vote" => { status: :not_found, path: { channel_id: :other_channel, id: :other_message },
      params: { option_id: 1 } },
    "api/v1/custom_emojis#index" => { status: :not_acceptable, json: false },
    "api/v1/people#index" => { status: :not_acceptable, json: false },
    "api/v1/user_groups#index" => { status: :not_acceptable, json: false },
    "api/v1/mentions#index" => { status: :bad_request, params: { before: "nope" } },
    "api/v1/sent_messages#index" => { status: :bad_request, params: { before: "nope" } },
    "api/v1/message_search#index" => { status: :bad_request, params: { q: "bots", before: "nope" } },
    "api/v1/threads#index" => { status: :not_acceptable, json: false },
    "api/v1/threads#unread" => { status: :not_acceptable, json: false },
    "api/v1/unreads#index" => { status: :not_acceptable, json: false },
    "api/v1/organizations#mark_all_read" => { status: :not_found, path: { id: :other_organization } },
    # Also the organization's list (PCORE-810), which has no channel to miss
    "api/v1/scheduled_messages#index" => { status: :not_acceptable, json: false, path: { channel_id: :other_channel } },
    "api/v1/scheduled_messages#create" => { status: :not_found, path: { channel_id: :other_channel },
      params: { content: "<div>hi</div>", send_at: "2030-01-01T09:00:00Z" } },
    "api/v1/scheduled_messages#update" => { status: :not_found, path: { id: :other_message },
      params: { content: "<div>hi</div>" } },
    "api/v1/scheduled_messages#destroy" => { status: :not_found, path: { id: :other_message } },
    "api/v1/scheduled_messages#send_now" => { status: :not_found, path: { id: :other_message } },
    "api/v1/saved_messages#index" => { status: :not_acceptable, json: false },
    "api/v1/saved_messages#create" => { status: :not_found, path: { message_id: :other_message } },
    "api/v1/saved_messages#update" => { status: :not_found, path: { message_id: :other_message },
      params: { completed: true } },
    "api/v1/saved_messages#destroy" => { status: :not_found, path: { message_id: :other_message } },
    "api/v1/message_reminders#index" => { status: :not_acceptable, json: false },
    "api/v1/message_reminders#create" => { status: :not_found, path: { message_id: :other_message },
      params: { remind_at: "2030-01-01T09:00:00Z" } },
    "api/v1/message_reminders#destroy" => { status: :not_found, path: { id: :other_message } },
    "api/v1/sidebar_sections#index" => { status: :not_acceptable, json: false },
    "api/v1/sidebar_sections#create" => { status: :unprocessable_content, params: { sidebar_section: { name: "" } } },
    "api/v1/sidebar_sections#update" => { status: :not_found, path: { id: :other_section },
      params: { sidebar_section: { name: "Renamed" } } },
    "api/v1/sidebar_sections#destroy" => { status: :not_found, path: { id: :other_section } },
    "api/v1/notification_keywords#index" => { status: :not_acceptable, json: false },
    "api/v1/notification_keywords#create" => { status: :unprocessable_content, params: { notification_keyword: { keyword: "" } } },
    "api/v1/notification_keywords#destroy" => { status: :not_found, path: { id: :other_message } },
    "api/v1/blocks#index" => { status: :not_acceptable, json: false },
    "api/v1/blocks#create" => { status: :not_found, params: { user_id: 0 } },
    "api/v1/blocks#destroy" => { status: :not_acceptable, json: false, path: { user_id: :other_message } },
    "api/v1/content_reports#create" => { status: :not_found, params: { user_id: 0 } },
    "api/v1/not_found#show" =>{ status: :not_found, path: { path: :unknown_path } }
  }.freeze

  def setup
    @created_objects = []
    @user = create_user("bot-contract-owner@example.com", "Contract Owner")
    @organization = create_organization("Bot Contract Org")
    @channel = create_channel("contract-room")
    @other_channel = create_channel("contract-other-room")
    @private_channel = Channel.create!(name: "contract-secret", organization: @organization, created_by: @user, kind: :private_channel)
    @created_objects << @private_channel
    [ @channel, @other_channel, @private_channel ].each { |channel| ChannelMembership.create!(user: @user, channel: channel) }

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Contract bot")
    @bot.save!
    @bot.user.ensure_membership_in(@channel)
    @other_message = @other_channel.messages.create!(user: @user, content: "<div>Not for bots</div>")
    # A person's section: a bot's update or destroy of it is a 404
    @other_section = @user.sidebar_sections.create!(organization: @organization, name: "Theirs")
  end

  def bot_actions
    Api::V1::BaseController::BOT_ACTIONS.flat_map { |controller, actions| actions.map { |action| "#{controller}##{action}" } }
  end

  def routes_for(key)
    controller, action = key.split("#")
    Rails.application.routes.routes.select { |route| route.defaults[:controller] == controller && route.defaults[:action] == action }
  end

  def path_value(name)
    case name
    when :other_channel then @other_channel.id
    when :other_message then @other_message.id
    when :other_section then @other_section.id
    when :private_channel then @private_channel.id
    when :other_organization then other_organization.id
    when :emoji then "👀"
    when :unknown_path then "no/such/path"
    when :unknown_command then "no-such-command"
    else raise ArgumentError, "Unknown path value #{name.inspect}"
    end
  end

  def other_organization
    @other_organization ||= Organization.create!(name: "Bot Contract Elsewhere").tap { |org| @created_objects << org }
  end

  test "every BOT_ACTIONS action has a scenario and a route" do
    problems = []
    (bot_actions - SCENARIOS.keys).each do |key|
      problems << "#{key} is in BOT_ACTIONS but has no scenario in #{self.class}::SCENARIOS: " \
        "add one that makes it fail with a valid bot token"
    end
    (SCENARIOS.keys - bot_actions).each { |key| problems << "#{key} has a scenario but isn't in BOT_ACTIONS" }
    bot_actions.select { |key| routes_for(key).empty? }.each { |key| problems << "#{key} is in BOT_ACTIONS but no route reaches it" }

    assert problems.empty?, problems.join("\n")
  end

  test "every BOT_ACTIONS route fails in the bot error shape with the bot headers" do
    problems = []

    (bot_actions & SCENARIOS.keys).each do |key|
      scenario = SCENARIOS.fetch(key)
      path_params = (scenario[:path] || {}).transform_values { |name| path_value(name) }

      routes_for(key).each do |route|
        path = route.format(path_params)
        # match ... via: :all has no verb
        verb = route.verb.presence&.downcase || "get"
        headers = { "Authorization" => "Bearer #{@bot.token}" }
        options = { headers: headers }
        options[:params] = scenario[:params] if scenario[:params]
        options[:as] = :json unless scenario[:json] == false

        send(verb, path, **options)
        label = "#{key} (#{verb.upcase} #{path})"
        problems.concat(contract_problems(label, scenario[:status], key))
      end
    end

    assert problems.empty?, "Bot API contract broken:\n#{problems.join("\n")}"
  end

  # Routes people use that bots don't: a valid bot token gets a 403 in the
  # bot error shape. Deleting a document comment stays people-only.
  PEOPLE_ONLY = %w[
    api/v1/document_comments#destroy_comment
  ].freeze

  test "people-only routes answer a bot 403 in the bot error shape" do
    document = ChannelDocument.create_for!(channel: @channel, user: @user, title: "Plan", body: "<div>Plan</div>")
    path_params = { channel_id: @channel.id, document_id: document.id, thread_id: 1, id: 1 }
    problems = []
    (PEOPLE_ONLY & bot_actions).each { |key| problems << "#{key} is in BOT_ACTIONS: move it to SCENARIOS" }

    PEOPLE_ONLY.each do |key|
      routes = routes_for(key)
      problems << "#{key}: no route" if routes.empty?
      routes.each do |route|
        path = route.format(path_params)
        verb = route.verb.downcase
        send(verb, path, headers: { "Authorization" => "Bearer #{@bot.token}" }, params: { body: "Hi" }, as: :json)
        label = "#{key} (#{verb.upcase} #{path})"
        problems << "#{label}: status #{response.status}, expected 403" unless response.status == 403
        body = (JSON.parse(response.body) rescue nil)
        problems << "#{label}: body #{response.body.truncate(200)}" unless body.is_a?(Hash) && body["success"] == false &&
          body["errors"].is_a?(Array) && body["errors"].any?
      end
    end

    assert problems.empty?, problems.join("\n")
  end

  private

  def contract_problems(label, status, key)
    problems = []
    expected = Rack::Utils.status_code(status)
    problems << "#{label}: status #{response.status}, expected #{expected}" unless response.status == expected
    problems << "#{label}: Content-Type #{response.media_type.inspect}, expected application/json" unless response.media_type == "application/json"

    body = (JSON.parse(response.body) rescue nil)
    unless body.is_a?(Hash) && body.keys.sort == %w[errors success] && body["success"] == false &&
        body["errors"].is_a?(Array) && body["errors"].any? && body["errors"].all?(String)
      problems << "#{label}: body #{response.body.truncate(200)}, expected {\"success\":false,\"errors\":[String,...]} and nothing else"
    end

    problems << "#{label}: no X-Request-Id" if response.headers["X-Request-Id"].blank?

    write = Api::V1::BaseController::BOT_WRITE_ACTIONS.fetch(key.split("#").first, []).include?(key.split("#").last)
    limit = write ? Api::V1::BaseController::BOT_WRITE_LIMIT : Api::V1::BaseController::BOT_READ_LIMIT
    problems << "#{label}: X-RateLimit-Limit #{response.headers["X-RateLimit-Limit"].inspect}, expected #{limit}" unless response.headers["X-RateLimit-Limit"] == limit.to_s
    %w[X-RateLimit-Remaining X-RateLimit-Reset].each do |header|
      problems << "#{label}: no #{header}" unless response.headers[header].to_s.match?(/\A\d+\z/)
    end
    problems
  end
end
