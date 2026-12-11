# Adform Android verification

**Passed on 11 December 2026.** Chelsea loaded in Adform Android SDK 2.22.0 with MRAID 2.0 on an Android 15 emulator. The test used the default Android System WebView 124.0.6367.219 user agent, including its `Version/4.0` token. The SDK supplied the MRAID bridge and displayed the extracted creative in a full-screen test placement. [User agent and bridge state](default-bridge.txt)

The previous loader interpreted the WebView token as Safari 4 and stopped before gameplay. The exporter now excludes Android from the generated Safari version check and keeps Chromium’s minimum-version check. Regression tests cover supported and unsupported Chromium and Safari versions.

| Check | Observation |
| --- | --- |
| Load | The SDK reported the overlay loaded and shown, and the game accepted touch input. [SDK events](sdk-events.txt) |
| Pause and resume | Backgrounding the app changed MRAID viewability to false, paused the creative and hid the offer. Returning to the app restored viewability and resumed play. [Visibility trace](visibility.json) |
| Goal | Touch controls cleared both gaps and reached the finish flag after resume. [Finish screen](android-goal.png) |
| Click-through | Tapping **Learn more** triggered the SDK’s native `mraid.open` command and click callbacks. Chrome opened the configured Chelsea URL. [Chrome destination](chrome-destination.json) |

The rebuilt ZIP passed its integrity check at **4,897,546 bytes**, leaving **102,454 bytes** under the 5,000,000-byte limit. Workspace typechecking and all 220 API tests passed. [Archive SHA-256 and verification summary](verification.json)

WebView logged a service-worker registration error for the SDK’s local file origin. Gameplay and click-through completed in that run.
