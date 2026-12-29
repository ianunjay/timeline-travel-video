# Timeline Travel Video

Turn your Google Maps Timeline into a vertical travel video for Reels, Shorts and Stories.

**Use it here: https://ianunjay.github.io/timeline-travel-video/**

**Product Hunt:** [Timeline Travel Video Maker](https://www.producthunt.com/products/timeline-travel-video-maker?launch=timeline-travel-video-maker), launching 30 December 2026

It runs in your browser. Your Timeline file is read on your device and is never uploaded.

<p align="center">
  <img src="docs/demo.gif" width="240" alt="Sample video: a made-up trip from London to Singapore drawn on a satellite map">
</p>

<p align="center"><em>The sample video, made from an invented trip.</em></p>

## Made by Anunjay Web

<img src="assets/anunjay-web.jpg" width="72" alt="Anunjay Web">

- Follow on Instagram: [@anunjay.web](https://www.instagram.com/anunjay.web)
- Check out more websites at [web.anunjay.com](https://web.anunjay.com/)
- Like this project? **Star it on GitHub** with the ⭐ button at the top of this page.

## Screenshots

| Computer | Phone |
| :---: | :---: |
| <img src="docs/site-desktop.png" width="600" alt="The site on a computer"> | <img src="docs/site-mobile.png" width="200" alt="The site on a phone-sized screen"> |

## How to use it

1. Export your Timeline file (below).
2. Open the link and choose the file. No file yet? Press **Try the sample trip**.
3. Pick the year (or custom dates), length, speed and title. The preview plays by itself.
4. Press **Create MP4**.
5. Download the video, or share it to your photos, and add music in the app you post with.

### Export from iPhone

Google Maps > profile photo > **Settings** > **Personal content** (or **Location & privacy**) > **Export Timeline data**. Save it to Files.

### Export from Android

Phone **Settings** > **Location** > **Location services** > **Timeline** > **Export Timeline data**.

Menu names vary between versions. See [Google's Timeline help](https://support.google.com/maps/answer/6258979).

## What works

- Recent iPhone and Android Timeline exports. Older Google Takeout files such as `Records.json` do not work.
- An up-to-date Chrome, or Safari 16.4 or later.
- On a phone, keep the page open and the screen on while the video is created. A computer is faster.
- Walks and journeys under 5 km are left out.

## Privacy

- No uploads, accounts or cookies.
- Visits and button taps are counted with [GoatCounter](https://www.goatcounter.com), which uses no cookies. Nothing from your Timeline file is sent.
- Map pictures are downloaded from EOX, which sees your IP address and which map areas are requested.
- The star count on the page is fetched from GitHub's API.
- The host (GitHub Pages) may log visits, including IP addresses.
- **Check your video before posting it.** It can show where you live, work or stay. Never send your Timeline file to anyone.

## Disclaimer

Routes, distances, cities and travel modes are estimates and can be wrong. Videos are for personal, non-commercial use, because of the satellite imagery licence. Provided as is, with no warranty. Not affiliated with Google, Instagram or YouTube.

## For developers

No build step. Run it locally:

    node serve.mjs    # http://127.0.0.1:8080

Never commit a Timeline file. `.gitignore` blocks `*.json` apart from the few the app needs.

Test (needs Google Chrome on macOS):

    npm install
    mkdir -p out && python3 test-fixtures.py out/android.json
    node test.mjs "$PWD/out/android.json" out/android.mp4 2025-01-01 2025-12-31 15

## Credits

- Satellite imagery: [EOxCloudless](https://cloudless.eox.at) by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2020), CC BY-NC-SA 4.0
- NASA Blue Marble; city names from Natural Earth
- [Mediabunny](https://mediabunny.dev), MPL-2.0
