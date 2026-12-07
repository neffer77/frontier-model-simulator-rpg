// Version every local stylesheet and script a release loads, in both the deployed
// index.html and the service worker's precache list. A returning player's old worker
// serves its cache by exact URL, so on the first open after a deploy the new
// ?v=<build> URLs miss that cache and come fresh from the network instead of showing
// the previous release's styles until a second reload.
const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const local=ref=>!/^(?:[a-z]+:|\/\/|#)/i.test(ref);

export function stampRelease(html,sw,buildId){
  if(!/^[A-Za-z0-9._-]+$/.test(buildId))throw new Error(`Unsafe build id for asset URLs: ${buildId}`);
  const assets=[];
  const stampedHtml=html.replace(/(<(?:link|script)\b[^>]*?\s(?:href|src)=")([^"?#]+\.(?:css|js))(")/g,(whole,head,ref,tail)=>{
    if(!local(ref))return whole;
    assets.push(ref.replace(/^\.\//,''));
    return `${head}${ref}?v=${buildId}${tail}`;
  });
  let stampedSw=sw;
  const missing=[];
  for(const file of new Set(assets)){
    const entry=new RegExp(`'\\./${escape(file)}'`,'g');
    if(!entry.test(stampedSw)){missing.push(file);continue}
    stampedSw=stampedSw.replace(entry,`'./${file}?v=${buildId}'`);
  }
  return {html:stampedHtml,sw:stampedSw,assets:[...new Set(assets)],missing};
}
