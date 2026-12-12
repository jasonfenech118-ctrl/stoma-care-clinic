# Stoma Library — adding a book

The **Stoma Library** area in Stoma Roster 2027 shows books staff can read:
a contents page, an A–Z index, search across the book and previous / next chapter.

## Before a book can be added
The app is served by **GitHub Pages, which is public**: every file in this
repository can be opened by anyone on the internet. A book may only be added when
the clinic has the right to publish it **on a public website**:

| `rights.basis` | Meaning | `rights.reference` |
|---|---|---|
| `open-licence` | Published under an open licence (e.g. Creative Commons) | the licence, e.g. `CC BY 4.0` |
| `publisher-permission` | Written permission from the copyright holder that covers a public website | letter reference and date |
| `clinic-authored` | Written by the clinic team | author(s) and date |

`rights.publicWebsite` must be `true`. Permission for internal or staff-only use
is **not** enough while the site is public. The app refuses to list a book
whose rights are incomplete. Never put patient information in a book.

## Files
1. Put each chapter in `assets/library/<book-id>/` as a plain HTML file
   (e.g. `ch01.html`), with its pictures beside it. Keep the original wording and
   pictures. Scripts in chapter files never run.
2. Give headings an `id` where the index should point (e.g. `<h2 id="skin">`).
3. Add the book to `assets/library/catalogue.js`:
   ```js
   {id:'stoma-guide', title:'…', authors:'…', edition:'…', publisher:'…', year:2026,
    rights:{basis:'open-licence', reference:'CC BY 4.0', publicWebsite:true},
    chapters:[{id:'ch01', title:'1. Introduction', file:'ch01.html'}],
    index:[{term:'Peristomal skin', ch:'ch01', anchor:'skin'}]}
   ```
4. Bump `?v=` on `catalogue.js` in `prototypes/workspace-2027.html`.

## Restricted external references
The owner-only private reference section links to an access-controlled Google Drive PDF; no PDF bytes are committed to this public repository. Drive independently enforces permissions. Do not enable public link sharing or distribute the file to staff unless the licence permits it. The public catalogue rights checks above remain unchanged.

The private atlas now uses a locally imported `stoma-library-native-v1` JSON reading copy. It is not stored in the repository or database, and it remains only in browser memory until reload. The original PDF is linked separately. Reflowed text and extracted figures should be checked against the original where clinical details or table layout matter.

The enhanced private reading copy contains the same chapter text with conservatively resampled and lightly sharpened images. No generative redrawing is used. Reading-position bars are approximate, weighted by original source-page counts, and the chapter selector adapts to the available workspace width. The original PDF remains the reference for clinical image interpretation.

The reader downloads the private JSON from Google Drive and opens it locally. An optional personal-device file handle may be remembered via IndexedDB; it contains no book bytes. Shared workstations should not link a file. Logout clears the in-memory book. Supabase is not used for book storage.

### Optional device copy, highlights and notes (personal devices only)
Two opt-in ticks in the private reader keep data in the owner's own browser:
- **Remember…** stores display choices, the last reading position (chapter/page/paragraph numbers), highlights (character offsets) and the owner's own notes in `localStorage` under `sr2027-atlas-prefs:<owner id>`. No book text is stored there.
- **Keep the book on this personal device** stores the reading-copy JSON in IndexedDB (`stoma-library-device-copy`, store `copies`, key `atlas:<owner id>`), so the reader opens from the device without a download. Unticking it deletes the copy; **Reload cloud book** fetches a fresh one.

Neither tick may be used on a shared workstation. Nothing is sent to Supabase or GitHub. The book is still fetched whole the first time; chapter-by-chapter network loading would need the cloud copy split into per-chapter files and is not implemented.

## Google Drive connection

The owner-only reader can use Google Identity Services and Google Picker with the `drive.file` scope. The book stays private in Drive. The browser requests the exact enhanced atlas file through the Drive API, renders it in memory, and clears tokens and content on app sign-out. No client secret, refresh token, book bytes or patient records are sent to Supabase or committed to GitHub. Google’s browser SDKs load only in the private reader after configuration. The app does not automatically request permission to unrelated files; the scope technically allows read/write access to files granted to the app, but this implementation only reads the atlas.

### One-time Google Cloud configuration
1. Open https://console.cloud.google.com/ and create or select a dedicated project (Stoma Roster Library).
2. Enable Google Drive API and Google Picker API in APIs & Services.
3. Configure Google Auth Platform: Branding, Audience (External if using a personal Gmail account), and Data Access with `https://www.googleapis.com/auth/drive.file`. If Testing, add the Google account that owns the enhanced atlas as a test user. Follow Google's consent-screen requirements before publishing.
4. Create an OAuth client of type **Web application**, with authorized JavaScript origin `https://jasonfenech118-ctrl.github.io` (no path and no trailing slash). No redirect URI or client secret is needed for this browser token flow.
5. Create a browser API key in the same project. Restrict its websites to `https://jasonfenech118-ctrl.github.io/*` and restrict APIs to Google Picker API and Google Drive API. Use a dedicated key; the browser key is public by design.
6. Copy the OAuth web client ID, restricted browser API key, and numeric Cloud project number. Enter them in **Stoma Library → Read book → Google Drive setup**, or configure the three public fields in `assets/library/drive-config.js` for every device and bump its script version. Never enter a client secret.
7. Choose **Open from Google Drive**, authorize the Google account, and if requested choose **Select atlas in Drive** and select `Stoma_Library_Clinical_Atlas_Enhanced.reader.json`. The app accepts only the existing atlas file ID; a copy or another file will not work.
8. Check the chapter text, images, search and progress. On shared workstations, sign out from both Stoma Roster and Google when finished. Do not enable public Drive sharing.

Browser authorization may be needed again after reload, token expiry or on another computer. The current reader fetches the complete enhanced JSON (about 44 MB) into memory; it does not yet support chapter-by-chapter network retrieval or cloud bookmark synchronization. The local-file fallback remains available. Cloud configuration and end-to-end live authorization must be completed and tested by the project owner; the default deployed configuration is intentionally empty.

## Private Cloudflare R2 connection

Deployment files are in `cloudflare-library/`. Keep the R2 bucket private (no r2.dev public URL or public custom domain). The Worker checks the existing Stoma Roster token against the fixed Supabase Auth user endpoint, then permits only the owner's verified account to GET the fixed book object. No patient database access, service-role key, or textbook bytes in GitHub or Supabase. Responses are not cached.

1. Sign in at https://dash.cloudflare.com/ and enable R2 object storage (billing setup may be required). Create the private bucket `stoma-library-private`.
2. Download the private enhanced reader JSON from Google Drive. Rename it `clinical-atlas.reader.json` and upload to the bucket using R2's dashboard. Verify the object size is about 44 MB.
3. Create a Worker named `stoma-library-private` using `cloudflare-library/worker.mjs`, either via dashboard or Wrangler. Bind R2 as `ATLAS` to the private bucket. Set Worker secret `SUPABASE_PUBLIC_KEY` to the existing app's Supabase publishable/anon key, never a service-role key. For CLI deployment, run `npx wrangler login`, `npx wrangler secret put SUPABASE_PUBLIC_KEY` and `npx wrangler deploy` in the cloudflare-library directory.
4. Only after confirming the Worker is owned by the account and deployed with the reviewed code, set `assets/library/r2-config.js` endpoint to its exact HTTPS workers.dev URL ending in /atlas, then bump its script version. Never accept an arbitrary user-entered token destination.
5. Verify unauthenticated, invalid-token and non-owner requests cannot retrieve the object. Sign in as owner and verify native text, images and progress. Google Drive and local file loading remain fallbacks.

Deployment and real network tests remain pending. The entire enhanced JSON loads into memory; chapter-specific transfer is not implemented.
