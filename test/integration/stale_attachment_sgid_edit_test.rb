require "test_helper"

# A backup restored under a new SECRET_KEY_BASE holds attachment sgids that no
# longer verify. Editing such a message used to drop its embeds and purge the
# files (PCORE-547).
class StaleAttachmentSgidEditTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  def setup
    @created_objects = []
    @user = create_user("stale-sgid-author@example.com", "Stale Author")
    @organization = create_organization("Stale Sgid Org")
    @channel = create_channel("stale-sgid")
    ChannelMembership.create!(user: @user, channel: @channel)
    @blobs = [ upload("one.png"), upload("two.png") ]
    @message = MessageCreationService.create(user: @user, channel: @channel, organization: @organization,
      params: { content: "<div>two files</div>" + @blobs.map { |blob| attachment_html(blob) }.join })
    assert @message.persisted?, @message.errors.full_messages.to_sentence
    assert_equal 2, embed_count
    sign_sgids_with_another_key
  end

  test "editing with the same body keeps both files and re-signs their sgids" do
    assert_empty @message.content.body.attachables.grep(ActiveStorage::Blob)

    assert_no_enqueued_jobs only: ActiveStorage::PurgeJob do
      result = MessageEditService.update(message: @message, params: { content: @message.content.body.to_trix_html },
        user: @user, organization: @organization)
      assert result.success, result.errors.to_sentence
    end

    assert_equal 2, embed_count
    assert_files_kept
    assert_equal @blobs.sort_by(&:id), @message.reload.content.body.attachables.grep(ActiveStorage::Blob).sort_by(&:id)
  end

  test "re-saving the stored body in place keeps both files" do
    assert_no_enqueued_jobs only: ActiveStorage::PurgeJob do
      @message.content.update!(body: "<div>edited</div>" + @message.content.body.to_html)
    end

    assert_equal 2, embed_count
    assert_files_kept
  end

  test "a file the edit removes stays in the edit history" do
    kept_html = ActionText::Fragment.wrap(@message.content.body.to_html)
    kept_html.find_all(ActionText::Attachment.tag_name).last.remove

    # The removed file's purge is enqueued, and gives up while the history embeds it
    perform_enqueued_jobs only: ActiveStorage::PurgeJob do
      result = MessageEditService.update(message: @message, params: { content: kept_html.to_html.sub("two files", "one file") },
        user: @user, organization: @organization)
      assert result.success, result.errors.to_sentence
    end

    assert_equal [ @blobs.first ], @message.reload.content.embeds.map(&:blob)
    assert_equal @blobs.sort_by(&:id), @message.message_edits.sole.content.embeds.map(&:blob).sort_by(&:id)
    assert_files_kept
  end

  test "an attachment whose url names no key keeps the file it already embeds" do
    stored = @message.content.read_attribute_before_type_cast(:body)
    @message.content.update_column(:body, stored.gsub(%r{url="[^"]*"}, 'url="https://elsewhere.example.com/x"'))
    @message.content.reload

    assert_no_enqueued_jobs only: ActiveStorage::PurgeJob do
      @message.content.update!(body: "<div>edited</div>" + @message.content.body.to_html)
    end

    assert_equal 2, embed_count
  end

  private

  def upload(filename)
    ActiveStorage::Blob.create_and_upload!(io: StringIO.new("png bytes #{filename}"), filename: filename,
      content_type: "image/png", key: "organizations/#{@organization.id}/files/#{SecureRandom.alphanumeric(28)}.png")
  end

  def attachment_html(blob)
    %(<action-text-attachment sgid="#{blob.attachable_sgid}" content-type="image/png" ) +
      %(url="https://cdn.example.com/#{blob.key}" filename="#{blob.filename}" filesize="#{blob.byte_size}" ) +
      %(previewable="true"></action-text-attachment>)
  end

  # As a restore under a new SECRET_KEY_BASE leaves them
  def sign_sgids_with_another_key
    verifier = SignedGlobalID.verifier
    SignedGlobalID.verifier = ActiveSupport::MessageVerifier.new("another-secret-key-base")
    fragment = ActionText::Fragment.wrap(@message.content.read_attribute_before_type_cast(:body))
    fragment.find_all(ActionText::Attachment.tag_name).each do |node|
      node["sgid"] = @blobs.find { |blob| node["url"].end_with?(blob.key) }.attachable_sgid
    end
    @message.content.update_column(:body, fragment.to_html)
  ensure
    SignedGlobalID.verifier = verifier
    @message.content.reload
  end

  def embed_count
    ActiveStorage::Attachment.where(record: @message.content).count
  end

  def assert_files_kept
    @blobs.each do |blob|
      assert ActiveStorage::Blob.exists?(blob.id), "#{blob.filename} was deleted"
      assert blob.service.exist?(blob.key), "#{blob.filename} is gone from disk"
    end
  end
end
