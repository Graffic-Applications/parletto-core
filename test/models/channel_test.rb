require "test_helper"

class ChannelTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("test1-channel-test@example.com", "Test User One")
    @user2 = create_user("test2-channel-test@example.com", "Test User Two")
    @organization = create_organization("Test Organization")
  end

  # Validations
  test "should be valid with valid attributes" do
    channel = Channel.new(name: "Test Channel", organization: @organization)
    assert channel.valid?
  end

  test "should require name for non-DM channels" do
    channel = Channel.new(organization: @organization, kind: :public_channel)
    assert_not channel.valid?
    assert_includes channel.errors[:name], "can't be blank"
  end

  test "should not require name for DM channels" do
    channel = Channel.new(organization: @organization, kind: :dm)
    assert channel.valid?
  end

  test "should require name to be at least 2 characters" do
    channel = Channel.new(name: "A", organization: @organization)
    assert_not channel.valid?
    assert_includes channel.errors[:name], "is too short (minimum is 2 characters)"
  end

  test "should require name to be at most 100 characters" do
    channel = Channel.new(name: "A" * 101, organization: @organization)
    assert_not channel.valid?
    assert_includes channel.errors[:name], "is too long (maximum is 100 characters)"
  end

  # Names are squished and unique per organization, ignoring case
  test "squishes whitespace in the name" do
    channel = Channel.new(name: "  Release \t  planning  ", organization: @organization)
    assert_equal "Release planning", channel.name
  end

  test "rejects a name already used in the organization, ignoring case and spacing" do
    @created_objects << Channel.create!(name: "Release Planning", organization: @organization)

    [ "Release Planning", "release planning", " RELEASE   planning " ].each do |name|
      channel = Channel.new(name: name, organization: @organization)
      assert_not channel.valid?, "#{name.inspect} should be taken"
      assert_includes channel.errors[:name], "is already used by another channel in this organization"
    end
  end

  test "rejects renaming to another channel's name, private or archived ones included" do
    @created_objects << Channel.create!(name: "Secret", organization: @organization, kind: :private_channel)
    @created_objects << Channel.create!(name: "Old", organization: @organization, archived_at: Time.current)
    channel = Channel.create!(name: "Mine", organization: @organization)
    @created_objects << channel

    assert_not channel.update(name: "secret")
    assert_not channel.update(name: "OLD")
    assert_equal "Mine", channel.reload.name
  end

  test "keeping its own name with different case is not a clash" do
    channel = Channel.create!(name: "Mine", organization: @organization)
    @created_objects << channel
    assert channel.update(name: "MINE")
  end

  test "allows the same name in another organization" do
    other = create_organization("Other Name Org")
    @created_objects << Channel.create!(name: "Shared", organization: @organization)

    channel = Channel.create!(name: "shared", organization: other)
    @created_objects << channel
    assert channel.persisted?
  end

  test "a deleted channel frees its name" do
    @created_objects << Channel.create!(name: "Gone", organization: @organization, deleted_at: Time.current)
    channel = Channel.create!(name: "Gone", organization: @organization)
    @created_objects << channel
    assert channel.persisted?
  end

  test "DMs are exempt" do
    @created_objects << Channel.create!(organization: @organization, kind: :dm)
    channel = Channel.create!(organization: @organization, kind: :dm)
    @created_objects << channel
    assert channel.persisted?
  end

  test "the database index refuses a duplicate that skips validation" do
    @created_objects << Channel.create!(name: "Indexed", organization: @organization)
    channel = Channel.new(name: "INDEXED", organization: @organization)

    assert_raises(ActiveRecord::RecordNotUnique) { channel.save!(validate: false) }
  end

  # Associations
  test "should belong to organization" do
    assert_respond_to Channel.new, :organization
  end

  test "should belong to created_by" do
    assert_respond_to Channel.new, :created_by
  end

  test "should have many messages" do
    assert_respond_to Channel.new, :messages
  end

  test "should have many channel_memberships" do
    assert_respond_to Channel.new, :channel_memberships
  end

  test "should have many users through channel_memberships" do
    assert_respond_to Channel.new, :users
  end

  # Enums
  test "should have kind enum" do
    channel = Channel.create!(name: "Test", organization: @organization, kind: :public_channel)
    @created_objects << channel
    assert channel.public_channel?

    channel.update!(kind: :private_channel)
    assert channel.private_channel?

    channel.update!(kind: :dm)
    assert channel.dm?
  end

  # Scopes
  test "for_organization scope should filter by organization" do
    org2 = create_organization("Test Organization Two")
    channel1 = Channel.create!(name: "Channel 1", organization: @organization, created_by: @user)
    channel2 = Channel.create!(name: "Channel 2", organization: org2, created_by: @user)
    @created_objects << channel1 << channel2

    org_channels = Channel.for_organization(@organization)
    assert_includes org_channels, channel1
    assert_not_includes org_channels, channel2
  end

  test "direct_messages scope should return only DM channels" do
    channel1 = Channel.create!(name: "Public", organization: @organization, kind: :public_channel, created_by: @user)
    channel2 = Channel.create!(organization: @organization, kind: :dm, created_by: @user)
    @created_objects << channel1 << channel2

    dms = Channel.direct_messages
    assert_not_includes dms, channel1
    assert_includes dms, channel2
  end

  test "non_direct scope should exclude DM channels" do
    channel1 = Channel.create!(name: "Public", organization: @organization, kind: :public_channel, created_by: @user)
    channel2 = Channel.create!(organization: @organization, kind: :dm, created_by: @user)
    @created_objects << channel1 << channel2

    non_dms = Channel.non_direct
    assert_includes non_dms, channel1
    assert_not_includes non_dms, channel2
  end

  test "public_channels scope should return only public channels" do
    channel1 = Channel.create!(name: "Public", organization: @organization, kind: :public_channel, created_by: @user)
    channel2 = Channel.create!(name: "Private", organization: @organization, kind: :private_channel, created_by: @user)
    @created_objects << channel1 << channel2

    public_chans = Channel.public_channels
    assert_includes public_chans, channel1
    assert_not_includes public_chans, channel2
  end

  test "private_channels scope should return only private channels" do
    channel1 = Channel.create!(name: "Public", organization: @organization, kind: :public_channel, created_by: @user)
    channel2 = Channel.create!(name: "Private", organization: @organization, kind: :private_channel, created_by: @user)
    @created_objects << channel1 << channel2

    private_chans = Channel.private_channels
    assert_not_includes private_chans, channel1
    assert_includes private_chans, channel2
  end

  test "archived scope should return only archived channels" do
    channel1 = Channel.create!(name: "Active", organization: @organization, created_by: @user)
    channel2 = Channel.create!(name: "Archived", organization: @organization, archived_at: Time.current, created_by: @user)
    @created_objects << channel1 << channel2

    archived = Channel.archived
    assert_not_includes archived, channel1
    assert_includes archived, channel2
  end

  test "not_archived scope should exclude archived channels" do
    channel1 = Channel.create!(name: "Active", organization: @organization, created_by: @user)
    channel2 = Channel.create!(name: "Archived", organization: @organization, archived_at: Time.current, created_by: @user)
    @created_objects << channel1 << channel2

    not_archived = Channel.not_archived
    assert_includes not_archived, channel1
    assert_not_includes not_archived, channel2
  end

  test "deleted scope should return only deleted channels" do
    channel1 = Channel.create!(name: "Active", organization: @organization, created_by: @user)
    channel2 = Channel.create!(name: "Deleted", organization: @organization, deleted_at: Time.current, created_by: @user)
    @created_objects << channel1 << channel2

    deleted = Channel.deleted
    assert_not_includes deleted, channel1
    assert_includes deleted, channel2
  end

  test "not_deleted scope should exclude deleted channels" do
    channel1 = Channel.create!(name: "Active", organization: @organization, created_by: @user)
    channel2 = Channel.create!(name: "Deleted", organization: @organization, deleted_at: Time.current, created_by: @user)
    @created_objects << channel1 << channel2

    not_deleted = Channel.not_deleted
    assert_includes not_deleted, channel1
    assert_not_includes not_deleted, channel2
  end

  test "active scope should return non-archived, non-deleted channels" do
    channel1 = Channel.create!(name: "Active", organization: @organization, created_by: @user)
    channel2 = Channel.create!(name: "Archived", organization: @organization, archived_at: Time.current, created_by: @user)
    channel3 = Channel.create!(name: "Deleted", organization: @organization, deleted_at: Time.current, created_by: @user)
    @created_objects << channel1 << channel2 << channel3

    active = Channel.active
    assert_includes active, channel1
    assert_not_includes active, channel2
    assert_not_includes active, channel3
  end

  test "accessible_by_user scope should return channels in user's organizations" do
    org2 = create_organization("Test Organization Two")
    channel1 = Channel.create!(name: "Channel 1", organization: @organization, created_by: @user)
    channel2 = Channel.create!(name: "Channel 2", organization: org2, created_by: @user)
    @created_objects << channel1 << channel2

    accessible = Channel.accessible_by_user(@user)
    assert_includes accessible, channel1
    assert_includes accessible, channel2
  end

  test "with_exact_members scope should find DM with exact members" do
    dm1 = Channel.create!(organization: @organization, kind: :dm, created_by: @user)
    membership1 = ChannelMembership.create!(channel: dm1, user: @user)
    membership2 = ChannelMembership.create!(channel: dm1, user: @user2)
    @created_objects << dm1 << membership1 << membership2

    dm2 = Channel.create!(organization: @organization, kind: :dm, created_by: @user)
    membership3 = ChannelMembership.create!(channel: dm2, user: @user)
    @created_objects << dm2 << membership3

    found = Channel.with_exact_members([ @user.id, @user2.id ])
    assert_includes found, dm1
    assert_not_includes found, dm2
  end

  # Methods
  test "find_or_create_dm should find existing DM with exact members" do
    existing_dm = Channel.create!(organization: @organization, kind: :dm, created_by: @user)
    membership1 = ChannelMembership.create!(channel: existing_dm, user: @user)
    membership2 = ChannelMembership.create!(channel: existing_dm, user: @user2)
    @created_objects << existing_dm << membership1 << membership2

    found = Channel.find_or_create_dm([ @user.id, @user2.id ], @organization)
    assert_equal existing_dm.id, found.id
    assert_equal 1, Channel.where(organization: @organization, kind: :dm).count
  end

  test "find_or_create_dm should create new DM if not found" do
    assert_difference "Channel.where(organization: @organization, kind: :dm).count", 1 do
      dm = Channel.find_or_create_dm([ @user.id, @user2.id ], @organization)
      @created_objects << dm
      # Track memberships created by find_or_create_dm
      dm.channel_memberships.each { |m| @created_objects << m }
      assert_not_nil dm
      assert dm.dm?
    end
  end

  test "find_or_create_dm should create memberships for all members" do
    dm = Channel.find_or_create_dm([ @user.id, @user2.id ], @organization)
    @created_objects << dm
    dm.channel_memberships.each { |m| @created_objects << m }
    assert dm.channel_memberships.exists?(user: @user)
    assert dm.channel_memberships.exists?(user: @user2)
  end

  test "find_or_create_dm should handle duplicate member IDs" do
    dm = Channel.find_or_create_dm([ @user.id, @user.id, @user2.id ], @organization)
    @created_objects << dm
    dm.channel_memberships.each { |m| @created_objects << m }
    assert_equal 2, dm.channel_memberships.count
  end

  test "general? should return true for General channel" do
    channel = @organization.channels.find_by!(name: "General")
    assert channel.general?
  end

  test "general? should return false for other channels" do
    channel = Channel.create!(name: "Other", organization: @organization, created_by: @user)
    @created_objects << channel
    assert_not channel.general?
  end

  test "can_be_archived_by? should return false for General channel" do
    channel = @organization.channels.find_by!(name: "General")
    assert_not channel.can_be_archived_by?(@user)
  end

  test "can_be_archived_by? should return true for organization owner" do
    channel = Channel.create!(name: "Test", organization: @organization, created_by: @user2)
    @created_objects << channel
    assert channel.can_be_archived_by?(@user)
  end

  test "can_be_archived_by? should return true for channel creator" do
    channel = Channel.create!(name: "Test", organization: @organization, created_by: @user)
    @created_objects << channel
    assert channel.can_be_archived_by?(@user)
  end

  test "can_be_archived_by? should return false for regular member" do
    org2 = create_organization("Test Organization Two")
    org_membership = OrganizationMembership.create!(user: @user2, organization: org2, role: "member")
    @created_objects << org_membership
    channel = Channel.create!(name: "Test", organization: org2, created_by: @user)
    @created_objects << channel
    assert_not channel.can_be_archived_by?(@user2)
  end

  test "can_be_deleted_by? should return false for General channel" do
    channel = @organization.channels.find_by!(name: "General")
    assert_not channel.can_be_deleted_by?(@user)
  end

  test "can_be_deleted_by? should return true for organization owner" do
    channel = Channel.create!(name: "Test", organization: @organization, created_by: @user2)
    @created_objects << channel
    assert channel.can_be_deleted_by?(@user)
  end

  test "can_be_deleted_by? should return true for channel creator" do
    channel = Channel.create!(name: "Test", organization: @organization, created_by: @user)
    @created_objects << channel
    assert channel.can_be_deleted_by?(@user)
  end

  test "archived? should return true if archived_at is present" do
    channel = Channel.create!(name: "Test", organization: @organization, archived_at: Time.current, created_by: @user)
    @created_objects << channel
    assert channel.archived?
  end

  test "archived? should return false if archived_at is nil" do
    channel = Channel.create!(name: "Test", organization: @organization, created_by: @user)
    @created_objects << channel
    assert_not channel.archived?
  end

  test "deleted? should return true if deleted_at is present" do
    channel = Channel.create!(name: "Test", organization: @organization, deleted_at: Time.current, created_by: @user)
    @created_objects << channel
    assert channel.deleted?
  end

  test "deleted? should return false if deleted_at is nil" do
    channel = Channel.create!(name: "Test", organization: @organization, created_by: @user)
    @created_objects << channel
    assert_not channel.deleted?
  end

  # Description (topic)
  test "description is optional" do
    channel = Channel.new(name: "Topicless", organization: @organization)
    assert channel.valid?
    assert_nil channel.description
  end

  test "description strips surrounding whitespace and stores blank as nil" do
    channel = Channel.new(name: "Topic", organization: @organization, description: "  Release planning\n and  launch  ")
    assert_equal "Release planning and launch", channel.description

    channel.description = "   "
    assert_nil channel.description
  end

  test "description is at most 250 characters" do
    channel = Channel.new(name: "Topic", organization: @organization, description: "a" * 250)
    assert channel.valid?

    channel.description = "a" * 251
    assert_not channel.valid?
    assert_includes channel.errors[:description], "is too long (maximum is 250 characters)"
  end

  # "Convert to a private channel" (PCORE-842)
  test "convert_to_channel_error allows only an active group DM of three or more people" do
    cy = create_user("test3-channel-test@example.com", "Test User Three")
    group = Channel.find_or_create_dm([ @user.id, @user2.id, cy.id ], @organization)
    assert_nil group.convert_to_channel_error

    pair = Channel.find_or_create_dm([ @user.id, @user2.id ], @organization)
    assert_equal "Convert a group message with at least three people", pair.convert_to_channel_error
    assert_equal "A note to yourself can't be converted to a channel",
      Channel.find_or_create_self_dm(@user.id, @organization).convert_to_channel_error
    assert_equal "Only a group message can be converted to a channel",
      Channel.create!(name: "convertible", organization: @organization).convert_to_channel_error

    group.update!(archived_at: Time.current)
    assert_equal "An archived conversation can't be converted to a channel", group.convert_to_channel_error
    group.update!(archived_at: nil)

    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Model bot")
    bot.save!
    ChannelMembership.create!(user: bot.user, channel: group)
    assert_equal "A conversation with a bot can't be converted to a channel", group.convert_to_channel_error
  end

  test "convert_to_private_channel! keeps the record and reopens closed memberships, or changes nothing" do
    cy = create_user("test3-channel-test@example.com", "Test User Three")
    group = Channel.find_or_create_dm([ @user.id, @user2.id, cy.id ], @organization)
    group.channel_memberships.find_by!(user: cy).update!(closed_at: Time.current)

    assert_not group.convert_to_private_channel!(user: @user, name: "General")
    assert group.reload.dm?
    assert group.channel_memberships.find_by!(user: cy).closed_at.present?

    assert group.convert_to_private_channel!(user: @user, name: "Group plans", description: "Q3")
    group.reload
    assert group.private_channel?
    assert_equal [ "Group plans", "Q3", @user ], [ group.name, group.description, group.created_by ]
    assert_equal 0, group.channel_memberships.where.not(closed_at: nil).count
  end
end
