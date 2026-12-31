require "test_helper"

# Owners add and delete custom emoji through /api/v1/custom_emojis;
# every member lists them and reacts with them. The images are served to
# members of the organization only.
class CustomEmojisTest < ActionDispatch::IntegrationTest
  # The smallest GIF: 1x1, one color
  GIF = "GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00\xFF\xFF\xFF!\xF9\x04\x01\x00\x00\x00\x00,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;".b

  def setup
    @created_objects = []
    @user = create_user("emoji-owner@example.com", "Emoji Owner")
    @member = create_user("emoji-member@example.com", "Emoji Member")
    @outsider = create_user("emoji-outsider@example.com", "Emoji Outsider")
    @organization = create_organization("Emoji Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @other_organization = Organization.create!(name: "Other Emoji Org")
    @created_objects << @other_organization
    OrganizationMembership.create!(user: @outsider, organization: @other_organization, role: "owner")
  end

  def png
    fixture_file_upload("avatar.png", "image/png")
  end

  def upload(name, file = png)
    post "/api/v1/custom_emojis", params: { name: name, image: file }, headers: { "Accept" => "application/json" }
  end

  def temp_upload(bytes, content_type, filename)
    file = Tempfile.new([ "emoji", File.extname(filename) ], binmode: true)
    file.write(bytes)
    file.rewind
    Rack::Test::UploadedFile.new(file.path, content_type, true, original_filename: filename)
  end

  test "an owner adds an emoji, members list it and its image is served to members only" do
    log_in_as @user
    assert_difference "CustomEmoji.count", 1 do
      upload("shipit")
    end
    assert_response :created
    body = response.parsed_body["custom_emoji"]
    assert_equal "shipit", body["name"]
    url = body["url"]
    assert_match %r{\A/uploads/organizations/#{@organization.id}/icons/emoji-}, url

    log_in_as @member
    get "/api/v1/custom_emojis", as: :json
    assert_response :success
    assert_equal [ "shipit" ], response.parsed_body["custom_emojis"].map { |e| e["name"] }
    get url
    assert_response :redirect

    log_in_as @outsider
    get url
    assert_response :not_found
  end

  test "a GIF is accepted" do
    log_in_as @user
    upload("blink", temp_upload(GIF, "image/gif", "blink.gif"))
    assert_response :created
  end

  test "names are checked and unique in the organization" do
    log_in_as @user
    upload("shipit")
    assert_response :created

    assert_no_difference [ "CustomEmoji.count", "ActiveStorage::Blob.count" ] do
      upload("shipit")
      assert_response :unprocessable_entity
      upload("Ship It")
      assert_response :unprocessable_entity
      upload("")
      assert_response :unprocessable_entity
    end
  end

  test "the image must be a PNG, GIF or WebP of at most 256 KB" do
    log_in_as @user
    assert_no_difference [ "CustomEmoji.count", "ActiveStorage::Blob.count" ] do
      upload("svg", temp_upload("<svg xmlns='http://www.w3.org/2000/svg'/>", "image/svg+xml", "x.svg"))
      assert_response :unprocessable_entity
      assert_equal [ "The image must be a PNG, GIF or WebP" ], response.parsed_body["errors"]

      # Declared as a PNG, but it isn't one
      upload("fake", temp_upload("<html><script>alert(1)</script></html>", "image/png", "fake.png"))
      assert_response :unprocessable_entity

      upload("big", temp_upload(file_fixture("avatar.png").binread + ("\0" * 256.kilobytes), "image/png", "big.png"))
      assert_response :unprocessable_entity
      assert_equal [ "The image must be 256 KB or smaller" ], response.parsed_body["errors"]

      post "/api/v1/custom_emojis", params: { name: "none" }, headers: { "Accept" => "application/json" }
      assert_response :unprocessable_entity
    end
  end

  test "members can list but not add or delete emoji" do
    emoji = add_emoji("shipit")
    log_in_as @member

    assert_no_difference "CustomEmoji.count" do
      upload("nope")
      assert_response :forbidden
      delete "/api/v1/custom_emojis/#{emoji.id}", as: :json
      assert_response :forbidden
    end
  end

  test "non-members get nothing, and can't touch another organization's emoji" do
    emoji = add_emoji("shipit")
    log_in_as @outsider

    get "/api/v1/custom_emojis", as: :json
    assert_equal [], response.parsed_body["custom_emojis"]

    # The outsider owns their own organization, so this is the 404 of an emoji
    # not in it
    delete "/api/v1/custom_emojis/#{emoji.id}", as: :json
    assert_response :not_found
    assert CustomEmoji.exists?(emoji.id)
  end

  test "an owner deletes an emoji; reactions with it stay as text" do
    emoji = add_emoji("shipit")
    channel = create_channel("emoji-react")
    ChannelMembership.create!(user: @user, channel: channel)
    message = Message.create!(user: @user, channel: channel, content: "<div>:shipit:</div>")
    log_in_as @user

    post "/api/v1/channels/#{channel.id}/messages/#{message.id}/reactions", params: { emoji: ":shipit:" }, as: :json
    assert_response :success
    assert_equal [ ":shipit:" ], response.parsed_body["message"]["reactions"].map { |r| r["emoji"] }

    delete "/api/v1/custom_emojis/#{emoji.id}", as: :json
    assert_response :success
    assert_not CustomEmoji.exists?(emoji.id)
    assert_equal [ ":shipit:" ], message.reload.reactions.map(&:emoji)
    assert_includes message.get_html_content, ":shipit:"
  end

  test "a reaction with an unknown custom emoji is refused" do
    channel = create_channel("emoji-unknown")
    ChannelMembership.create!(user: @user, channel: channel)
    message = Message.create!(user: @user, channel: channel, content: "<div>hi</div>")
    log_in_as @user

    assert_no_difference "Reaction.count" do
      post "/api/v1/channels/#{channel.id}/messages/#{message.id}/reactions", params: { emoji: ":nope:" }, as: :json
    end
    assert_response :unprocessable_entity
  end

  def add_alias(name, target)
    post "/api/v1/custom_emojis", params: { name: name, alias_for: target }, headers: { "Accept" => "application/json" }
  end

  test "an owner adds an alias of a standard emoji; reacting with it reacts with the emoji" do
    channel = create_channel("emoji-alias")
    ChannelMembership.create!(user: @user, channel: channel)
    message = Message.create!(user: @user, channel: channel, content: "<div>ship it?</div>")
    log_in_as @user

    assert_no_difference "ActiveStorage::Blob.count" do
      add_alias("lgtm", "👍")
    end
    assert_response :created
    body = response.parsed_body["custom_emoji"]
    assert_equal [ "lgtm", "👍", nil ], body.values_at("name", "alias_for", "url")

    post "/api/v1/channels/#{channel.id}/messages/#{message.id}/reactions", params: { emoji: ":lgtm:" }, as: :json
    assert_response :success
    assert_equal [ "👍" ], response.parsed_body["message"]["reactions"].map { |r| r["emoji"] }

    # The same reaction: removing :lgtm: removes the 👍
    delete "/api/v1/channels/#{channel.id}/messages/#{message.id}/reactions/#{ERB::Util.url_encode(":lgtm:")}", as: :json
    assert_response :success
    assert_equal 0, message.reactions.count
  end

  test "an alias of a custom emoji is listed with its image and goes with it" do
    shipit = add_emoji("shipit")
    add_alias("ship", ":shipit:")
    assert_response :created

    log_in_as @member
    get "/api/v1/custom_emojis", as: :json
    listed = response.parsed_body["custom_emojis"].index_by { |e| e["name"] }
    assert_nil listed["shipit"]["alias_for"]
    assert_equal ":shipit:", listed["ship"]["alias_for"]
    # The target's image, for clients that don't know aliases
    assert_equal listed["shipit"]["url"], listed["ship"]["url"]
    assert listed["ship"]["url"].present?

    log_in_as @user
    delete "/api/v1/custom_emojis/#{shipit.id}", as: :json
    assert_response :success
    get "/api/v1/custom_emojis", as: :json
    assert_equal [], response.parsed_body["custom_emojis"]
  end

  test "an alias is checked like an emoji" do
    add_emoji("shipit")
    assert_no_difference "CustomEmoji.count" do
      # Name taken by an emoji
      add_alias("shipit", "👍")
      assert_response :unprocessable_entity
      add_alias("Bad Name", "👍")
      assert_response :unprocessable_entity
      add_alias("nope", ":unknown:")
      assert_response :unprocessable_entity
      add_alias("nope", "not an emoji")
      assert_response :unprocessable_entity
      add_alias("nope", "")
      assert_response :unprocessable_entity
    end

    add_alias("lgtm", "👍")
    assert_response :created
    # Name taken by an alias
    assert_no_difference "CustomEmoji.count" do
      upload("lgtm")
      assert_response :unprocessable_entity
    end

    log_in_as @member
    assert_no_difference "CustomEmoji.count" do
      add_alias("mine", "👍")
      assert_response :forbidden
    end
  end

  private

  def add_emoji(name)
    log_in_as @user
    upload(name)
    assert_response :created
    CustomEmoji.find(response.parsed_body["custom_emoji"]["id"])
  end
end
