import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {makeCutoffReader,createManualHandler,CUTOFF_RECORD,cutoffIds,appendHostPluginRecord,apply,CHANNEL} from './index.mjs';
const anchor=process.argv[2]; if(!anchor)throw new Error('Supply absolute DSH host app/package.json or lib/bin.js');
const req=createRequire(resolve(anchor));
const from=async name=>import(pathToFileURL(req.resolve(name)).href);
const [sessionPkg,storePkg,dataPkg,agentPkg]=await Promise.all(['@deepseek-ai/dsh-session','@deepseek-ai/dsh-session-store','@deepseek-ai/dsh-session-data','@deepseek-ai/dsh-agent'].map(from));
const id=sessionPkg.SessionId('invalid-replay-native-fixture');
const log=sessionPkg.checkSessionLog(id,sessionPkg.buildSessionHeader(id),undefined,undefined,'snapshot');
const session=storePkg.Session.fromData(new dataPkg.ArraySessionData(log,{}),{mode:'create'});
let projected={lastUsed:null,pending:null};
const model=new agentPkg.AgentModel(()=>projected,session,{provider:'fixture-openai',model:'A'});
const select=next=>{model.select(next);const event=session.eventAt(session.seq-1);projected=agentPkg.modelSelectionProjectionDefinition.apply(projected,event);};
select({provider:'fixture-openai',model:'A'});
select({provider:'fixture-openai',model:'B'});
select({provider:'fixture-openai',model:'A'});
const reader=makeCutoffReader();
const switched=await reader(session);
assert.equal(switched.cutoff,2);
assert.equal(switched.route.model,'A');
const ownAgent={session,status:'idle'}, beforeSeq=session.seq;
// The plugin is loaded from its independent source directory, exactly as linked installation.
// Show what the former direct dynamic import would resolve; it must not be trusted blindly.
let oldResolution='missing';
try{const direct=await import('@deepseek-ai/dsh-session-store');oldResolution=session instanceof direct.Session?'same-host':'different-module';}catch(e){oldResolution=e.code??'unresolvable';}
let handler;const scope={sessions:{get:id=>id===session.id?session:undefined,flush:async()=>true},agents:{get:id=>id===session.id?ownAgent:undefined},connection:{rpc:{handle:(channel,fn)=>{assert.equal(channel,CHANNEL);handler=fn;}}},effect:()=>{}};
process.argv[1]=resolve(anchor);
apply({inject:(_deps,fn)=>fn(scope),on:()=>{},effect:()=>{}});
assert.equal(typeof handler,'function');
const result=await handler('confirm',{sessionId:id,confirm:true},new AbortController().signal,{principal:{kind:'owner'}});
assert.deepEqual(result,{ok:true,value:{count:0}});
const persisted=storePkg.pluginRecordOf((await session.readEvents(beforeSeq))[0]);
assert.equal(persisted.type,CUTOFF_RECORD);assert.equal(persisted.data.beforeSeq,beforeSeq);
assert.equal((await makeCutoffReader()(session)).cutoff,beforeSeq);
console.log(JSON.stringify({realSessionStore:true,oldResolution,productionRpcRegistration:true,realAgentModelSelect:true,actualIgnorablePluginRecord:true,reconstructedCutoff:true,success:true,persistence:'array-backed only; no disk or live profile'}));
