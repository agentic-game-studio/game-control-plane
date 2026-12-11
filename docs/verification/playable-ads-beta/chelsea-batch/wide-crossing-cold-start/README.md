# Wide Crossing two-jump cold starts

On 11 December 2026, the original Chelsea export timed out twice in 35 measured cold starts. The rebuilt export passed all 60 retests. The publisher test app used Adform Android SDK 2.22.0 and MRAID 2.0 on an Android 15 Pixel 5 emulator with its default WebView user agent.

| Archive | Starts | Controls appeared | 45-second timeouts | Median elapsed on success | Slowest success |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original | 35 | 33 | 2 | 3.71 s | 4.88 s |
| Rebuilt with Godot 4.6.2 | 60 | 60 | 0 | 3.575 s | 5.10 s |

Each start force-stopped the publisher app, cleared its data and launched a fresh process. HTTP caching was disabled. The observer waited up to 45 seconds for the Move right control. Elapsed time includes startup and observation overhead. During preliminary instrumentation, 15 launches passed and five observers exited early. A separate setup run used mismatched Godot versions. The table excludes both preliminary exercises. [Individual launch results](launches.csv) · [User agent, ZIP hashes and timings](summary.json)

The two reproduced failures fetched the JavaScript loader but never requested the game pack or WebAssembly. Adform injected a bridge script while the creative requested another copy. The SDK supplied the bridge once. When the requests raced, the creative called `getState` on an incomplete bridge. This matches the HTTP trace of the earlier batch timeout, for which no bridge snapshot was available. [Start 18 logs](timeout-18.txt) · [Start 22 logs](timeout-22.txt)

The fixed creative reuses the injected bridge and loads the relative bridge script when the host still needs it. The exporter also skips Godot’s service-worker registration lookup for file-origin ads. Both archives contained the verified level specification. The rebuilt ZIP was 4,897,821 bytes.

On the final launch, sending the app to the background paused the ad, returning from Recents resumed it, and touch controls reached the goal with three points. Tapping Learn more triggered Adform’s click and left-application callbacks and opened [Studio OS Platformer](https://fb7e69fc.studio-os-playable-factory.pages.dev/) in Chrome.
