# WebSocket Implementation for Real-time Chat

This document explains the WebSocket implementation for real-time messaging in the Rails chat application.

## Overview

The application now uses Action Cable (Rails' WebSocket framework) to provide real-time messaging capabilities. When a user sends a message in a chat room, all other users in that chat room will receive the message instantly without needing to refresh the page.

## Components

### 1. ChatRoomChannel (`app/channels/chat_room_channel.rb`)

- Handles WebSocket connections for specific chat rooms
- Subscribes users to chat room-specific streams
- Broadcasts new messages to all subscribers of a chat room

### 2. Message Broadcasting (`app/controllers/messages_controller.rb`)

- Modified to broadcast messages via WebSocket when a new message is created
- Uses the `render_message` helper to format messages for real-time display

### 3. Frontend JavaScript (`app/javascript/controllers/chat_room_controller.js`)

- Stimulus controller that manages WebSocket connections
- Handles real-time message updates and form submissions
- Automatically scrolls to new messages

### 4. Message Partial (`app/views/messages/_message.html.erb`)

- Reusable partial for rendering individual messages
- Used both for initial page load and real-time updates

## How It Works

1. **Connection**: When a user visits a chat room, the JavaScript controller establishes a WebSocket connection to the `ChatRoomChannel`
2. **Subscription**: The user is subscribed to the specific chat room's message stream
3. **Message Sending**: When a user sends a message:
   - The form is submitted via AJAX to the `MessagesController`
   - The controller saves the message and broadcasts it to all subscribers
   - All connected users receive the message in real-time
4. **Message Display**: New messages are automatically added to the chat interface and the view scrolls to show the latest message

## Configuration

- **Action Cable**: Mounted at `/cable` in routes
- **Meta Tag**: Added to application layout for CSRF protection
- **Cable Config**: Uses async adapter for development (see `config/cable.yml`)

## Features

- ✅ Real-time message delivery
- ✅ Automatic scrolling to new messages
- ✅ Form clearing after message submission
- ✅ AJAX form submission for better UX
- ✅ Proper error handling
- ✅ CSRF protection

## Testing

To test the WebSocket functionality:

1. Start the Rails server: `bin/rails server`
2. Open the application in multiple browser tabs/windows
3. Log in with different users in each tab
4. Navigate to the same chat room in all tabs
5. Send a message from one tab - it should appear instantly in all other tabs

## Troubleshooting

- Ensure Action Cable is properly mounted in routes
- Check browser console for JavaScript errors
- Verify WebSocket connection in browser developer tools
- Check Rails logs for any Action Cable errors
