require "test_helper"

# PCORE-917: a mention of someone who isn't in the channel, and whom the
# sender may not add, notifies nobody. Posting, replying and editing answer
# with those people in unresolved_mentions so the sender can be told.
class UnresolvedMentionsApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("unresolved-owner@example.com", "Unresolved Owner")
    @sender = create_user("unresolved-sender@example.com", "Unresolved Sender")
    @bo = create_user("unresolved-bo@example.com", "Bo Outside")
    @organization = create_organization("Unresolved Mentions Org")
    [ @sender, @bo ].each do |u|
      OrganizationMembership.create!(user: u, organization: @organization, role: "member")
    end

    # Owned by @user: @sender, a plain member, may not add people to it
    @channel = Channel.create!(name: "unresolved-private", kind: :private_channel,
      organization: @organization, created_by: @user)
    [ @user, @sender ].each { |u| ChannelMembership.create!(user: u, channel: @channel) }
  end

  test "posting in a private channel the sender can't add to returns the non-member" do
    log_in_as @sender
    post messages_path, params: { message: { content: "<div>Hi #{mention('@Bo Outside')}</div>" } }, as: :json

    assert_response :success
    assert_equal [ { "id" => @bo.id, "username" => "Bo Outside", "display_name" => "Bo Outside" } ],
      response.parsed_body["unresolved_mentions"]
    assert_not @channel.channel_memberships.exists?(user: @bo)
    assert_not Mention.exists?(user: @bo)
  end

  test "a thread reply and an edit return it too" do
    root = @channel.messages.create!(user: @sender, content: "<div>root</div>")
    log_in_as @sender

    post "#{messages_path}/#{root.id}/replies", params: { message: { content: "<div>#{mention('@Bo Outside')}</div>" } }, as: :json
    assert_response :success
    assert_equal [ @bo.id ], response.parsed_body["unresolved_mentions"].pluck("id")

    patch "#{messages_path}/#{root.id}", params: { message: { content: "<div>edited #{mention('@Bo Outside')}</div>" } }, as: :json
    assert_response :success
    assert_equal [ @bo.id ], response.parsed_body["unresolved_mentions"].pluck("id")
  end

  test "a sender who can add members adds the person and gets an empty list" do
    @channel.update!(kind: :public_channel)
    log_in_as @sender
    post messages_path, params: { message: { content: "<div>Hi #{mention('@Bo Outside')}</div>" } }, as: :json

    assert_response :success
    assert_equal [], response.parsed_body["unresolved_mentions"]
    assert @channel.channel_memberships.exists?(user: @bo)
  end

  test "a message without mentions gets an empty list" do
    log_in_as @sender
    post messages_path, params: { message: { content: "<div>plain</div>" } }, as: :json

    assert_response :success
    assert_equal [], response.parsed_body["unresolved_mentions"]
  end

  private

  def messages_path
    "/api/v1/channels/#{@channel.id}/messages"
  end

  def mention(name)
    %(<figure data-trix-attachment='{"content":"<span class=\\"mention\\">#{name}</span>","contentType":"text/x-mention"}'></figure>)
  end
end
