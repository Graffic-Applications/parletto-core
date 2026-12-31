import type { ThemePreference } from '../utils/theme';
import type { TimeFormatPreference } from '../utils/timeFormat';
import type { SkinTone } from '../utils/skinTone';
import type { MessageDisplay } from '../utils/messageDisplay';
import api from '../api';
import { announceRecentEmoji } from '../utils/recentEmoji';
import type { NotificationScheduleHours } from '../utils/notificationSchedule';

export interface User {
  id: number;
  name: string;
  email: string;
  description?: string;
  photo_url?: string;
  show_link_previews?: boolean;
  presence_visible?: boolean;
  // Email about unread DMs and mentions when away
  away_digest_enabled?: boolean;
  theme?: ThemePreference;
  // 12-hour or 24-hour times; null is Auto (the device's locale)
  time_format?: TimeFormatPreference | null;
  time_zone?: string | null;
  title?: string | null;
  pronouns?: string | null;
  status_emoji?: string | null;
  status_text?: string | null;
  status_expires_at?: string | null;
  notifications_paused_until?: string | null;
  // Notification schedule: days a bitmask, Monday bit 0; minutes after
  // local midnight in time_zone, end before start running overnight
  notification_schedule_days?: number;
  notification_schedule_start_minute?: number;
  notification_schedule_end_minute?: number;
  // Custom: each day its own hours, Monday day 0; null uses the start and
  // end. Send [] to clear.
  notification_schedule_hours?: NotificationScheduleHours[] | null;
  // The pause above comes from the schedule, so Resume can't end it
  notifications_paused_by_schedule?: boolean;
  // When the current window ends and a schedule pause starts
  notification_schedule_closes_at?: string | null;
  // Words that notify the user like a mention, lowercase
  notification_keywords?: string[];
  // The skin tone emoji are picked and reacted in: a tone code or "neutral"
  skin_tone?: SkinTone;
  // A desktop/web tab plays a sound for a message that notifies; on unless false
  notification_sound?: boolean;
  notification_previews?: boolean;
  // Clean (avatars) or Compact (no avatars, the name inline); "clean" when unset
  message_display?: MessageDisplay;
  // The composer turns typed emoticons into emoji; on unless false
  convert_emoticons?: boolean;
  // The one-click reactions the user chose, before the recent ones; null
  // shows the most recent
  quick_reactions?: string[] | null;
  // Reacted with or picked last, newest first: the quick reactions
  recent_emoji?: string[];
  can_create_organization?: boolean;
  // Two-factor sign-in, only on the current user
  two_factor_enabled?: boolean;
  recovery_codes_remaining?: number;
  created_at: string;
  updated_at: string;
}

export const usersService = {
  current: () => api.get<{ user: User }>('/api/v1/users/current'),

  update: (data: {
    name?: string;
    // Empty clears it: the full name shows again
    display_name?: string;
    email?: string;
    description?: string;
    show_link_previews?: boolean;
    presence_visible?: boolean;
    away_digest_enabled?: boolean;
  theme?: ThemePreference;
  // 12-hour or 24-hour times; null is Auto (the device's locale)
  time_format?: TimeFormatPreference | null;
  skin_tone?: SkinTone;
  notification_sound?: boolean;
  notification_previews?: boolean;
  message_display?: MessageDisplay;
  convert_emoticons?: boolean;
    // Up to 8 emoji ("👍" or ":name:"); null is "Most recent"
    quick_reactions?: string[] | null;
    // IANA name; empty or null clears
    time_zone?: string | null;
    // Title and pronouns; empty or null clears
    title?: string | null;
    pronouns?: string | null;
    // Custom status; null clears
    status_emoji?: string | null;
    status_text?: string | null;
    status_expires_at?: string | null;
    // Pause notifications; null resumes
    notifications_paused_until?: string | null;
    // Notification schedule
    notification_schedule_days?: number;
    notification_schedule_start_minute?: number;
    notification_schedule_end_minute?: number;
    notification_schedule_hours?: NotificationScheduleHours[];
    // Required when the email changes.
    current_password?: string;
  }) =>
    api.patch<{ success: true; user: User }>('/api/v1/users/current', data),

  changePassword: (data: {
    current_password: string;
    password: string;
    password_confirmation: string;
  }) =>
    api.patch<{ success: true; user: User; password_changed: boolean }>(
      '/api/v1/users/current',
      data
    ),

  // Two-factor sign-in. Setup makes a new secret each time.
  startTwoFactorSetup: () =>
    api.post<{ secret: string; otpauth_uri: string; qr_svg: string }>(
      '/api/v1/users/current/two_factor/setup'
    ),

  enableTwoFactor: (data: { otp_code: string; current_password: string }) =>
    api.post<{ success: true; recovery_codes: string[] }>(
      '/api/v1/users/current/two_factor',
      data
    ),

  // Takes a current code from the app or a recovery code
  disableTwoFactor: (data: { otp_code: string }) =>
    api.delete<{ success: true }>('/api/v1/users/current/two_factor', {
      body: JSON.stringify(data),
    }),

  // Anonymizes the account and signs out. See User#anonymize!.
  deleteAccount: (data: { current_password: string }) =>
    api.delete<{ success: true; redirect_url: string }>('/api/v1/users/current', {
      body: JSON.stringify(data),
    }),

  // An emoji picked in the composer goes first in the quick reactions
  recordRecentEmoji: (emoji: string) =>
    api
      .post<{ recent_emoji: string[] }>('/api/v1/users/current/recent_emoji', { emoji })
      .then((response) => {
        announceRecentEmoji(emoji);
        return response;
      }),

  uploadPhoto: (file: File) => {
    const formData = new FormData();
    formData.append('photo', file);
    return api.post<{ success: true; photo_url: string }>('/api/v1/users/current/photo', formData);
  },
};

