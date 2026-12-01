import type {BookGroup} from './model';

export type DirectoryImportGroup={id:string;name:string;created:boolean};
export function directoryGroupName(value:string,groups:BookGroup[]) {
  const name=value.trim();
  if(!name)throw new Error('请输入新分组名称');
  if(groups.some(group=>group.name===name))throw new Error('分组名称已存在，请更换名称或取消创建分组');
  return name;
}
