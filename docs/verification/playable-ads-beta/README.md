# Playable ads beta verification

On 11 December 2026, the [verified Chelsea platformer](../milestone-6/README.md) reached the goal in touch-enabled Chromium with simulated MRAID 2.0 and 3.0 hosts. The initial beta ZIP passed its integrity check at **4,897,533 bytes**, leaving **102,467 bytes** under the strict 5,000,000-byte limit. The subsequent [Adform Android verification](adform-android/README.md) records the rebuilt ZIP and the default-user-agent SDK retest.

| Simulated host | Startup and visibility check | Playthrough |
| --- | --- | --- |
| MRAID 2.0 | The host started in the loading state. The game waited for `ready` and a positive `viewableChange` before requesting WebAssembly. | [Touch inputs and goal](mraid-2.0-playthrough.json) · [Finish screen](mraid-2.0-goal.png) |
| MRAID 3.0 | The host was already ready. The game waited for positive exposure from `exposureChange` before requesting WebAssembly. | [Touch inputs and goal](mraid-3.0-playthrough.json) · [Finish screen](mraid-3.0-goal.png) |

In both tests the **Learn more** button disappeared when the host hid the ad, and the canvas stayed unchanged while movement input was held. After visibility returned, the game resumed with one WebAssembly request across the session. The host recorded exactly one `mraid.open` call after the tester tapped **Learn more**. The beta used the [published Chelsea game](https://fb7e69fc.studio-os-playable-factory.pages.dev/) as its click-through destination.

The tested file was `chelsea-playable-ad.zip`, SHA-256 `f13084df3d978c0ee57b6587cc1cb6b6523b898d19ebd85863eda7bb19bf8bda`. The exporter rejects ZIPs at or above the limit. Workspace typechecking, 219 API tests, and both dashboard browser checks passed.

[Ten-variant Chelsea batch — Godot results and MRAID ZIP sizes](chelsea-batch/README.md)
