require "test_helper"

class UserTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("test1-user@example.com", "Test User One")
    @organization = create_organization("Test Organization")
  end

  # Validations
  test "should be valid with valid attributes" do
    user = User.new(
      name: "John Doe",
      email: "john@example.com",
      password: "parletto-demo-42",
      password_confirmation: "parletto-demo-42"
    )
    assert user.valid?
  end

  test "time zone is optional and must be an IANA name" do
    assert_nil @user.time_zone
    assert @user.valid?

    [ "Europe/Berlin", "America/Sao_Paulo", "Asia/Calcutta", "Asia/Kolkata", "UTC" ].each do |zone|
      @user.time_zone = zone
      assert @user.valid?, "#{zone} should be valid"
    end

    [ "Mars/Olympus_Mons", "Eastern Time (US & Canada)", "europe/berlin", "+02:00" ].each do |zone|
      @user.time_zone = zone
      assert_not @user.valid?, "#{zone} should be invalid"
      assert_includes @user.errors[:time_zone], "is not a known time zone"
    end

    @user.time_zone = "  "
    assert_nil @user.time_zone
    assert @user.valid?
  end

  test "title and pronouns are optional, stripped, blank as nil, and length-capped" do
    assert_nil @user.title
    assert_nil @user.pronouns
    assert @user.valid?

    @user.title = "  Backend engineer "
    @user.pronouns = " they/them  "
    assert_equal "Backend engineer", @user.title
    assert_equal "they/them", @user.pronouns
    assert @user.valid?

    @user.title = "   "
    @user.pronouns = ""
    assert_nil @user.title
    assert_nil @user.pronouns

    @user.title = "x" * 80
    @user.pronouns = "y" * 30
    assert @user.valid?

    @user.title = "x" * 81
    @user.pronouns = "y" * 31
    assert_not @user.valid?
    assert_includes @user.errors[:title], "is too long (maximum is 80 characters)"
    assert_includes @user.errors[:pronouns], "is too long (maximum is 30 characters)"
  end

  test "the display name is optional, squished, blank as nil, length-capped, and shown in place of the name" do
    assert_nil @user.display_name
    assert_equal @user.name, @user.shown_name

    @user.display_name = "  Ana   B "
    assert_equal "Ana B", @user.display_name
    assert_equal "Ana B", @user.shown_name
    assert @user.valid?

    @user.display_name = "   "
    assert_nil @user.display_name
    assert_equal @user.name, @user.shown_name

    @user.display_name = "x" * 50
    assert @user.valid?
    @user.display_name = "x" * 51
    assert_not @user.valid?
    assert_includes @user.errors[:display_name], "is too long (maximum is 50 characters)"
  end

  test "a message's author name is the display name when set, the full name otherwise" do
    channel =create_channel("display-names")
    message = Message.create!(user: @user, channel: channel, content: "<div>Hi</div>")
    assert_equal @user.name, message.author_name

    @user.update!(display_name: "Ana")
    message.reload
    assert_equal "Ana", message.author_name
    assert_equal({ id: @user.id, name: "Ana" }, message.author_summary)

    user = MessagePresenter.present(message, organization: @organization)[:user]
    assert_equal "Ana", user[:name]
    assert_equal @user.name, user[:full_name]
    assert_equal "Ana", user[:display_name]
  end

  test "anonymize! clears the display name" do
    @user.update!(display_name: "Ana")
    @user.anonymize!
    assert_nil @user.reload.display_name
    assert_equal User::DELETED_NAME, @user.shown_name
  end

  test "as_json never includes the password hash or the two-factor columns" do
    @user.save!
    @user.update!(otp_secret: "JBSWY3DPEHPK3PXP", otp_enabled_at: Time.current, otp_last_used_at: Time.current, otp_recovery_code_digests: [ "abc" ])
    secrets = %w[password_digest otp_secret otp_recovery_code_digests otp_last_used_at]

    [ @user.as_json, @user.as_json(only: secrets + %w[id]), @user.as_json(except: %w[name]), JSON.parse(@user.to_json) ].each do |json|
      assert_empty json.keys & secrets, json.keys.inspect
    end
    assert_equal %w[id], @user.as_json(only: secrets + %w[id]).keys
    assert_includes @user.as_json.keys, "email"
    assert_includes @user.as_json.keys, "otp_enabled_at"
  end

  test "should require name" do
    user = User.new(email: "test@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    assert_not user.valid?
    assert_includes user.errors[:name], "can't be blank"
  end

  test "should require name to be at least 2 characters" do
    user = User.new(name: "A", email: "test@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    assert_not user.valid?
    assert_includes user.errors[:name], "is too short (minimum is 2 characters)"
  end

  test "should require name to be at most 50 characters" do
    user = User.new(name: "A" * 51, email: "test@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    assert_not user.valid?
    assert_includes user.errors[:name], "is too long (maximum is 50 characters)"
  end

  test "should require email" do
    user = User.new(name: "John Doe", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    assert_not user.valid?
    assert_includes user.errors[:email], "can't be blank"
  end

  test "should require unique email" do
    # @user already exists with test1@example.com
    user = User.new(name: "Another User", email: @user.email, password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    assert_not user.valid?
    assert_includes user.errors[:email], "has already been taken"
  end

  test "should require valid email format" do
    user = User.new(name: "John Doe", email: "invalid-email", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    assert_not user.valid?
    assert_includes user.errors[:email], "is invalid"
  end

  test "should normalize email to lowercase and strip whitespace" do
    user = User.create!(
      name: "Test User",
      email: "  TEST@EXAMPLE.COM  ",
      password: "parletto-demo-42",
      password_confirmation: "parletto-demo-42"
    )
    @created_objects << user
    assert_equal "test@example.com", user.email
  end

  test "should require password on create" do
    user = User.new(name: "John Doe", email: "test@example.com")
    assert_not user.valid?
    assert_includes user.errors[:password], "can't be blank"
  end

  test "a password needs at least 8 characters" do
    user = User.new(name: "John Doe", email: "test@example.com", password: "seven-7", password_confirmation: "seven-7")
    assert_not user.valid?
    assert_equal [ User::PASSWORD_REQUIREMENT ], user.errors[:password]
    assert_includes user.errors.full_messages, "Password must be at least 8 characters and not a commonly used password"

    user.password = user.password_confirmation = "eight-88"
    assert user.valid?
  end

  test "a commonly used password is refused, whatever its case" do
    %w[password1 12345678 qwertyuiop PassWord123 ILOVEYOU].each do |common|
      user = User.new(name: "John Doe", email: "test@example.com", password: common, password_confirmation: common)
      assert_not user.valid?, "#{common} should be refused"
      assert_equal [ User::PASSWORD_REQUIREMENT ], user.errors[:password]
    end
  end

  test "the email or its local part is refused as the password" do
    %w[john.doe.long@example.com John.Doe.Long].each do |weak|
      user = User.new(name: "John Doe", email: "john.doe.long@example.com", password: weak, password_confirmation: weak)
      assert_not user.valid?, "#{weak} should be refused"
      assert_equal [ User::PASSWORD_REQUIREMENT ], user.errors[:password]
    end
  end

  test "the rules apply to a password change on any update" do
    assert_not @user.update(password: "1234567", password_confirmation: "1234567")
    assert_equal [ User::PASSWORD_REQUIREMENT ], @user.errors[:password]
  end

  test "an existing user with a short password still saves other attributes" do
    @user.update_column(:password_digest, BCrypt::Password.create("abc123", cost: BCrypt::Engine::MIN_COST))
    user = User.find(@user.id)

    assert user.update(name: "Renamed User")
    assert_equal "Renamed User", user.reload.name
    assert user.authenticate("abc123")
  end

  test "a password reset must set a password" do
    user = User.find(@user.id)
    user.assign_attributes(password: "", password_confirmation: "")
    assert_not user.save(context: %i[update password_reset])
    assert_includes user.errors[:password], "can't be blank"
  end

  test "should require password confirmation on create" do
    user = User.new(name: "John Doe", email: "test@example.com", password: "parletto-demo-42")
    assert_not user.valid?
    assert_includes user.errors[:password_confirmation], "can't be blank"
  end

  # Associations
  test "should have many sessions" do
    assert_respond_to @user, :sessions
  end

  test "should have many messages" do
    assert_respond_to @user, :messages
  end

  test "should have many channel_memberships" do
    assert_respond_to @user, :channel_memberships
  end

  test "should have many channels through channel_memberships" do
    assert_respond_to @user, :channels
  end

  test "should have many organization_memberships" do
    assert_respond_to @user, :organization_memberships
  end

  test "should have many organizations through organization_memberships" do
    assert_respond_to @user, :organizations
  end

  test "should have many sent_invitations" do
    assert_respond_to @user, :sent_invitations
  end

  test "should have many mentions" do
    assert_respond_to @user, :mentions
  end

  test "should have many messages_mentioned_in through mentions" do
    assert_respond_to @user, :messages_mentioned_in
  end

  # Methods
  test "unread_counts_for_channels should return hash of channel_id to unread_count" do
    channel = create_channel("Test Channel")
    membership = ChannelMembership.create!(user: @user, channel: channel, unread_count: 5)
    @created_objects << membership

    counts = @user.unread_counts_for_channels
    assert_equal Hash, counts.class
    assert_equal 5, counts[channel.id]
  end

  test "unread_counts_for_channels should include all channels user is member of" do
    channel1 = create_channel("Channel One")
    channel2 = create_channel("Channel Two")
    membership1 = ChannelMembership.create!(user: @user, channel: channel1, unread_count: 2)
    membership2 = ChannelMembership.create!(user: @user, channel: channel2, unread_count: 3)
    @created_objects << membership1 << membership2

    counts = @user.unread_counts_for_channels
    assert counts.key?(channel1.id), "Should include channel1"
    assert counts.key?(channel2.id), "Should include channel2"
  end

  test "unread_counts_for_organizations should return hash of org_id to total unread_count" do
    org2 = create_organization("Test Organization Two")

    channel1 = create_channel("Channel 1")
    channel2 = Channel.create!(name: "Channel 2", organization: org2, created_by: @user)
    @created_objects << channel2
    membership1 = ChannelMembership.create!(user: @user, channel: channel1, unread_count: 2)
    membership2 = ChannelMembership.create!(user: @user, channel: channel2, unread_count: 3)
    @created_objects << membership1 << membership2

    counts = @user.unread_counts_for_organizations
    assert_equal 2, counts[@organization.id]
    assert_equal 3, counts[org2.id]
  end

  test "ensure_membership_in should create membership if it doesn't exist" do
    channel = create_channel("New Channel")
    assert_difference "@user.channel_memberships.count", 1 do
      membership = @user.ensure_membership_in(channel)
      @created_objects << membership
    end
  end

  test "ensure_membership_in should return existing membership if it exists" do
    channel = create_channel("Test Channel")
    existing = ChannelMembership.create!(user: @user, channel: channel, unread_count: 0)
    @created_objects << existing
    membership = @user.ensure_membership_in(channel)
    assert_equal existing.id, membership.id
  end

  test "organization_membership_for should return membership for given organization" do
    membership = @user.organization_membership_for(@organization)
    assert_not_nil membership
    assert_equal @organization, membership.organization
  end

  test "owner_of? should return true if user is owner of organization" do
    assert @user.owner_of?(@organization)
  end

  test "member_of? should return true if user has membership" do
    assert @user.member_of?(@organization)
  end

  # Password security
  test "should authenticate with correct password" do
    user = User.create!(
      name: "Test User",
      email: "auth@example.com",
      password: "parletto-demo-42",
      password_confirmation: "parletto-demo-42"
    )
    @created_objects << user
    assert user.authenticate("parletto-demo-42")
  end

  test "should not authenticate with incorrect password" do
    user = User.create!(
      name: "Test User",
      email: "auth2@example.com",
      password: "parletto-demo-42",
      password_confirmation: "parletto-demo-42"
    )
    @created_objects << user
    assert_not user.authenticate("wrongpassword")
  end

  # Password reset tokens
  test "password reset token does not contain the password digest" do
    token = @user.password_reset_token
    payload = Base64.urlsafe_decode64(token.split("--").first)

    assert_not_includes token, @user.password_digest
    assert_not_includes payload, @user.password_digest
    assert_not_includes payload, @user.password_digest.delete_prefix(@user.password_salt)
  end

  test "password reset token finds the user" do
    assert_equal @user, User.find_by_password_reset_token(@user.password_reset_token)
  end

  test "changing the password invalidates the password reset token" do
    token = @user.password_reset_token
    @user.update!(password: "newpassword456", password_confirmation: "newpassword456")

    assert_nil User.find_by_password_reset_token(token)
  end

  test "password reset token expires after 15 minutes" do
    token = @user.password_reset_token

    travel 16.minutes do
      assert_nil User.find_by_password_reset_token(token)
    end
  end

  # Delete account
  test "anonymize! keeps the user's messages, pins and DMs and blanks out who they were" do
    teammate = create_user("anonymize-teammate@example.com", "Teammate")
    OrganizationMembership.create!(user: teammate, organization: @organization, role: "owner")
    channel = @organization.channels.find_by!(name: "General")
    @user.ensure_membership_in(channel)
    message = channel.messages.create!(user: @user, content: "<div>Still here</div>")
    Pin.create!(message: message, channel: channel, pinned_by: @user)
    dm = Channel.find_or_create_dm([ @user.id, teammate.id ], @organization)
    @user.photo.attach(io: StringIO.new("fake"), filename: "me.png", content_type: "image/png")
    @user.update!(description: "About me", quick_reactions: [ "👀" ])

    @user.anonymize!
    @user.reload

    assert @user.deleted?
    assert_equal "Deleted user", @user.name
    assert_nil @user.description
    assert_nil @user.quick_reactions
    assert_not @user.photo.attached?
    assert_equal "Deleted user", message.reload.user.name
    assert Pin.exists?(message: message)
    assert dm.channel_memberships.exists?(user: @user)
    assert_not channel.channel_memberships.exists?(user: @user)
    assert_not_includes User.active, @user
    assert_nil User.authenticate_by(email: @user.email, password: "parletto-demo-42")
  end

  test "anonymize! refuses the sole owner of an organization with other members" do
    teammate = create_user("anonymize-member@example.com", "Member")
    OrganizationMembership.create!(user: teammate, organization: @organization, role: "member")

    error = assert_raises(User::SoleOwnerError) { @user.anonymize! }
    assert_match "Test Organization, which still has other members", error.message
    assert_not @user.reload.deleted?
  end
end
