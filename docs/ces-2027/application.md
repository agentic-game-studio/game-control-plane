# Studio_OS · NIA CES 2027 application

Copy the English responses below into the application after completing the applicant fields. Studio_OS is the product name. The applying company has not yet supplied its registered details.

| Form field | Response |
| --- | --- |
| 1. Company name | [Registered English name exactly as shown on the Thai company record] |
| 2. Describe your innovation | Use the description below. |
| 3. Primary contact name | [Full name of the authorized contact] |
| 4. Position | [Actual position at the applying company] |
| 5. Phone number / WhatsApp | [Contact number with international dialing code] |
| 6. Email address | [Monitored business email] |
| 7. Industry category | Gaming/ XR |
| 8. Pitch deck | [Upload the eight-page pitch deck](Studio_OS_CES_2027.pdf) (1,861,659 bytes) |

## Innovation description

Studio_OS turns a photo, logo or character description into a game that people can play on their phones. At our CES booth, a visitor can choose a game and character, watch the build on one screen, then play on a second screen or scan a QR code to take the game with them.

The first buyers we want to reach are mobile game publishers that test playable ads. A publisher can use one approved character across different levels and export each as an ad or an editable Godot project. Before export, a software player runs the level in the game engine. When it detects an unreachable jump, Studio_OS can adjust the level and replay it. The finished game runs on the device without AI inference.

In one test, all 50 platformer layouts built from the same sample character passed their Godot playtests and each ad ZIP was under 5 MB. A separate ad ran in the Adform Android SDK. At CES we want to recruit a publisher for our first pilot. We would use artwork from one title to produce three playable ads, measure production time and let the publisher compare their campaign performance.

## Applicant details to confirm before submission

Confirm the applicant's registered English name, registration date and funding stage against its company records. NIA specifies a Thai-registered startup operating for no more than five years and funded up to Series B. Record who owns Studio_OS and who can authorize CTA to exhibit the software, demo photo and other assets without an IP dispute. If the founder owns the software, confirm the company's authority to grant those rights.

NIA gives first-time exhibitors priority. If the company has exhibited once in Eureka Park, confirm that the product has yet to launch fully and that the company meets the remaining criteria. NIA makes the selection decision. The founder has reported no buyer conversations to date. The publisher pilot in the deck is proposed.

## Eligibility inquiry draft

**To** piyarat.t@nia.or.th

**Subject** CES 2027 eligibility for Studio_OS

Dear Piyarat,

I am preparing a CES 2027 application for Studio_OS, a working prototype that turns a photo into a mobile game visitors can play. I have an existing company that I would like to use as the applicant. Could you confirm how NIA measures the five-year limit for a company that existed before development of the product began? If the founder owns the software, what documentation would NIA accept to show that the company can authorize its exhibition?

Thank you for your guidance.

Best regards,
[Your full name]

## Submission and demo evidence

The supplied [NIA announcement](https://www.facebook.com/NIAThailand/posts/pfbid025nx87i3pZrLFW2H2vjmqVzqpDDuGGpxEChvt9hdFNmzoq5Pdwsf62Yu6d3LN5NJCl) gives **14 December 2026** as the application deadline. Complete the required contact fields, sign in with the Google account that should appear on the submission, and upload the PDF through the [official application form](https://forms.gle/RmmAvq8btMW3HmXg9).

| Deck claim | Evidence |
| --- | --- |
| Photo becomes a playable platformer, including the repaired jump and 17.9-second result | [Timed warm run, downloads, Android emulator playthrough and CC0 photo credit](../verification/milestone-6/README.md) |
| 50 platformer variants passed Godot and each ad was under 5,000,000 bytes | [Original batch manifest with each Godot result, byte count and SHA-256](platformer-batch.json) |
| Separately exported ad responds to the SDK and opens the campaign link | [Adform Android SDK test](../verification/playable-ads-beta/adform-android/README.md) |
| Touch-operated endless runner continues beyond two courses | [Runner playthrough and test conditions](../verification/ces-runner/README.md) |
| Page 7 opens a playable sample | [Play Chelsea in a browser](https://fb7e69fc.studio-os-playable-factory.pages.dev) |

On 11 December 2026 the QR decoded from a 100-dpi raster of PDF page 7. Both PDF link annotations matched its destination. Touch-emulated Chromium loaded the public HTML, JavaScript, game pack and WebAssembly with HTTP 200 and started Godot 4.6.2. A physical camera scan of this deck remains unverified.
