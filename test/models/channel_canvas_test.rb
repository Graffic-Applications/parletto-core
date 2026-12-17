require "test_helper"

class ChannelCanvasTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("canvas-model-me@example.com", "Canvas Model Me")
    @other = create_user("canvas-model-other@example.com", "Canvas Model Other")
    @organization = create_organization("Canvas Model Org")
    @channel = create_channel("canvas-model-room")
  end

  def save(body, version:, by: @user)
    ChannelCanvas.save_edit!(channel: @channel, user: by, body: body, base_version: version)
  end

  test "the first save makes version 1 and each save after it adds one, with a revision each" do
    canvas = save("<div>One</div>", version: 0)
    assert_equal 1, canvas.lock_version

    canvas = save("<div>Two</div>", version: 1, by: @other)

    assert_equal [ 2, @other ], [ canvas.reload.lock_version, canvas.last_edited_by ]
    assert_includes canvas.body.to_s, "Two"
    revisions = canvas.revisions.newest_first
    assert_equal [ [ 2, @other.id ], [ 1, @user.id ] ], revisions.pluck(:version, :editor_id)
    assert_includes revisions.last.body.to_s, "One"
    assert_includes revisions.first.body.to_s, "Two"
  end

  test "a save from an older version raises and leaves the canvas and history as they were" do
    save("<div>One</div>", version: 0)
    save("<div>Two</div>", version: 1)

    assert_raises(ActiveRecord::StaleObjectError) { save("<div>Late</div>", version: 1, by: @other) }
    assert_raises(ActiveRecord::StaleObjectError) { save("<div>Ahead</div>", version: 7, by: @other) }

    canvas = @channel.reload.canvas
    assert_equal [ 2, @user ], [ canvas.lock_version, canvas.last_edited_by ]
    assert_includes canvas.body.to_s, "Two"
    assert_equal 2, canvas.revisions.count
  end

  test "a first save from a version other than 0 raises" do
    assert_raises(ActiveRecord::StaleObjectError) { save("<div>One</div>", version: 3) }
    assert_nil @channel.reload.canvas
  end

  test "a body over the limit is invalid and nothing is saved, not even the version" do
    save("<div>One</div>", version: 0)

    assert_raises(ActiveRecord::RecordInvalid) { save("<div>#{"x" * ChannelCanvas::MAX_BODY_BYTES}</div>", version: 1) }

    assert_equal 1, @channel.reload.canvas.lock_version
    assert_equal 1, ChannelCanvasRevision.count
  end

  test "deleting the channel deletes its canvas, history and their bodies" do
    save("<div>One</div>", version: 0)
    save("<div>Two</div>", version: 1)
    canvas = @channel.canvas
    @created_objects.delete(@channel)

    @channel.destroy!

    assert_not ChannelCanvas.exists?(canvas.id)
    assert_equal 0, ChannelCanvasRevision.where(channel_canvas_id: canvas.id).count
    assert_equal 0, ActionText::RichText.where(record_type: %w[ChannelCanvas ChannelCanvasRevision]).count
  end

  test "a deleted account's edits keep their text without an editor" do
    save("<div>Theirs</div>", version: 0, by: @other)

    @other.destroy!

    canvas = @channel.reload.canvas
    assert_nil canvas.last_edited_by
    assert_nil canvas.revisions.sole.editor
    assert_includes canvas.body.to_s, "Theirs"
  end
end
