# Milestone 6 verification — photo to playable

**Passed on 11 December 2026.** The Playable Factory displayed a verified Cloudflare QR code **17.889 seconds** after photo selection began, **162.111 seconds inside** the 180-second target. This was one run on a running studio with the segmentation model and Godot export template already installed. [Recorded timings](timing.json)

The run used revision `c09c43b`, the CC0 *Chelsea the cat* photograph by Stefan van der Walt from scikit-image, the space theme, and the automatic repair demonstration. Run ID: `run-5e83630d-3dc1-4084-855c-631f8206a726`.

| Event | Seconds from start |
| --- | ---: |
| Photo selected in the dashboard | 0.006 |
| Godot verified the repaired level | 4.219 |
| Verified public QR appeared in the dashboard | 17.889 |
| Android Chrome opened the QR destination and displayed touch controls | 22.096 |
| HTML5 ZIP download finished | 22.664 |
| Editable Godot ZIP download finished | 23.032 |

The timer started immediately before the dashboard file selection. The mobile scan and downloads ran after the QR appeared. The playthroughs below were separate functional checks.

- **Generation and repair.** The uploaded photo produced a six-frame player sprite sheet. Godot detected the injected unreachable gap after 94 physics steps. The factory extended the first platform from 120 to 334 pixels, then reached the goal on attempt two.
- **Mobile QR.** Chrome 124 on an Android 15 emulator decoded the downloaded QR PNG with jsQR. Tapping the decoded link opened the published game. A subsequent touch playthrough reached the goal after retries. Physical handset camera scanning remains unverified. [QR image](play-on-mobile.png) · [Decoded destination](android-qr-acceptance.json) · [Finish screen](android-goal.png) · [Play the game](https://fb7e69fc.studio-os-playable-factory.pages.dev)
- **HTML5 download.** The dashboard ZIP passed its archive integrity check. The extracted build ran from a local HTTP server in Chromium and reached the goal. [Browser playthrough](html5-goal.json)
- **Editable Godot download.** The ZIP passed its integrity check. Godot 4.6.2 imported the extracted project, opened `Main.tscn` in the editor, and launched the game. Its playtest reached the goal in 3.98 simulated seconds, or 239 physics steps. The player sprite pixels matched the verified run. [Godot playtest](godot-zip-qa.json)

| Download | Bytes | SHA-256 |
| --- | ---: | --- |
| `chelsea-html5.zip` | 4,897,532 | `b0aaf8cfb97003db825ca76c20f6910c08ad8d2a12b954d99af5f040d98702e5` |
| `chelsea-godot.zip` | 19,803 | `256582d287f762332df96e1f7ae5ab47990eb9ef9a0d77a9feddc222a8027805` |
