# This file should ensure the existence of records required to run the application in every environment (production,
# development, test). The code here should be idempotent so that it can be executed at any point in every environment.
# The data can then be loaded with the bin/rails db:seed command (or created alongside the database with db:setup).

# Demo data for local development only. Production runs db:prepare on a fresh
# database (bin/docker-entrypoint), which would otherwise ship known logins.
if Rails.env.development?
  # Create a sample organization
  organization = Organization.find_or_create_by!(slug: "sample-org") do |org|
    org.name = "Sample Organization"
  end

  # Create sample users
  users = [
    { name: "Alice Johnson", email: "alice@example.com", password: "parletto-demo-42" },
    { name: "Bob Smith", email: "bob@example.com", password: "parletto-demo-42" },
    { name: "Charlie Brown", email: "charlie@example.com", password: "parletto-demo-42" },
    { name: "Diana Prince", email: "diana@example.com", password: "parletto-demo-42" }
  ]

  created_users = []
  users.each do |user_attrs|
    user = User.find_or_create_by!(email: user_attrs[:email]) do |u|
      u.name = user_attrs[:name]
      u.password = user_attrs[:password]
      u.password_confirmation = user_attrs[:password]
    end
    created_users << user

    # Ensure user is a member of the organization
    OrganizationMembership.find_or_create_by!(user: user, organization: organization) do |membership|
      membership.role = "member"
    end
  end

  # Make first user an owner
  if created_users.any?
    membership = OrganizationMembership.find_or_create_by!(user: created_users.first, organization: organization) do |m|
      m.role = "owner"
    end
    membership.update(role: "owner")
  end

  # Create sample channels (associated with organization)
  channels = [
    { name: "General" },
    { name: "Tech Talk" },
    { name: "Random Chat" },
    { name: "Help & Support" }
  ]

  created_channels = []
  channels.each do |channel_attrs|
    channel = Channel.find_or_create_by!(name: channel_attrs[:name], organization: organization) do |ch|
      ch.name = channel_attrs[:name]
      ch.organization = organization
    end
    created_channels << channel

    # Add all users to the channel
    created_users.each do |user|
      ChannelMembership.find_or_create_by!(user: user, channel: channel) do |membership|
        membership.unread_count = 0
        membership.muted = false
      end
    end
  end

  # Create sample messages (skipped on re-runs so db:seed stays idempotent)
  general_room = created_channels.find { |c| c.name == "General" }
  tech_room = created_channels.find { |c| c.name == "Tech Talk" }

  if general_room && tech_room && !general_room.messages.exists?
    alice = created_users.find { |u| u.name == "Alice Johnson" }
    bob = created_users.find { |u| u.name == "Bob Smith" }
    charlie = created_users.find { |u| u.name == "Charlie Brown" }

    if alice && bob && charlie
      # Messages for General (using ActionText format)
      general_room.messages.create!([
        { user: alice, content: "<div>Hello everyone! Welcome to Parletto!</div>" },
        { user: bob, content: "<div>Hey Alice! This looks great!</div>" },
        { user: charlie, content: "<div>Thanks for setting this up!</div>" },
        { user: alice, content: "<div>You're welcome! Feel free to start chatting.</div>" }
      ])

      # Messages for Tech Talk, with a short thread on the first one
      tech_room.messages.create!([
        { user: bob, content: "<div>Anyone working on Rails projects?</div>" },
        { user: alice, content: "<div>Yes! I'm learning Rails right now.</div>" },
        { user: charlie, content: "<div>I'm interested in learning more about web development.</div>" }
      ])

      thread_root = tech_room.messages.find_by!(user: bob, thread_root_id: nil)
      tech_room.messages.create!([
        { user: alice, thread_root: thread_root, content: "<div>Which Rails version are you on?</div>" },
        { user: bob, thread_root: thread_root, content: "<div>Rails 8, with Hotwire for the frontend.</div>" },
        { user: charlie, thread_root: thread_root, content: "<div>Nice, I'll give that a try.</div>" }
      ])

      # A direct message between Alice and Bob
      dm = Channel.find_or_create_dm([ alice.id, bob.id ], organization)
      dm.messages.create!([
        { user: bob, content: "<div>Hi Alice, got a minute to review my PR?</div>" },
        { user: alice, content: "<div>Sure, send me the link.</div>" }
      ])
    end
  end

  puts "Seed data created successfully!"
  puts "Created #{User.count} users"
  puts "Created #{Organization.count} organizations"
  puts "Created #{Channel.count} channels"
  puts "Created #{Message.count} messages"
end
