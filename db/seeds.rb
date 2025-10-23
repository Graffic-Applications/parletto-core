# This file should ensure the existence of records required to run the application in every environment (production,
# development, test). The code here should be idempotent so that it can be executed at any point in every environment.
# The data can then be loaded with the bin/rails db:seed command (or created alongside the database with db:setup).

# Create sample users
users = [
  { name: "Alice Johnson", email: "alice@example.com" },
  { name: "Bob Smith", email: "bob@example.com" },
  { name: "Charlie Brown", email: "charlie@example.com" },
  { name: "Diana Prince", email: "diana@example.com" }
]

users.each do |user_attrs|
  User.find_or_create_by!(email: user_attrs[:email]) do |user|
    user.name = user_attrs[:name]
  end
end

# Create sample chat rooms
chat_rooms = [
  { name: "General Discussion" },
  { name: "Tech Talk" },
  { name: "Random Chat" },
  { name: "Help & Support" }
]

chat_rooms.each do |room_attrs|
  ChatRoom.find_or_create_by!(name: room_attrs[:name])
end

# Create sample messages
general_room = ChatRoom.find_by(name: "General Discussion")
tech_room = ChatRoom.find_by(name: "Tech Talk")

if general_room && tech_room
  alice = User.find_by(name: "Alice Johnson")
  bob = User.find_by(name: "Bob Smith")
  charlie = User.find_by(name: "Charlie Brown")
  
  if alice && bob && charlie
    # Messages for General Discussion
    general_room.messages.create!([
      { user: alice, content: "Hello everyone! Welcome to our chat app!" },
      { user: bob, content: "Hey Alice! This looks great!" },
      { user: charlie, content: "Thanks for setting this up!" },
      { user: alice, content: "You're welcome! Feel free to start chatting." }
    ])
    
    # Messages for Tech Talk
    tech_room.messages.create!([
      { user: bob, content: "Anyone working on Rails projects?" },
      { user: alice, content: "Yes! I'm learning Rails right now." },
      { user: charlie, content: "I'm interested in learning more about web development." }
    ])
  end
end

puts "Seed data created successfully!"
puts "Created #{User.count} users"
puts "Created #{ChatRoom.count} chat rooms"
puts "Created #{Message.count} messages"
