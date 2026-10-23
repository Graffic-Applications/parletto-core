// Jest setup file for JavaScript tests
// This file runs before each test file

// Browser mocks; tests that opt into the node environment (the asset Worker) have no window
if (typeof window !== 'undefined') {
  // Mock window.matchMedia
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: jest.fn().mockImplementation(query => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    })),
  });

  // Mock Notification API
  global.Notification = jest.fn().mockImplementation(() => ({
    close: jest.fn(),
  }));
  global.Notification.permission = 'granted';
  global.Notification.requestPermission = jest.fn().mockResolvedValue('granted');

  // Mock document.visibilityState
  Object.defineProperty(document, 'visibilityState', {
    writable: true,
    value: 'visible',
  });
}

// jsdom does not provide TextEncoder/TextDecoder; react-router needs them at import time
const { TextEncoder, TextDecoder } = require('util');
Object.assign(global, { TextEncoder, TextDecoder });
