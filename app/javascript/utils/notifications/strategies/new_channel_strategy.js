import { BaseNotificationStrategy } from "utils/notifications/strategies/base_strategy";

/**
 * Strategy for handling new_channel notifications.
 */
export class NewChannelStrategy extends BaseNotificationStrategy {
  handle(data) {
    // New channel created - could add to sidebar in the future
    // Currently no-op, but structured for future expansion
  }
}
