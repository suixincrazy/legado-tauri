import 'fake-indexeddb/auto';
import {createHash,webcrypto} from 'node:crypto';
import {it,expect,vi} from 'vitest';
import {createBackupArchive} from './backup-archive';
import {inspectBackup,restoreBackup,defaultBackupConfig} from './backup';
import {newBook} from './model';
import * as storage from './storage';

it('backs up, validates and restores a 37 MiB original with its full text and rollback snapshot',async()=>{
  vi.stubGlobal('crypto',webcrypto);
  async function seed(){
    const text='Public ZIP cancellation text 0123456789.\n'.repeat(950000),bytes=Buffer.from(text);
    const sha256=createHash('sha256').update(bytes).digest('hex');
    const book={...newBook('Large ZIP member','txt',[{title:'Body',content:text.trim()}]),id:'large-backup',rawText:text,originalFile:{name:'ZSlow.txt',size:bytes.length,sha256,base64:bytes.toString('base64')}};
    await storage.put('books',book.id,book);
    return {size:bytes.length,sha256};
  }
  const original=await seed();
  const archive=await createBackupArchive();
  let preview:Awaited<ReturnType<typeof inspectBackup>>|null=await inspectBackup(archive,''),book=preview.data.books.find((row:any)=>row.id==='large-backup');
  expect(book.originalFile.size).toBe(38950000);
  expect(createHash('sha256').update(Buffer.from(book.originalFile.base64,'base64')).digest('hex')).toBe(original.sha256);
  expect(Buffer.byteLength(book.rawText)).toBe(original.size);
  expect(book.chapters[0].content).toBe(book.rawText.trim());
  expect(archive[0]).toBe(0x50);
  book=null;
  await restoreBackup(preview.data,{...defaultBackupConfig,deviceName:'Large fixture'});
  preview=null;
  const saved=(await storage.all<any>('books')).find(row=>row.id==='large-backup');
  expect(saved.originalFile.sha256).toBe(original.sha256);
  expect(saved.rawText.length).toBe(original.size);
  const rollback=(await storage.all<any>('backups')).find(row=>row.name.startsWith('backup-before-restore-'));
  expect(rollback.bytes[0]).toBe(0x50);
},120000);
