require "application_system_test_case"

# PCORE-110: the channel actions menu has "Members" for every channel and
# "Add people" where PATCH member_ids is allowed (PCORE-108): any member of a
# public channel, the creator or an organization owner of a private channel,
# nobody in a DM.
class ChannelMembersTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("members-owner@example.com", "Org Owner")
    @olive = create_user("members-olive@example.com", "Olive Creator")
    @bruno = create_user("members-bruno@example.com", "Bruno Member")
    @carla = create_user("members-carla@example.com", "Carla Newcomer")
    @organization = create_organization("Members Org")
    [ @olive, @bruno, @carla ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end
  end

  def channel_with(name, kind, members)
    channel = Channel.create!(name: name, kind: kind, organization: @organization, created_by: @olive)
    members.each { |user| ChannelMembership.find_or_create_by!(user: user, channel: channel) }
    channel
  end

  def open_channel_actions
    find("button[aria-label='Channel actions']").click
  end

  def add_carla_from_menu
    open_channel_actions
    click_button "Add people"
    within("[role=dialog]") do
      fill_in placeholder: "Type a name…", with: "Carla"
      click_button "Carla Newcomer"
      click_button "Add People"
    end
  end

  def assert_carla_listed
    within("[role=dialog]") do
      assert_text "Members"
      within("ul[aria-label='Channel members']") { assert_text "Carla Newcomer" }
    end
  end

  def assert_carla_sees(channel)
    Capybara.reset_session!
    log_in_as(@carla)
    visit organization_organization_channel_path(@organization, channel)
    assert_text channel.name
    assert_no_text "Channel not found"
  end

  test "any member adds a person to a public channel and sees them in the members list" do
    channel = channel_with("members-public", :public_channel, [ @olive, @bruno ])
    log_in_as(@bruno)
    visit organization_organization_channel_path(@organization, channel)

    add_carla_from_menu

    assert_carla_listed
    assert channel.channel_memberships.exists?(user: @carla)
    assert_carla_sees(channel)
  end

  test "only the creator can add people to a private channel" do
    channel = channel_with("members-private", :private_channel, [ @olive, @bruno ])

    log_in_as(@bruno)
    visit organization_organization_channel_path(@organization, channel)
    open_channel_actions
    click_button "Members"
    within("[role=dialog]") do
      within("ul[aria-label='Channel members']") do
        assert_text "Bruno Member (you)"
        assert_text "Olive Creator"
      end
      assert_no_button "Add people"
    end
    find("body").send_keys(:escape)
    open_channel_actions
    assert_no_button "Add people"

    Capybara.reset_session!
    log_in_as(@olive)
    visit organization_organization_channel_path(@organization, channel)

    add_carla_from_menu

    assert_carla_listed
    assert channel.channel_memberships.exists?(user: @carla)
    assert_carla_sees(channel)
  end

  test "a DM lists its members but offers no Add people" do
    dm = Channel.find_or_create_dm([ @bruno.id, @olive.id ], @organization)
    log_in_as(@bruno)
    visit organization_organization_channel_path(@organization, dm)

    open_channel_actions
    assert_no_button "Add people"
    click_button "Members"
    within("[role=dialog]") do
      within("ul[aria-label='Channel members']") { assert_text "Olive Creator" }
      assert_no_button "Add people"
    end
  end
end
