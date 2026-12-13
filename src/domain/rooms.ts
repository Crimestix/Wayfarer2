import type { DocNode } from './types';
import type { ScaleData } from './scale';

export type Room = { name:string; stock:number; price:number; unit:string; suffix:string; seats:number };
export type Ref = { page:string; key:string };
export type Rule = { source:Ref; at:number; reduction:number; row:number };
export type Stay = { row:number; count:number; nights:number; total:number; unit:string; start:number|null };
export type Inn = { original:DocNode; rooms:Room[]; rule?:Rule; stays:Stay[] };

export function parseInn(table:DocNode):Inn|null {
  if(table.type!=='table'||!table.content || table.content.length<2) return null;
  const rows:string[][]=[];
  for(const row of table.content){
    if(row.content?.length!==3)return null;
    const values:string[]=[];
    for(const c of row.content){
      const p=c.content?.[0];
      if(c.content?.length!==1||p?.type!=='paragraph'||p.content?.some(n=>n.type!=='text')||
        Number(c.attrs?.colspan??1)!==1||Number(c.attrs?.rowspan??1)!==1)return null;
      values.push(p.content?.map(n=>n.text).join('').trim()??'');
    }
    rows.push(values);
  }
  const rooms:Room[]=[];
  for(const [name,stock,cost] of rows.slice(1)){
    const m=/^(\d{1,7})\s*([^\s\d]+)(.*)$/u.exec(cost??'');
    if(!name||!stock||!/^\d{1,5}$/.test(stock)||!m||!m[2])return null;
    rooms.push({name,stock:Number(stock),price:Number(m[1]),unit:m[2],suffix:m[3]??'',seats:/doppelzimmer/i.test(name)?2:1});
  }
  return {original:table,rooms,stays:[]};
}

export function remaining(inn:Inn,row:number,day:number|null){
  return Math.max(0,(inn.rooms[row]?.stock??0)-inn.stays.filter(s=>s.row===row&&
    (day===null||s.start===null||(day>=s.start&&day<s.start+s.nights))).reduce((a,s)=>a+s.count,0));
}
export function quote(inn:Inn,row:number,scale?:ScaleData){
  const r=inn.rule, price=inn.rooms[row]?.price??0;
  return r && r.row===row && scale && scale.value!==null && scale.value>=r.at && r.at>=0 && r.at<scale.steps.length
    ? Math.max(0,price-r.reduction):price;
}
export function reserve(inn:Inn,row:number,count:number,nights:number,day:number|null,scale?:ScaleData):Inn|null {
  const room=inn.rooms[row];
  if(!room||!Number.isInteger(count)||!Number.isInteger(nights)||nights<1||nights>365||count<1)return null;
  for(let n=0;n<nights;n++)if(count>remaining(inn,row,day===null?null:day+n))return null;
  const total=count*nights*quote(inn,row,scale);
  if(!Number.isSafeInteger(total))return null;
  return {...inn,stays:[...inn.stays,{row,count,nights,total,unit:room.unit,start:day}]};
}
