# JavaScript Tests for Message Ordering

This directory contains tests for the frontend logic that handles message ordering when receiving WebSocket notifications.

## Setup

Install dependencies:

```bash
npm install
```

## Running Tests

Run all tests:
```bash
npm test
```

Run tests in watch mode:
```bash
npm run test:watch
```

Run tests with coverage:
```bash
npm run test:coverage
```

## Test Structure

### `helpers/mock_dom.js`
Utilities for creating mock DOM structures, Stimulus controllers, and notification data for testing.

### `utils/notifications/strategies/new_message_strategy.test.js`
Tests for the `NewMessageStrategy` class that handles incoming message notifications. These tests verify:
- Messages arriving in chronological order
- Messages arriving out of chronological order
- Edge cases (empty list, duplicates, etc.)
- Messages with demarcation lines
- Performance with many messages

### `utils/notifications/dom_utils.test.js`
Tests for DOM utility functions, particularly `appendMessageToContainer`. These tests document:
- Current behavior (which may be buggy)
- How messages are inserted into the DOM

## What These Tests Reveal

These tests are designed to help identify where message ordering breaks when:
1. Messages arrive out of order via WebSocket
2. Messages have identical timestamps
3. Messages are inserted into existing message lists
4. Messages need to be inserted in the middle of a list

The tests will fail if the current implementation doesn't properly order messages, which will help pinpoint the exact issue in production.

