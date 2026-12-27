import { expect,it } from 'vitest';
import { newBook } from './model';
import { shelfRecentProgress,shelfSummary,sortBooks,unreadChapters } from './bookshelf-model';

it('keeps pinned books first and separates reading, update, manual and comprehensive ordering',()=>{
  const first={...newBook('A','txt',[{title:'1'},{title:'2'},{title:'3'}]),lastRead:20,latestChapterTime:1,order:2};
  const second={...first,id:'second',name:'B',lastRead:10,latestChapterTime:30,order:1};
  expect(sortBooks([first,second],'recent')[0].id).toBe(first.id);
  for(const sort of ['updated','combined','manual'] as const)expect(sortBooks([first,second],sort)[0].id).toBe(second.id);
  expect(sortBooks([first,{...second,pinned:true}],'name')[0].id).toBe(second.id);
  expect(unreadChapters({...first,chapter:1})).toBe(1);
  expect(unreadChapters({...first,finished:true})).toBe(0);
  expect(first.order).toBe(2);
});

const copy={...newBook('Twin','txt',[{title:'One'},{title:'Two'},{title:'Three'},{title:'Four'}]),id:'a',added:1};
it('finds the most recently positioned copy, independent of pins, ordering and the read log',()=>{
  const latest={...copy,id:'b',offset:.1,lastRead:30,readingRecordEnabled:false};
  const books=[{...copy,chapter:3,lastRead:20,finished:true},latest,{...copy,id:'c',lastRead:50,pinned:true}];
  expect(shelfSummary(Object.freeze(books))).toEqual({recent:latest,readingCount:2});
  expect(shelfSummary(books.slice().reverse())).toEqual({recent:latest,readingCount:2});
  expect(shelfSummary([])).toEqual({recent:undefined,readingCount:0});
});

it('breaks ties by addition time and a stable ID, even if nothing has been started',()=>{
  const other={...copy,id:'b',added:2};
  expect(shelfSummary([copy,other]).recent).toBe(other);
  expect(shelfSummary([other,{...copy,lastRead:8}]).recent?.id).toBe('a');
  expect(shelfSummary([other,{...copy,added:2}]).recent?.id).toBe('a');
  expect(shelfSummary([copy,{...other,added:1}]).recent).toBe(copy);
});

it('counts matching first-chapter anchors and pending chapters but skips stale positions',()=>{
  const anchored={...copy,syncPosition:{chapter:0,position:10}};
  const pending={...copy,id:'b',chapters:[],legacyPosition:{chapter:2,position:0,indent:2,titleVisible:true},legacy:{totalChapterNum:4},lastRead:5};
  const stale={...copy,id:'c',syncPosition:{chapter:1,position:30},lastRead:6};
  expect(shelfSummary([pending,stale,anchored])).toEqual({recent:pending,readingCount:2});
  expect(shelfRecentProgress(pending)).toBe(67);
  expect(shelfRecentProgress({...pending,legacy:{totalChapterNum:2}})).toBe(100);
  expect(shelfSummary([{...pending,legacyPosition:{...pending.legacyPosition,chapter:0,position:7}}]).readingCount).toBe(1);
});

it('uses chapter boundaries, including a single chapter and a simulated catalog',()=>{
  expect([0,1,2,3].map(chapter=>shelfRecentProgress({...copy,chapter,offset:.9}))).toEqual([0,33,67,100]);
  const single={...copy,chapters:[copy.chapters[0]],lastRead:10};
  expect(shelfRecentProgress(single)).toBe(0);
  expect(shelfRecentProgress({...single,offset:.2})).toBe(100);
  const serial={...copy,chapter:1,legacy:{readConfig:{readSimulating:true,startDate:'2026-12-01',dailyChapters:1}}};
  expect(shelfRecentProgress(serial,new Date(2026,11,3))).toBe(50);
});
