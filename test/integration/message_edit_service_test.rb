require "test_helper"

class MessageEditServiceTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("edit-service-author@example.com", "Edit Author")
    @organization = create_organization("Edit Service Org")
    @channel = create_channel("edit-service")
    ChannelMembership.create!(user: @user, channel: @channel)
    @ana = create_user("edit-service-ana@example.com", "Ana")
    @bea = create_user("edit-service-bea@example.com", "Bea")
    [ @ana, @bea ].each { |u| OrganizationMembership.create!(user: u, organization: @organization, role: "member") }
  end

  # ActionText counts a message that is only a mention as blank
  test "a message that is only a mention keeps its mention, preview and edit history" do
    message = MessageCreationService.create(user: @user, channel: @channel, organization: @organization,
      params: { content: "<div>#{mention('@Ana')}</div>" })
    @created_objects << message

    assert message.persisted?, message.errors.full_messages.to_sentence
    assert_equal "@Ana", message.plain_text.strip
    assert_equal [ @ana ], message.mentioned_users.to_a

    result = MessageEditService.update(message: message, params: { content: "<div>#{mention('@Bea')}</div>" },
      user: @user, organization: @organization)

    assert result.success, result.errors.to_sentence
    assert_equal "@Bea", message.reload.plain_text.strip
    assert_includes message.mentioned_users, @bea
    assert_equal 1, message.message_edits.count
  end

  private

  def mention(name)
    %(<figure data-trix-attachment='{"content":"<span class=\\"mention\\">#{name}</span>","contentType":"text/x-mention"}'></figure>)
  end
end
