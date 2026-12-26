import test from 'node:test';
import assert from 'node:assert/strict';
import {newCutoffState,foldCutoff,cutoffIds,clearReplayHistory,makeCutoffReader,createManualHandler,CUTOFF_RECORD} from './index.mjs';
const source=(model)=>({kind:'model',provider:'p',model,replayState:{response:{kind:'pi-ai',version:2,api:'openai-responses',provider:'p',model},blocks:[{type:'reasoning',thinkingSignature:'placeholder'},{type:'text'}]}});
const msg=(id,model='A')=>({id,role:'assistant',source:source(model),content:[{type:'reasoning',text:'placeholder'},{type:'text',text:id}]});
const head=(seq,model,effort='low')=>({seq,type:'request/header',data:{header:{config:{provider:'p',model,reasoningEffort:effort}}}});
const sel=(seq,model,effort='low')=>({seq,type:'model/selection',data:{provider:'p',model,reasoningEffort:effort}});
const asst=(seq,m)=>({seq,type:'assistant/message',data:{message:m}});
const fakeSession=(id,events=[])=>({id,get seq(){return events.length},async readEvents(a,b){return events.slice(a,b)},deriveMessages(){return events.filter(e=>e.type==='assistant/message').map(e=>e.data.message)},events});
const ids=(state,rows)=>[...cutoffIds(state,rows)];
test('A to B to A does not resurrect original A state; fresh A remains',()=>{
 const a=msg('a'),b=msg('b','B'),fresh=msg('fresh');
 const e=[head(0,'A'),asst(1,a),sel(2,'B'),head(3,'B'),asst(4,b),sel(5,'A'),head(6,'A'),asst(7,fresh)];
 const state=foldCutoff(newCutoffState(),e,'S');
 assert.deepEqual(ids(state,[a,b,fresh]),['a','b']);
 const copy=clearReplayHistory({messages:[a,b,fresh]},cutoffIds(state,[a,b,fresh]));
 assert.equal(copy.messages[0].source.replayState,undefined);assert.equal(copy.messages[1].source.replayState,undefined);
 assert.equal(copy.messages[2],fresh);assert.ok(fresh.source.replayState);assert.ok(a.source.replayState);
});
test('A to B to A before any model generation still cuts old history',()=>{
 const a=msg('a');const state=foldCutoff(newCutoffState(),[head(0,'A'),asst(1,a),sel(2,'B'),sel(3,'A'),head(4,'A')],'S');
 assert.deepEqual(ids(state,[a]),['a']);
});
test('effort-only updates and auxiliary report events do not cut',()=>{
 const a=msg('a');const state=foldCutoff(newCutoffState(),[head(0,'A'),asst(1,a),sel(2,'A','high'),head(3,'A','high'),{seq:4,type:'plugin:timeline/report',data:{model:'B'}}],'S');
 assert.deepEqual(ids(state,[a]),[]);
});
test('pending selection ignores older in-flight header',()=>{
 const a=msg('a'),b=msg('b','B');const state=foldCutoff(newCutoffState(),[head(0,'A'),asst(1,a),sel(2,'B'),head(3,'A'),head(4,'B'),asst(5,b)],'S');
 assert.deepEqual(ids(state,[a,b]),['a']);assert.equal(state.route.model,'B');
});
test('manual event is same-session and durable reader recovers after restart',async()=>{
 const a=msg('a'),b=msg('b');const session=fakeSession('S',[head(0,'A'),asst(1,a),{seq:2,type:CUTOFF_RECORD,ignorable:true,data:{version:1,sessionId:'S',beforeSeq:2}},asst(3,b)]);
 const r=makeCutoffReader();assert.deepEqual(ids(await r(session),[a,b]),['a']);
 assert.deepEqual(ids(await makeCutoffReader()(session),[a,b]),['a']);
 const other=fakeSession('OTHER',session.events);assert.deepEqual(ids(await r(other),[a,b]),[]);
});
test('manual confirm owner only, missing confirm and cancel no-op, wrong session/busy rejected',async()=>{
 const a=msg('a'),session=fakeSession('S',[head(0,'A'),asst(1,a)]),agent={session,status:'idle'};
 let writes=0,flushes=0;
 const handler=createManualHandler({sessions:{get:id=>id==='S'?session:undefined,flush:async()=>{flushes++;return true}},agents:{get:id=>id==='S'?agent:undefined},appendRecord:async(s,type,data)=>{writes++;s.events.push({seq:s.seq,type,data,ignorable:true})},readCutoff:makeCutoffReader()});
 const owner={principal:{kind:'owner'}},viewer={principal:{kind:'viewer'}},signal=new AbortController().signal;
 assert.equal((await handler('confirm',{sessionId:'S',confirm:true},signal,viewer)).ok,false);
 assert.equal((await handler('cancel',{sessionId:'S',confirm:true},signal,owner)).ok,false);
 assert.equal((await handler('confirm',{sessionId:'S',confirm:false},signal,owner)).ok,false);
 assert.equal((await handler('confirm',{sessionId:'OTHER',confirm:true},signal,owner)).ok,false);
 agent.status='running';assert.equal((await handler('confirm',{sessionId:'S',confirm:true},signal,owner)).ok,false);
 assert.equal(writes,0);assert.equal(flushes,0);
 agent.status='idle';const result=await handler('confirm',{sessionId:'S',confirm:true},signal,owner);
 assert.deepEqual(result,{ok:true,value:{count:1}});assert.equal(writes,1);assert.equal(flushes,2);
 assert.ok(a.source.replayState);assert.deepEqual(ids(await makeCutoffReader()(session),[a]),['a']);
});
test('no persistence => no record',async()=>{
 const session=fakeSession('x'),agent={session,status:'idle'};let calls=0;
 const handler=createManualHandler({sessions:{get:()=>session,flush:async()=>false},agents:{get:()=>agent},appendRecord:async()=>{calls++},readCutoff:makeCutoffReader()});
 assert.equal((await handler('confirm',{sessionId:'x',confirm:true},new AbortController().signal,{principal:{kind:'owner'}})).ok,false);assert.equal(calls,0);
});
