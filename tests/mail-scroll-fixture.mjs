import assert from 'node:assert/strict';

// Seed a long search result without changing the selected request, its owner
// records, or the mailbox's logical sequence. Used only inside isolated QA.
export async function openScrolledThread(page,threadId,query){
 await page.locator('[data-fm-back]').click();
 await page.evaluate(({id,query})=>{
   const box=frontierMailExport(),target=box.threads.find(t=>t.id===id);
   for(let i=0;i<24;i++){
     const key='qa-scroll-'+i,stamp=target.updatedAt+(i-12)*1000+1;
     box.threads.push({id:key,from:query,subject:'QA scroll '+i,preview:'Fixture conversation',role:'QA',unread:false,starred:false,archived:false,updatedAt:stamp,messages:[{id:key+'-msg',from:query,at:stamp,body:'Fixture conversation'}]});
   }
   frontierMailImport(box);
 },{id:threadId,query});
 await page.getByLabel('Search mail',{exact:true}).fill(query);
 const row=page.locator(`[data-fm-thread="${threadId}"]`);
 await row.scrollIntoViewIfNeeded();
 const offset=await page.locator('.fm-rows').evaluate(el=>el.scrollTop);
 assert(offset>100,'Linked request scroll fixture must overflow');
 await row.click();
 return offset;
}
export async function verifyScrolledReturn(page,threadId,offset){
 const before=await page.evaluate(()=>frontierMailExport());
 await page.locator('[data-fm-back]').click();
 await page.locator('.fm-rows').waitFor({state:'visible'});
 try{await page.waitForFunction(n=>Math.abs(document.querySelector('.fm-rows')?.scrollTop-n)<=1,offset,{timeout:5000})}catch(error){
  const diagnostic=await page.evaluate(()=>{const el=document.querySelector('.fm-rows');return{actual:el?.scrollTop,max:el?el.scrollHeight-el.clientHeight:null,saved:sessionStorage.getItem('frontier.os.mail.scroll.v1'),folder:frontierMailSnapshot().folder,query:frontierMailSnapshot().query,surface:document.documentElement.dataset.frontierOsSurface}});
  throw Error('Expected linked scroll '+offset+'; '+JSON.stringify(diagnostic),{cause:error});
 }
 await page.locator(`[data-fm-thread="${threadId}"]`).click();
 assert.deepEqual(await page.evaluate(()=>frontierMailExport()),before,'Scroll restoration changed canonical Mail state');
 // Remove only QA fixture rows; preserve the authoritative request history.
 await page.evaluate(()=>{const box=frontierMailExport();box.threads=box.threads.filter(t=>!t.id.startsWith('qa-scroll-'));frontierMailImport(box)});
}
