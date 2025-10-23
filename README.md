# Chat App

A modern chat application built with Ruby on Rails 8.1, featuring real-time messaging, user management, and responsive design.

## Features

- **User Management**: Create and manage users with name and email validation
- **Chat Rooms**: Create and join different chat rooms with message history
- **Real-time Messaging**: Send and receive messages in chat rooms
- **Responsive Design**: Mobile-first design that works on all devices
- **Modern UI**: Clean, professional interface with smooth animations

## Technology Stack

- **Ruby**: 3.4.7
- **Rails**: 8.1.0
- **Database**: SQLite3 (development)
- **Frontend**: HTML5, CSS3, JavaScript (ES6+)
- **Styling**: Custom CSS with modern design patterns

## Getting Started

### Prerequisites

- Ruby 3.4.7 or higher
- Rails 8.1.0 or higher
- SQLite3 database
- Git

### Installation

1. Clone the repository:
   ```bash
   git clone <repository-url>
   cd chat_app
   ```

2. Install dependencies:
   ```bash
   bundle install
   ```

3. Set up the database:
   ```bash
   rails db:migrate
   ```

4. Seed the database with sample data:
   ```bash
   rails db:seed
   ```

5. Start the server:
   ```bash
   rails server
   ```

6. Open your browser and visit `http://localhost:3000`

## Usage

### Creating a User
1. Click "New User" in the navigation
2. Fill in your name and email
3. Click "Create User"

### Creating a Chat Room
1. Click "New Chat Room" in the navigation
2. Enter a name for your chat room
3. Click "Create Chat Room"

### Sending Messages
1. Click on a chat room to enter it
2. Type your message in the text area
3. Click "Send Message"

## Architecture

### Models
- **User**: Manages user accounts with name and email
- **ChatRoom**: Represents chat rooms with messages
- **Message**: Stores chat messages with user and room associations

### Controllers
- **ChatRoomsController**: Handles chat room CRUD operations
- **MessagesController**: Manages message creation
- **UsersController**: Handles user registration

### Views
- **Layouts**: Application-wide layout with navigation
- **Chat Rooms**: Index, show, and new views
- **Users**: Registration form
- **Messages**: Embedded in chat room views

## Database Schema

```ruby
# Users
create_table "users" do |t|
  t.string "name", null: false
  t.string "email", null: false
  t.datetime "created_at", null: false
  t.datetime "updated_at", null: false
  t.index ["email"], name: "index_users_on_email", unique: true
end

# Chat Rooms
create_table "chat_rooms" do |t|
  t.string "name", null: false
  t.datetime "created_at", null: false
  t.datetime "updated_at", null: false
end

# Messages
create_table "messages" do |t|
  t.text "content", null: false
  t.bigint "user_id", null: false
  t.bigint "chat_room_id", null: false
  t.datetime "created_at", null: false
  t.datetime "updated_at", null: false
  t.index ["chat_room_id"], name: "index_messages_on_chat_room_id"
  t.index ["user_id"], name: "index_messages_on_user_id"
end
```

## Routes

```ruby
Rails.application.routes.draw do
  root "chat_rooms#index"
  
  resources :users, only: [:new, :create]
  resources :chat_rooms do
    resources :messages, only: [:create]
  end
end
```

## Development

### Running Tests
```bash
rails test
```

### Database Operations
```bash
# Reset database
rails db:reset

# Run migrations
rails db:migrate

# Seed database
rails db:seed
```

### Code Quality
The project follows Rails conventions and best practices:
- RESTful routing
- MVC architecture
- Active Record associations
- Form helpers and validations
- Responsive design patterns

## Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add some amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Acknowledgments

- Built with [Ruby on Rails](https://rubyonrails.org/)
- Inspired by modern chat applications
- Designed for learning Rails development