# Store listing screenshots

Screenshots for the Google Play and App Store listings, taken from this
shell (debug build) in the Android emulator and the iOS simulator. The app is
signed in to **Northwind Studio**, a made-up workspace. Every person, message
and file in it is fictional. The six scenes are the same on every device:

| File | Scene |
|---|---|
| `1-channel.png` | The #Launch channel, with a thread (4 replies, reactions) |
| `2-thread.png` | That thread open |
| `3-dm-attachment.png` | A DM with an image attachment |
| `4-channels.png` | Channel list and DMs (phones), Home dashboard (tablets and iPad) |
| `5-search.png` | Search for "launch": a channel and messages from four channels |
| `6-notifications.png` | Settings › Notifications, with the "Notify me on this device" switch |

Upload them in that order. All files are opaque RGB PNGs (App Store Connect
rejects files with an alpha channel).

## Google Play (Play Console › Store presence › Main store listing)

| Slot | Folder | Size |
|---|---|---|
| Phone screenshots (2–8) | `screenshots/android/phone/` | 1080x1920 (9:16) |
| 7-inch tablet screenshots | `screenshots/android/tablet-7-inch/` | 1080x1920 (9:16) |
| 10-inch tablet screenshots | `screenshots/android/tablet-10-inch/` | 1440x2560 (9:16) |

The 7-inch tablet runs at 213 dpi and the 10-inch at 240 dpi, so both show the
wide layout with the sidebar (811 and 960 CSS px wide).

## App Store (App Store Connect › the version › Previews and Screenshots)

| Slot | Folder | Size |
|---|---|---|
| iPhone 6.9" Display (required) | `screenshots/ios/6.9-inch/` | 1320x2868 (iPhone 16 Pro Max) |
| iPhone 6.5" Display (optional) | `screenshots/ios/6.5-inch/` | 1284x2778 (iPhone 14 Plus) |
| iPad 13" Display | `screenshots/ios/ipad-13-inch/` | 2064x2752 (iPad Pro 13-inch M4) |

The app's `TARGETED_DEVICE_FAMILY` is `1,2` (iPhone and iPad), so App Store
Connect requires the iPad 13" set as well as the iPhone 6.9" set. App Store
Connect scales them down for the smaller display sizes.

## Taking them again

1. Point a development server at a fresh database and seed the workspace
   (`demo/` holds its image attachment, organization icon and the people's
   photos):

   ```sh
   bin/rails db:prepare
   bin/rails runner script/store_screenshots_seed.rb
   ```

   The messages are dated within the last hour, so the "today at" times and
   "minutes ago" labels agree with the device clock. Seed again just before
   you capture, and not between midnight and 1 AM, or the older messages
   say "yesterday". Sign in as `maya@northwind.example` /
   `store-screenshots-1`.
2. Start the server with APNs and FCM variables set (`APNS_KEY_ID`,
   `APNS_TEAM_ID`, `APNS_KEY_PATH`, `FCM_SERVICE_ACCOUNT_PATH`). Throwaway
   keys you generate locally are enough. Without them, the notifications page
   says the server isn't set up for app notifications, which production
   doesn't say. On Android, a debug build without `google-services.json`
   says "This build of the app can't receive notifications". For the
   screenshot build, add a placeholder `google_app_id` string resource under
   `android/app/src/debug/res/values/`, and don't commit it.
3. Devices: use the simulator and emulator sizes in the tables above, with
   light appearance. iOS: `xcrun simctl status_bar <udid> override` (full
   battery and signal). Android: SystemUI demo mode (`sysui_demo_allowed`,
   battery, wifi with `-e fully true`, no notification icons). Unplug the
   emulator first (`adb emu power ac off`, `adb shell dumpsys battery
   unplug`), or the battery icon shows a charging bolt. The Android sizes are
   hand-made AVDs on the Android 36 image: copy a Pixel AVD's `config.ini`
   and set `hw.lcd.width`, `hw.lcd.height` and `hw.lcd.density` (phone
   1080x1920 at 420, 7-inch 1080x1920 at 213, 10-inch 1440x2560 at 240).
4. Set the server URL without the connect page (see
   [README.md](../README.md#a-local-server)), sign in, and visit each scene.
   On iOS, drive the web view through `ios_webkit_debug_proxy`. On Android,
   use the WebView's DevTools socket. Blur the focused field before each
   capture, because the wide layout focuses the composer. Capture with
   `xcrun simctl io <udid> screenshot` and `adb exec-out screencap -p`, then
   flatten the alpha channel (`magick in.png -alpha remove -alpha off
   PNG24:out.png`).

## Demo files

- `demo/northwind-icon.png` is a full-bleed square with no rounded corners.
  The app rounds organization icons itself, with a different radius in the
  header and in the rail, so corners baked into the image show up as uneven
  edges.
- `demo/launch-moodboard.png` is the image Priya sends in the DM.
- `demo/avatars/` holds each person's photo, cropped to 400x400 around the
  face. They are from [Unsplash](https://unsplash.com) under the
  [Unsplash License](https://unsplash.com/license) (free for commercial use,
  no attribution required, not Unsplash+). The people in them are not the
  fictional people they stand in for. Credits:

  | File | Person | Photo |
  |---|---|---|
  | `maya.jpg` | Maya Chen | [Vitaly Gariev](https://unsplash.com/photos/ZoSb5J3jU28) |
  | `priya.jpg` | Priya Raman | [Andre Styles](https://unsplash.com/photos/Bg3JaBhnrg4) |
  | `jordan.jpg` | Jordan Ellis | [itay verchik](https://unsplash.com/photos/5UwpKNuexvY) |
  | `sam.jpg` | Sam Okafor | [Olawale Munna](https://unsplash.com/photos/_ObjhzjnMmc) |
  | `lena.jpg` | Lena Vogel | [Alexandra Tudor](https://unsplash.com/photos/7ItZR807q6o) |
  | `diego.jpg` | Diego Martín | [Tommaso Zandri](https://unsplash.com/photos/8hzZK532D20) |
  | `ava.jpg` | Ava Brooks | [Michael Dam](https://unsplash.com/photos/mEZ3PoFGs_k) |
