require "test_helper"

# PCORE-247: owners mark public channels every new member joins, through
# /api/v1/default_channels (organization from the session).
class DefaultChannelsTest < ActionDispatch::IntegrationTest
  setup do
    @owner = users(:one)
    @organization = organizations(:one)
    @member = new_user("member")
    @organization.organization_memberships.create!(user: @member, role: "member")
    @general = @organization.channels.find_by(name: "General") || @organization.channels.create!(name: "General")
    @design = @organization.channels.create!(name: "design")
  end

  def new_user(prefix)
    User.create!(name: prefix.capitalize, email: "#{prefix}-#{SecureRandom.hex(4)}@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
  end

  test "an owner lists public channels with General first and marks one default" do
    private_channel = @organization.channels.create!(name: "secret", kind: :private_channel)
    archived = @organization.channels.create!(name: "old", archived_at: Time.current)
    log_in_as @owner

    get "/api/v1/default_channels", as: :json
    assert_response :success
    channels = response.parsed_body["channels"]
    assert_equal({ "name" => "General", "general" => true, "default" => true }, channels.first.slice("name", "general", "default"))
    ids = channels.map { |c| c["id"] }
    assert_includes ids, @design.id
    assert_not_includes ids, private_channel.id
    assert_not_includes ids, archived.id

    patch "/api/v1/default_channels/#{@design.id}", params: { default: true }, as: :json
    assert_response :success
    assert_equal true, response.parsed_body["channel"]["default"]
    assert @design.reload.default_for_new_members

    patch "/api/v1/default_channels/#{@design.id}", params: { default: false }, as: :json
    assert_response :success
    assert_not @design.reload.default_for_new_members
  end

  test "a member can neither list nor toggle default channels" do
    log_in_as @member

    get "/api/v1/default_channels", as: :json
    assert_response :forbidden

    patch "/api/v1/default_channels/#{@design.id}", params: { default: true }, as: :json
    assert_response :forbidden
    assert_not @design.reload.default_for_new_members
  end

  test "private channels, DMs, archived channels and General can't be toggled" do
    private_channel = @organization.channels.create!(name: "secret", kind: :private_channel)
    dm = Channel.find_or_create_dm([ @owner.id, @member.id ], @organization)
    archived = @organization.channels.create!(name: "old", archived_at: Time.current)
    log_in_as @owner

    [ private_channel, dm, archived, @general ].each do |channel|
      patch "/api/v1/default_channels/#{channel.id}", params: { default: true }, as: :json
      assert_response :unprocessable_entity
      assert_not channel.reload.default_for_new_members
    end
  end

  test "another organization's channel is not found" do
    other = organizations(:two).channels.create!(name: "elsewhere")
    log_in_as @owner

    patch "/api/v1/default_channels/#{other.id}", params: { default: true }, as: :json
    assert_response :not_found
    assert_not other.reload.default_for_new_members
  end

  test "someone joining through an invite link joins the default channels" do
    @design.update!(default_for_new_members: true)
    newcomer = new_user("newcomer")
    link = @organization.join_links.create!(created_by: @owner, expires_at: 7.days.from_now)
    log_in_as newcomer

    post "/join/#{link.token}", as: :json

    assert @organization.organization_memberships.exists?(user: newcomer)
    assert @design.channel_memberships.exists?(user: newcomer)
    assert @general.channel_memberships.exists?(user: newcomer)
  end
end
