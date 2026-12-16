require "test_helper"

# A file uploaded from the composer and posted in a message must
# become an ActionText embed of that message, or the channel checks on
# /uploads, the files download endpoint and file deletion don't apply to it.
# These tests take the sgid from the real upload response, the way the
# composer does, instead of building it with blob.attachable_sgid.
class ComposerAttachmentTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("composer-author@example.com", "Composer Author")
    @member = create_user("composer-member@example.com", "Composer Member")
    @outsider = create_user("composer-outsider@example.com", "Composer Outsider")
    @organization = create_organization("Composer Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    OrganizationMembership.create!(user: @outsider, organization: @organization, role: "member")

    @private_channel = Channel.create!(name: "composer-private", kind: :private_channel,
      organization: @organization, created_by: @user)
    ChannelMembership.create!(user: @user, channel: @private_channel)
    ChannelMembership.create!(user: @member, channel: @private_channel)
  end

  test "a composer upload posted in a message is embedded and limited to the channel" do
    log_in_as @user
    upload = upload_from_composer
    blob = ActiveStorage::Blob.find(upload["blob_id"])

    post "/api/v1/channels/#{@private_channel.id}/messages", params: { message: { content: trix_html(upload) } }, as: :json
    assert_response :success
    message = @private_channel.messages.order(:id).last

    assert_equal [ blob ], message.content.embeds.map(&:blob)
    assert_equal [ blob ], message.content.body.attachables
    assert_equal [ @private_channel.id ], blob.attachments.map { |a| a.record.record.channel_id }

    # The message the client renders still shows the uploaded image
    rendered = response.parsed_body.dig("message", "content")
    assert_includes rendered, %(<img src="#{upload["url"]}")
    assert_includes rendered, "avatar.png"

    log_in_as @outsider
    get upload["url"]
    assert_response :not_found
    get "/organizations/#{@organization.id}/files/download", params: { key: blob.key }, as: :json
    assert_response :not_found
    delete "/organizations/#{@organization.id}/files/#{blob.id}", as: :json
    assert_response :not_found

    log_in_as @member
    get upload["url"]
    assert_response :redirect
    delete "/organizations/#{@organization.id}/files/#{blob.id}", as: :json
    assert_response :not_found

    log_in_as @user
    delete "/organizations/#{@organization.id}/files/#{blob.id}", as: :json
    assert_response :not_found
    assert ActiveStorage::Blob.exists?(blob.id)
  end

  test "an attachment removed by an edit stays in the edit history and in the channel" do
    log_in_as @user
    upload = upload_from_composer
    blob = ActiveStorage::Blob.find(upload["blob_id"])
    post "/api/v1/channels/#{@private_channel.id}/messages", params: { message: { content: trix_html(upload) } }, as: :json
    message = @private_channel.messages.order(:id).last

    perform_enqueued_jobs do
      patch "/api/v1/channels/#{@private_channel.id}/messages/#{message.id}",
        params: { message: { content: "<div>no file any more</div>" } }, as: :json
      assert_response :success
    end

    assert_empty message.reload.content.embeds
    assert ActiveStorage::Blob.exists?(blob.id), "the edit purged a file still in the edit history"
    assert_equal [ blob ], message.message_edits.sole.content.embeds.map(&:blob)

    log_in_as @outsider
    get upload["url"]
    assert_response :not_found
    delete "/organizations/#{@organization.id}/files/#{blob.id}", as: :json
    assert_response :not_found
  end

  test "posting a composer upload does not queue blob analysis" do
    log_in_as @user
    upload = upload_from_composer

    assert_no_enqueued_jobs only: ActiveStorage::AnalyzeJob do
      post "/api/v1/channels/#{@private_channel.id}/messages", params: { message: { content: trix_html(upload) } }, as: :json
    end
    assert_response :success
  end

  # The limit is 50 MB (PCORE-664). The checksum is read in chunks, so it
  # must still be the whole file's.
  test "a file of exactly the size limit uploads, one byte more is a 422" do
    log_in_as @user
    Tempfile.create([ "limit", ".bin" ], binmode: true) do |file|
      file.write(Random.bytes(ApplicationConstants::MAX_FILE_SIZE))
      file.flush

      post "/organizations/#{@organization.id}/files", params: { file: Rack::Test::UploadedFile.new(file.path, "application/octet-stream") },
        headers: { "Accept" => "application/json" }
      assert_response :success
      blob = ActiveStorage::Blob.find(response.parsed_body["blob_id"])
      assert_equal 50.megabytes, blob.byte_size
      assert_equal Digest::MD5.file(file.path).base64digest, blob.checksum

      file.write("x")
      file.flush
      assert_no_difference -> { ActiveStorage::Blob.count } do
        post "/organizations/#{@organization.id}/files", params: { file: Rack::Test::UploadedFile.new(file.path, "application/octet-stream") },
          headers: { "Accept" => "application/json" }
      end
      assert_response :unprocessable_entity
      assert_includes response.body, "File size must be less than 50MB"
    end
  end

  # Removing a pending upload from the composer deletes it
  test "the uploader can delete their own pending upload" do
    log_in_as @user
    upload = upload_from_composer
    assert_equal @user.id, ActiveStorage::Blob.find(upload["blob_id"]).metadata["uploaded_by_id"]

    delete "/organizations/#{@organization.id}/files/#{upload["blob_id"]}", as: :json
    assert_response :success
    assert_not ActiveStorage::Blob.exists?(upload["blob_id"])
  end

  # A full disk fails the write part-way: the composer shows the error, and
  # neither the blob row nor the partial file is left behind (PCORE-549)
  test "an upload that fails while writing leaves no blob and no partial file" do
    log_in_as @user
    service = ActiveStorage::Blob.service
    written = []
    failing_upload = ->(key, io, **) {
      path = service.path_for(key)
      FileUtils.mkdir_p(File.dirname(path))
      File.binwrite(path, io.read(10))
      written << path
      raise Errno::ENOSPC, "sendfile"
    }

    assert_no_difference -> { ActiveStorage::Blob.count } do
      service.stub(:upload, failing_upload) do
        post "/organizations/#{@organization.id}/files", params: { file: fixture_file_upload("avatar.png", "image/png") },
          headers: { "Accept" => "application/json" }
      end
    end

    assert_response :unprocessable_entity
    assert_includes response.body, "No space left on device"
    assert_equal 1, written.size
    assert_not File.exist?(written.first), "the partial file is still there"
  end

  test "another member cannot delete someone else's pending upload" do
    log_in_as @user
    upload = upload_from_composer

    log_in_as @member
    delete "/organizations/#{@organization.id}/files/#{upload["blob_id"]}", as: :json
    assert_response :not_found
    assert ActiveStorage::Blob.exists?(upload["blob_id"])
  end

  test "a pending upload with no recorded uploader cannot be deleted" do
    log_in_as @user
    upload = upload_from_composer
    blob = ActiveStorage::Blob.find(upload["blob_id"])
    blob.update!(metadata: blob.metadata.except("uploaded_by_id"))

    delete "/organizations/#{@organization.id}/files/#{blob.id}", as: :json
    assert_response :not_found
    assert ActiveStorage::Blob.exists?(blob.id)
  end

  private

  def upload_from_composer
    post "/organizations/#{@organization.id}/files", params: { file: fixture_file_upload("avatar.png", "image/png") }
    assert_response :created
    response.parsed_body
  end

  # What Trix puts in the composer's hidden input once the upload has finished
  def trix_html(upload)
    attachment = { sgid: upload["sgid"], contentType: upload["content_type"], filename: upload["filename"],
      filesize: upload["byte_size"], url: upload["url"], href: upload["url"] }
    %(<div>see this<figure data-trix-attachment="#{ERB::Util.html_escape(attachment.to_json)}" ) +
      %(data-trix-content-type="image/png" class="attachment attachment--preview"><img src="#{upload["url"]}"></figure></div>)
  end
end
