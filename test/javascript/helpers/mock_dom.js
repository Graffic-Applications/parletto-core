/**
 * Utilities for creating mock DOM structures for testing message ordering
 */

/**
 * Creates a mock message element with the given ID and timestamp
 * @param {number|string} messageId - The message ID
 * @param {string|Date} timestamp - The message timestamp (ISO string or Date)
 * @returns {HTMLElement} A mock message element
 */
export function createMockMessageElement(messageId, timestamp) {
  const messageEl = document.createElement('div');
  messageEl.setAttribute('data-message-id', messageId.toString());
  
  // Store timestamp as a data attribute for testing
  const timestampValue = timestamp instanceof Date 
    ? timestamp.toISOString() 
    : timestamp;
  messageEl.setAttribute('data-timestamp', timestampValue);
  
  // Add some content to make it look like a real message
  messageEl.innerHTML = `
    <div class="flex gap-3 p-4">
      <div>Message ${messageId}</div>
      <div>${timestampValue}</div>
    </div>
  `;
  
  return messageEl;
}

/**
 * Creates a mock messages container with existing messages
 * @param {Array<{id: number|string, timestamp: string|Date}>} messages - Array of message data
 * @returns {HTMLElement} A mock messages container
 */
export function createMockMessagesContainer(messages = []) {
  const container = document.createElement('div');
  container.className = 'space-y-4';
  
  messages.forEach(({ id, timestamp }) => {
    const messageEl = createMockMessageElement(id, timestamp);
    container.appendChild(messageEl);
  });
  
  return container;
}

/**
 * Creates a mock messages target (the scrollable container)
 * @param {HTMLElement} messagesContainer - The inner container with messages
 * @param {boolean} hasDemarcation - Whether to include a demarcation line
 * @returns {HTMLElement} A mock messages target
 */
export function createMockMessagesTarget(messagesContainer, hasDemarcation = false) {
  const target = document.createElement('div');
  target.setAttribute('data-message-list-target', 'messages');
  
  if (hasDemarcation) {
    const wrapper = document.createElement('div');
    const oldMessages = document.createElement('div');
    oldMessages.className = 'space-y-4';
    
    // Move existing messages to old messages section
    while (messagesContainer.firstChild) {
      oldMessages.appendChild(messagesContainer.firstChild);
    }
    
    const demarcation = document.createElement('div');
    demarcation.setAttribute('data-demarcation', 'new-messages');
    demarcation.className = 'flex items-center my-6';
    demarcation.innerHTML = '<div>New Messages Since Last Visit</div>';
    
    wrapper.appendChild(oldMessages);
    wrapper.appendChild(demarcation);
    wrapper.appendChild(messagesContainer);
    
    target.appendChild(wrapper);
  } else {
    target.appendChild(messagesContainer);
  }
  
  return target;
}

/**
 * Creates a mock message list controller
 * @param {HTMLElement} messagesTarget - The messages target element
 * @returns {object} A mock message list controller
 */
export function createMockMessageListController(messagesTarget) {
  return {
    messagesTarget: messagesTarget,
    removeNoMessagesPlaceholder: jest.fn(),
  };
}

/**
 * Creates a mock channel controller
 * @returns {object} A mock channel controller
 */
export function createMockChannelController() {
  return {
    channelIdValue: 1,
    scrollToBottom: jest.fn(),
  };
}

/**
 * Creates a mock Stimulus application
 * @param {object} messageListController - Mock message list controller
 * @param {object} channelController - Mock channel controller
 * @returns {object} A mock Stimulus application
 */
export function createMockApplication(messageListController, channelController) {
  const messageListElement = document.createElement('div');
  messageListElement.setAttribute('data-controller', 'message-list');
  
  const channelElement = document.createElement('div');
  channelElement.setAttribute('data-controller', 'channel');
  
  return {
    getControllerForElementAndIdentifier: jest.fn((element, identifier) => {
      if (identifier === 'message-list') {
        return messageListController;
      }
      if (identifier === 'channel') {
        return channelController;
      }
      return null;
    }),
  };
}

/**
 * Extracts message IDs from a container in order
 * @param {HTMLElement} container - The container element
 * @returns {Array<number>} Array of message IDs in DOM order
 */
export function getMessageIdsInOrder(container) {
  const messages = container.querySelectorAll('[data-message-id]');
  return Array.from(messages).map(msg => 
    parseInt(msg.getAttribute('data-message-id'), 10)
  );
}

/**
 * Extracts message timestamps from a container in order
 * @param {HTMLElement} container - The container element
 * @returns {Array<string>} Array of message timestamps in DOM order
 */
export function getMessageTimestampsInOrder(container) {
  const messages = container.querySelectorAll('[data-message-id]');
  return Array.from(messages).map(msg => 
    msg.getAttribute('data-timestamp')
  );
}

/**
 * Creates a notification data object
 * @param {object} options - Notification options
 * @returns {object} Notification data
 */
export function createNotificationData({
  messageId,
  channelId = 1,
  timestamp,
  messageHtml = null,
  channelName = 'Test Channel',
  senderName = 'Test User',
  messagePreview = 'Test message',
}) {
  const timestampValue = timestamp instanceof Date 
    ? timestamp.toISOString() 
    : timestamp;
  
  return {
    type: 'new_message',
    channel_id: channelId,
    channel_name: channelName,
    channel_kind: 'channel',
    message_id: messageId,
    timestamp: timestampValue,
    message_html: messageHtml,
    sender_name: senderName,
    message_preview: messagePreview,
  };
}

