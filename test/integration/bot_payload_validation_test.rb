require "test_helper"

# PCORE-328: a bot's bad payload on a post, reply, edit or reaction is a 4xx
# in the bot error shape that says what to fix, never a 500 or a success that
# does nothing, so an agent fixes its payload instead of retrying
class BotPayloadValidationTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-payload-owner@example.com", "Payload Owner")
    @organization = create_organization("Bot Payload Org")
    @channel = create_channel("payload-room")
    ChannelMembership.create!(user: @user, channel: @channel)

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Payload bot")
    @bot.save!
    @bot.user.ensure_membership_in(@channel)
    @own = @channel.messages.create!(user: @bot.user, content: "<div>Deploy started</div>")
  end

  def auth
    { "Authorization" => "Bearer #{@bot.token}" }
  end

  def messages_path
    "/api/v1/channels/#{@channel.id}/messages"
  end

  # Each write, by name, with the request that sends +body+
  def writes
    {
      "post" => ->(body) { post messages_path, params: body, headers: auth, as: :json },
      "reply" => ->(body) { post "#{messages_path}/#{@own.id}/replies", params: body, headers: auth, as: :json },
      "edit" => ->(body) { patch "#{messages_path}/#{@own.id}", params: body, headers: auth, as: :json }
    }
  end

  def assert_error_shape(status, errors, context)
    assert_response status, context
    assert_equal({ "success" => false, "errors" => errors }, response.parsed_body, context)
    assert_equal "application/json", response.media_type
  end

  def assert_nothing_written
    assert_no_difference -> { Message.count } do
      assert_no_difference -> { MessageEdit.count } do
        yield
      end
    end
    assert_equal "Deploy started", @own.reload.plain_text.strip
  end

  # The write limit is 30 a minute, and each case is one write
  def with_fresh_write_limit(&block)
    Api::V1::BaseController.cache_store.stub(:increment, 1, &block)
  end

  test "blank content is a 422 on posts, replies and edits" do
    blanks = {
      "nil" => nil, "empty" => "", "spaces, tabs and newlines" => "   \n\t ", "an empty div" => "<div><br></div>",
      "&nbsp; entities" => "<div> &nbsp;&nbsp; </div>", "no-break spaces" => "  ",
      "zero-width characters" => "​⁠﻿"
    }
    with_fresh_write_limit do
      writes.each do |write, request|
        blanks.each do |name, content|
          assert_nothing_written { request.call({ message: { content: content } }) }
          assert_error_shape :unprocessable_entity, [ "Content can't be blank" ], "#{write}, #{name}"
        end
      end
    end
  end

  test "content without a usable value is a 422, edits included" do
    bodies = { "no content" => { message: { text: "hi" } }, "a list" => { message: { content: [ "hi" ] } },
      "an object" => { message: { content: { text: "hi" } } } }
    with_fresh_write_limit do
      writes.each do |write, request|
        bodies.each do |name, body|
          assert_nothing_written { request.call(body) }
          assert_error_shape :unprocessable_entity, [ "Content can't be blank" ], "#{write}, #{name}"
        end
      end
    end
  end

  test "content over the 4,000-character limit is a 422, and the limit itself is fine" do
    limit = ApplicationConstants::MAX_MESSAGE_LENGTH
    with_fresh_write_limit do
      writes.each do |write, request|
        [ "a" * (limit + 1), "<div>#{"a" * 100_000}</div>" ].each do |content|
          assert_nothing_written { request.call({ message: { content: content } }) }
          assert_error_shape :unprocessable_entity, [ "Content is too long (maximum is #{limit} characters)" ], write
        end

        request.call({ message: { content: "  #{"a" * limit}  " } })
        assert_response :success, write
        assert_equal true, response.parsed_body["success"]
      end
    end
  end

  test "a missing message, or one that isn't an object, is a 400" do
    with_fresh_write_limit do
      writes.each do |write, request|
        [ {}, { message: {} }, { message: "Deploy done" }, { message: [ "Deploy done" ] }, { content: "Deploy done" } ].each do |body|
          assert_nothing_written { request.call(body) }
          assert_error_shape :bad_request, [ "Missing required parameter: message" ], "#{write}, #{body}"
        end
      end
    end
  end

  test "a blank, too long or non-string emoji is a 422" do
    reactions_path = "#{messages_path}/#{@own.id}/reactions"
    cases = {
      nil => "Emoji is required", "" => "Emoji is required", "   " => "Emoji is required",
      "x" * 11 => "Emoji is too long (maximum is 10 characters)", ":not-ours:" => "Unknown emoji",
      5 => "Emoji must be a string", [ "👍" ] => "Emoji must be a string", { name: "👍" } => "Emoji must be a string"
    }
    with_fresh_write_limit do
      cases.each do |emoji, error|
        assert_no_difference -> { Reaction.count } do
          post reactions_path, params: { emoji: emoji }, headers: auth, as: :json
        end
        assert_error_shape :unprocessable_entity, [ error ], emoji.inspect
      end

      post reactions_path, params: { emoji: "👍" }, headers: auth, as: :json
      assert_response :success
    end
  end

  test "people get the same reasons in their own shape" do
    log_in_as @user
    post messages_path, params: { message: { content: " " } }, as: :json
    assert_response :unprocessable_entity
    assert_equal({ "errors" => [ "Content can't be blank" ] }, response.parsed_body)

    post messages_path, params: { message: "hi" }, as: :json
    assert_response :bad_request
    assert_equal [ "Missing required parameter: message" ], response.parsed_body["errors"]

    patch "#{messages_path}/#{@channel.messages.create!(user: @user, content: "<div>mine</div>").id}",
      params: { message: { content: "<div>edited</div>" } }, as: :json
    assert_response :success
  end
end
