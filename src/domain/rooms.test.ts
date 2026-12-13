import {it,expect} from 'vitest';
import {parseInn,remaining,reserve,quote} from './rooms';
import {newScale} from './scale';
import type {DocNode} from './types';
const table:DocNode={type:'table',content:[['Raum','Bestand','Kosten'],['Doppelzimmer','4','2 SM pro Nacht'],['Gemeinschaftszimmer','8','5 KM Pro Nacht']].map(row=>({type:'tableRow',content:row.map(text=>({type:'tableCell',content:[{type:'paragraph',content:[{type:'text',text}]}]}))}))};
const inn=parseInn(table)!;
it('bewahrt die Originaltabelle und erkennt beide Einheiten',()=>{
  expect(inn.original).toEqual(table);expect(inn.rooms.map(r=>[r.price,r.unit,r.seats])).toEqual([[2,'SM',2],[5,'KM',1]]);
});
it('lehnt unpassende Tabellen ab',()=>{
 expect(parseInn({type:'table'})).toBeNull();
 expect(parseInn(JSON.parse(JSON.stringify(table).replace('2 SM','Preis unbekannt')))).toBeNull();
});
it('bucht vier Zimmer und gibt sie zum richtigen Kalendertag frei',()=>{
 const next=reserve(inn,0,4,2,11)!;
 expect([10,11,12,13,11].map(day=>remaining(next,0,day))).toEqual([4,0,0,4,0]);
 expect(remaining(next,1,11)).toBe(8); expect(next.stays[0]?.total).toBe(16);
 expect(reserve(next,0,1,2,10)).toBeNull();
 expect(reserve(next,0,4,1,13)).not.toBeNull();
});
it('verhindert Überbuchung und Bruchteile auch ohne Kalender',()=>{
 for(const qty of [-1,0,0.5,NaN,5])expect(reserve(inn,0,qty,1,null)).toBeNull();
 expect(remaining(reserve(inn,1,3,2,null)!,1,200)).toBe(5);
});
it('rabattiert nur die verknüpfte Zeile und fixiert den bezahlten Preis',()=>{
 const hotel={...inn,rule:{source:{page:'p',key:'s'},at:3,reduction:1,row:0}};
 const scale={...newScale('s'),value:3};
 const booked=reserve(hotel,0,4,1,8,scale)!;
 expect(quote(booked,1,scale)).toBe(5);expect(quote(booked,0,scale)).toBe(1);
 expect(quote(booked,0,{...scale,value:2})).toBe(2); expect(quote(booked,0)).toBe(2);expect(booked.stays[0]?.total).toBe(4);
});
