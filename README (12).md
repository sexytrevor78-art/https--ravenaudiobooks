# Raven Audiobooks

A Stremio-compatible addon (works in Lumo and Stremio).

- **Raven Originals**: 18 stories by Trevor Ambrose (175 chapters, about 2.5 hours). Each chapter opens in the
  built-in **Raven Reader**, which reads the story aloud with your device's own voice. "In God Arms" (a poem)
  is the first chapter of *All One Battle After Another*.
- **LibriVox**: new recordings, classic authors, and a search that looks through your stories and LibriVox together.

## Put it online (Render)
1. Create a GitHub repo and upload everything in this folder (keep the `posters` and `audio` folders).
2. In Render choose **New, Web Service**, connect the repo.
3. **Build Command:** `npm install` (never `npm start`). **Start Command:** `node server.js`. No environment variables needed.
4. When it is Live, open `https://YOUR-SERVICE.onrender.com/health`, then add
   `https://YOUR-SERVICE.onrender.com/manifest.json` on Lumo's Addons page.

## Use your own recordings
Put audio files in `audio/<story-slug>/<chapter-number>.mp3`, for example `audio/oz-bishop/1.mp3`.
When a file exists, that chapter plays your recording instead of the device voice.
Story slugs are the names in `posters/` (for example `witches-hours`, `just-another-killer`).

## Edit or add stories
Stories live in `stories.json`. To add a new one, send the text to your helper to add it and make a poster.

LibriVox data is free and public domain. LibriVox is not affiliated with this addon.
