require "test_helper"

class ChannelDocumentTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("document-model-me@example.com", "Document Model Me")
    @other = create_user("document-model-other@example.com", "Document Model Other")
    @organization = create_organization("Document Model Org")
    @channel = create_channel("document-model-room")
  end

  def create_document(title = "Plan", body: "<div>One</div>", by: @user)
    ChannelDocument.create_for!(channel: @channel, user: by, title: title, body: body)
  end

  test "a new document is at version 1 with its revision, made and last edited by its author" do
    document = create_document

    assert_equal [ 1, @user, @user, "Plan" ], [ document.lock_version, document.created_by, document.last_edited_by, document.title ]
    assert_equal [ [ 1, @user.id ] ], document.revisions.pluck(:version, :editor_id)
    assert_includes document.revisions.sole.body.to_s, "One"
  end

  test "each save adds one to its own document's version, with a revision each" do
    plan = create_document("Plan")
    notes = create_document("Notes", body: "")

    plan.save_edit!(user: @other, body: "<div>Two</div>", base_version: 1)
    notes.save_edit!(user: @user, body: "<div>Notes</div>", base_version: 1)
    notes.save_edit!(user: @user, title: "Meeting notes", base_version: 2)

    assert_equal [ 2, @other ], [ plan.reload.lock_version, plan.last_edited_by ]
    assert_includes plan.body.to_s, "Two"
    assert_equal [ [ 2, @other.id ], [ 1, @user.id ] ], plan.revisions.newest_first.pluck(:version, :editor_id)
    assert_equal [ 3, "Meeting notes" ], [ notes.reload.lock_version, notes.title ]
    assert_includes notes.body.to_s, "Notes", "a title-only save keeps the body"
    assert_equal [ 3, 2, 1 ], notes.revisions.newest_first.pluck(:version)
  end

  test "a save from an older version raises and leaves the document and history as they were" do
    document = create_document
    document.save_edit!(user: @user, body: "<div>Two</div>", base_version: 1)
    stale = ChannelDocument.find(document.id)

    assert_raises(ActiveRecord::StaleObjectError) { stale.save_edit!(user: @other, body: "<div>Late</div>", base_version: 1) }
    assert_raises(ActiveRecord::StaleObjectError) { stale.save_edit!(user: @other, title: "Ahead", base_version: 7) }

    document.reload
    assert_equal [ 2, @user, "Plan" ], [ document.lock_version, document.last_edited_by, document.title ]
    assert_includes document.body.to_s, "Two"
    assert_equal 2, document.revisions.count
  end

  test "a conflict in one document leaves another in the same channel alone" do
    first = create_document("First")
    second = create_document("Second")
    first.save_edit!(user: @user, body: "<div>Newer</div>", base_version: 1)

    assert_raises(ActiveRecord::StaleObjectError) { first.save_edit!(user: @other, body: "<div>Late</div>", base_version: 1) }
    second.save_edit!(user: @other, body: "<div>Fine</div>", base_version: 1)

    assert_equal [ 2, 2 ], [ first.reload.lock_version, second.reload.lock_version ]
  end

  test "a title is required, squished and at most 120 characters" do
    assert_raises(ActiveRecord::RecordInvalid) { create_document("   ") }
    assert_raises(ActiveRecord::RecordInvalid) { create_document("x" * 121) }
    assert_equal "Two words", create_document("  Two \n words ").title
    assert_equal 120, create_document("x" * 120).title.length
  end

  test "a body over the limit is invalid and nothing is saved, not even the version" do
    document = create_document

    assert_raises(ActiveRecord::RecordInvalid) do
      document.save_edit!(user: @user, body: "<div>#{"x" * ChannelDocument::MAX_BODY_BYTES}</div>", base_version: 1)
    end

    assert_equal 1, document.reload.lock_version
    assert_equal 1, ChannelDocumentRevision.where(channel_document: document).count
  end

  test "the canvas save makes a Canvas document from version 0, then edits the channel's first document" do
    canvas = ChannelDocument.save_canvas_edit!(channel: @channel, user: @user, body: "<div>One</div>", base_version: 0)
    assert_equal [ "Canvas", 1 ], [ canvas.title, canvas.lock_version ]
    create_document("Later")

    saved = ChannelDocument.save_canvas_edit!(channel: @channel, user: @other, body: "<div>Two</div>", base_version: 1)

    assert_equal [ canvas.id, 2 ], [ saved.id, saved.lock_version ]
    assert_equal canvas, @channel.reload.canvas
    assert_raises(ActiveRecord::StaleObjectError) do
      ChannelDocument.save_canvas_edit!(channel: @channel, user: @user, body: "<div>Late</div>", base_version: 0)
    end
    assert_equal 2, @channel.documents.count
  end

  test "a first canvas save from a version other than 0 raises" do
    assert_raises(ActiveRecord::StaleObjectError) do
      ChannelDocument.save_canvas_edit!(channel: @channel, user: @user, body: "<div>One</div>", base_version: 3)
    end
    assert_nil @channel.reload.canvas
  end

  test "deleting the channel deletes its documents, history and their bodies" do
    document = create_document
    document.save_edit!(user: @user, body: "<div>Two</div>", base_version: 1)
    create_document("Other")
    @created_objects.delete(@channel)

    @channel.destroy!

    assert_equal 0, ChannelDocument.where(channel_id: @channel.id).count
    assert_equal 0, ChannelDocumentRevision.where(channel_document_id: document.id).count
    assert_equal 0, ActionText::RichText.where(record_type: %w[ChannelDocument ChannelDocumentRevision]).count
  end

  test "a deleted account's documents and edits keep their text without an author or editor" do
    document = create_document("Theirs", body: "<div>Theirs</div>", by: @other)

    @other.destroy!

    document.reload
    assert_nil document.created_by
    assert_nil document.last_edited_by
    assert_nil document.revisions.sole.editor
    assert_includes document.body.to_s, "Theirs"
  end

  test "whoever made a document, the channel's creator and owners may delete it" do
    document = create_document(by: @other)
    @channel.update!(created_by: nil)
    stranger = create_user("document-model-stranger@example.com", "Stranger")
    OrganizationMembership.create!(user: stranger, organization: @organization, role: "member")

    assert document.deletable_by?(@other)
    assert document.deletable_by?(@user), "the organization's owner"
    assert_not document.deletable_by?(stranger)
    @channel.update!(created_by: stranger)
    assert document.reload.deletable_by?(stranger)
  end
end
