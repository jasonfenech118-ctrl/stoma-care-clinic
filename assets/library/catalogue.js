/* ───────────────────────────────────────────────────────────────────────────
   Stoma Library — the list of books staff can read in Stoma Roster 2027.

   This file is public: the app is served by GitHub Pages, so every book listed
   here, and every chapter file under assets/library/, can be opened by anyone
   on the internet. A book is therefore only shown when its `rights` say the
   clinic may publish it on a public website:
     basis: 'open-licence'         – e.g. Creative Commons; give the licence
            'publisher-permission' – written permission from the copyright holder
            'clinic-authored'      – written by the clinic team
     reference:  the licence name / the permission letter's reference and date
     publicWebsite: true           – the licence or permission covers a public website
   A book without all three is never shown (assets/workspace-2027/library.js).
   No patient information ever goes in a book. See docs/library/README.md.

   Example entry (the files go in assets/library/<id>/):
   {id:'stoma-guide', title:'…', authors:'…', edition:'…', publisher:'…', year:2026,
    rights:{basis:'open-licence', reference:'CC BY 4.0', publicWebsite:true},
    chapters:[{id:'ch1', title:'1. Introduction', file:'ch1.html'}],
    index:[{term:'Peristomal skin', ch:'ch1', anchor:'skin'}]}
   ─────────────────────────────────────────────────────────────────────────── */
window.StomaLibraryCatalogue={books:[]};
