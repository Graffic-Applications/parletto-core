# Migration Plan: Stimulus Controllers → React/API

## Overview

This plan outlines the migration of remaining Stimulus controllers that use ERB partials to React components using API endpoints. The React app already has most components built; we need to complete the migration and remove ERB dependencies.

## Current State

### ✅ Already Migrated (React/API)

- **MessageList** - Uses `/api/v1/channels/:id/messages` (JSON)
- **Message Component** - Renders messages from JSON
- **ThreadPanel** - React component exists, uses API endpoints
- **MessageEditDialog** - React component exists
- **MessageContextMenu** - React component exists
- **ChannelShowPage** - Fully React-based

### ❌ Still Using ERB Partials (Stimulus)

- `thread_panel_controller.js` - Uses HTML endpoint
- `message_edit_controller.js` - Uses HTML endpoint
- `edit_history_controller.js` - Uses HTML endpoint
- `mention_autocomplete_controller.js` - Uses HTML endpoint for message loading
- `message_delete_controller.js` - Uses HTML endpoint
- `deleted_message_viewer_controller.js` - Uses HTML endpoint
- `reaction_controller.js` - Uses HTML endpoint
- `emoji_picker_controller.js` - Uses HTML endpoint
- `notifications_controller.js` - Uses HTML endpoint

## Migration Phases

### Phase 1: Update Controller Actions to Return JSON ✅

**Goal**: Ensure all API endpoints return JSON instead of HTML

#### Tasks:

1. **Update `messages_controller.rb#index`**

   - ✅ Already has API version at `api/v1/messages_controller#index`
   - ❌ Remove HTML rendering from non-API controller
   - **Action**: Keep API version, deprecate HTML version

2. **Update `messages_controller.rb#create`**

   - ✅ Already has API version at `api/v1/messages_controller#create`
   - ❌ Remove HTML rendering
   - **Action**: Update to only return JSON, remove `html` from response

3. **Update `messages_controller.rb#replies`**

   - ✅ Already has API version at `api/v1/messages_controller#replies`
   - ❌ Remove HTML rendering
   - **Action**: Update to only return JSON

4. **Update `messages_controller.rb#thread`**

   - ✅ Already has API version at `api/v1/messages_controller#thread`
   - ❌ Remove HTML rendering
   - **Action**: Update to only return JSON

5. **Update `channels_controller.rb#check_existing_dm`**
   - ❌ Still returns HTML
   - **Action**: Create API endpoint or update to return JSON with message data

### Phase 2: Migrate Thread Panel Controller

**Goal**: Replace `thread_panel_controller.js` with React `ThreadPanel`

#### Current Behavior:

- Opens thread panel via HTML endpoint `/channels/:id/messages/:id/thread`
- Renders ERB partial `_thread_panel.html.erb`
- Uses Stimulus for interactions

#### Migration Steps:

1. **Update `MessageList.tsx` to use React ThreadPanel**

   - ✅ Already has `ThreadPanel` component
   - ✅ Already has `openThread` method
   - **Action**: Ensure it's fully integrated

2. **Remove Stimulus thread panel controller**

   - Remove `thread_panel_controller.js`
   - Remove `_thread_panel.html.erb`
   - Remove thread panel Stimulus data attributes from ERB

3. **Update message rendering**
   - Ensure all messages use React `Message` component
   - Remove ERB `_message.html.erb` usage

### Phase 3: Migrate Message Edit Controller

**Goal**: Replace `message_edit_controller.js` with React `MessageEditDialog`

#### Current Behavior:

- Loads edit form via `/channels/:id/messages/:id/edit_form` (HTML)
- Uses ERB partial `_edit_form_dialog.html.erb`

#### Migration Steps:

1. **Verify React MessageEditDialog**

   - ✅ Component exists at `app/javascript/react/components/modals/MessageEditDialog.tsx`
   - **Action**: Ensure it handles all edit scenarios

2. **Update API endpoint**

   - ✅ Already exists: `api/v1/messages_controller#edit_form`
   - **Action**: Verify it returns JSON (not HTML)

3. **Remove Stimulus controller**

   - Remove `message_edit_controller.js`
   - Remove `_edit_form_dialog.html.erb`
   - Remove `_edit_form.html.erb` if unused

4. **Update Message component**
   - Ensure React `Message` component triggers edit dialog
   - Use `MessageContextMenu` for edit action

### Phase 4: Migrate Edit History Controller

**Goal**: Replace `edit_history_controller.js` with React component

#### Current Behavior:

- Loads edit history via `/channels/:id/messages/:id/edit_history` (HTML)
- Uses ERB partial `_edit_history.html.erb`

#### Migration Steps:

1. **Verify React EditHistoryDialog**

   - ✅ Component exists at `app/javascript/react/components/modals/EditHistoryDialog.tsx`
   - **Action**: Ensure it's fully functional

2. **Update API endpoint**

   - ✅ Already exists: `api/v1/messages_controller#edit_history`
   - **Action**: Verify it returns JSON (currently returns HTML)

3. **Remove Stimulus controller**
   - Remove `edit_history_controller.js`
   - Remove `_edit_history.html.erb`

### Phase 5: Migrate Remaining Controllers

**Goal**: Migrate all remaining Stimulus controllers

#### 5.1 Mention Autocomplete Controller

- **Current**: Uses `/channels/:id/messages` (HTML) for loading messages
- **Action**: Update to use API endpoint `/api/v1/channels/:id/messages`
- **Note**: This controller is complex, may need careful migration

#### 5.2 Message Delete Controller

- **Current**: Uses HTML endpoint
- **Action**: Use React `MessageContextMenu` delete action
- **Note**: Already has React `DeleteMessageDialog` component

#### 5.3 Deleted Message Viewer Controller

- **Current**: Uses HTML endpoint
- **Action**: Use React `DeletedMessageDialog` component
- **Note**: Component already exists

#### 5.4 Reaction Controller

- **Current**: Uses HTML endpoint
- **Action**: Use React `Message` component reactions
- **Note**: Already implemented in React Message component

#### 5.5 Emoji Picker Controller

- **Current**: Uses HTML endpoint
- **Action**: Integrate with React Message component using `emoji-picker-react` package
- **Package**: Install `emoji-picker-react` from https://www.npmjs.com/package/emoji-picker-react
- **Note**: Replace existing `emoji-mart` if needed, or use alongside

#### 5.6 Notifications Controller

- **Current**: Uses HTML endpoint for thread mark read
- **Action**: Use existing `useNotificationsChannel` hook and `messagesService.markRead()`
- **Note**:
  - ✅ `useNotificationsChannel` hook already exists at `app/javascript/react/lib/hooks/useNotificationsChannel.ts`
  - ✅ `messagesService.markRead()` already uses API endpoint `/api/v1/channels/:id/messages/:id/mark_read`
  - ✅ ThreadPanel already uses `messagesService.markRead(channelId, rootMessage.id)`
  - **Action**: Remove Stimulus `notifications_controller.js` `markThreadAsRead` method, use React hook instead

### Phase 6: Clean Up ERB Partials

**Goal**: Remove all unused ERB partials

#### Files to Remove:

- [x] `app/views/messages/_message.html.erb` (removed - no longer used)
- [x] `app/views/messages/_thread_panel.html.erb` (already removed in Phase 2)
- [x] `app/views/messages/_edit_form_dialog.html.erb` (already removed in Phase 3)
- [x] `app/views/messages/_edit_form.html.erb` (already removed in Phase 3)
- [x] `app/views/messages/_edit_history.html.erb` (removed in Phase 4)
- [x] `app/views/messages/_reactions.html.erb` (removed - no longer used)
- [x] `app/views/messages/_context_menu.html.erb` (removed - no longer used)
- [x] `app/views/messages/_context_menu_button.html.erb` (removed - no longer used)
- [x] `app/views/shared/_user_avatar.html.erb` (removed - not used anywhere)

#### Verify Before Removing:

- Check if any mailers use these partials
- Check if any background jobs render these partials
- Check if any system tests use these partials

### Phase 7: Update Controller Actions

**Goal**: Remove HTML rendering from non-API controllers

#### Controllers to Update:

1. **`app/controllers/messages_controller.rb`**

   - [x] Keep `index` action (temporarily - used by mention_autocomplete_controller.js)
   - [x] Remove `create` action (use API)
   - [x] Remove `replies` action (use API)
   - [x] Remove `thread` action (use API)
   - [x] Remove `edit_form` action (use API)
   - [x] Remove `edit_history` action (use API)

2. **`app/controllers/channels_controller.rb`**
   - [x] `check_existing_dm` already returns JSON

## Implementation Checklist

### Pre-Migration

- [ ] Audit all Stimulus controllers using old endpoints
- [ ] Verify all React components are complete
- [ ] Test React components in isolation
- [ ] Document any missing functionality

### Phase 1: API Endpoints

- [ ] Update `messages_controller.rb#index` to JSON only
- [ ] Update `messages_controller.rb#create` to JSON only
- [ ] Update `messages_controller.rb#replies` to JSON only
- [ ] Update `messages_controller.rb#thread` to JSON only
- [ ] Update `channels_controller.rb#check_existing_dm` to JSON
- [ ] Update `messages_controller.rb#edit_form` to JSON only
- [ ] Update `messages_controller.rb#edit_history` to JSON only

### Phase 2: Thread Panel

- [ ] Verify React ThreadPanel works in MessageList
- [ ] Test thread panel opening/closing
- [ ] Test thread replies
- [ ] Remove `thread_panel_controller.js`
- [ ] Remove `_thread_panel.html.erb`

### Phase 3: Message Edit

- [ ] Verify React MessageEditDialog works
- [ ] Test message editing flow
- [ ] Remove `message_edit_controller.js`
- [ ] Remove `_edit_form_dialog.html.erb`
- [ ] Remove `_edit_form.html.erb` (if unused)

### Phase 4: Edit History

- [x] Verify React EditHistoryDialog works
- [x] Update API to return JSON (returns structured data, not HTML)
- [x] Update React component to render JSON data
- [x] Remove `edit_history_controller.js`
- [x] Remove `_edit_history.html.erb` (No longer needed - React renders the data)

### Phase 5: Remaining Controllers

- [ ] Install `emoji-picker-react`: `npm install emoji-picker-react`
- [ ] Migrate mention_autocomplete_controller.js
- [ ] Migrate message_delete_controller.js
- [ ] Migrate deleted_message_viewer_controller.js
- [ ] Migrate reaction_controller.js
- [ ] Migrate emoji_picker_controller.js (use emoji-picker-react)
- [ ] Migrate notifications_controller.js (use existing useNotificationsChannel hook)

### Phase 6: Cleanup

- [ ] Remove `_message.html.erb`
- [ ] Remove `_user_avatar.html.erb` (if unused)
- [ ] Remove other unused ERB partials
- [ ] Remove unused controller actions

### Phase 7: Testing

- [ ] Test all message operations
- [ ] Test thread operations
- [ ] Test message editing
- [ ] Test reactions
- [ ] Test mentions
- [ ] Test notifications
- [ ] Run full test suite

## Risk Assessment

### High Risk

- **Mention Autocomplete**: Complex controller, heavily used
- **Thread Panel**: Core functionality, must work perfectly
- **Message Editing**: Critical feature

### Medium Risk

- **Reactions**: Used frequently
- **Notifications**: Background updates

### Low Risk

- **Edit History**: Less frequently used
- **Deleted Message Viewer**: Admin-only feature

## Rollback Plan

If issues arise:

1. Keep old Stimulus controllers in place
2. Keep ERB partials available
3. Use feature flags to toggle between old/new
4. Gradually migrate users

## Success Criteria

- [ ] All message operations work via React/API
- [ ] No ERB partials used for messages
- [ ] All Stimulus controllers removed
- [ ] All tests passing
- [ ] Performance maintained or improved
- [ ] No regression in functionality

## Timeline Estimate

- **Phase 1**: 2-3 days (API endpoints)
- **Phase 2**: 2-3 days (Thread Panel)
- **Phase 3**: 1-2 days (Message Edit)
- **Phase 4**: 1 day (Edit History)
- **Phase 5**: 3-5 days (Remaining controllers)
- **Phase 6**: 1 day (Cleanup)
- **Phase 7**: 2-3 days (Testing)

**Total**: ~12-18 days

## Notes

- React components already exist for most features
- API endpoints already exist for most operations
- Main work is removing Stimulus controllers and ERB partials
- Focus on testing to ensure no regressions
- Consider feature flags for gradual rollout
- **Notifications**: `useNotificationsChannel` hook already exists and is used in React components. The Stimulus `notifications_controller.js` `markThreadAsRead` method can be replaced with `messagesService.markRead()` which already uses the API endpoint
- **Emoji Picker**: Use `emoji-picker-react` package (https://www.npmjs.com/package/emoji-picker-react) instead of building custom solution. Note: `emoji-mart` is currently installed but can be replaced or used alongside
