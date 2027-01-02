/* The old version is closed (OLD_CLOSED in assets/roster-version.js): a page of index.html opened on its own goes to
   Stoma Roster 2027. The tests of the pages both share still open them on their own, as the emergency switch would. */
const fs=require('node:fs'),path=require('node:path');
const FILE=path.join(__dirname,'../assets/roster-version.js');
module.exports=ctx=>ctx.route(/\/assets\/roster-version\.js/,r=>{
  const now=fs.readFileSync(FILE,'utf8'),open=now.replace('const OLD_CLOSED=true;','const OLD_CLOSED=false;');
  if(open===now)throw new Error('OLD_CLOSED not found in roster-version.js');
  return r.fulfill({body:open,contentType:'text/javascript'});
});
