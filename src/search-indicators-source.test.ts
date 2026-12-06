import 'fake-indexeddb/auto';
import {afterEach,expect,it,vi} from 'vitest';
import {searchSource} from './sources';
import {searchIndicators} from './search-indicators';
import {newBook,type Source} from './model';

afterEach(()=>vi.unstubAllGlobals());
for(const mainJs of [false,true])it('preserves missing-author identity through '+(mainJs?'mainJs':'JSON rules')+' without treating literal unknown authors as blank',async()=>{
 const values=[{name:'Public',author:'',bookUrl:'/blank'},{name:'Public',author:'未知作者',bookUrl:'/literal'},{name:'Public',author:'  ',bookUrl:'/space'}];
 const source:Source={bookSourceUrl:'https://indicator-source.test/'+mainJs,bookSourceName:'Public',...(mainJs?{mainJs:'function search(){return '+JSON.stringify(values)+';}'}:{searchUrl:'https://indicator-source.test/search',ruleSearch:{bookList:'$[*]',name:'$.name',author:'$.author',bookUrl:'$.bookUrl'}})};
 vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify(values),{status:200})));
 const found=await searchSource(source,'Public');expect(found).toHaveLength(3);expect(found.map(row=>!!row.authorMissing)).toEqual([true,false,true]);expect(found[0].author).toBe('未知作者');
 const status=searchIndicators([newBook('Public','txt',[],'Known')],[]);expect(found.map(row=>status([row],true))).toEqual(['shelf',undefined,'shelf']);
});
