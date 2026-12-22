// @vitest-environment jsdom
// @ts-nocheck
import { readTextTab } from '../src/import/textTab'
import { toScore } from '../src/import/song'
const show = (name, t) => { let o='## '+name+'\n'; try { const s = readTextTab(t); if(!s) o+='NULL'; else { o+= `title=${s.title}|${s.artist} tun=${s.tracks[0].tuning} capo=${s.tracks[0].capo} hints=${s.hints.slice(1)}\n`; o+= s.tracks[0].bars.map(b=>(b.marker?`[${b.marker}] `:'')+(b.repeatEnd?`x${b.repeatEnd} `:'')+b.beats.map(x=>(x.palmMute?'m':'')+(x.rest?'r':x.notes.map(n=>`${n.string+1}/${n.dead?'x':n.fret}${Object.keys(n).filter(k=>!['string','fret','dead'].includes(k)).map(k=>k[0]+k.slice(1,3)+(k==='bend'?JSON.stringify(n.bend):k==='slide'?n.slide:'')).join(',')}`).join('+'))).join(' ')).join('\n'); toScore(s,0)} } catch(e){o+='ERR '+e.message} console.log(o) }
const st = (a, l=['e','B','G','D','A','E'], sep='|') => l.map((n,i)=>n+sep+(a[i]??'').padEnd(Math.max(...a.filter(Boolean).map(x=>x.length)),'-')+'|').join('\n')

import { addTo } from '../src/import/song'
import { createScore } from '../src/core/model'
import { applyEdit } from '../src/core/edits'
import { effectiveTimeSig, readingOrder } from '../src/core/order'
import { mountApp } from '../src/ui/app'
import { readImport } from '../src/import/read'
import { readdirSync, readFileSync } from 'node:fs'
const good=st(['--3--5--','--1--'])
test('text', () => {
 const bad = st(['--3--5--','--7H8---','--------','--------','--------','-----3--'])
 show('H then good staves', 'Song\n\n'+[bad,good,good,good].join('\n\n'))
 show('bfull then good', [st(['','','--7bfull--','','','--5--']),good,good].join('\n\n'))
 show('good then low E with PM text', [good,st(['--3--5-----','','','','','--0-0-P.M.-'])].join('\n\n'))
 show('good then H', [good,bad,good].join('\n\n'))
 show('bend half', st(['','--7b1/2---5--','']))
 show('bends', st(['','--7b9--7b(9)--7b(9)r7--7b9r7--7br--7^9--7b8.5--7pb9--(7b9)--','']))
 for (const t of ['Eb Standard','E flat','Drop C#','Drop B','Drop A','D standard','Open D (DADF#AD)','C# Standard','Standard, capo 2','1/2 step down','Down half a step','Eb','E A D G B e','E, A, D, G, B, E.','(low to high) E A D G B E','all strings down 1/2 step'])
  show('tun '+t, 'Tuning: '+t+'\n'+good)
 show('heading forms', ['[Solo] (x2)','[Verse] 2x','[Intro - Clean]','{Intro}','-- Chorus --','Chorus (x2)','*Chorus*','Intro/Verse','[Riff 1 x2]'].map(h=>h+'\n'+good).join('\n\n'))
 show('capo in lyric/title', 'Song by X\nPlay without capo. 12 bars\n'+good)
 show('misaligned', 'e|--3--5--|--7--|\nB|--12--|-----|\nG|-------|-----|\nD|-------|-----|\nA|-------|-----|\nE|-------|-----|')
 show('6 staves no gap w/ numbers', '1|--3--5--|\n2|--------|\n3|--------|\n4|--------|\n5|--------|\n6|--------|')
 show('E1 labels', 'E1|--3--5--|\nB2|--------|\nG3|--------|\nD4|--------|\nA5|--------|\nE6|--------|')
 show('E: labels', 'E:--3--5--|\nB:--------|\nG:--------|\nD:--------|\nA:--------|\nE:--------|')
 show('[ labels', 'e[--3--5--]\nB[--------]\nG[--------]\nD[--------]\nA[--------]\nE[--------]')
 show('no labels dashes only', '---3--5---\n----------\n----------\n----------\n----------\n----------')
 show('underscore', 'e|__3__5__|\nB|________|\nG|________|\nD|________|\nA|________|\nE|________|')
 show('H.H', st(['--5--(hold)--','--']))
 show('= tie', st(['--5==--7--']))
 show('% bar', 'e|--3--5--|---%---|\nB|--------|-------|\nG|--------|-------|\nD|--------|-------|\nA|--------|-------|\nE|--------|-------|')
})
test('meter', () => {
  let s=createScore(); s=applyEdit(s,{type:'addSection',name:'B',at:1}); 
  const six={title:'',artist:'',keySignature:0,hints:[],tracks:[{name:'g',tuning:s.tuning.map(x=>x-5),capo:3,drums:false,leftOut:new Set(),bars:[{time:{num:6,den:8},beats:[]}]}]}
  const imp=toScore(six,0), both=addTo(s,imp.score,s.songOrder[0].id)
  const meters=x=>readingOrder(x).map((r,i)=>x.sections.find(q=>q.id===r.sectionId).name+':'+effectiveTimeSig(x,i).num+'/'+effectiveTimeSig(x,i).den).join(' ')
  console.log('METER before',meters(s),'after',meters(both),'tuning',both.tuning,'capo',both.capo,'notes',imp.notes)
})
test('endings', async () => {
  const bar=(f,o={})=>({time:{num:4,den:4},beats:[{duration:{value:1,dots:0},rest:false,notes:[{string:0,fret:f}]}],...o})
  const heard=bars=>{const {score}=toScore({title:'',artist:'',keySignature:0,hints:[],tracks:[{name:'',tuning:[64,59,55,50,45,40],capo:0,drums:false,leftOut:new Set(),bars}]},0);return score.songOrder.flatMap(p=>Array.from({length:p.repeat},()=>score.sections.find(s=>s.id===p.sectionId).measureIds).flat()).map(id=>score.measures.find(m=>m.id===id).voices[0].beats[0].notes[0].fret).join(' ')}
  console.log('ENDING 2bar sign on first only:',heard([bar(1,{repeatStart:true}),bar(2,{endings:[1]}),bar(3,{repeatEnd:2}),bar(4,{endings:[2]}),bar(5)]))
  console.log('ENDING 2bar both:',heard([bar(1,{repeatStart:true}),bar(2,{endings:[1]}),bar(3,{endings:[1],repeatEnd:2}),bar(4,{endings:[2]}),bar(5)]))
  const R='.superpowers/gp-samples/'
  for (const d of ['alphaTab/guitarpro3','alphaTab/guitarpro4','alphaTab/guitarpro5','PyGuitarPro/tests','alphaTab/guitarpro6','alphaTab/guitarpro7','alphaTab/guitarpro8','alphaTab/conversion']) for (const f of readdirSync(R+d).filter(f=>/\.gp/.test(f))) { let s; try{s=await readImport(new Uint8Array(readFileSync(R+d+'/'+f)))}catch{continue}
    const t=s.tracks.find(t=>t.bars.length); if(t?.bars.some(b=>b.endings)) console.log(d,f,t.bars.map((b,i)=>(b.repeatStart?'|:':'')+(i+1)+(b.endings?`[${b.endings}]`:'')+(b.repeatEnd?`:|x${b.repeatEnd}`:'')).join(' ')) }
})
test('keys', async () => {
  localStorage.clear(); const root=document.createElement('div'); document.body.append(root)
  let clicked=0
  const app=mountApp(root,{})
  root.querySelector('[data-op="import"]').click()
  const b=root.querySelector('.import [data-action="file"]')
  const before=JSON.stringify(app.store.get())
  for (const k of ['7','Enter',' ','Tab','Backspace','ArrowRight']) { const e=new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}); b.focus(); b.dispatchEvent(e); console.log('KEY',JSON.stringify(k),'prevented',e.defaultPrevented,'changed',JSON.stringify(app.store.get())!==before) }
  app.destroy()
})
