import 'fake-indexeddb/auto';
import {afterEach,expect,it,vi} from 'vitest';
import {applyTxtRule,chaptersFromHeadings,defaultTxtRules,parseTxtRules,scanTxtHeadings} from './txt-rules';

const rule={id:41,name:'Public TXT',rule:'(?im)^(?:Volume|Chapter) \\d+.*$',volumeRule:'(?i)^volume ',replacement:'',example:'',enable:true,serialNumber:0};
const parse=(text:string,volumeRule=rule.volumeRule)=>chaptersFromHeadings(text,scanTxtHeadings(text,rule.rule,volumeRule));
const volume=(title:string)=>({title,isVolume:true,content:''});
afterEach(()=>vi.unstubAllGlobals());

it('classifies only chapter matches, including adjacent volumes and the last heading',()=>{
  const text='前言\nVolume 1\nVOLUME 2\nChapter 1\n一行 volume 3 正文\nChapter 2\nVolume 4';
  expect(parse(text,'(?i)volume|前言').map(({title,content,isVolume})=>[title,content,!!isVolume])).toEqual([
    ['前言','前言',false],['Volume 1','',true],['VOLUME 2','',true],['Chapter 1','一行 volume 3 正文',false],['Chapter 2','',false],['Volume 4','',true],
  ]);
  expect(parse('普通正文','正文')).toEqual([{title:'正文',content:'普通正文',wordCount:'4字'}]);
});
it('keeps text under matched volumes in readable chapters including the final volume',()=>{
  expect(parse('Volume 1\n甲\n\n乙\nChapter 1\n丙\nVolume 2\n丁')).toEqual([
    volume('Volume 1'),{title:'Volume 1',content:'甲\n\n乙',wordCount:'6字'},
    {title:'Chapter 1',content:'丙',wordCount:'3字'},
    volume('Volume 2'),{title:'Volume 2',content:'丁',wordCount:'2字'},
  ]);
});
it('keeps old and blank rules unchanged and accepts the built-in fallback',()=>{
  const text='Volume 1\nChapter 1\n甲',old=chaptersFromHeadings(text,scanTxtHeadings(text,rule.rule));
  expect(old[0]).toEqual({title:'Volume 1',content:'',wordCount:'1字'});
  expect(parse(text,'')).toEqual(old);
  expect(parse(text,' \t　')).toEqual(old);
  expect(parseTxtRules(JSON.stringify(defaultTxtRules))).toEqual(defaultTxtRules);
});
it('rejects invalid volume rules on standalone and subscription imports and empty previews',()=>{
  const invalid={...rule,volumeRule:'['};
  for(const requireId of [false,true])expect(()=>parseTxtRules(JSON.stringify([rule,invalid]),requireId)).toThrow('分卷正则');
  expect(()=>scanTxtHeadings('','',invalid.volumeRule)).toThrow('分卷正则');
});
it('merges matching java.putVolume calls once and keeps scripted titles and ignored text in place',async()=>{
  vi.stubGlobal('Worker',class {
    onmessage!:(event:{data:unknown})=>void;
    postMessage({text,pattern,volumeRule}:{text:string;pattern:string;volumeRule?:string}){
      this.onmessage({data:{headings:scanTxtHeadings(text,pattern,volumeRule)}});
    }
    terminate(){}
  });
  const text='前言\nVolume 1\nChapter 1\n甲\nChapter 2\n乙\nVolume 2\nChapter 3\n丙';
  const replacement=[
    'if(result==="Volume 1") java.putVolume(result);',
    'if(result==="Volume 2") { java.putVolume(result); java.putVolume("第二卷"); }',
    'if(result==="Chapter 3") java.putVolume("附录");',
    'result==="Chapter 2"?"":result==="Chapter 1"?lastVolumeTitle+" · "+result:result.replace("Volume 2","第二卷")',
  ].join('\n');
  const chapters=await applyTxtRule(text,{...rule,replacement});
  expect(chapters.map(({title,content,isVolume})=>[title,content,!!isVolume])).toEqual([
    ['前言','前言',false],['Volume 1','',true],['Volume 1 · Chapter 1','甲\nChapter 2\n乙',false],
    ['第二卷','',true],['附录','',true],['Chapter 3','丙',false],
  ]);
});
