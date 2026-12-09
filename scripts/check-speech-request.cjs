const assert=require('node:assert/strict');
module.exports=async(page,requests,cancelled,command,state)=>{
 const begin=requests.length,cancelStart=cancelled.length,seed=mode=>page.evaluate(mode=>window.seedRequestSpeech(mode),mode),start=()=>page.evaluate(()=>window.startRequestSpeech()),stored=()=>page.evaluate(()=>window.requestSpeechState());
 assert.deepEqual(await seed(),{unavailable:''});assert.equal(requests.length,begin);
 await start();await state({state:'playing'});let deadline=Date.now()+5000;while((await command('status')).audioSeconds<=.1){if(Date.now()>deadline)throw Error('Request audio did not progress');await page.waitForTimeout(20);}
 await command('pause');let quiet=requests.length;await page.waitForTimeout(500);assert.equal(requests.length,quiet);await command('resume');await state({state:'ended'});
 deadline=Date.now()+3000;while((await stored())['source:chain']?.value!=='请求第二段。'){if(Date.now()>deadline)throw Error('Chain state not committed');await page.waitForTimeout(20);}
 assert.deepEqual(requests.slice(begin).filter(v=>v.path==='/request-audio').map(v=>v.text),['请求甲&乙。','请求第二段。']);
 const count=requests.length;assert.equal((await page.evaluate(()=>window.restoreRequestSpeech())).restored,true);assert.equal(requests.length,count);
 await page.reload();await start();await state({state:'playing'});await command('stop');
 await seed('form');await start();await state({state:'playing'});await command('stop');
 await seed('login');await start();await state({state:'error'});assert.match((await command('status')).error,/登录已失效/);assert.deepEqual(await stored(),{});
 await page.evaluate(()=>window.loginRequestSpeech());await command('settings',{settings:{engine:'http:127'}});await command('resume');await state({state:'playing'});await command('stop');
 await seed('retry');await start();await state({state:'error'});assert.deepEqual(await stored(),{});await command('resume');await state({state:'playing'});await command('stop');
 await seed('cancel');const beforeSlow=requests.length;await start();deadline=Date.now()+8000;
 while(!requests.slice(beforeSlow).some(v=>v.path==='/request-slow')){if(Date.now()>deadline)throw Error('No actual js-option request');await page.waitForTimeout(20);}
 await command('pause');deadline=Date.now()+5000;
 while(cancelled.length===cancelStart){if(Date.now()>deadline)throw Error('Request option did not cancel');await page.waitForTimeout(20);}
 assert.deepEqual(await stored(),{});quiet=requests.length;await page.waitForTimeout(400);assert.equal(requests.length,quiet);
 assert.ok(requests.slice(begin).filter(v=>v.path==='/request-audio').every(v=>v.valid));
 await command('stop');console.log('HTTP speech request chains '+JSON.stringify({requests:requests.length-begin,cancellations:cancelled.length-cancelStart,addressHeadersJsonForm:true,twoActualSegments:true,pauseResume:true,explicitLoginRecovery:true,sameSegmentRetry:true,encryptedRestoreColdReload:true,cancelDiscardsState:true}));
};
