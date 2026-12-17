require "test_helper"

class DraftTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("draft-model@example.com", "Draft Model")
    @organization = create_organization("Draft Model Org")
    @channel = create_channel("draft-model-room")
    ChannelMembership.create!(user: @user, channel: @channel)
  end

  test "one draft per user and channel, and one per thread" do
    root = Message.create!(user: @user, channel: @channel, content: "<div>Root</div>")
    Draft.create!(user: @user, organization: @organization, channel: @channel, body: "<div>A</div>")
    Draft.create!(user: @user, organization: @organization, channel: @channel, parent_message: root, body: "<div>B</div>")

    assert_raises(ActiveRecord::RecordNotUnique) do
      Draft.new(user: @user, organization: @organization, channel: @channel, body: "<div>C</div>").save!(validate: false)
    end
    assert_raises(ActiveRecord::RecordNotUnique) do
      Draft.new(user: @user, organization: @organization, channel: @channel, parent_message: root, body: "<div>D</div>").save!(validate: false)
    end
  end

  test "save_for upserts and discards a body without text" do
    draft = Draft.save_for(user: @user, channel: @channel, body: "<div>First</div>")
    assert_equal @organization, draft.organization

    Draft.save_for(user: @user, channel: @channel, body: "<div>Second</div>")
    assert_equal [ "<div>Second</div>" ], Draft.pluck(:body)

    assert_nil Draft.save_for(user: @user, channel: @channel, body: "<div>&nbsp;</div>")
    assert_empty Draft.all
  end

  test "a thread root must be in the draft's channel" do
    other = create_channel("draft-model-other")
    root = Message.create!(user: @user, channel: other, content: "<div>Root</div>")

    draft = Draft.new(user: @user, organization: @organization, channel: @channel, parent_message: root, body: "<div>x</div>")

    assert_not draft.valid?
    assert_predicate draft.errors[:parent_message], :present?
  end

  test "deleting the channel, root message or account removes the drafts" do
    root = Message.create!(user: @user, channel: @channel, content: "<div>Root</div>")
    Draft.create!(user: @user, organization: @organization, channel: @channel, parent_message: root, body: "<div>Reply</div>")
    root.destroy!
    assert_empty Draft.all

    Draft.create!(user: @user, organization: @organization, channel: @channel, body: "<div>Channel</div>")
    @channel.destroy!
    assert_empty Draft.all
  end
end
