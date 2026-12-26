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
