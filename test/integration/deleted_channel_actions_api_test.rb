require "test_helper"

# PCORE-119: a deleted channel is gone, even for its members. Every action on
# /api/v1/channels/:id answers 404, as the messages and polls endpoints do
# since PCORE-107, and nothing is changed or broadcast. Nothing ever clears
# deleted_at, so there is no restore flow to keep reachable.
class DeletedChannelActionsApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("deleted-channel-actions@example.com", "Deleted Channel Actions")
    @organization = create_organization("Deleted Channel Actions Org")
    @other = create_user("deleted-channel-actions-other@example.com", "Other Member")
    @created_objects << OrganizationMembership.create!(user: @other, organization: @organization, role: "member")

    # Created by @user, so update, archive and destroy are all permitted
    @channel = create_channel("deleted-channel-actions")
    ChannelMembership.create!(user: @user, channel: @channel)

    log_in_as @user
  end

  def requests
    base = "/api/v1/channels/#{@channel.id}"
    {
      "show the channel" => [ :get, base ],
      "list members" => [ :get, "#{base}/members" ],
      "rename" => [ :patch, base, { channel: { name: "renamed" } } ],
      "add members" => [ :patch, base, { member_ids: [ @other.id ] } ],
      "toggle mute" => [ :patch, "#{base}/toggle_mute" ],
      "star" => [ :patch, "#{base}/star", { starred: true } ],
      "archive" => [ :patch, "#{base}/archive" ],
      "unarchive" => [ :patch, "#{base}/unarchive" ],
      "join" => [ :post, "#{base}/join" ],
      "leave" => [ :delete, "#{base}/leave" ],
      # Last, so the live-channel test can still use the channel before it
      "delete" => [ :delete, base ]
    }
  end

  # Row counts and latest update of everything these endpoints can touch
  def snapshot
    [ Channel, ChannelMembership ].map do |model|
      [ model.name, model.count, model.maximum(:updated_at) ]
    end + [ @channel.reload.attributes ]
  end

  test "every channel action 404s for a member of a deleted channel and changes nothing" do
    # Archived too, so unarchive would have something to change
    @channel.update_columns(deleted_at: Time.current, archived_at: Time.current)

    requests.each do |name, (verb, path, params)|
      broadcasts = []
      before = snapshot

      NotificationBroadcaster.stub(:deliver, ->(**args) { broadcasts << args }) do
        assert_no_enqueued_jobs do
          send(verb, path, params: params, as: :json)
        end
      end

      assert_response :not_found, "#{name} should be 404"
      assert_equal before, snapshot, "#{name} changed data"
      assert_empty broadcasts, "#{name} broadcast"
    end
  end

  test "the same actions still work on a live channel" do
    requests.each do |name, (verb, path, params)|
      send(verb, path, params: params, as: :json)
      assert_response :success, "#{name} should succeed on a live channel"
    end
    assert @channel.reload.deleted?
  end
end
