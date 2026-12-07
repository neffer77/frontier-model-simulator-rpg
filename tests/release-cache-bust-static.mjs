import fs from 'node:fs';
import assert from 'node:assert/strict';
import {stampRelease} from '../scripts/stamp-release.mjs';

// The first open after a deploy is answered by the previous release's service worker,
// which serves its cache by exact URL. Every stylesheet and script the deployed page loads
// must carry this build's ?v= so that open gets the new release, and the new worker must
// precache those same URLs so the release still works offline.
const html=fs.readFileSync('index.html','utf8'),sw=fs.readFileSync('sw.js','utf8');
const build='0123456789ab';
const out=stampRelease(html,sw,build);
const refs=[...html.matchAll(/<(?:link|script)\b[^>]*?\s(?:href|src)="([^"]+\.(?:css|js))"/g)].map(m=>m[1]);
assert(refs.length>=150,`expected the full runtime in index.html, found ${refs.length} assets`);
assert.deepEqual(out.missing,[],'every asset index.html loads must be in the service worker precache');
assert.equal(out.assets.length,new Set(refs).size,'every stylesheet and script should be versioned');
for(const ref of refs){
  assert(out.html.includes(`"${ref}?v=${build}"`),`deployed page must load ${ref} with this build's version`);
  assert(out.sw.includes(`'./${ref}?v=${build}'`),`service worker must precache ${ref} at this build's version`);
  assert(!out.sw.includes(`'./${ref}'`),`service worker still precaches unversioned ${ref}`);
}
const stale=stampRelease(html,sw,'fedcba987654');
for(const ref of refs.slice(0,5))assert(!stale.sw.includes(`'./${ref}?v=${build}'`),'a new build must change every asset URL');
assert(out.sw.includes("'./'")&&out.sw.includes("'./index.html'"),'the page itself stays at its own URL');
assert.throws(()=>stampRelease(html,sw,'a"b'),/Unsafe build id/);
const build_=fs.readFileSync('scripts/build-site.mjs','utf8');
assert(build_.includes("from './stamp-release.mjs'")&&/stampRelease\(/.test(build_),'the release build must stamp asset URLs');
assert(/stamped\.missing\.length\)throw/.test(build_),'the release build must fail when an asset is not precached');
console.log(JSON.stringify({releaseCacheBustStatic:'pass',assets:out.assets.length},null,2));
