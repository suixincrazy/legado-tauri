import {SourceRuntime} from '../src/source-runtime';

function equal(actual:unknown,expected:unknown){
  if(JSON.stringify(actual)!==JSON.stringify(expected))throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
}

async function runSourceRuntimeCheck(scenario:string){
  const controller=new AbortController(),requests:string[]=[],events:string[]=[];
  const vm=new SourceRuntime({bookSourceUrl:'https://example.com',bookSourceName:'Public fixture'},
    {ephemeral:{state:{}},timeoutMs:50,trace:{phase:'search',signal:controller.signal,onEvent:event=>events.push(event.type)}},
    async request=>{
      requests.push(request.url);
      if(scenario==='cancel')await new Promise<void>(resolve=>setTimeout(()=>{controller.abort();resolve();},10));
      return {url:request.url,body:'Public response',status:200};
    });
  try{
    await vm.initialize();
    equal(await vm.evaluate('1+1'),2);
    if(scenario==='execution'){
      const request=await vm.makeRequest('/page?number={{page}}');
      equal(request.url,'https://example.com/page?number=1');equal(request.method,'GET');
      equal(await vm.rule('<p>Public text</p>','p@text'),'Public text');
      equal(await vm.evaluate('java.ajax("https://example.com/public")'),'Public response');
      equal(requests,['https://example.com/public']);
      equal(await vm.evaluate('cache.put("probe","session"); cache.get("probe")'),'session');
    }else if(scenario==='timeout'){
      let error='';
      try{await vm.evaluate('while(true){}');}catch(cause){error=String(cause);}
      if(!error.includes('interrupted'))throw new Error('Unbounded script did not time out: '+error);
      equal(await vm.evaluate('6*7'),42);
    }else if(scenario==='cancel'){
      let cancelled=false;
      try{await vm.evaluate('java.ajax("https://example.com/public")');}catch(cause){cancelled=cause instanceof Error&&cause.name==='AbortError';}
      if(!cancelled)throw new Error('Request cancellation did not reject with AbortError');
      equal(requests,['https://example.com/public']);
      equal(events,[]);
    }else throw new Error('Unknown runtime check');
    return {scenario,passed:true};
  }finally{await vm.close();}
}

(window as unknown as {runSourceRuntimeCheck:typeof runSourceRuntimeCheck}).runSourceRuntimeCheck=runSourceRuntimeCheck;
