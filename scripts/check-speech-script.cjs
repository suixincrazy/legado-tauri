const assert=require('node:assert/strict');
module.exports=async(page,requests,cancelled,command,state)=>{
 const seed=path=>page.evaluate(path=>window.seedScriptSpeech(path),path),start=()=>page.evaluate(()=>window.startScriptSpeech());
 const begin=requests.length,baseCancels=cancelled.length;
 assert.deepEqual(await seed(),{unavailable:''});assert.equal(requests.length,begin);
 await start();await state({state:'playing',index:0});let deadline=Date.now()+5000;while((await command('status')).audioSeconds<=.1){if(Date.now()>deadline)throw Error('Dynamic audio did not progress');await page.waitForTimeout(20);}
 await command('pause');let n=requests.length;await page.waitForTimeout(900);assert.equal(requests.length,n);await command('resume');await state({state:'ended'});
 const audio=requests.slice(begin).filter(v=>v.path==='/script-audio');assert.deepEqual(audio.map(v=>v.text),['甲&乙。','第二段。','第三段。']);assert.ok(audio.every(v=>v.authorized));assert.ok(audio[2].at-audio[0].at>=3950);
 const before=JSON.parse(JSON.stringify(await page.evaluate(()=>window.scriptSpeechData())));const restored=await page.evaluate(()=>window.restoreScriptSpeech());assert.equal(restored.restored,true);assert.deepEqual(JSON.parse(JSON.stringify({...await page.evaluate(()=>window.scriptSpeechData()),created:before.created})),before);
 await page.reload();await start();await state({state:'playing'});await command('stop');
 const slowBaseline=requests.length;await seed('/slow-script');await start();deadline=Date.now()+10000;while(!requests.slice(slowBaseline).some(v=>v.path==='/slow-script')){if(Date.now()>deadline)throw Error('No dynamic script request');await page.waitForTimeout(20);}
 await command('pause');deadline=Date.now()+5000;while(cancelled.length===baseCancels){if(Date.now()>deadline)throw Error('Script request did not cancel');await page.waitForTimeout(20);}
 n=requests.length;await page.waitForTimeout(300);assert.equal(requests.length,n);assert.equal(requests.slice(slowBaseline).filter(v=>v.path==='/script-audio').length,0);
 await seed('/script-retry');await start();await state({state:'error'});await command('resume');await state({state:'playing'});await command('stop');
 const result={requests:requests.length-begin,scriptCancellation:cancelled.length-baseCancels,explicitPreparationOnly:true,threeActualAudioSegments:true,requestWindow:true,encryptedRestoreColdReload:true,sameParagraphRetry:true};
 console.log('HTTP speech scripts '+JSON.stringify(result));return result;
};
