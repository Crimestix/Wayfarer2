import { addNote } from '../domain/sessionLog';
import { logStamp } from '../ui/tableOps';
import { Node, type Editor } from '@tiptap/core';
import { NodeViewWrapper, NodeViewContent, ReactNodeViewRenderer,type NodeViewProps } from '@tiptap/react';
import { Fragment, useState } from 'react';
import { useApp,useWorkspace } from '../ui/context';
import { FieldsBlock,MeterBlock } from '../ui/Sidebar';
import { ScaleView } from '../ui/ScaleView';
import { MeterView } from '../ui/Meter';
import { displayTitle,makeId,pageDocs } from '../domain/pages';
import { normalize } from '../domain/search';
import { stepLabel,type ScaleData } from '../domain/scale';
import { dayIndexOf,formatLongDate } from '../domain/calendar';
import { parseInn,quote,remaining,reserve,type Inn,type Ref } from '../domain/rooms';
import type { DocNode,Page,SidebarBlock } from '../domain/types';

export const Column=Node.create({
  name:'wwColumn',content:'block+',isolating:true,
  parseHTML:()=>[{tag:'div[data-ww-column]'}],renderHTML:()=>['div',{'data-ww-column':''},0]
});
export const Columns=Node.create({
  name:'wwColumns',group:'block',content:'wwColumn{2}',isolating:true,draggable:true,
  addAttributes:()=>({ratio:{default:50,parseHTML:el=>Math.max(20,Math.min(80,Number(el.getAttribute('ratio'))||50))}}),
  parseHTML:()=>[{tag:'div[data-ww-columns]'}],renderHTML:({HTMLAttributes})=>['div',{...HTMLAttributes,'data-ww-columns':''},0],
  addNodeView:()=>ReactNodeViewRenderer(ColumnView)
});
function ColumnView({node,updateAttributes,getPos,editor}:NodeViewProps){
  const ratio=Number(node.attrs.ratio);
  return <NodeViewWrapper className="ww-columns" style={{'--ratio':ratio+'%'} as React.CSSProperties}>
    <NodeViewContent className="ww-cols-content"/>
    <div contentEditable={false} className="ww-split">
      <input aria-label="Breite der linken Spalte" type="range" min="20" max="80" value={ratio} onChange={e=>updateAttributes({ratio:Number(e.target.value)})}/>
      <button type="button" title="Spalten untereinander in normalen Text umwandeln" onClick={()=>{
        const pos=getPos(); if(pos===undefined)return;
        editor.view.dispatch(editor.state.tr.replaceWith(pos,pos+node.nodeSize,node.child(0).content.append(node.child(1).content)));
      }}>Untereinander</button>
    </div>
  </NodeViewWrapper>
}

type Data=SidebarBlock|{kind:'inn';id:string;inn:Inn}|{kind:'embed';id:string;source?:Ref};
// Lokales Kopieren bewahrt die Daten ohne beliebige HTML-Attribute als Spielstand einzulesen.
const copies = new Map<string,Data>();
export const Smart=Node.create({
  name:'wwBlock',group:'block',atom:true,draggable:true,
  addAttributes:()=>({data:{default:null,renderHTML:()=>({})}}),
  renderHTML:({node})=>{
    const token=makeId(), data=node.attrs.data as Data;
    if(data)copies.set(token,data);
    if(copies.size>500)copies.delete(copies.keys().next().value!);
    return ['div',{'data-ww-block':token},data?name(data)||'Einbettung':'Block'];
  },
  parseHTML:()=>[{tag:'div[data-ww-block]',getAttrs:el=>{
    const d=copies.get(el.getAttribute('data-ww-block')??'');
    return d?{data:{...d,id:makeId()}}:false;
  }}],
  addNodeView:()=>ReactNodeViewRenderer(BlockView)
});

export function convertTable(editor:Editor){
  const { $from }=editor.state.selection;
  for(let d=$from.depth;d>0;d--){
    const table=$from.node(d);
    if(table.type.name!=='table')continue;
    const inn=parseInn(table.toJSON());
    if(!inn)return false;
    return editor.chain().focus().insertContentAt({from:$from.before(d),to:$from.after(d)},
      {type:'wwBlock',attrs:{data:{id:makeId(),kind:'inn',inn}}}).run();
  }
  return false;
}

function sources(p:Page){
  const blocks:Data[]=[...p.blocks];
  const visit=(n:DocNode)=>{
    if(n.type==='scale'){
      const s=n.attrs?.scale as ScaleData;
      if(s?.key)blocks.push({...s,kind:'scale',id:s.key});
    }
    const b=n.type==='wwBlock'?n.attrs?.data as Data:undefined;
    if(b && b.kind!=='embed')blocks.push(b);
    n.content?.forEach(visit);
  };
  pageDocs(p).forEach(visit);
  return blocks;
}
function name(b:Data){
  switch(b.kind){
    case 'scale':return 'Skala · '+(b.title||'ohne Titel');
    case 'meter':return 'Meter · '+b.label;
    case 'fields':return 'Felder · '+(b.rows[0]?.name||'');
    case 'image':return 'Bild · '+b.caption;
    case 'inn':return 'Unterkunft · '+b.inn.rooms[0]?.name;
    default:return '';
  }
}
function useSource(ref?:Ref){
  const ws=useWorkspace();
  const page=ref?ws.get(ref.page):undefined;
  const found=page&&page.deletedAt===null?sources(page).filter(b=>b.id===ref?.key):[];
  return {page,block:found.length===1?found[0]:undefined};
}
function Picker({select,scales=false}:{select:(ref:Ref)=>void;scales?:boolean}){
  const ws=useWorkspace(),[query,setQuery]=useState('');
  const q=normalize(query.trim());
  const choices=ws.all().filter(p=>p.deletedAt===null&&!p.isTemplate&&normalize(displayTitle(p)).includes(q))
    .sort((a,b)=>b.updatedAt-a.updatedAt).flatMap(p=>sources(p).filter(b=>!scales||b.kind==='scale').map(b=>({p,b}))).slice(0,40);
  return <div className="ww-pick"><input className="input" placeholder={scales?'Seite mit Skala suchen …':'Seite mit Block suchen …'} value={query} onChange={e=>setQuery(e.target.value)}/>
    {choices.map(({p,b},i)=><button type="button" key={i} onClick={()=>select({page:p.id,key:b.id})}>{displayTitle(p)} · {name(b)}</button>)}
    {!choices.length&&<small>Keine passende Quelle. Lege zuerst einen Block auf einer Seite an.</small>}</div>
}
function Embed({source,set}:{source?:Ref;set:(s?:Ref)=>void}){
  const app=useApp(),{page,block:b}=useSource(source);
  if(!source)return <Picker select={set}/>;
  return <div className="ww-ref">
    <div className="ww-row">{page&&page.deletedAt===null&&<button type="button" onClick={()=>app.openPage(page.id)}>↗ {displayTitle(page)}</button>}
      <button type="button" onClick={()=>set()}>Quelle ändern</button></div>
    {!b&&<small>Quelle fehlt oder ist nicht eindeutig.</small>}
    {b?.kind==='meter'&&<div inert>{b.label} · {b.value}/{b.max}<MeterView {...b} onSet={()=>{}}/></div>}
    {b?.kind==='fields'&&b.rows.map(r=><div key={r.id}><b>{r.name}</b> {r.value}</div>)}
    {b?.kind==='scale'&&<ScaleView data={b} editable={false} wide onChange={()=>{}}/>}
    {b?.kind==='image'&&b.file&&<img alt={b.caption} src={app.imageUrl(b.file)}/>}
    {b?.kind==='inn'&&<Rooms inn={b.inn}/>}
  </div>
}
function BlockView({node,updateAttributes,getPos,editor}:NodeViewProps){
  const b=node.attrs.data as Data;
  const change=(data:Data)=>updateAttributes({data});
  return <NodeViewWrapper className="ww-block" contentEditable={false}>
    {b?.kind==='fields'&&<FieldsBlock block={b} onChange={change}/>}
    {b?.kind==='meter'&&<MeterBlock block={b} onChange={change}/>}
    {b?.kind==='embed'&&<Embed source={b.source} set={source=>change({...b,source})}/>}
    {b?.kind==='inn'&&<Rooms inn={b.inn} set={inn=>change({...b,inn})} restore={()=>{
      const pos=getPos();if(pos!==undefined)editor.chain().focus().insertContentAt({from:pos,to:pos+node.nodeSize},b.inn.original).run();
    }}/>}
  </NodeViewWrapper>
}

function editorLive(){return !!document.querySelector(".desk-shell")}
function Rooms({inn,set,restore}:{inn:Inn;set?:(v:Inn)=>void;restore?:()=>void}){
  const ws=useWorkspace(),app=useApp(),[row,open]=useState(-1),[count,qty]=useState(1),[nights,length]=useState(1),[config,setup]=useState(false);
  const cal=ws.world.calendar, day=cal?dayIndexOf(ws.world.now):null;
  const {block,page}=useSource(inn.rule?.source);
  const scale=block?.kind==='scale'?block:undefined;
  const rule=inn.rule;
  const [confirm,ask]=useState(false);
  const counter=(label:string,value:number,max:number,change:(n:number)=>void)=><label>{label} <input type="number" min={1} max={max} value={value||''} onChange={e=>change(Math.max(0,Math.min(max,Math.floor(+e.target.value))))}/></label>;
  return <>
    <table className="ww-rooms"><thead><tr>{inn.original.content?.[0]?.content?.map((cell,i)=><th key={i}>{cell.content?.[0]?.content?.map(n=>n.text).join('')}</th>)}</tr></thead>
      <tbody>{inn.rooms.map((r,i)=>{
        const free=remaining(inn,i,day),price=quote(inn,i,scale);
        return <Fragment key={i}><tr><td>{r.name}</td><td>{free===r.stock?free:free+' von '+r.stock+' frei'}</td>
          <td>{set&&free>0&&<button type="button" className="ww-book" onClick={()=>{open(row===i?-1:i);qty(1);length(1);setup(false)}}>{row===i?'Abbrechen':'Buchen'}</button>}
            {price!==r.price&&<s>{r.price} </s>} {price} {r.unit}{r.suffix}</td></tr>
          {row===i&&set&&<tr><td colSpan={3}><div className="ww-row">
            {counter('Anzahl',count,free,qty)} {counter('Nächte',nights,365,length)}
            <small>{r.seats*count} Plätze · {price*count*nights} {r.unit} gesamt</small>
            <button type="button" className="ww-ok" disabled={!count||!nights} onClick={()=>{
              const next=reserve(inn,i,count,nights,day,scale);
              if(!next)return app.notify({text:'Für diesen Zeitraum ist der Bestand zu klein.'});
              set(next);open(-1);if(editorLive())ws.setLog(addNote(ws.log,logStamp(ws),count+" × "+r.name+" · "+nights+(nights===1?" Nacht · ":" Nächte · ")+price*count*nights+" "+r.unit));
            }}>Buchen</button></div>
            <small>{cal&&day!==null? 'Frei ab '+formatLongDate(cal,day+nights):'Ohne Kalender manuell freigeben'}</small>
          </td></tr>}
        </Fragment>
      })}</tbody></table>
      {set&&inn.stays.map((s,i)=>day!==null&&s.start!==null&&(day<s.start||day>=s.start+s.nights)?null:
        <div className="ww-row" key={i}>✓ {s.count} × {inn.rooms[s.row]?.name} · {s.nights} {s.nights===1?'Nacht':'Nächte'} · {s.total} {s.unit}
          <button type="button" onClick={()=>{set({...inn,stays:inn.stays.filter((_,j)=>j!==i)});if(editorLive())ws.setLog(addNote(ws.log,logStamp(ws),"Aufgehoben · "+s.count+" × "+inn.rooms[s.row]?.name))}}>Aufheben</button></div>)}
      {set&&<div className="ww-settings"><button type="button" aria-expanded={config} onClick={()=>{ask(false);setup(!config);open(-1)}}>⚙ Unterkunft</button>
        {config&&<>
          {inn.rooms.map((r,i)=><div className="ww-row" key={i}>{r.name} {counter('Plätze je Einheit',r.seats,999,v=>set({...inn,rooms:inn.rooms.map((a,j)=>i===j?{...a,seats:v||1}:a)}))}</div>)}
          {rule?<div className="ww-row">{scale&&page?<>{displayTitle(page)} · {scale.title} ab
            <select aria-label="Mindeststufe" value={rule.at} onChange={e=>set({...inn,rule:{...rule,at:+e.target.value}})}>
              {scale.steps.map((_,i)=><option key={i} value={i}>{stepLabel(scale.steps,i)}</option>)}</select>
            <select aria-label="Raum" value={rule.row} onChange={e=>set({...inn,rule:{...rule,row:+e.target.value,reduction:1}})}>
              {inn.rooms.map((r,i)=><option key={i} value={i}>{r.name}</option>)}</select>
            {counter('Rabatt',rule.reduction,inn.rooms[rule.row]?.price??0,v=>set({...inn,rule:{...rule,reduction:v}}))} {inn.rooms[rule.row]?.unit}
            </>:'Skala fehlt · Normalpreis'}
            <button type="button" onClick={()=>set({...inn,rule:undefined})}>Verbindung lösen</button>
          </div>:<details><summary>Preis mit Skala verbinden</summary>
            <Picker scales select={source=>set({...inn,rule:{source,row:0,at:1,reduction:1}})}/></details>}
          {inn.stays.length>0&&<small>{inn.stays.length} Buchung(en) gespeichert. Beim Zurückwandeln entfallen alle Buchungen und Regeln.</small>}
          <button type="button" onClick={()=>{if((!inn.stays.length&&!rule)||confirm)restore?.();else ask(true)}}>{confirm?'Ja, Buchungen und Regeln entfernen':'Originaltabelle wiederherstellen'}</button>
        </>}
      </div>}
  </>
}
