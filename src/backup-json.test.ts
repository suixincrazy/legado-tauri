import 'fake-indexeddb/auto';
import {expect,it} from 'vitest';
import {strFromU8} from 'fflate';
import {backupJsonBytes} from './backup-json';
import {defaultContent,selectBackup} from './backup-archive';
import {newBook} from './model';

it('encodes large strings across Unicode and escape boundaries with the same JSON payload',()=>{
  const boundary='x'.repeat(32767);
  const value={text:boundary+'𠮷'+boundary+'\ud800'+boundary+'\udc00'+String.fromCharCode(0,8,9,10,12,13)+'"\\é中文',empty:'',list:[true,false,null,undefined,NaN,Infinity],missing:undefined,nested:{value:-0}};
  expect(strFromU8(backupJsonBytes(value))).toBe(JSON.stringify(value));
});
it('selects backup content without changing any nested input containers',()=>{
  const book={...newBook('Copy fixture','txt',[{title:'First',content:'Original'}]),cover:'data:cover',variables:{value:'original'},legacy:{coverUrl:'data:legacy',variable:'keep'}};
  const raw={format:'legado-tauri',version:1,books:[book],sources:[],records:[],feeds:[],settings:{themeDay:{backgroundImgPath:'data:bg'}},managerPreferences:{backupConfig:{localDirectory:'content://fixture'},legacySourceState:{state:{'cookie:example':{value:'cookie'}}},legacyMigration:{preferences:{cover:'data:cover'},tables:{cookies:[{value:'cookie'}]}}},sourceState:{source:{'cookie:example':{value:'cookie'},login:{value:{token:'original'}}}}};
  const before=JSON.stringify(raw);
  const selected=selectBackup(raw,{...defaultContent,covers:false,backgrounds:false,annotations:false});
  selected.books[0].chapters[0].content='Changed';
  selected.books[0].variables.value='Changed';
  selected.managerPreferences.backupConfig.localDirectory='';
  expect(JSON.stringify(raw)).toBe(before);
  expect(selected.books[0].cover).toBe('');
  expect(selected.settings.themeDay.backgroundImgPath).toBe('');
  expect(selected.sourceState.source).toEqual({});
  expect(selected.managerPreferences.legacyMigration.tables.cookies).toBeUndefined();
});
