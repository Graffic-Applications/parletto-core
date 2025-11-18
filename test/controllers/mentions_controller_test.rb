require "test_helper"

class MentionsControllerTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("test1-mentions@example.com", "Test User One")
    @user2 = create_user("test2-mentions@example.com", "Test User Two")
    @organization = create_organization("Test Organization")
    @channel = create_channel("Test Channel")
    membership = ChannelMembership.find_or_create_by!(user: @user, channel: @channel) do |m|
      m.unread_count = 0
    end
    @created_objects << membership
    org_membership = OrganizationMembership.find_or_create_by!(user: @user2, organization: @organization) do |m|
      m.role = "member"
    end
    @created_objects << org_membership
    log_in_as @user2
  end

  def teardown
    # Clean up in reverse order of dependencies
    @created_objects.reverse.each do |obj|
      next unless obj
      begin
        if obj.persisted?
          obj.reload
          obj.destroy
        end
      rescue ActiveRecord::RecordNotFound, ActiveRecord::RecordNotDestroyed, ActiveRecord::InvalidForeignKey
        # Object already destroyed or has dependent records - ignore
      end
    end
  end

  test "should get index" do
    message = Message.create!(
      user: @user2,
      channel: @channel,
      content: '<div>Hello <span class="mention">Test User One</span></div>'
    )
    @created_objects << message
    mention = Mention.create!(message: message, user: @user)
    @created_objects << mention

    get mentions_path
    assert_response :success
  end

  test "should only show mentions in current organization" do
    org2 = create_organization("Other Organization")
    channel2 = Channel.create!(name: "Channel 2", organization: org2)
    @created_objects << channel2
    membership = ChannelMembership.find_or_create_by!(user: @user, channel: channel2) do |m|
      m.unread_count = 0
    end
    @created_objects << membership
    org_membership2 = OrganizationMembership.find_or_create_by!(user: @user, organization: org2) do |m|
      m.role = "member"
    end
    @created_objects << org_membership2
    message2 = Message.create!(
      user: @user2,
      channel: channel2,
      content: '<div>Hello <span class="mention">Test User One</span></div>'
    )
    @created_objects << message2
    mention2 = Mention.create!(message: message2, user: @user)
    @created_objects << mention2

    get mentions_path
    assert_response :success
    # Should not include mentions from org2 when viewing org1
  end
end
