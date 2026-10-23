require "test_helper"

# PCORE-99: deleting a message (a soft delete) must make its files
# unreachable. /uploads and the asset Worker's check (asset_access) answer 404
# for them right away, and PurgeMessageAttachmentsJob then removes them from
# the message, its edit history and storage.
class MessageDeletionAttachmentTest < ActionDispatch::IntegrationTest
  SECRET = "test-asset-cookie-secret"

  def setup
    @created_objects = []
    @user = create_user("deletion-author@example.com", "Deletion Author")
    @member = create_user("deletion-member@example.com", "Deletion Member")
    @organization = create_organization("Deletion Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")

    @channel = Channel.create!(name: "deletion-private", kind: :private_channel,
      organization: @organization, created_by: @user)
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @member, channel: @channel)
  end

  test "deleting a message makes its file 404 on /uploads and asset_access, then purges it" do
    log_in_as @user
    upload = upload_from_composer
    blob = ActiveStorage::Blob.find(upload["blob_id"])
    message = post_message(trix_html(upload))
    assert_readable(upload, blob)

    log_in_as @user
    assert_enqueued_with(job: PurgeMessageAttachmentsJob, args: [ message ]) do
      delete "/api/v1/channels/#{@channel.id}/messages/#{message.id}", as: :json
      assert_response :success
    end
    assert_not_readable(upload, blob)

    perform_enqueued_jobs only: PurgeMessageAttachmentsJob
    assert_purged(blob)
    assert_not_readable(upload, blob)

    # The tombstone keeps its text, without the file
    message.reload
    assert_empty message.content.embeds
    assert_includes message.content.to_plain_text, "see this"
    assert_not_includes message.content.body.to_html, "action-text-attachment"
  end

  test "deleting a thread reply makes its file 404 and purges it" do
    log_in_as @user
    root = post_message("<div>root</div>")
    upload = upload_from_composer
    blob = ActiveStorage::Blob.find(upload["blob_id"])

    post "/api/v1/channels/#{@channel.id}/messages/#{root.id}/replies",
      params: { message: { content: trix_html(upload) } }, as: :json
    assert_response :success
    reply = root.replies.sole
    assert_readable(upload, blob)

    log_in_as @user
    perform_enqueued_jobs only: PurgeMessageAttachmentsJob do
      delete "/api/v1/channels/#{@channel.id}/messages/#{reply.id}", as: :json
      assert_response :success
    end

    assert_purged(blob)
    assert_not_readable(upload, blob)
    assert_not root.reload.deleted?
  end

  test "an organization owner deleting someone else's message purges its file" do
    log_in_as @member
    upload = upload_from_composer
    blob = ActiveStorage::Blob.find(upload["blob_id"])
    message = post_message(trix_html(upload))

    log_in_as @user
    perform_enqueued_jobs only: PurgeMessageAttachmentsJob do
      delete "/api/v1/channels/#{@channel.id}/messages/#{message.id}", as: :json
      assert_response :success
    end

    assert_purged(blob)
    assert_not_readable(upload, blob)
  end

  test "a file kept only in the edit history of a deleted message is purged" do
    log_in_as @user
    upload = upload_from_composer
    blob = ActiveStorage::Blob.find(upload["blob_id"])
    message = post_message(trix_html(upload))
    patch "/api/v1/channels/#{@channel.id}/messages/#{message.id}",
      params: { message: { content: "<div>no file any more</div>" } }, as: :json
    assert_response :success
    edit = message.message_edits.sole
    assert_equal [ blob ], edit.content.embeds.map(&:blob)

    perform_enqueued_jobs only: PurgeMessageAttachmentsJob do
      delete "/api/v1/channels/#{@channel.id}/messages/#{message.id}", as: :json
      assert_response :success
    end

    assert_purged(blob)
    assert_empty edit.reload.content.embeds
    assert_includes edit.content.to_plain_text, "see this"
  end

  test "a file also embedded in another live message stays readable for that message" do
    log_in_as @user
    upload = upload_from_composer
    blob = ActiveStorage::Blob.find(upload["blob_id"])
    deleted = post_message(trix_html(upload))
    kept = post_message(trix_html(upload))

    perform_enqueued_jobs only: PurgeMessageAttachmentsJob do
      delete "/api/v1/channels/#{@channel.id}/messages/#{deleted.id}", as: :json
      assert_response :success
    end

    assert ActiveStorage::Blob.exists?(blob.id)
    assert_equal [ blob ], kept.reload.content.embeds.map(&:blob)
    assert_empty deleted.reload.content.embeds
    assert_readable(upload, blob)
  end

  test "destroying the organization deletes the stored file under its storage key" do
    log_in_as @user
    upload = upload_from_composer
    blob = ActiveStorage::Blob.find(upload["blob_id"])
    post_message(trix_html(upload))
    storage_key = PresignedUrlService.storage_key_for(blob)
    assert blob.service.exist?(storage_key)

    perform_enqueued_jobs { @organization.destroy! }

    assert_not ActiveStorage::Blob.exists?(blob.id)
    assert_not blob.service.exist?(storage_key)
  end

  private

  def upload_from_composer
    post "/organizations/#{@organization.id}/files", params: { file: fixture_file_upload("avatar.png", "image/png") }
    assert_response :created
    response.parsed_body
  end

  def post_message(content)
    post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: content } }, as: :json
    assert_response :success
    @channel.messages.find(response.parsed_body.dig("message", "id"))
  end

  # What Trix puts in the composer's hidden input once the upload has finished
  def trix_html(upload)
    attachment = { sgid: upload["sgid"], contentType: upload["content_type"], filename: upload["filename"],
      filesize: upload["byte_size"], url: upload["url"], href: upload["url"] }
    %(<div>see this<figure data-trix-attachment="#{ERB::Util.html_escape(attachment.to_json)}" ) +
      %(data-trix-content-type="image/png" class="attachment attachment--preview"><img src="#{upload["url"]}"></figure></div>)
  end

  def assert_readable(upload, blob)
    [ @user, @member ].each do |user|
      log_in_as user
      get upload["url"]
      assert_response :redirect, "/uploads refused #{user.name}"
      check_access(user, blob.key)
      assert_response :no_content, "asset_access refused #{user.name}"
    end
  end

  def assert_not_readable(upload, blob)
    [ @user, @member ].each do |user|
      log_in_as user
      get upload["url"]
      assert_response :not_found, "/uploads served a deleted message's file to #{user.name}"
      check_access(user, blob.key)
      assert_response :not_found, "asset_access allowed a deleted message's file for #{user.name}"
      get "/organizations/#{@organization.id}/files/download", params: { key: blob.key }, as: :json
      assert_response :not_found, "files download served a deleted message's file to #{user.name}"
    end
  end

  def assert_purged(blob)
    assert_not ActiveStorage::Blob.exists?(blob.id), "the blob record is still there"
    assert_not blob.service.exist?(blob.key)
    assert_not blob.service.exist?(blob.key.delete_prefix("organizations/")), "the stored file is still there"
  end

  def check_access(user, key)
    AssetCookieService.stub(:secret!, SECRET) do
      token = AssetCookieService.issue_for_user(user: user)
      get "/api/v1/auth/asset_access", params: { key: key }, headers: { "Authorization" => "Bearer #{token}" }, as: :json
    end
  end
end
