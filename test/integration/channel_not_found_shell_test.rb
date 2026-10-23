require "test_helper"

# PCORE-105: hard-loading a channel URL the user can't open renders the React
# shell, the same as in-app navigation. The SPA asks the API, gets 404 and
# shows "Channel not found". The shell itself carries no channel data.
class ChannelNotFoundShellTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("shell-member@example.com", "Shell Member")
    @other = create_user("shell-other@example.com", "Shell Other")
    @organization = create_organization("Shell Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    log_in_as @user
  end

  test "a nonexistent channel renders the React shell" do
    missing_id = Channel.maximum(:id).to_i + 1000

    get "/organizations/#{@organization.id}/channels/#{missing_id}"

    assert_react_shell
  end

  test "a private channel the user is not in renders the React shell without its data" do
    channel = Channel.create!(name: "secret-plans", kind: :private_channel,
      organization: @organization, created_by: @other)
    ChannelMembership.create!(user: @other, channel: channel)

    get "/organizations/#{@organization.id}/channels/#{channel.id}"

    assert_react_shell
    assert_not_includes response.body, "secret-plans"

    get "/api/v1/channels/#{channel.id}", as: :json
    assert_response :not_found
  end

  test "a deleted channel renders the React shell" do
    channel = create_channel("gone-channel")
    ChannelMembership.create!(user: @user, channel: channel)
    channel.update!(deleted_at: Time.current)

    get "/organizations/#{@organization.id}/channels/#{channel.id}"

    assert_react_shell
    assert_not_includes response.body, "gone-channel"

    get "/api/v1/channels/#{channel.id}", as: :json
    assert_response :not_found
  end

  private

  def assert_react_shell
    assert_response :success
    assert_select "div#react-root"
  end
end
