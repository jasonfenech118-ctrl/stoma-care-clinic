/* The printed Handover in the look of Stoma Roster 2027.

   The rows, the words, the marks, the order and the colour coding (red infection,
   bold flange / rod / complication, yellow DL and S5, the FISTULA box) come from
   handoverSheetDocHTML in index.html, the same for both versions. This file only
   gives the 2027 sheet its letters, lines and column widths. The current version's
   printed sheet does not use it. */
window.HandoverSheet2027=(()=>{
  'use strict';
  // Each mark is drawn as a box of one size, so it prints the same from every computer.
  const MARK={'☐':'open','✔':'tick','■':'ward','▉':'black'};
  const mark=c=>c?`<span class="hv-mark is-${MARK[c]}">${c}</span>`:'';
  // "Left 20/12 · Signed 23/12" (already made safe for HTML) breaks at the dots first.
  const dates=t=>t.split(' · ').map(x=>`<span class="hv-date-part">${x}</span>`).join(' · ');
  return {
    mark,dates,
    // The bed stays with its dash when a long ward name takes a second line.
    bed:b=>` <span class="hv-nb">- ${b}</span>`,
    // Column widths in %, before they are fitted: ward, ID, surname, first name, the wide column, two narrow ones.
    front:[6.2,6.1,7.6,6.7,56.6,6.8,10],
    back:[6.2,6.1,7.6,6.7,52.6,12.6,8.2],
    // How narrow and how wide each of the first four may become, by what this list needs.
    fit:[['.hv-ward-value',5.2,7.2],['.hv-id-value',4.8,6.9],['.hv-surname-value',5.6,7.6],['.hv-firstname-value',5.4,6.7]],
    wrap:['hv-ward-value','hv-name-value','hv-date-value'],
    font:'https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&display=swap',
    legend:`${mark('✔')} done &nbsp; ${mark('■')} permit left in ward &nbsp; ${mark('▉')} collected, or previous admission &nbsp; ${mark('☐')} not done &nbsp;·&nbsp; signed permits show their Signed date`,
    style:fpx=>`
    @page{size:A4 landscape;margin:5mm}*{-webkit-print-color-adjust:exact;print-color-adjust:exact;}
    *{box-sizing:border-box}
    :root{--fs:${fpx}px;}
    body{font-family:Inter,Arial,Helvetica,sans-serif;color:#17263D;margin:0;}
    #sheet{width:100%;}
    .hv-print-controls{font:14px Inter,Arial,Helvetica,sans-serif;padding:14px 18px;background:#F5F7FB;border-bottom:1px solid #E1E6EF;}
    .hv-print-controls button{font:600 14px Inter,Arial,Helvetica,sans-serif;padding:9px 18px;margin-right:8px;border:1px solid #14243D;border-radius:10px;background:#14243D;color:#fff;cursor:pointer;}
    .hv-print-controls #hv-basic-print{background:#fff;color:#14243D;}
    .hv-print-controls p{margin:8px 0 0;color:#5F6C82;}
    .handover-page{width:287mm;height:199mm;padding:2mm 1mm;overflow:hidden;break-after:page;page-break-after:always;}
    .handover-content{width:100%;transform-origin:top left;break-inside:avoid;page-break-inside:avoid;}
    .handover-page:last-child{break-after:auto;page-break-after:auto;}
    .handover-reverse{display:none;}
    .hv-measuring .handover-reverse{display:block;position:absolute;visibility:hidden;}
    @media print{
      .hv-print-controls{display:none!important;}
      .handover-page{width:100%;}
      .handover-reverse{display:block;position:static;visibility:visible;}
    }
    .handover-card{border:0.75pt solid #8593A8;border-radius:8px;overflow:hidden;}
    h1{font-size:calc(var(--fs) * 1.45);font-weight:800;letter-spacing:-.01em;margin:0;line-height:1.15;text-align:left;}
    .hv-title-date{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:8px;}
    .hv-print-date{white-space:nowrap;}
    .hv-fit-text{display:inline-block;white-space:nowrap;}
    .hv-nb{white-space:nowrap;}
    .hv-date-part{display:inline-block;max-width:100%;}
    /* Every size follows --fs, which is fitted to the page: the whole sheet grows or shrinks together. */
    table{width:100%;border-collapse:separate;border-spacing:0;font-size:var(--fs);table-layout:fixed;}
    /* A thin line above each patient, a lighter one between the columns, and a strong
       one where the ward changes, which also shows on a black-and-white printer. */
    th,td{border:0;border-right:0.75pt solid #D3DBE6;padding:calc(var(--fs) * 0.23) calc(var(--fs) * 0.3);text-align:left;vertical-align:top;
      overflow-wrap:break-word;word-wrap:break-word;line-height:1.25;}
    th:last-child,td:last-child{border-right:0;}
    tr{page-break-inside:avoid;}
    tbody td{height:calc(var(--fs) * 2.6);padding-top:calc(var(--fs) * 0.34);padding-bottom:calc(var(--fs) * 0.3);border-top:0.75pt solid #AAB5C5;}
    tbody tr:first-child td{border-top:0;}
    tbody tr.wg-odd td{background:#E9EEF6;}
    tbody tr.wg-even td{background:#fff;}
    tbody tr.wg-odd+tr.wg-even td,tbody tr.wg-even+tr.wg-odd td,tbody tr:not(.wgblank)+tr.wgblank td{border-top:1.25pt solid #17263D;}
    tbody tr.wgblank td{background:#fff;height:calc(var(--fs) * 2.6);}
    thead .hdate td{background:#EDF5E6;text-align:center;font-weight:700;font-size:calc(var(--fs) * 1.2);padding:calc(var(--fs) * 0.32) calc(var(--fs) * 0.5);}
    thead .cols th{background:#DCE4EE;color:#17263D;text-align:left;font-weight:700;font-size:calc(var(--fs) * 0.86);border-right-color:#BCC7D6;border-bottom:1pt solid #17263D;}
    thead .cols th.icon{background:#ffd54a;color:#17263D;text-align:center;font-size:var(--fs);font-weight:800;letter-spacing:0.5px;}
    .hv-ward-value,.hv-id-value{font-weight:600;}
    .hv-surname-value{font-weight:700;}
    .pfis{display:inline-block;border:1pt solid #17263D;border-radius:3px;padding:0 3px;font-size:calc(var(--fs) * 0.78);font-weight:800;letter-spacing:.04em;}
    tr.pfisrow td.cwb{border-left:3pt solid #17263D;}
    td.capp b{font-weight:800;}
    .pinf{font-weight:800;color:#b10000;text-decoration:underline;}
    td.capp-inf{border-left:4px solid #c40000;background:#ffe3e3!important;}
    td.cbx{text-align:center;line-height:1;}
    td.cbx .cbx-d{font-size:calc(var(--fs) * 0.8);font-weight:600;line-height:1.12;margin-top:calc(var(--fs) * 0.12);white-space:normal;}
    .hv-mark{display:inline-block;width:1.2em;height:1.2em;border:0.12em solid #17263D;border-radius:0.25em;background:#fff;color:transparent;line-height:1;text-align:center;vertical-align:-0.2em;overflow:hidden;}
    .hv-mark.is-black{background:#17263D;}
    .hv-mark.is-ward{width:0.8em;height:0.8em;margin:0.2em;border:0;border-radius:0.12em;background:#17263D;}
    .hv-mark.is-tick{color:#17263D;font-weight:700;}
    td.cop{padding-bottom:0;}
    .hv-operation-cell{position:relative;}
    .hv-operation-text{white-space:pre-wrap;}
    .hv-contacts-bottom{position:absolute;left:0;right:0;bottom:calc(var(--fs) * 0.2);}
    .hv-team-contacts{display:flex;justify-content:space-between;align-items:flex-end;gap:calc(var(--fs) * 0.45);}
    .hv-team-contacts>.hv-team-contact{flex:0 0 auto;white-space:nowrap;}
    .hv-team-contact{font-size:calc(var(--fs) * 0.86);font-weight:400;line-height:1.15;color:#33445C;}
    .hv-team-contact b{font-weight:700;color:#17263D;}
    .hv-team-number{font-weight:400;}
    .hv-firm-name{font-size:calc(var(--fs) * 1.05);font-weight:400;line-height:1.18;}
    .hv-consultant-name{font-weight:700;}
    .hv-consultant-pager{margin-top:calc(var(--fs) * 0.1);font-size:calc(var(--fs) * 0.9);}
    .hv-legend{margin-top:calc(var(--fs) * 0.45);font-size:calc(var(--fs) * 0.76);color:#33445C;}
`
  };
})();
