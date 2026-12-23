'use strict';
// Open pages learn about a newer version from build.json: it must hold the same number as the app.
const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),path=require('path');
const read=f=>fs.readFileSync(path.join(__dirname,'../..',f),'utf8');
test('build.json and index.html name the same build',()=>{
  const app=/const APP_BUILD='([^']+)'/.exec(read('index.html'))[1];
  assert.match(app,/^\d{4}\.\d{2}\.\d{2}-\d+$/);
  assert.equal(JSON.parse(read('build.json')).build,app);
});
