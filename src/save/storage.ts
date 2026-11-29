import type {CampaignState} from '../domain/types';

export const SAVE_KEY='ashen_oath_v2';
export const LEGACY_KEY='ashen_oath_v1';
export interface SaveStorage {getItem(key:string):string|null;setItem(key:string,value:string):void}
export function browserStorage():SaveStorage|null{try{return typeof localStorage==='undefined'?null:localStorage;}catch{return null;}}
export function writeSave(state:CampaignState,storage:SaveStorage|null):boolean{
  if(!storage)return false;
  try{storage.setItem(SAVE_KEY,JSON.stringify(state));return true;}catch{return false;}
}
export function readRaw(storage:SaveStorage|null,key:string):unknown{
  try{const raw=storage?.getItem(key);return raw?JSON.parse(raw):null;}catch{return null;}
}
