const assert=require('node:assert/strict');
module.exports=async function checkTiming(page,requests,command,state){
 const seed=(path='/timing',rate='2/6000',gap=1600,id=124)=>page.evaluate(args=>window.seedSpeechTiming(...args),[path,rate,gap,id]);
 const start=(timer={minutes:2})=>page.evaluate(timer=>window.startTimedSpeech(timer),timer);
 const delay=ms=>page.waitForTimeout(ms),audio=async index=>{
  await state({state:'playing',index});const end=Date.now()+3500;while((await command('status')).audioSeconds<=.04){if(Date.now()>end)throw Error('Timed audio did not advance');await delay(10);}
 };
 const base=requests.length;
 await seed();await page.evaluate(()=>window.showSpeechPanel());await page.getByRole('button',{name:'朗读引擎: 公开节奏朗读',exact:true}).waitFor();
 assert.equal(requests.length,base);await start();await audio(0);await state({waitingFor:'paragraph',index:1});
 const endedAt=await page.evaluate(()=>globalThis.speechTimingAudioEvents.filter(e=>e.type==='ended').at(-1)?.at);
 assert.ok(endedAt);await page.getByRole('status').filter({hasText:'段间停顿'}).waitFor();
 assert.equal(requests.length,base+1);await command('pause');await delay(1750);assert.equal(requests.length,base+1);
 await command('resume');await state({waitingFor:'paragraph'});await audio(1);
 const firstGap=requests[base+1].at-endedAt;assert.ok(firstGap>=1600+1700-80,JSON.stringify({firstGap}));
 await state({state:'loading',waitingFor:'rate',chapter:1,index:2});assert.ok((await command('status')).remaining>0);
 await page.getByRole('status').filter({hasText:'等待规则请求间隔'}).waitFor();await audio(2);
 const windowMs=requests[base+2].at-requests[base].at;assert.ok(windowMs>=5950,JSON.stringify({windowMs}));
 await state({state:'ended'});assert.deepEqual(requests.slice(base).map(r=>r.text),['甲。','乙。','丙。','丁。']);
 const events=await page.evaluate(()=>globalThis.speechTimingAudioEvents);const lastGap=requests[base+3].at-events.filter(e=>e.type==='ended').at(-2).at;assert.ok(lastGap>=1500,JSON.stringify({lastGap}));
 await seed('/timing-retry','900',0,1241);const retry=requests.length;await start();await state({state:'error',index:0});await command('resume');await state({waitingFor:'rate'});await audio(0);
 assert.equal(requests[retry].text,requests[retry+1].text);assert.ok(requests[retry+1].at-requests[retry].at>=850);
 await command('skip',{direction:1});await state({waitingFor:'rate'});await command('skip',{direction:1,chapter:true});await audio(2);assert.equal(requests.at(-1).text,'丙。');assert.equal(requests.length,retry+3);
 await state({waitingFor:'rate'});const count=requests.length;await command('settings',{settings:{engine:''}});await delay(950);assert.equal(requests.length,count);await state({state:'paused'});
 await seed('/timing','0',650,1242);await start();await audio(0);await state({waitingFor:'paragraph'});
 const changed=requests.length;await page.evaluate(()=>window.changeSpeechRule());await state({state:'error'});await delay(700);assert.equal(requests.length,changed);
 await seed('/timing','2/6000',1600,124);const backup=await page.evaluate(()=>window.timingRestore());assert.ok(backup.restored&&backup.rule.concurrentRate==='2/6000'&&backup.rule.pauseDuration===1600);
 await page.reload();const cold=requests.length;await start({chapters:1});await audio(0);await state({waitingFor:'paragraph'});await audio(1);await state({state:'paused',chapter:1});assert.equal(requests.length,cold+2);await command('resume');await state({waitingFor:'rate'});await audio(2);await command('stop');
 assert.deepEqual(requests.slice(cold).map(r=>r.text),['甲。','乙。','丙。']);return {requests:requests.length-base,firstGapIncludesPauseMs:firstGap,requestWindowMs:windowMs,paragraphGapMs:lastGap,confirmedAudioProgress:true,restoredAndReloaded:true};
};
