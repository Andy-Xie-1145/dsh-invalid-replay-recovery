import test from 'node:test';
import assert from 'node:assert/strict';
import {matchesFailure,clearReplayHistory,recoverStream,apply} from './index.mjs';
const finishError=(message='invalid_request_error',status=400)=>({type:'finish',reason:{kind:'error',failure:{code:'INVALID_REQUEST',message,status}}});
const success={type:'finish',reason:{kind:'stop'}};
const blockStart={type:'block-start',index:0,blockType:'text'};
const fakeSignature='synthetic_only';
function asst(id,provider='openai',model='gpt-synthetic',api='openai-responses',toolId='call_good|fc_old') {
 return {id,role:'assistant',source:{kind:'model',provider,model,replayState:{response:{kind:'pi-ai',version:2,provider,model,api},blocks:[{type:'reasoning',thinkingSignature:fakeSignature},{type:'text',textSignature:'synthetic'},{type:'tool-call',thoughtSignature:'synthetic'}]}},content:[{type:'reasoning',text:'synthetic placeholder'},{type:'text',text:'normal answer',textSignature:'synthetic'},{type:'tool-call',id:toolId,name:'fixture',arguments:'{}',thoughtSignature:'synthetic'}]};
}
const toolResult=(id='call_good|fc_old')=>({id:'answer-to-'+id,role:'tool',source:{kind:'tool',callId:id},toolCallId:id,content:[{type:'text',text:'actual result'}]});
const user={role:'user',id:'user-id',source:{kind:'user'},content:[{type:'text',text:'ordinary request'}]};
function freeze(x){if(x && typeof x==='object'&&!Object.isFrozen(x)){for(const v of Object.values(x))freeze(v);Object.freeze(x)}return x}
function options(extra={}) {return freeze({provider:'openai',model:'gpt-synthetic',messages:[user,asst('a'),toolResult(),asst('old','other','old-model','openai-completions','other-id'),toolResult('other-id')],tools:[],...extra})}
async function* stream(items){yield* items}
async function collect(source){const out=[];for await(const c of source)out.push(c);return out}
async function perform(request,first,second=[success]) {
 let calls=0,clean;const before=JSON.stringify(request);
 const out=await collect(recoverStream(request,()=>stream(first),r=>{calls++;clean=r;return stream(second)}));
 assert.equal(JSON.stringify(request),before);
 return {calls,clean,out};
}
test('wrapped case-insensitive marker',()=>{assert.equal(matchesFailure({code:'INVALID_REQUEST',message:'Gateway: { "error": { "type": "INVALID_REQUEST_ERROR" }}',status:400}),true)});
test('ciphertext mismatch without exact error type',()=>{assert.equal(matchesFailure({code:'INVALID_REQUEST',message:'wrapped encrypted content for item [synthetic] could not be verified. Reason: encrypted content item_id did not match the target item id.',status:400}),true)});
test('nested escaped JSON and alternate underscore',()=>{assert.equal(matchesFailure({code:'INVALID_REQUEST',message:JSON.stringify({body:JSON.stringify({error:{message:'Encrypted_Content item_id did not match'}})})}),true)});
test('ordinary errors and auth/status mismatch do not retry',()=>{for(const f of [{code:'INVALID_REQUEST',message:'ordinary invalid request',status:400},{code:'AUTH',message:'invalid_request_error',status:401},{code:'RATE_LIMIT',message:'invalid_request_error',status:429},{code:'INVALID_REQUEST',message:'encrypted content elsewhere'},{}])assert.equal(matchesFailure(f),false)});
test('all histories clean, tool result correlation preserved',()=>{let original=options(),clean=clearReplayHistory(original);assert.equal(clean.messages.length,original.messages.length);assert.equal(clean.messages[0],user);for(const m of clean.messages.filter(m=>m.role==='assistant')){assert.equal(m.source.replayState,undefined);assert.equal(m.content.some(b=>b.type==='reasoning'),false);assert.equal(m.content[0].text,'normal answer');assert.equal(m.content[0].textSignature,undefined);assert.equal(m.content[1].thoughtSignature,undefined)}assert.equal(clean.messages[1].content[1].id,'call_good');assert.equal(clean.messages[2].toolCallId,'call_good');assert.equal(clean.messages[2].source.callId,'call_good');assert.equal(clean.messages[2].content[0].text,'actual result');assert.equal(clean.messages[3].content[1].id,'other-id');assert.equal(original.messages[1].source.replayState.blocks[0].thinkingSignature,fakeSignature)});
test('one retry only for pre-output invalid error',async()=>{let r=await perform(options(),[finishError()]);assert.equal(r.calls,1);assert.deepEqual(r.out,[success]);assert.ok(Object.isFrozen(r.clean));assert.ok(Object.isFrozen(r.clean.messages[1].content))});
test('second failure returned unchanged',async()=>{let e=finishError('second invalid_request_error'),r=await perform(options(),[finishError()],[e]);assert.equal(r.calls,1);assert.deepEqual(r.out,[e])});
test('success untouched',async()=>{let r=await perform(options(),[blockStart,success]);assert.equal(r.calls,0);assert.deepEqual(r.out,[blockStart,success])});
test('ordinary HTTP400 untouched',async()=>{let e=finishError('ordinary bad body'),r=await perform(options(),[e]);assert.equal(r.calls,0);assert.deepEqual(r.out,[e])});
test('no matching native Responses history untouched',async()=>{for(const r of [options({model:'different'}),options({messages:[user,asst('c','openai','gpt-synthetic','openai-completions')]}),options({purpose:'title'})])assert.equal((await perform(r,[finishError()])).calls,0)});
test('partial tool, text, reasoning or usage forbids retry',async()=>{for(const c of [blockStart,{type:'text-delta',index:0,text:'visible'}, {type:'tool-call-delta',index:0,id:'t',argumentsDelta:'{'},{type:'reasoning-delta',index:0,text:'placeholder'},{type:'usage',usage:{input:1}}]){const e=finishError();let r=await perform(options(),[c,e]);assert.equal(r.calls,0);assert.deepEqual(r.out,[c,e])}});
test('collision in remapped tool IDs refuses retry',async()=>{const r=options({messages:[user,asst('x','openai','gpt-synthetic','openai-responses','same|fc_x'),toolResult('same|fc_x'),asst('y','openai','gpt-synthetic','openai-responses','same|fc_y'),toolResult('same|fc_y')]});assert.equal(clearReplayHistory(r),null);assert.equal((await perform(r,[finishError()])).calls,0)});
test('mismatched tool-source id refuses retry',async()=>{const bad={...toolResult(),source:{kind:'tool',callId:'wrong'}};assert.equal(clearReplayHistory(options({messages:[user,asst('a'),bad]})),null)});
test('reasoning-only assistant message omitted from copy',()=>{const a=asst('only');a.content=[{type:'reasoning',text:'placeholder'}];a.source.replayState.blocks=[{type:'reasoning',thinkingSignature:fakeSignature}];assert.equal(clearReplayHistory(options({messages:[user,a]})).messages.length,1)});
test('malformed stream after finish does not recover',async()=>{const e=finishError();let r=await perform(options(),[e,blockStart,success]);assert.equal(r.calls,0);assert.deepEqual(r.out,[e,blockStart,success])});
test('disposed plugin does not recover',async()=>{let calls=0;await collect(recoverStream(options(),()=>stream([finishError()]),()=>{calls++;return stream([success])},{isDisposed:()=>true}));assert.equal(calls,0)});
test('synthetic Cordis-shaped recursion and bounded agent retry',async()=>{
 const hooks={};let calls=0,accepted=0;
 const llm={stream(o){return hooks['llm/stream'].call(llm,o,()=>{calls++;return stream([finishError()])})}};
 apply({on(name,fn){hooks[name]=fn},effect(){}});
 const signal=new AbortController().signal;const request={...options(),signal};
 const output=await collect(llm.stream(request));assert.equal(calls,2);assert.equal(output.length,1);
 assert.equal(await hooks['agent/request-finish']({signal,config:{provider:'openai'},reason:{kind:'error'}},()=>{accepted++;return {kind:'retry'}}),undefined);assert.equal(accepted,0);
 assert.deepEqual(await hooks['agent/request-finish']({signal,config:{provider:'openai'},reason:{kind:'error'}},()=>{accepted++;return {kind:'retry'}}),{kind:'retry'});assert.equal(accepted,1);
});
