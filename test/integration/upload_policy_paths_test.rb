require "test_helper"

# Every upload path asks the host's UploadPolicy before anything is stored,
# and a refusal shows its reason: a 403 with code "upload_policy" (PCORE-703).
# Profile photos and custom emoji are not uploads here.
class UploadPolicyPathsTest < ActionDispatch::IntegrationTest
  REASON = "Uploading files needs a paid plan.".freeze

  setup do
    @user = users(:one)
    @organization = organizations(:one)
    @policy = DenyingPolicy.new(REASON)
  end

  def file(name = "notes.txt", content = "hello", type: "text/plain")
    Rack::Test::UploadedFile.new(StringIO.new(content), type, original_filename: name)
  end

  def files_path
    "/organizations/#{@organization.id}/files"
  end

  def assert_denied_json
    assert_response :forbidden
    body = response.parsed_body
    assert_equal REASON, body["error"]
    assert_equal [ REASON ], body["errors"]
    assert_equal "upload_policy", body["code"]
  end

  def asked
    @policy.calls.sole.last
  end

  test "with no policy the composer's upload works as before" do
    log_in_as @user
    post files_path, params: { file: file, kind: "voice_clip" }, headers: { "Accept" => "application/json" }
    assert_response :created
  end

  test "the composer's upload says what it is, and the policy gets the file's size and type" do
    log_in_as @user
    { "attachment" => :attachment, "voice_clip" => :voice_clip, "share" => :share, "file" => :file,
      nil => :attachment, "slack_import" => :attachment }.each do |param, kind|
      @policy.calls.clear
      with_upload_policy(@policy) do
        assert_no_difference -> { ActiveStorage::Blob.count } do
          post files_path, params: { file: file("clip.webm", "x" * 1234, type: "audio/webm"), kind: param }.compact,
                           headers: { "Accept" => "application/json" }
        end
      end
      assert_denied_json
      assert_equal({ organization: @organization, user: @user, byte_size: 1234, content_type: "audio/webm", kind: kind }, asked)
    end
  end

  test "Trix's upload (an XHR, Accept */*) gets the JSON too" do
    log_in_as @user
    with_upload_policy(@policy) { post files_path, params: { file: file }, headers: { "Accept" => "*/*" } }
    assert_denied_json
  end

  test "a bot's message with files is refused and stores nothing" do
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "CI bot")
    bot.save!
    channel = @organization.channels.create!(name: "bot-uploads", created_by: @user)
    bot.user.ensure_membership_in(channel)

    with_upload_policy(@policy) do
      assert_no_difference -> { ActiveStorage::Blob.count } do
        assert_no_difference -> { Message.count } do
          post "/api/v1/channels/#{channel.id}/messages", params: { message: { content: "<div>log</div>" }, files: [ file("build.log") ] },
               headers: { "Authorization" => "Bearer #{bot.token}", "Accept" => "application/json" }
        end
      end
    end

    assert_response :forbidden
    assert_equal({ "success" => false, "errors" => [ REASON ] }, response.parsed_body)
    assert_equal :attachment, asked[:kind]
    assert_equal bot.user, asked[:user]
  end

  test "Active Storage's direct upload needs a member and asks with the declared size and type" do
    blob = { filename: "big.pdf", byte_size: 4096, checksum: Digest::MD5.base64digest("x"), content_type: "application/pdf" }

    post "/rails/active_storage/direct_uploads", params: { blob: blob }, as: :json
    assert_response :unauthorized

    log_in_as @user
    with_upload_policy(@policy) do
      assert_no_difference -> { ActiveStorage::Blob.count } do
        post "/rails/active_storage/direct_uploads", params: { blob: blob }, as: :json
      end
    end
    assert_denied_json
    assert_equal({ organization: @organization, user: @user, byte_size: 4096, content_type: "application/pdf", kind: :direct_upload }, asked)

    post "/rails/active_storage/direct_uploads", params: { blob: blob.merge(byte_size: ApplicationConstants::MAX_FILE_SIZE + 1) }, as: :json
    assert_response :unprocessable_entity

    assert_difference -> { ActiveStorage::Blob.count }, 1 do
      post "/rails/active_storage/direct_uploads", params: { blob: blob }, as: :json
    end
    assert_response :success
    assert response.parsed_body["signed_id"].present?
    assert response.parsed_body.dig("direct_upload", "url").present?
  end

  test "a profile photo isn't an upload for the policy" do
    log_in_as @user
    with_upload_policy(@policy) do
      post user_settings_photo_upload_path, params: { photo: fixture_file_upload("avatar.png", "image/png") },
                                            headers: { "Accept" => "application/json" }
    end
    assert_response :success
    assert_empty @policy.calls
  end
end
