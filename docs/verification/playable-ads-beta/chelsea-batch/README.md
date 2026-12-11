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
