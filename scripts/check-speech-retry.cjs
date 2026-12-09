const assert=require('node:assert/strict');
module.exports=async(page,requests,cancelled,command,state,errors,engine)=>{
 const begin=requests.length,cancelStart=cancelled.length,seed=mode=>page.evaluate(mode=>window.seedRetrySpeech(mode),mode),start=()=>page.evaluate(()=>window.startRetrySpeech()),stored=()=>page.evaluate(()=>window.retrySpeechState());
 const rows=mode=>requests.slice(begin).filter(v=>v.path==='/auto-audio'&&v.mode===mode);
 const wait=async(test,message)=>{const end=Date.now()+6000;while(!await test()){if(Date.now()>end)throw Error(message);await page.waitForTimeout(20);}};
 assert.deepEqual(await seed('normal'),{unavailable:''});assert.equal(requests.length,begin);
 await start();await state({state:'playing'});await wait(async()=>(await stored())['source:checked']?.value===1,'No final response state');
 await command('pause');const seconds=(await command('status')).audioSeconds;await page.waitForTimeout(200);assert.equal((await command('status')).audioSeconds,seconds);await command('resume');await state({state:'ended'});
 assert.equal(rows('normal').length,3);assert.ok(rows('normal').every(r=>r.valid&&r.prepared==='1'&&r.body===rows('normal')[0].body));assert.ok(rows('normal')[2].at-rows('normal')[0].at<3000,'Retry incorrectly re-entered limiter');
 assert.equal(requests.slice(begin).filter(v=>v.path==='/auto-prepare').length,1);
 let count=requests.length;assert.equal((await page.evaluate(()=>window.restoreRetrySpeech())).restored,true);await page.reload();assert.equal(requests.length,count);
 await start();await state({state:'playing'});await wait(async()=>(await stored())['source:checked']?.value===2,'No restored response state');await command('stop');assert.equal(rows('normal').length,4);
 for(const mode of ['exhausted','login','network','redirect','limit']){
  await seed(mode);const errorStart=errors.length;await start();await state({state:'error'});assert.deepEqual(await stored(),{});
  assert.equal(rows(mode).length,mode==='network'||mode==='redirect'?1:mode==='limit'?2:3,mode);
  if(mode==='redirect'){
   assert.ok(!requests.some(v=>v.path==='/auto-unexpected'));
   if(engine==='webkit'&&errors.length>errorStart){
    const diagnostic=errors.slice(errorStart);assert.equal(diagnostic.length,1);
    assert.ok(diagnostic[0].endsWith('/'+new URL(page.url()).host+'/auto-audio?mode=redirect due to access control checks.'),diagnostic[0]);
    errors.splice(errorStart,1);
   }
  }
  if(mode==='exhausted')assert.match((await command('status')).error,/重试耗尽 503/);
  if(mode==='login'){assert.match((await command('status')).error,/登录失效/);await page.evaluate(()=>window.loginRetrySpeech());await command('settings',{settings:{engine:'http:128'}});await command('resume');await state({state:'playing'});await command('stop');assert.equal(rows(mode).length,4);}
 }
 for(const mode of ['cancel','invalidate']){
  await seed(mode);await start();await wait(()=>rows(mode).length===1,'No error body request');
  if(mode==='cancel')await command('pause');else await page.evaluate(()=>window.invalidateRetrySpeech());
  await wait(()=>cancelled.includes(mode),'Error response body was not cancelled');await page.waitForTimeout(200);assert.equal(rows(mode).length,1);assert.deepEqual(await stored(),{});
 }
 await command('stop');console.log('HTTP speech bounded retry '+JSON.stringify({requests:requests.length-begin,connectionCloses:cancelled.length-cancelStart,serverTruncated:cancelled.slice(cancelStart).filter(v=>v==='network').length,userCancellations:cancelled.slice(cancelStart).filter(v=>['cancel','invalidate'].includes(v)).length,onePreparation:true,finalCheckOnly:true,oneRateAdmission:true,exhaustionAndLogin:true,networkAndRedirectNotRetried:true,totalBytes:true,encryptedRestoreColdReload:true,pauseAndInvalidation:true}));
};
