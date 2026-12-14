# 🪶 Raven Audiobooks

A Stremio-compatible addon for **Lumo** and **Stremio**.

- **Raven Originals**: the stories of Trevor Ambrose (20 stories, 215 chapters, about 3 hours 11 minutes).
  Every chapter opens in the built-in **Raven Reader**, which reads the story aloud with your device's own voice
  (speed, voice, sleep timer, next chapter automatically). "In God Arms" is a poem and is the first chapter of
  *All One Battle After Another*.
- **LibriVox**: free public-domain audiobooks. New recordings, classic authors, and one search that looks through
  your stories and LibriVox together.

## What is in the GitHub repo

| File | What it does |
| --- | --- |
| `server.js` | The addon itself. |
| `stories.json` | All the stories and chapters, with descriptions and genres. |
| `posters.js` | All poster pictures packed in one file (no poster folder needed). |
| `package.json` | Tells Render how to run it. |
| `audio/` | Optional. Your own recordings go here. |
| `README.md` | This page. |

## Put it online (Render)

1. Create a GitHub repo and upload the files above to the top level.
2. In Render choose **New, Web Service** and connect the repo.
3. **Build Command:** `npm install` (never `npm start`). **Start Command:** `node server.js`. No environment variables needed.
4. When it says **Live**, open `https://YOUR-SERVICE.onrender.com/health`. It should show your stories.
5. Add `https://YOUR-SERVICE.onrender.com/manifest.json` on Lumo's **Addons** page, or install it in Stremio.

The first request after a quiet period can take up to a minute on Render's free plan.

## Update it

Upload the changed files to GitHub (same names, same place). Render redeploys by itself. If Stremio still shows old
posters, descriptions or chapters, remove the addon and add it again. In Lumo, reload the page twice.

Story changes only need `stories.json`. A new poster needs `posters.js` as well.

## Use your own recordings

Put audio files in `audio/<story-name>/<chapter-number>.mp3`, for example `audio/oz-bishop/1.mp3`.
When a file exists, that chapter plays your recording and the reader stays as a second choice.
The story names are the web names of the stories, such as `witches-hours` or `deadly-heist-a-tale-of-betrayal`.

## Add or change a story

Stories live in `stories.json`. Each one has a title, genres, a short description and its chapters.
The easiest way to add or change a story is to send the text to your helper, who updates `stories.json` and makes the poster.
Posters are packed in `posters.js`. If a poster is missing, Raven Audiobooks draws a simple one automatically.

## The stories

| # | Story | Chapters | Length | Genre |
| --- | --- | --- | --- | --- |
| 1 | Witches’ Hours | 20 | 32 min | Horror & Supernatural |
| 2 | Witches’ Hours: Mother Vesper | 20 | 57 min | Horror & Supernatural |
| 3 | Just Another Killer | 10 | 6 min | Crime & Thriller |
| 4 | Do Not Look Into Mirrors | 14 | 4 min | Crime & Thriller |
| 5 | Wrong Number | 21 | 17 min | Crime & Thriller |
| 6 | All One Battle After Another | 21 | 10 min | Faith & Inspiration, Romance & Drama |
| 7 | Oz Bishop | 15 | 7 min | Comedy, Crime & Thriller |
| 8 | Beyond Darkness | 1 | 4 min | Horror & Supernatural |
| 9 | Beyond Darkness: Elias' Return | 5 | 3 min | Horror & Supernatural |
| 10 | Remember When | 8 | 7 min | Romance & Drama |
| 11 | Echoes at Night | 8 | 3 min | Horror & Supernatural, Romance & Drama |
| 12 | Whispers at Midnight | 8 | 3 min | Horror & Supernatural, Crime & Thriller |
| 13 | The Haunting at Parkridge Manor | 12 | 4 min | Horror & Supernatural, Romance & Drama |
| 14 | High Prize | 4 | 2 min | Crime & Thriller |
| 15 | High Prize: The Revenge | 10 | 16 min | Crime & Thriller |
| 16 | Lookalike: Deadly Reckoning | 9 | 3 min | Crime & Thriller |
| 17 | Deadly Heist: A Tale of Betrayal | 12 | 5 min | Crime & Thriller |
| 18 | Deadly Heist: Let's Do It Again | 12 | 3 min | Crime & Thriller |
| 19 | Angel of Death | 4 | 2 min | Crime & Thriller |
| 20 | The Fan | 1 | 3 min | Crime & Thriller |

## If something looks wrong

- **Gray TV icons instead of posters:** check that `posters.js` is in the top level of the repo, then redeploy.
- **"Not Found" in the browser:** the address is wrong or the deploy is not Live yet. Copy the exact address from the top of the Render service page.
- **The Raven Reader says it cannot read aloud:** the browser has no voices. You can still read the text in it.
- **LibriVox rows are empty:** LibriVox may be slow or down. Wait a minute and reload.

LibriVox recordings are free and in the public domain. LibriVox is not affiliated with this addon.
Stories by Trevor Ambrose.
https://https-ravenaudiobooks.onrender.com/
