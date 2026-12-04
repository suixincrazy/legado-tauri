from pathlib import Path
import os

mode=os.environ['PROBE_VARIANT']
p=Path('src/source-runtime.ts');s=p.read_text()
if mode in ['dispose-031','dispose-032']:
    old='      if (this.vm) this.vm.dispose();'
    assert old in s
    s=s.replace(old,'      if (this.vm) { const runtime=this.vm.runtime; this.vm.dispose(); if(runtime.alive)runtime.dispose(); }')
if mode=='serial-restart':
    p2=Path('src/RssSourceDebugger.tsx');t=p2.read_text()
    t=t.replace('  const current=useRef(0)', '  const pending=useRef<Promise<unknown>|null>(null);\n  const current=useRef(0)')
    old='      const value=await debugRssSource(run.feed,run.target,run.input,{signal:abort.signal,session:run.session,onEvent:event=>add(rssDebugEvent(++sequence.current,event))},cursor);'
    assert old in t
    t=t.replace(old,'      await pending.current?.catch(()=>{});if(id!==current.current)return;\n      const work=debugRssSource(run.feed,run.target,run.input,{signal:abort.signal,session:run.session,onEvent:event=>add(rssDebugEvent(++sequence.current,event))},cursor);pending.current=work;\n      const value=await work;')
    p2.write_text(t,encoding='utf-8',newline='\n')
p.write_text(s,encoding='utf-8',newline='\n')
