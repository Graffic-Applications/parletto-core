require "test_helper"

# A user's saved messages
class SavedMessageTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("saved-model@example.com", "Saved Model")
    @organization = create_organization("Saved Model Org")
    @channel = create_channel("saved-model-room")
    @message = Message.create!(user: @user, channel: @channel, content: "<div>Keep me</div>")
  end

  test "a user saves a message once" do
    SavedMessage.create!(user: @user, message: @message)

    duplicate = SavedMessage.new(user: @user, message: @message)
    assert_not duplicate.valid?
    assert_raises(ActiveRecord::RecordNotUnique) { duplicate.save!(validate: false) }
  end

  test "destroying the message removes its saves" do
    SavedMessage.create!(user: @user, message: @message)

    assert_difference -> { SavedMessage.count }, -1 do
      @message.destroy!
    end
  end

  test "deleting the message removes its saves" do
    other = create_user("saved-model-other@example.com", "Saved Other")
    SavedMessage.create!(user: @user, message: @message)
    SavedMessage.create!(user: other, message: @message)

    result = MessageDeletionService.delete(message: @message, user: @user, organization: @organization)

    assert result.success
    assert_not SavedMessage.exists?(message: @message)
  end

  test "deleting the account removes the user's saves" do
    teammate = create_user("saved-model-teammate@example.com", "Saved Teammate")
    OrganizationMembership.create!(user: teammate, organization: @organization, role: "owner")
    SavedMessage.create!(user: @user, message: @message)

    @user.anonymize!

    assert_not SavedMessage.exists?(user: @user)
  end

  test "a save is in progress until marked completed, and can be moved back" do
    saved = SavedMessage.create!(user: @user, message: @message)
    assert_equal [ saved ], SavedMessage.in_progress.to_a
    assert_empty SavedMessage.completed

    saved.mark_completed!(true)
    assert saved.completed?
    assert_equal [ saved ], SavedMessage.completed.to_a
    assert_empty SavedMessage.in_progress

    saved.mark_completed!(false)
    assert_not saved.reload.completed?
    assert_equal [ saved ], SavedMessage.in_progress.to_a
  end

  test "completing twice keeps the first time" do
    saved = SavedMessage.create!(user: @user, message: @message)
    saved.mark_completed!(true)
    first = saved.reload.completed_at

    travel 1.hour do
      saved.mark_completed!(true)
    end

    assert_equal first, saved.reload.completed_at
  end
end
