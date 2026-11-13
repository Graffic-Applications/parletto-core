require "test_helper"

# Photos and icons are stored without the "users/" or "organizations/" prefix
# of their database key (the asset Worker reads them that way), so stock
# Active Storage reads such as AnalyzeJob must still find the file.
class ActiveStorageUploadServiceTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  def setup
    @created_objects = []
    @user = create_user("upload-service@example.com", "Uploader")
    @organization = create_organization("Upload Service Organization")
  end

  test "a user photo upload is analyzed by ActiveStorage::AnalyzeJob" do
    blob = upload(@user, :photo, key_prefix: "users/#{@user.id}", key_folder: "photos")

    assert_match %r{\Ausers/#{@user.id}/photos/}, blob.key
    assert_analyzed blob
  end

  test "an organization icon upload is analyzed by ActiveStorage::AnalyzeJob" do
    blob = upload(@organization, :icon, key_prefix: "organizations/#{@organization.id}", key_folder: "icons")

    assert_match %r{\Aorganizations/#{@organization.id}/icons/}, blob.key
    assert_analyzed blob
  end

  test "stock blob reads find the file stored under the stripped key" do
    blob = upload(@user, :photo, key_prefix: "users/#{@user.id}", key_folder: "photos")
    content = file_fixture("avatar.png").binread

    assert_not blob.service.exist?(blob.key)
    assert_equal content, blob.download
    assert_equal content.byteslice(0, 8), blob.download_chunk(0...8)
    assert_equal content, blob.open(&:read)
  end

  private

  def upload(record, attachment_name, **options)
    ActiveStorageUploadService.new(
      record: record,
      attachment_name: attachment_name,
      file: Rack::Test::UploadedFile.new(file_fixture("avatar.png"), "image/png"),
      **options
    ).upload[:blob]
  end

  def assert_analyzed(blob)
    assert_enqueued_with(job: ActiveStorage::AnalyzeJob, args: [ blob ])
    perform_enqueued_jobs(only: ActiveStorage::AnalyzeJob)

    metadata = blob.reload.metadata
    assert metadata["analyzed"]
    assert metadata["width"].positive?
    assert metadata["height"].positive?
  end
end
