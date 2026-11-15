# Mobile apps (iOS and Android)

`mobile/` is a [Capacitor 8](https://capacitorjs.com) shell around the existing
web app. It is its own npm package (`mobile/package.json`), kept out of the
server image (`.dockerignore`) and out of the web app's eslint, jest and tsc.
Nothing in it changes what the server serves.

## Which server the app loads

The app does not bundle the React build. It loads a Parletto server in the web
view, the same pages a browser gets. The app depends on the Rails-rendered
layout: the CSRF meta tag, the session cookie, the CSP nonce, Action Cable on
the same origin and the `data-*` boot attributes. Bundling would mean
cross-origin cookies, CORS and token auth, which is a rewrite.

- **Core has no hosted default.** On first launch the app shows a bundled
  connect page (`mobile/www/index.html`). The user types their server's
  address (`chat.example.com` becomes `https://chat.example.com`; the origin
  is kept, any path is dropped). Self-hosters point the store app at their
  own instance this way.
- **The hosted build sets its default at build time.** If
  `plugins.ParlettoServer.defaultUrl` in `mobile/capacitor.config.json` is set
  (pro sets it to `https://app.parletto.com`), the app opens there directly
  and the connect page is only reached through "Change server".
- The chosen server is saved (UserDefaults / SharedPreferences) and becomes
  Capacitor's `server.url` at launch (`MainViewController.instanceDescriptor()`
  on iOS, `ServerSettings.buildConfig()` on Android). Only that origin stays
  in the app; links anywhere else open in Safari or the default browser.
- **Change server:** the sign-in page shows "Wrong server? Change server",
  only inside the app (the user agent carries `ParlettoApp/<version>`). The
  bundled "Can't reach the server" page (`www/error.html`) offers "Try again"
  and "Change server". These links are `parletto-shell://connect|retry|change-server`
  navigations that the native `ParlettoServer` plugin intercepts. Navigations
  were used rather than JS calls because Android does not inject the
  Capacitor bridge into the bundled error page.
- Native code can see the server's pages: the Capacitor bridge is injected
  into the chosen origin. That is what native push (PCORE-445) will use. Only
  connect to servers you trust.

## What the shell adds over plain Capacitor

- iOS: attachment downloads (`Content-Disposition: attachment`) go to the
  share sheet (`DownloadHandler.swift`). Without this, WKWebView fails the
  navigation and Capacitor shows the error page.
- Android: the back button goes back in the web view. Downloads go to
  DownloadManager with the session cookie. A server 404/422 shows the
  server's page, not the bundled error page. `CAMERA` is declared so the file
  chooser can offer a photo.
- Both: camera/microphone/photo-save usage strings; iOS allows plain http to
  local addresses (`NSAllowsLocalNetworking`); Android allows cleartext in
  debug builds only.

## Running it

```sh
cd mobile
npm ci
npx cap sync            # copies www/ and capacitor.config.json into ios/ and android/
```

Start a server the device can reach, e.g. `bin/dev` on port 3000.

- **iOS simulator:** `npx cap open ios`, then run the App scheme in Xcode, or
  run `npx cap run ios`. On the connect page enter `http://localhost:3000`
  (the simulator shares the Mac's network).
- **Android emulator:** `npx cap run android`, or build with
  `cd android && ./gradlew assembleDebug` (JDK 21, e.g. Android Studio's
  bundled JBR) and `adb install`. Enter `http://10.0.2.2:3000`, or run
  `adb reverse tcp:3000 tcp:3000` and use `http://localhost:3000`.
- **Debugging:** the web view is inspectable in debug builds: Safari ›
  Develop on iOS, `chrome://inspect` on Android.

The bundle ID is `org.parletto.app` for now. The store ID and signing are
PCORE-446.

## What was verified in PCORE-443, and what was not

Against a local dev server, iOS 17 simulator (iPhone 15 Pro) and Android 16
emulator (Pixel 9 Pro, WebView 133):

- connect page, then sign-in (CSRF and session cookie), and the session
  survives an app restart;
- 2FA (TOTP) sign-in;
- Action Cable: a message posted by another user appears live;
- file attach: picked through the real Android document picker, inserted
  programmatically on iOS; upload, send and render all work;
- safe areas (PCORE-442) hold: the header sits under the status bar, the
  composer sits above the home indicator / gesture bar;
- external links open in the system browser;
- error page, Retry, Change server, and the sign-in page's Change server link;
- attachment download (iOS share sheet, Android Downloads) and the Android
  back button.

Not run:

- **`xcodebuild` did not run on the build machine.** Xcode 27's IDE plug-ins
  need `xcodebuild -runFirstLaunch`, which needs admin rights. The iOS app
  was hand-built instead: `swiftc`, `ibtool` and `actool` against Capacitor
  8.6.2's SPM xcframeworks, with the same sources, Info.plist and assets as
  the Xcode project. That shows the code compiles and runs. It does not
  prove the `.xcodeproj` builds as committed: the new Swift files were added
  to `project.pbxproj` by hand.
- On iOS the native photo picker sheet was not driven: there is no tap
  automation for the simulator here. Attach was tested by inserting a file
  into the editor.
- No real devices, no signing, no store builds.

## Follow-ups (epic PARLETTO-5)

- **PCORE-444, shell polish:** keyboard resize, splash and icons from
  `public/icon.svg`, in-app browser for external links, hiding the PWA install
  prompt and the Web Push section inside the shell, `mobile/README.md`, and a
  second look at the bundle ID.
- **PCORE-445, native push:** APNs and FCM next to Web Push, sharing
  WebPushJob's rules, with tokens posted by the shell to a new endpoint.
  Notification taps deep-link into the channel or thread. Universal Links /
  App Links (deep links from email and web) fit here or in 444.
- **PCORE-446, store release:** signing, a build/release flow that ships
  TestFlight and Play internal testing together, then both stores released
  in the same hour (manual release on iOS, managed publishing on Play), plus
  listings and privacy forms.
- **App Store guideline 4.2 (minimum functionality) risk.** A web view over a
  website is the classic 4.2 rejection. The mitigations are what 444 and 445
  add: native push, a share-sheet target, camera, downloads to Files, and
  offline/error handling. Submit only after push works. Camera capture and a
  share extension ("share to a Parletto channel") are the next native
  features, best filed when 444 is done.
