# Parletto for iOS and Android

A [Capacitor 8](https://capacitorjs.com) shell that loads a Parletto server in
a web view. How it works, and why it loads the server rather than a bundled
build, is in [docs/mobile.md](../docs/mobile.md). This file is about building
and running it.

## Prerequisites

- Node.js 20 or newer. This directory is its own npm package, separate from
  the web app's.
- **iOS:** a Mac with Xcode 16 or newer and an iOS simulator runtime
  (Xcode › Settings › Components). After installing or updating Xcode, run
  `sudo xcodebuild -runFirstLaunch` once, or `xcodebuild` fails while
  loading its plug-ins. Swift Package Manager fetches Capacitor itself;
  there is no CocoaPods step.
- **Android:** Android Studio, or the Android SDK command-line tools with
  platform 36 and an emulator image. Gradle needs JDK 21. Android Studio's
  bundled JBR works:
  `export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"`.
- ImageMagick 7, only to regenerate the icons and splash screens.

## Set up

```sh
cd mobile
npm ci
npx cap sync    # copies www/ and capacitor.config.json into ios/ and android/
```

Run `npx cap sync` again after changing `www/`, `capacitor.config.json` or
the Capacitor plugins in `package.json`.

## A local server

The app needs a Parletto server it can reach. From the repository root,
`bin/dev` serves one on port 3000. On the app's connect page, enter:

- iOS simulator: `http://localhost:3000` (the simulator shares the Mac's
  network).
- Android emulator: `http://10.0.2.2:3000`, or run
  `adb reverse tcp:3000 tcp:3000` and use `http://localhost:3000`.

Plain `http://` works for these local addresses only: iOS allows local
networking, and Android allows cleartext in debug builds only. Anything
else needs HTTPS.

To start over with another server, use "Wrong server? Change server" under
the sign-in form.

## iOS simulator

```sh
npx cap run ios        # pick a simulator; builds, installs and launches
# or
npx cap open ios       # opens App.xcodeproj; run the App scheme
```

Without Xcode's UI, from `mobile/`:

```sh
npx cap sync ios && xcodebuild -project ios/App/App.xcodeproj -scheme App \
  -sdk iphonesimulator -configuration Debug build
xcrun simctl boot "iPhone 16 Pro"
xcrun simctl install booted \
  ~/Library/Developer/Xcode/DerivedData/App-*/Build/Products/Debug-iphonesimulator/App.app
xcrun simctl launch booted com.parletto.app
```

`xcodebuild -showBuildSettings` (with the same flags) prints the exact
`BUILT_PRODUCTS_DIR` if there is more than one `App-*` folder. The Swift
package pins (`App.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved`)
are committed; Xcode updates them when `npx cap sync` changes the Capacitor
version in `CapApp-SPM/Package.swift`.

## Android emulator

```sh
npx cap run android    # pick an emulator; builds, installs and launches
# or
cd android && ./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

## Debugging

Debug builds have an inspectable web view: Safari › Develop › Simulator on
iOS, `chrome://inspect` on Android.

## Bundle ID

The bundle ID (iOS) and application ID (Android) are `com.parletto.app`.
A build under another ID, such as a self-hoster's own store listing:

- Android: `./gradlew assembleRelease -PparlettoAppId=org.example.chat`.
  The Java package stays `com.parletto.app`; only the installed ID changes.
- iOS: set `PRODUCT_BUNDLE_IDENTIFIER` on the App target (Signing &
  Capabilities in Xcode), or pass
  `PRODUCT_BUNDLE_IDENTIFIER=org.example.chat` to `xcodebuild`.
- `appId` in `capacitor.config.json` is only used by the Capacitor CLI.

For your server's invite links to open your build (Android App Links, iOS
Universal Links), build Android with `-PparlettoAppLinkHost=chat.example.com`
(or set `defaultUrl`), add `applinks:chat.example.com` under Associated
Domains on iOS, and set the server's `APP_LINKS_*` variables. See
[docs/mobile.md](../docs/mobile.md#links-that-open-the-app).

## Release build (Android)

Google Play takes an Android App Bundle (`.aab`), not an APK, signed with
your upload key. With Play App Signing (the default for new apps), Google
signs the APKs it delivers with its own app signing key; the upload key only
proves an upload is yours. If you lose it, Play can reset it, but that takes
a support request and a wait, so keep it safe.

1. Create an upload key once, somewhere outside the repository:

   ```sh
   keytool -genkeypair -v -keystore ~/parletto-upload.jks -alias upload \
     -keyalg RSA -keysize 2048 -validity 9125
   ```

   It asks for a password and your name. In the default PKCS12 keystore the
   key has the keystore's password. `keytool` comes with the JDK (Android
   Studio's is in its `jbr/Contents/Home/bin`).

2. Back up the `.jks` file and its password together, in a password manager
   or another safe place. Never commit them: `*.jks`, `*.keystore` and
   `keystore.properties` are in `.gitignore`.

3. Tell the build where it is, in `mobile/android/keystore.properties`:

   ```properties
   storeFile=/Users/you/parletto-upload.jks
   storePassword=the keystore password
   keyAlias=upload
   keyPassword=the key password
   ```

   A relative `storeFile` is relative to `mobile/android/`. On a build server,
   set `PARLETTO_KEYSTORE_FILE`, `PARLETTO_KEYSTORE_PASSWORD`,
   `PARLETTO_KEY_ALIAS` and `PARLETTO_KEY_PASSWORD` instead. Without either,
   release builds are unsigned (they never use the debug key), and an
   incomplete config stops the build.

4. Build, giving a version code higher than every build uploaded to the
   listing before (1 for the first; Play Console shows the last one):

   ```sh
   mobile/scripts/build-android-release.sh 1
   # under your own application ID:
   mobile/scripts/build-android-release.sh 1 -PparlettoAppId=org.example.chat
   ```

   The script runs `npm ci` and `npx cap sync android`, then
   `./gradlew bundleRelease`. The version name is Parletto's version
   (`lib/parletto.rb`), or `PARLETTO_VERSION_NAME`. It needs JDK 21: it uses
   `JAVA_HOME`, or Android Studio's on a Mac. It checks the bundle's
   signature and prints:

   ```
   Bundle:      …/mobile/android/app/build/outputs/bundle/release/app-release.aab
   Version:     0.1.5 (1)
   Server:      none (the connect page asks)
   Push:        on (android/app/google-services.json)
   Upload cert: SHA-256 77:E6:…:8B:41
   ```

   `Server` is `plugins.ParlettoServer.defaultUrl` in `capacitor.config.json`:
   set it to open your server directly instead of the connect page
   ([docs/mobile.md](../docs/mobile.md#which-server-the-app-loads)). `Push`
   is off without `android/app/google-services.json`
   ([Push notifications](#push-notifications)).

5. In Play Console, upload the `.aab` to a release (internal testing first).
   The first upload registers your upload key; afterwards, Setup › App
   signing shows its SHA-256, which must match the script's `Upload cert`.

Play has required new apps and updates to target Android 16 (API 36) since
31 August 2026; the app targets and compiles against API 36
(`android/variables.gradle`).

iOS signing and App Store builds are PCORE-446.

## Icons and splash screens

The icons and splash screens are generated from the Parletto seal
(`public/android-chrome-512x512.png`, the web app's manifest icon):

```sh
scripts/generate-assets.sh
```

Commit the regenerated PNGs under `ios/App/App/Assets.xcassets` and
`android/app/src/main/res`.

The splash screens follow the system's dark mode: the seal on white, or on
the web app's dark surface (#1a171b). The same colour fills the web view
until the page paints, so a cold start has no white frame. It is the
`LaunchBackground` colour set on iOS and `@color/launch_background`
(`values-night` in dark mode) on Android. Capacitor's `backgroundColor`
config has no dark variant, so it is left unset.

## Push notifications

`@capacitor/push-notifications` is in the build; how it works is in
[docs/mobile.md](../docs/mobile.md#notifications). To receive notifications:

- **Android:** put the Firebase project's `google-services.json` in
  `android/app/` before building. Without it the app says it can't receive
  notifications (registering would crash).
- **iOS:** the App ID needs the Push Notifications capability; automatic
  signing adds it. `App/App.entitlements` has `aps-environment`.
- **Server:** the `APNS_*` and `FCM_SERVICE_ACCOUNT` variables. Development
  builds get sandbox APNs tokens, so a server testing one needs
  `APNS_ENVIRONMENT=sandbox`.

On the simulator, `xcrun simctl push booted com.parletto.app payload.json`
delivers a payload without APNs.

## Checklist before a release

Sign in, open a channel, send a message, attach a photo (both camera and
library), follow a link to another site (it opens in an in-app browser
sheet), download an attachment, rotate, background and restart the app
(still signed in), and check that the composer stays above the keyboard.
On Android, back closes an open thread or menu before leaving the page.
Turn on airplane mode, have another account post, turn it off: the message
appears without a reload. Point the app at a stopped server: "Can't reach
<server>" with Try again and Change server. Turn on notifications
in Settings › Notifications, send a test, background the app, get a
mention from another account and tap it: it opens the channel.
