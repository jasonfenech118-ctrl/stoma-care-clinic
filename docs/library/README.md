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
