require "test_helper"

# With a bot token, a message or a thread reply can carry files,
# sent as multipart files[]. They are stored like a composer upload (same
# key, 50 MB limit), embedded like one, listed in the bot's reads and its event
# feed, and downloaded with the token.
class BotMessageFilesTest < ActionDispatch::IntegrationTest
  LOG = "build ok\nall 42 tests passed\n".freeze

  def setup
    @created_objects = []
    @user = create_user("bot-files-owner@example.com", "Files Owner")
    @outsider = create_user("bot-files-outsider@example.com", "Files Outsider")
    @organization = create_organization("Bot Files Org")
    OrganizationMembership.create!(user: @outsider, organization: @organization, role: "member")
    @channel = create_channel("bot-files-room")
    @other_channel = create_channel("bot-files-other-room")
    @user.ensure_membership_in(@channel)
    @user.ensure_membership_in(@other_channel)

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "CI bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)
  end

  def auth(extra = {})
    { "Authorization" => "Bearer #{@token}", "Accept" => "application/json" }.merge(extra)
  end

  def text_file(content = LOG, filename: "build.log", type: "text/plain")
    Rack::Test::UploadedFile.new(StringIO.new(content), type, original_filename: filename)
  end

  def messages_path(channel = @channel)
    "/api/v1/channels/#{channel.id}/messages"
  end

  # The rate limit counters and Idempotency-Keys are kept, for the block
  def with_stores(&block)
    memory_store = ActiveSupport::Cache::MemoryStore.new
    store = Api::V1::BaseController.cache_store
    store.stub(:increment, ->(*args, **kwargs) { memory_store.increment(*args, **kwargs) }) do
      store.stub(:read, ->(*args, **kwargs) { memory_store.read(*args, **kwargs) }) do
        store.stub(:write, ->(*args, **kwargs) { memory_store.write(*args, **kwargs) }) do
          Rails.stub(:cache, ActiveSupport::Cache::MemoryStore.new, &block)
        end
      end
    end
  end

  # A multipart body built by hand, so a retry can use another boundary, as
  # curl does on every run
  def multipart(boundary, content:, filename:, data:)
    [
      "--#{boundary}",
      %(Content-Disposition: form-data; name="message[content]"),
      "",
      content,
      "--#{boundary}",
      %(Content-Disposition: form-data; name="files[]"; filename="#{filename}"),
      "Content-Type: text/plain",
      "",
      data,
      "--#{boundary}--",
      ""
    ].join("\r\n")
  end

  test "a bot posts a message with a text file, reads it back and downloads it" do
    post messages_path, params: { message: { content: "<div>CI log attached</div>" }, files: [ text_file ] }, headers: auth
    assert_response :success

    message = @channel.messages.order(:id).last
    blob = message.content.embeds.sole.blob
    assert_equal "build.log", blob.filename.to_s
    assert_match %r{\Aorganizations/#{@organization.id}/files/[A-Za-z0-9]{28}\.log\z}, blob.key
    assert_equal @bot.user.id.to_s, blob.metadata["uploaded_by_id"].to_s

    attachment = {
      "id" => blob.id, "filename" => "build.log", "content_type" => "text/plain", "byte_size" => LOG.bytesize,
      "download_path" => "#{messages_path}/#{message.id}/attachments/#{blob.id}"
    }
    assert_equal [ attachment ], response.parsed_body.dig("message", "attachments")
    # Rendered as a person's upload of the same file is, text first
    content = response.parsed_body.dig("message", "content")
    assert_includes content, "CI log attached"
    assert_includes content, %(<span class="attachment__name">build.log</span>)

    get "#{messages_path}/#{message.id}", headers: auth
    assert_equal [ attachment ], response.parsed_body.dig("message", "attachments")
    get messages_path, headers: auth
    assert_equal [ attachment ], response.parsed_body["messages"].find { |m| m["id"] == message.id }["attachments"]

    get attachment["download_path"], headers: auth
    assert_response :success
    assert_equal LOG, response.body
    assert_equal "text/plain", response.media_type
    assert_match(/attachment; filename="build.log"/, response.headers["Content-Disposition"])

    # The person's web reads are unchanged, and the person reads the file as before
    log_in_as @user
    get "#{messages_path}/#{message.id}", as: :json
    assert_not response.parsed_body["message"].key?("attachments")
    get "/organizations/#{@organization.id}/files/download", params: { key: blob.key }, as: :json
    assert_response :success
    # Outside the public channel: someone who can preview it reads the file
    # (PCORE-608), a guest can't
    log_in_as @outsider
    get "/organizations/#{@organization.id}/files/download", params: { key: blob.key }, as: :json
    assert_response :success
    OrganizationMembership.find_by!(user: @outsider, organization: @organization).update!(role: "guest")
    get "/organizations/#{@organization.id}/files/download", params: { key: blob.key }, as: :json
    assert_response :not_found
  end

  test "a person's composer upload shows in the bot's reads and event feed" do
    log_in_as @user
    post "/organizations/#{@organization.id}/files", params: { file: text_file("a,b\n1,2\n", filename: "report.csv", type: "text/csv") }
    upload = response.parsed_body
    html = %(<div>numbers<action-text-attachment sgid="#{upload["sgid"]}" content-type="text/csv" ) +
      %(url="#{upload["url"]}" filename="report.csv" filesize="#{upload["byte_size"]}"></action-text-attachment></div>)
    post messages_path, params: { message: { content: html } }, as: :json
    assert_response :success
    message = @channel.messages.order(:id).last
    reset!

    get "/api/v1/bot/events", params: { after_id: message.id - 1 }, headers: auth
    assert_response :success
    event = response.parsed_body["events"].find { |e| e["id"] == message.id }
    assert_equal [ [ upload["blob_id"], "report.csv", "text/csv" ] ],
      event["attachments"].map { |a| a.values_at("id", "filename", "content_type") }

    get event["attachments"].first["download_path"], headers: auth
    assert_response :success
    assert_equal "a,b\n1,2\n", response.body
  end

  test "a bot replies in a thread with files only" do
    root = Message.create!(user: @user, channel: @channel, content: "<div>Run the tests?</div>")

    post "#{messages_path}/#{root.id}/replies", headers: auth,
      params: { files: [ text_file, text_file("diff --git a/x b/x\n", filename: "fix.diff", type: "text/x-diff") ] }
    assert_response :success

    reply = root.replies.sole
    assert_equal %w[build.log fix.diff], response.parsed_body.dig("message", "attachments").map { |a| a["filename"] }
    get "#{messages_path}/#{root.id}/thread", headers: auth
    assert_equal %w[build.log fix.diff], response.parsed_body["replies"].sole["attachments"].map { |a| a["filename"] }

    get "#{messages_path}/#{reply.id}/attachments/#{reply.content.embeds.max_by(&:id).blob_id}", headers: auth
    assert_equal "diff --git a/x b/x\n", response.body
  end

  test "an over-limit file is a 422 and stores nothing" do
    big = text_file("a" * (ApplicationConstants::MAX_FILE_SIZE + 1), filename: "huge.log")

    assert_no_difference -> { ActiveStorage::Blob.count } do
      assert_no_difference -> { Message.count } do
        post messages_path, params: { message: { content: "<div>too big</div>" }, files: [ text_file, big ] }, headers: auth
      end
    end
    assert_response :unprocessable_entity
    assert_equal({ "success" => false, "errors" => [ "huge.log: File size must be less than 50MB" ] }, response.parsed_body)
  end

  test "too many files, or files that aren't uploads, are a 422" do
    files = Array.new(Api::V1::MessagesController::MAX_FILES_PER_MESSAGE + 1) { |i| text_file(filename: "#{i}.log") }
    assert_no_difference -> { ActiveStorage::Blob.count } do
      post messages_path, params: { files: files }, headers: auth
    end
    assert_response :unprocessable_entity
    assert_equal [ "At most 10 files per message" ], response.parsed_body["errors"]

    post messages_path, params: { message: { content: "<div>hi</div>" }, files: [ "build.log" ] }, headers: auth, as: :json
    assert_response :unprocessable_entity
    assert_equal [ "files must be file uploads in a multipart/form-data request" ], response.parsed_body["errors"]
  end

  test "a message that can't be posted leaves no file behind" do
    @bot.user.channel_memberships.find_by(channel: @channel).destroy

    assert_no_difference -> { ActiveStorage::Blob.count } do
      post messages_path, params: { files: [ text_file ] }, headers: auth
    end
    assert_response :not_found

    # A text over the length limit fails after the files are stored
    @bot.user.ensure_membership_in(@channel)
    too_long = "<div>#{"a" * (ApplicationConstants::MAX_MESSAGE_LENGTH + 1)}</div>"
    assert_no_difference -> { ActiveStorage::Blob.count } do
      post messages_path, params: { message: { content: too_long }, files: [ text_file ] }, headers: auth
    end
    assert_response :unprocessable_entity
  end

  test "a retry with the same Idempotency-Key and another boundary is one message and one file" do
    with_stores do
      bodies = %w[curl-boundary-1 curl-boundary-2].map do |boundary|
        [ boundary, multipart(boundary, content: "<div>log</div>", filename: "build.log", data: LOG) ]
      end

      assert_difference -> { Message.count } => 1, -> { ActiveStorage::Blob.count } => 1 do
        bodies.each do |boundary, body|
          post messages_path, params: body,
            headers: auth("Idempotency-Key" => "ci-run-7", "CONTENT_TYPE" => "multipart/form-data; boundary=#{boundary}")
          assert_response :success
        end
      end
      assert_equal "true", response.headers["Idempotent-Replayed"]
      assert_equal [ "build.log" ], response.parsed_body.dig("message", "attachments").map { |a| a["filename"] }

      # Other file contents under the same key are another request
      post messages_path, params: multipart("x", content: "<div>log</div>", filename: "build.log", data: "other"),
        headers: auth("Idempotency-Key" => "ci-run-7", "CONTENT_TYPE" => "multipart/form-data; boundary=x")
      assert_response :unprocessable_entity
      assert_equal [ "Idempotency-Key reused with a different request" ], response.parsed_body["errors"]
    end
  end

  test "a file is only downloaded from its own message, in a channel the bot is in" do
    post messages_path, params: { files: [ text_file ] }, headers: auth
    message = @channel.messages.order(:id).last
    blob = message.content.embeds.sole.blob
    other = Message.create!(user: @user, channel: @channel, content: "<div>no files</div>")
    hidden = Message.create!(user: @user, channel: @other_channel, content: "<div>elsewhere</div>")

    get "#{messages_path}/#{other.id}/attachments/#{blob.id}", headers: auth
    assert_response :not_found
    get "#{messages_path(@other_channel)}/#{hidden.id}/attachments/#{blob.id}", headers: auth
    assert_response :not_found
    assert_equal [ "Resource not found" ], response.parsed_body["errors"]

    message.update!(deleted_at: Time.current)
    get "#{messages_path}/#{message.id}/attachments/#{blob.id}", headers: auth
    assert_response :not_found
  end
end
