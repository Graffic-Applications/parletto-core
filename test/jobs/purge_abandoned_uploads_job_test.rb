require "test_helper"

# Files uploaded from the composer and never sent (the composer was
# left, the tab closed) are purged once they are old enough. Sent files stay.
class PurgeAbandonedUploadsJobTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("abandoned-uploader@example.com", "Uploader")
    @organization = create_organization("Abandoned Uploads Org")
    @channel = Channel.create!(name: "abandoned-uploads", kind: :private_channel,
      organization: @organization, created_by: @user)
    ChannelMembership.create!(user: @user, channel: @channel)
    log_in_as @user
  end

  test "purges a pending upload older than a day, under both storage keys" do
    blob = upload_from_composer
    assert stored?(blob)

    travel PurgeAbandonedUploadsJob::MAX_AGE + 1.minute do
      PurgeAbandonedUploadsJob.perform_now
    end

    assert_not ActiveStorage::Blob.exists?(blob.id), "the blob record is still there"
    assert_not stored?(blob), "the stored file is still there"
  end

  # The key an upload has while its file is written; a server killed then
  # (SIGKILL, out of memory) leaves the row with it (PCORE-549)
  test "purges an upload left under its stripped key" do
    blob = upload_from_composer
    blob.update_column(:key, blob.key.delete_prefix("organizations/"))
    assert stored?(blob)

    travel PurgeAbandonedUploadsJob::MAX_AGE + 1.minute do
      PurgeAbandonedUploadsJob.perform_now
    end

    assert_not ActiveStorage::Blob.exists?(blob.id), "the blob record is still there"
    assert_not stored?(blob), "the stored file is still there"
  end

  test "keeps a pending upload that may still be sent" do
    blob = upload_from_composer

    travel PurgeAbandonedUploadsJob::MAX_AGE - 1.minute do
      PurgeAbandonedUploadsJob.perform_now
    end

    assert ActiveStorage::Blob.exists?(blob.id)
    assert stored?(blob)
  end

  test "keeps files of sent messages" do
    upload = upload_response
    blob = ActiveStorage::Blob.find(upload["blob_id"])
    post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: trix_html(upload) } }, as: :json
    assert_response :success

    travel PurgeAbandonedUploadsJob::MAX_AGE + 1.minute do
      PurgeAbandonedUploadsJob.perform_now
    end

    assert ActiveStorage::Blob.exists?(blob.id)
    assert stored?(blob)
    get upload["url"]
    assert_response :redirect
  end

  test "keeps unattached uploads from before the uploader was recorded" do
    blob = upload_from_composer
    blob.update!(metadata: blob.metadata.except("uploaded_by_id"))

    travel PurgeAbandonedUploadsJob::MAX_AGE + 1.minute do
      PurgeAbandonedUploadsJob.perform_now
    end

    assert ActiveStorage::Blob.exists?(blob.id)
  end

  test "keeps unattached blobs outside composer uploads" do
    blob = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("icon"), filename: "icon.png",
      metadata: { uploaded_by_id: @user.id })
    blob.update_column(:key, "organizations/#{@organization.id}/icon/#{blob.key}")

    travel PurgeAbandonedUploadsJob::MAX_AGE + 1.minute do
      PurgeAbandonedUploadsJob.perform_now
    end

    assert ActiveStorage::Blob.exists?(blob.id)
  end

  test "runs on a recurring schedule in production" do
    tasks = YAML.load_file(Rails.root.join("config/recurring.yml")).fetch("production")
    task = tasks.values.find { |t| t["class"] == "PurgeAbandonedUploadsJob" }

    assert task, "PurgeAbandonedUploadsJob isn't scheduled in config/recurring.yml"
    assert task["schedule"].present?
  end

  private

  def upload_response
    post "/organizations/#{@organization.id}/files", params: { file: fixture_file_upload("avatar.png", "image/png") }
    assert_response :created
    response.parsed_body
  end

  def upload_from_composer
    ActiveStorage::Blob.find(upload_response["blob_id"])
  end

  def stored?(blob)
    blob.service.exist?(blob.key) || blob.service.exist?(blob.key.delete_prefix("organizations/"))
  end

  # What Trix puts in the composer's hidden input once the upload has finished
  def trix_html(upload)
    attachment = { sgid: upload["sgid"], contentType: upload["content_type"], filename: upload["filename"],
      filesize: upload["byte_size"], url: upload["url"], href: upload["url"] }
    %(<div>see this<figure data-trix-attachment="#{ERB::Util.html_escape(attachment.to_json)}" ) +
      %(data-trix-content-type="image/png" class="attachment attachment--preview"><img src="#{upload["url"]}"></figure></div>)
  end
end
