# Chelsea batch verification

On 11 December 2026, Godot reached the goal on its first playthrough for all ten layouts generated from the same Chelsea photo. Every MRAID ZIP passed its integrity check and contained the level specification from its winning Godot attempt. The largest ZIP was **4,897,620 bytes**, leaving **102,380 bytes** under the 5,000,000-byte limit.

| Variant | Simulated seconds to goal | Physics steps | MRAID ZIP bytes |
| --- | ---: | ---: | ---: |
| `short-hops-two-jumps-1` | 3.83 | 230 | 4,897,583 |
| `short-hops-three-jumps-1` | 5.40 | 324 | 4,897,619 |
| `long-opener-two-jumps-1` | 3.98 | 239 | 4,897,591 |
| `long-opener-three-jumps-1` | 5.58 | 335 | 4,897,615 |
| `long-finish-two-jumps-1` | 4.13 | 248 | 4,897,590 |
| `long-finish-three-jumps-1` | 5.57 | 334 | 4,897,615 |
| `even-strides-two-jumps-1` | 4.03 | 242 | 4,897,591 |
| `even-strides-three-jumps-1` | 5.47 | 328 | 4,897,620 |
| `wide-crossing-two-jumps-1` | 4.23 | 254 | 4,897,593 |
| `wide-crossing-three-jumps-1` | 5.67 | 340 | 4,897,620 |

The photo and player sprite sheet were identical across the batch. The verification record includes their SHA-256 hashes, each course’s gap widths, its Godot report, and the SHA-256 of each ZIP. [Per-variant verification data](verification.json)

## Adform Android SDK

On 11 December 2026, all ten ZIPs passed all five checks in Adform Android SDK 2.22.0 with MRAID 2.0 on an Android 15 Pixel 5 emulator. Each run used the default Android WebView user agent (Chrome 124.0.6367.219). The publisher test app loaded the creative locally in an Adform overlay.

The SDK reported that the overlay loaded and appeared. Pressing Home made MRAID viewability and creative activity turn false. Returning from Recents restored both. Touch input carried the player to the goal. Tapping **Learn more** triggered the SDK click and left-application callbacks and opened [Studio OS Platformer](https://fb7e69fc.studio-os-playable-factory.pages.dev/) in external Chrome.

| Variant | First attempt | Retry |
| --- | --- | --- |
| `short-hops-two-jumps-1` | All five passed | — |
| `short-hops-three-jumps-1` | All five passed | — |
| `long-opener-two-jumps-1` | All five passed | — |
| `long-opener-three-jumps-1` | All five passed | — |
| `long-finish-two-jumps-1` | All five passed | — |
| `long-finish-three-jumps-1` | All five passed | — |
| `even-strides-two-jumps-1` | Failed. The touch driver lost track of the platform approaching the second jump. | All five passed |
| `even-strides-three-jumps-1` | All five passed | — |
| `wide-crossing-two-jumps-1` | Failed. The move control did not appear within 45 seconds. See the [cold-start investigation and 60 retests](wide-crossing-cold-start/README.md). | All five passed |
| `wide-crossing-three-jumps-1` | All five passed | — |

Eight passed on the first attempt. Both retries used a fresh launch of the same ZIP. The saved records include the ZIP hashes, MRAID transitions, goal messages, SDK callbacks, and Chrome destinations. [Adform results by attempt](adform-results.json)
