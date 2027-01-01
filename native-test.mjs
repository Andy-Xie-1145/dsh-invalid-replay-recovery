import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import * as recovery from './index.mjs';
if(!process.argv[2])throw new Error('Supply DSH host package.json path');
const anchor=resolve(process.argv[2]);
const req=createRequire(anchor);
const {Context}=await import(pathToFileURL(req.resolve('@deepseek-ai/cordis')).href);
const llm=await import(pathToFileURL(req.resolve('@deepseek-ai/dsh-llm')).href);
const ctx=new Context();
await ctx.plugin(llm.default);
let calls=0, observed=[];
class Mock extends llm.LlmAdapter {
 async *stream(o){
  calls++; observed.push(o);
  if(calls===1) yield {type:'finish',reason:{kind:'error',failure:{code:'INVALID_REQUEST',status:400,message:'gateway: invalid_request_error'}}};
  else yield {type:'finish',reason:{kind:'stop'}};
 }
}
ctx.llm.registerAdapter(['fixture-openai'],new Mock());
let downstreamRetries=0;
ctx.on('agent/request-finish',async (_event,_next)=>{downstreamRetries++;return {kind:'retry'};});
await ctx.plugin(recovery);
const provider='fixture-openai',model='gpt-fixture';
const prev={id:'synthetic-message',role:'assistant',source:{kind:'model',provider,model,replayState:{response:{kind:'pi-ai',version:2,provider,model,api:'openai-responses'},blocks:[{type:'reasoning',thinkingSignature:'synthetic-test-marker'},{type:'text'}]}},content:[{type:'reasoning',text:'synthetic placeholder'},{type:'text',text:'normal history'}]};
const request=Object.freeze({provider,model,messages:Object.freeze([Object.freeze(prev)]),signal:new AbortController().signal});
const outputs=[];
for await(const chunk of ctx.llm.stream(request)) outputs.push(chunk);
assert.equal(calls,2);assert.equal(observed[0].messages[0].source.replayState.response.api,'openai-responses');
assert.equal(observed[1].messages[0].source.replayState,undefined);
assert.deepEqual(observed[1].messages[0].content,[{type:'text',text:'normal history'}]);
assert.equal(outputs.length,1);assert.equal(outputs[0].reason.kind,'stop');assert.ok(request.messages[0].source.replayState);
console.log(JSON.stringify({realCordis:true,realLlmRuntime:true,syntheticAdapterCalls:calls,success:true}));
// 0.4.0 agent-loop uses the one-shot prepared-call entry and request-finish waterfall.
calls=0; observed=[];
const prepared=await ctx.llm.prepareCall({provider,model},request.signal);
const preparedRequest=Object.freeze({...prepared.config,messages:request.messages,signal:request.signal});
const preparedOutput=[];
for await (const chunk of prepared.stream(preparedRequest)) preparedOutput.push(chunk);
assert.equal(calls,2);
assert.equal(observed[1].messages[0].source.replayState,undefined);
assert.equal(preparedOutput[0].reason.kind,'stop');

// Host-level waterfall terminates an exhausted replay recovery before native always retry.
class Fails extends llm.LlmAdapter {
 async *stream(){yield {type:'finish',reason:{kind:'error',failure:{code:'INVALID_REQUEST',status:400,message:'invalid_request_error'}}};}
}
ctx.llm.registerAdapter(['fixture-exhausted'],new Fails());
const badProvider='fixture-exhausted';
const badPrev={...prev,source:{...prev.source,provider:badProvider,replayState:{...prev.source.replayState,response:{...prev.source.replayState.response,provider:badProvider}}}};
const badSignal=new AbortController().signal;
const badRequest={provider:badProvider,model,messages:[badPrev],signal:badSignal};
for await (const _ of ctx.llm.stream(badRequest)) {}
let defaultRetries=0;
const payload={signal:badSignal,config:{provider:badProvider,model},reason:{kind:'error',failure:{code:'INVALID_REQUEST'}}};
const blocked=await ctx.waterfall(ctx,'agent/request-finish',payload,async()=>{defaultRetries++;return {kind:'retry'}});
assert.equal(blocked,undefined);
assert.equal(defaultRetries,0);assert.equal(downstreamRetries,0);
const unrelated=await ctx.waterfall(ctx,'agent/request-finish',{...payload,signal:new AbortController().signal},async()=>{defaultRetries++;return {kind:'retry'}});
assert.equal(unrelated.kind,'retry');assert.equal(defaultRetries,0);assert.equal(downstreamRetries,1);
console.log(JSON.stringify({preparedCall:true,realCordisRequestFinishWaterfall:true,exhaustedRetryBlocked:true}));