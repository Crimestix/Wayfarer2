// @vitest-environment jsdom
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import {it,expect} from 'vitest';
import {Column,Columns,Smart,convertTable} from './Blocks';
import {filterSlash,slashItems} from './commands';
const items=slashItems(async()=> 'bild');
function create(){return new Editor({extensions:[StarterKit,TableKit,Smart,Columns,Column]})}
it('findet Kurzformen und exakte Namen zuerst',()=>{
 for(const [q,label] of [['haltung','Skala'],['gasthaus','Unterkunft'],['steckbrief','Felder'],['zähler','Meter'],['spalten','Spalten'],['quelle','Einbetten']] as const)
 expect(filterSlash(items,q)[0]?.title).toBe(label);
});
it('speichert Spalten, beide Feldtypen und Quellen nach erneutem Laden',()=>{
 for(const q of ['spalten','felder','meter','einbetten']){
 const e=create();filterSlash(items,q)[0]!.run(e,{from:1,to:1});
 expect(e.state.doc.firstChild?.type.name).toBe(q==='spalten'?'wwColumns':'wwBlock');
 const saved=e.getHTML(); e.state.doc.check();const json=e.getJSON();e.commands.setContent(json);expect(e.getJSON()).toEqual(json);e.commands.setContent(saved);expect(e.state.doc.firstChild?.type.name).toBe(json.content?.[0]?.type);e.destroy();
 }
});
it('wandelt nur die gewählte Tabelle um und bewahrt das Original',()=>{
 const e=create();filterSlash(items,'gasthaus')[0]!.run(e,{from:1,to:1});
 e.commands.setTextSelection(4);const original=e.getJSON();expect(convertTable(e)).toBe(true);
 expect(e.state.doc.firstChild?.attrs.data.inn.original).toEqual(original.content?.[0]);e.state.doc.check();e.destroy();
});
