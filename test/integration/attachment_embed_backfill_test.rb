require "test_helper"

# Messages posted before the composer sent attachable sgids hold their
# files as remote images with no embed. The backfill links them to their blobs.
class AttachmentEmbedBackfillTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("backfill-author@example.com", "Backfill Author")
    @organization = create_organization("Backfill Org")
    @channel = Channel.create!(name: "backfill-private", kind: :private_channel,
      organization: @organization, created_by: @user)
    ChannelMembership.create!(user: @user, channel: @channel)
  end

  test "relinks an attachment by its old sgid" do
    blob = composer_blob
    message = post_old_attachment(blob, sgid: blob.to_sgid.to_s)
    assert_empty message.content.embeds

    logged = []
    AttachmentEmbedBackfill.run(logger: ->(line) { logged << line })

    rich_text = message.reload.content
    assert_equal [ blob ], rich_text.embeds.map(&:blob)
    assert_equal [ blob ], rich_text.body.attachables
    assert_equal [ "Relinked 1 attachment in 1 rich text (0 attachments matched no file)" ], logged
  end

  test "relinks an attachment by its url once the old sgid has expired" do
    [ "https://cdn.example.com/%s", "/uploads/%s" ].each do |url_format|
      blob = composer_blob
      message = post_old_attachment(blob, sgid: "expired--sgid", url: format(url_format, blob.key))

      AttachmentEmbedBackfill.run

      assert_equal [ blob ], message.reload.content.body.attachables, url_format
      assert_equal [ blob ], message.content.embeds.map(&:blob), url_format
    end
  end

  test "relinks attachments in message edit history" do
    blob = composer_blob
    message = Message.create!(user: @user, channel: @channel, content: "<div>edited</div>")
    edit = MessageEdit.create!(message: message, edited_at: Time.current, content: "<div>before</div>")
    store_old_body(edit.content, old_attachment_html(blob, sgid: blob.to_sgid.to_s))

    AttachmentEmbedBackfill.run

    assert_equal [ blob ], edit.reload.content.embeds.map(&:blob)
  end

  test "leaves files of another organization, unknown files and mentions alone" do
    other_organization = Organization.create!(name: "Backfill Other Org")
    foreign_blob = composer_blob(organization: other_organization)
    mention = %(<action-text-attachment content-type="text/x-mention" content="@Ana"></action-text-attachment>)
    message = Message.create!(user: @user, channel: @channel, content:
      old_attachment_html(foreign_blob, sgid: foreign_blob.to_sgid.to_s) +
      old_attachment_html(nil, sgid: "gone", url: "https://cdn.example.com/organizations/#{@organization.id}/files/missing.png") +
      mention)
    body = message.content.read_attribute_before_type_cast(:body)

    result = AttachmentEmbedBackfill.run

    assert_equal 2, result.unmatched
    assert_equal 0, result.attachments
    assert_equal body, message.content.reload.read_attribute_before_type_cast(:body)
    assert_empty message.content.embeds
  end

  test "running it again changes nothing and touches no record" do
    blob = composer_blob
    message = post_old_attachment(blob, sgid: blob.to_sgid.to_s)
    message_updated_at = message.updated_at

    first = AttachmentEmbedBackfill.run
    body = message.content.reload.read_attribute_before_type_cast(:body)
    second = AttachmentEmbedBackfill.run

    assert_equal [ 1, 1 ], [ first.rich_texts, first.attachments ]
    assert_equal [ 0, 0 ], [ second.rich_texts, second.attachments ]
    assert_equal body, message.content.reload.read_attribute_before_type_cast(:body)
    assert_equal 1, message.content.embeds.count
    assert_equal message_updated_at, message.reload.updated_at
    assert ActiveStorage::Blob.exists?(blob.id)
  end

  test "a message already posted with an attachable sgid is left as it is" do
    blob = composer_blob
    blob.update!(metadata: { identified: true, analyzed: true }) # as FilesController#create does now
    message = Message.create!(user: @user, channel: @channel,
      content: old_attachment_html(blob, sgid: blob.attachable_sgid))
    body = message.content.read_attribute_before_type_cast(:body)

    result = AttachmentEmbedBackfill.run

    assert_equal 0, result.rich_texts
    assert_equal body, message.content.reload.read_attribute_before_type_cast(:body)
    assert_equal [ blob ], message.content.embeds.map(&:blob)
  end

  private

  # A composer upload from before this fix: not identified, and the file isn't
  # stored under the blob's key (see FilesController#create)
  def composer_blob(organization: @organization)
    ActiveStorage::Blob.create!(key: "organizations/#{organization.id}/files/#{SecureRandom.alphanumeric(28)}.png",
      filename: "photo.png", content_type: "image/png", byte_size: 73, checksum: "oKbLkL+WBRJin5WhF1UpDw==",
      service_name: "test")
  end

  def post_old_attachment(blob, sgid:, url: nil)
    message = Message.create!(user: @user, channel: @channel, content: "<div>photo</div>")
    store_old_body(message.content, old_attachment_html(blob, sgid: sgid, url: url))
    message
  end

  # Saving it now would relink it (RichTextAttachmentRelink), as the backfill does
  def store_old_body(rich_text, html)
    rich_text.update_column(:body, html)
    rich_text.reload
  end

  def old_attachment_html(blob, sgid:, url: nil)
    url ||= "https://cdn.example.com/#{blob.key}"
    %(<div>photo</div><action-text-attachment sgid="#{sgid}" content-type="image/png" url="#{url}" ) +
      %(filename="photo.png" filesize="73" previewable="true"></action-text-attachment>)
  end
end
