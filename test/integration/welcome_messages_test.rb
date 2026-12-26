require "test_helper"

# Welcome DMs from Parletto (PCORE-645): creating an organization, by any
# path, sends its creator one with an "Invite your team" link and tips;
# joining with an invitation or an invite link sends the joiner a shorter
# one naming their channels. Exactly one per event, none for organizations
# and members made through the models (seeds, scripts, fixtures), no push,
# and the DM takes no replies.
class WelcomeMessagesTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  setup do
    @created_objects = []
    @user = create_user("welcome-owner@example.com", "Owner Olga")
    @organization = create_organization("Welcome Org")
    @general = @organization.channels.find_by!(name: "General")
    @bo = create_user("welcome-bo@example.com", "Bo")
  end

  def welcome_messages(user, organization)
    dm_ids = organization.channels.direct_messages.where(id: user.channel_memberships.select(:channel_id)).select(:id)
    Message.where(channel_id: dm_ids, user: User.where(email: SystemSender::EMAIL))
  end

  def assert_creation_welcome(organization)
    message = welcome_messages(@user, organization).sole
    channel = message.channel
    assert channel.dm?
    assert channel.system_dm?
    assert_equal [ @user.id, SystemSender.user.id ].sort, channel.channel_memberships.pluck(:user_id).sort
    assert_equal Message::MESSAGE_KIND, message.kind
    html = message.content.body.to_html
    assert_includes html, %(href="/organizations/#{organization.id}/settings/members")
    assert_includes message.plain_text, "Welcome to #{organization.name}!"
    assert_includes message.plain_text, "Invite your team"
    assert_includes message.plain_text, "Ctrl+K"
    # A new DM, unread, on top of the sidebar's DMs
    assert_equal 1, channel.channel_memberships.find_by!(user: @user).unread_count
    assert channel.reload.last_message_at
    message
  end

  test "the sender is one server-wide bot user that can't log in or join an organization's lists" do
    sender = SystemSender.user

    assert_equal sender, SystemSender.user
    assert sender.bot?
    assert_equal "Parletto", sender.name
    assert SystemSender.user?(sender)
    assert_not SystemSender.user?(@user)
    assert_empty sender.organizations
    assert_equal 1, User.where(email: SystemSender::EMAIL).count
  end

  test "creating an organization sends its creator one welcome DM, by each path" do
    log_in_as @user

    assert_no_enqueued_jobs(only: WebPushJob) do
      post organizations_path, params: { organization: { name: "Html Org" } }
    end
    assert_creation_welcome(Organization.find_by!(name: "Html Org"))

    post onboarding_organizations_create_path, params: { organization: { name: "Onboarding Org" } }, as: :json
    assert_response :success
    assert_creation_welcome(Organization.find_by!(name: "Onboarding Org"))

    post "/api/v1/organizations", params: { organization: { name: "Api Org" } }, as: :json
    assert_response :success
    assert_creation_welcome(Organization.find_by!(name: "Api Org"))

    # One DM with Parletto per organization, each with one message
    assert_equal 3, Channel.direct_messages.where(id: @user.channel_memberships.select(:channel_id)).count
  end

  test "setting up a fresh install welcomes the admin" do
    empty_database
    params = { user: { name: "Ada Admin", email: "ada@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42" },
      organization: { name: "Acme" } }

    post users_url, params: params

    @user = User.find_by!(email: "ada@example.com")
    assert_creation_welcome(Organization.find_by!(name: "Acme"))
  end

  test "accepting an invitation sends the joiner one shorter welcome naming their channels" do
    @organization.channels.create!(name: "design", default_for_new_members: true)
    invitation = @organization.organization_invitations.create!(email: @bo.email, invited_by: @user)
    log_in_as @bo

    assert_no_enqueued_jobs(only: WebPushJob) do
      post accept_invitation_onboarding_organization_path(@organization), params: { token: invitation.token }, as: :json
    end
    assert @bo.member_of?(@organization)

    message = welcome_messages(@bo, @organization).sole
    assert_equal "Welcome to Welcome Org!\nYou're in #General and #design.\n" \
      "Press Ctrl+K (⌘K on a Mac) to jump to any channel or direct message.", message.plain_text.strip.gsub(/\n+/, "\n")
    assert_not_includes message.content.body.to_html, "Invite your team"
    assert_equal 1, message.channel.channel_memberships.find_by!(user: @bo).unread_count
    # Accepting it again changes nothing
    assert_not invitation.reload.accept!(@bo)
    assert_equal 1, welcome_messages(@bo, @organization).count
    # The owner gets none
    assert_empty welcome_messages(@user, @organization)
  end

  test "a guest's welcome names the channels they were invited to" do
    secret = @organization.channels.create!(name: "secret", kind: :private_channel, created_by: @user)
    secret.channel_memberships.create!(user: @user)
    invitation = @organization.organization_invitations.create!(email: @bo.email, invited_by: @user, role: "guest", channel_ids: [ secret.id ])

    assert invitation.accept!(@bo)

    assert_includes welcome_messages(@bo, @organization).sole.plain_text, "You're in #secret."
  end

  test "joining with an invite link welcomes once; opening it again as a member doesn't" do
    link = @organization.join_links.create!(created_by: @user, expires_at: 7.days.from_now)
    log_in_as @bo

    post "/join/#{link.token}", as: :json
    assert_response :success
    post "/join/#{link.token}", as: :json

    assert_includes welcome_messages(@bo, @organization).sole.plain_text, "You're in #General."
  end

  test "organizations and members made through the models, as seeds do, get no welcome" do
    seeded = Organization.create!(name: "Seeded Org")
    @created_objects << seeded
    OrganizationMembership.create!(user: @user, organization: seeded, role: "owner")
    OrganizationMembership.create!(user: @bo, organization: seeded, role: "member")

    assert_empty welcome_messages(@user, seeded)
    assert_empty welcome_messages(@bo, seeded)
    assert_empty welcome_messages(@user, @organization)
    assert_not User.exists?(email: SystemSender::EMAIL)
  end

  test "the DM is read-only: no messages, no thread replies, and the channel says so" do
    message = WelcomeMessages.post_organization_created(user: @user, organization: @organization)
    channel = message.channel
    log_in_as @user

    assert channel.read_only?
    post "/api/v1/channels/#{channel.id}/messages", params: { message: { content: "thanks" } }, as: :json
    assert_response :forbidden
    assert_equal [ Channel::READ_ONLY_ERROR ], response.parsed_body["errors"]

    post "/api/v1/channels/#{channel.id}/messages/#{message.id}/replies", params: { message: { content: "thanks" } }, as: :json
    assert_response :forbidden
    assert_equal 0, message.replies.count

    get "/api/v1/channels/#{channel.id}", as: :json
    assert_response :success
    body = response.parsed_body["channel"]
    assert body["system_dm"]
    assert_equal [ "Parletto" ], body["members"].map { |member| member["name"] }

    # So does its sidebar entry, which the page shows while it loads
    get "/api/v1/channels/direct_messages", as: :json
    listed = response.parsed_body["channels"].find { |c| c["id"] == channel.id }
    assert listed["system_dm"]
    assert_equal [ "Parletto" ], listed["members"].map { |member| member["name"] }

    # Any other DM stays open
    other = Channel.find_or_create_dm([ @user.id, @bo.id ], @organization)
    assert_not other.system_dm?
    assert_not other.read_only?
  end

  test "a bot never gets a welcome" do
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Helper")
    bot.save!

    assert_nil WelcomeMessages.post_organization_created(user: bot.user, organization: @organization)
  end
end
