# CES runner verification

The visitor booth and dashboard accept both game templates. On 11 December 2026 a touch-enabled Chromium visitor selected the endless runner, uploaded the Chelsea cat photo, chose a custom accent and enabled the demo fault. Godot caught the unreachable gap, extended the platform and completed two laps. After a simulated publication failure, an operator retried the verified game. The original visitor recovered the correct QR even after another visitor replaced the arena game. This recovery check used a local Pages adapter.

| Failed attempt | Following attempt at the same camera position and physics step |
| --- | --- |
| ![Failed jump](qa_failure_frame.png) | ![Same moment after the repair](qa_repair_frame.png) |

The exported editable project opened in Godot 4.6.2 and passed its playtest. Offline touch Chromium played beyond two laps. A native test injected gamepad events for start, jump and replay. The separate booth prompt test used a local image-provider fixture. Tablet camera capture and physical gamepad input remain hardware acceptance checks.

A ten-variant batch retained the same brand accent and character sheet across all verified layouts. Each archive's size, SHA-256, CRC and embedded level specification were checked. [Run, batch and archive evidence](result.json)

A fresh 4,900,647-byte runner ad loaded in Adform Android SDK 2.22.0 on an Android 15 emulator with its default WebView user agent. The host paused and resumed the game. After a missed jump, the replay reached 2,006 pixels and five points. Two full-resolution emulator timing probes missed a jump. The successful replay used the same ZIP at a reduced display resolution. Tapping the offer opened the configured destination in external Chrome. [SDK and replay record](adform.json)
