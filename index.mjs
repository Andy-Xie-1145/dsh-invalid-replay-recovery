// Standalone DSH 0.4.0-rc.2 plugin. No network/file operations or model tools.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { isAbsolute } from 'node:path';
export const name = 'invalid-replay-recovery';
export const inject = ['llm'];
const RESPONSES_APIS = new Set(['openai-responses', 'openai-codex-responses', 'azure-openai-responses']);
const ERROR_KEYS = new Set(['code','type','message','error','errors','cause','details','response','body','data','reason']);
const MARKER_KEYS = ['thinkingSignature','thoughtSignature','textSignature','reasoning_details','reasoning_opaque','encrypted_content','encryptedContent','redacted','namespace','item_id','itemId','phase'];
function record(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
function replay(message) {
  const value = message?.source?.replayState;
  const response = value?.response;
  return record(response) && response.kind === 'pi-ai' && response.version === 2 && RESPONSES_APIS.has(response.api) &&
    response.provider === message.source.provider && response.model === message.source.model
    ? value : undefined;
}
// Read error information only; never read historical reasoning text or decrypt ciphertext.
export function matchesFailure(failure) {
  if (!record(failure)) return false;
  if (failure.status !== undefined && failure.status !== 400) return false;
  if (['AUTH','ABORTED','RATE_LIMIT','QUOTA','ACCOUNT_QUOTA'].includes(failure.code)) return false;
  const seen = new Set(), queue = [[failure,0]], strings = [];
  let remaining = 65536;
  while (queue.length && seen.size < 80 && remaining > 0) {
    const [value,depth] = queue.shift();
    if (typeof value === 'string') {
      const bounded = value.slice(0,remaining);
      remaining -= bounded.length;
      strings.push(bounded);
      if (depth < 6 && /^[\s]*[{"[]/.test(bounded)) {
        try { queue.push([JSON.parse(bounded),depth+1]); } catch {}
      }
    } else if (value && typeof value === 'object' && depth < 6 && !seen.has(value)) {
      seen.add(value);
      if (Array.isArray(value)) for (const v of value.slice(0,20)) queue.push([v,depth+1]);
      else for (const key of ERROR_KEYS) {
        const desc = Object.getOwnPropertyDescriptor(value,key);
        if (desc && Object.hasOwn(desc,'value')) queue.push([desc.value,depth+1]);
      }
    }
  }
  const text = strings.join('\n');
  return /invalid_request_error/i.test(text) ||
    (/encrypted[\s_-]*content/i.test(text) && /could\s+not\s+be\s+verified|(?:item[\s_-]*id|item\s+identifier)[\s\S]{0,160}(?:did\s+not\s+match|does\s+not\s+match|mismatch)/i.test(text));
}
function hasReplayRisk(options) {
  if (!record(options) || typeof options.provider !== 'string' || typeof options.model !== 'string' ||
      !Array.isArray(options.messages) || options.purpose !== undefined) return false;
  return options.messages.some(m => {
    if (m?.role !== 'assistant' || m.source?.provider !== options.provider || m.source?.model !== options.model) return false;
    const data = replay(m);
    return data !== undefined && Array.isArray(data.blocks) &&
      data.blocks.some(b => b?.type === 'reasoning' && typeof b.thinkingSignature === 'string' && b.thinkingSignature.length > 0);
  });
}
function cleanBlock(block) {
  // Canonical DSH blocks contain no adapter state. Also tolerate known legacy fields.
  const out = {...block};
  for (const key of MARKER_KEYS) delete out[key];
  return out;
}
// The original immutable Session history is never changed. IDs joining tool calls
// to tool results are preserved; only the optional Responses item-id suffix is detached.
export function clearReplayHistory(options, selectedIds = null) {
  const selected = message => selectedIds === null || selectedIds.has(message.id);
  const replacements = new Map(), reverse = new Map();
  for (const message of options.messages) {
    if (message?.role !== 'assistant') continue;
    if (!Array.isArray(message.content) || !record(message.source)) return null;
    for (const block of message.content) {
      if (block?.type !== 'tool-call') continue;
      if (typeof block.id !== 'string' || !block.id) return null;
      let id = block.id;
      if (selected(message) && replay(message)) {
        const parts = id.split('|');
        if (parts.length === 2 && parts[0] && /^(fc_|ctc_)/.test(parts[1])) id = parts[0];
      }
      if (reverse.has(id) && reverse.get(id) !== block.id) return null;
      if (replacements.has(block.id) && replacements.get(block.id) !== id) return null;
      reverse.set(id,block.id); replacements.set(block.id,id);
    }
  }
  const messages = [];
  for (const message of options.messages) {
    if (message?.role === 'assistant' && selected(message)) {
      const blocks = [];
      for (const block of message.content) {
        if (!record(block)) return null;
        if (block.type === 'reasoning' || block.type === 'thinking') continue;
        if (block.type === 'text' || block.type === 'tool-call') {
          const clean = cleanBlock(block);
          if (block.type === 'tool-call') clean.id = replacements.get(block.id);
          blocks.push(clean);
        } else blocks.push(block);
      }
      const clean = cleanBlock(message);
      clean.content = blocks;
      clean.source = {kind:'model',provider:message.source.provider,model:message.source.model};
      // Empty, pure-reasoning assistant entries need not be sent; retain ordinary text/tools unchanged.
      if (blocks.length) messages.push(clean);
    } else if (message?.role === 'tool' && replacements.has(message.toolCallId) && replacements.get(message.toolCallId)!==message.toolCallId) {
      if (!record(message.source) || message.source.kind !== 'tool' || message.source.callId !== message.toolCallId) return null;
      const id = replacements.get(message.toolCallId);
      messages.push({...message,toolCallId:id,source:{...message.source,callId:id}});
    } else messages.push(message);
  }
  return {...options,messages};
}
function sealRequest(original,clean) {
  if (!Object.isFrozen(original)) return clean;
  // Freeze only new containers and new blocks; never freeze caller-owned objects.
  for (const message of clean.messages) {
    if (original.messages.includes(message)) continue;
    if (message.role === 'assistant') {
      for (const block of message.content) if (!Object.isFrozen(block) && ['text','tool-call'].includes(block.type)) Object.freeze(block);
      Object.freeze(message.content);
    }
    Object.freeze(message.source);
    Object.freeze(message);
  }
  Object.freeze(clean.messages);
  return Object.freeze(clean);
}
// Forward success or partial output immediately. A terminal pre-output rejection
// is the only safe retry point. A second failure is surfaced, not recovered again.
export async function* recoverStream(options,next,retry,{onExhausted=()=>{},isDisposed=()=>false}={}) {
  const eligible = hasReplayRisk(options) && !options.signal?.aborted && !isDisposed();
  let emitted = false, terminal;
  for await (const chunk of next()) {
    if (terminal) {
      // A malformed stream emitted after finish: original output only, no automatic recovery.
      yield terminal; terminal = undefined; emitted = true;
    }
    if (chunk?.type === 'finish') terminal = chunk;
    else { emitted = true; yield chunk; }
  }
  if (!terminal) return;
  const failure = terminal.reason?.kind === 'error' ? terminal.reason.failure : undefined;
  if (!eligible || !matchesFailure(failure) || options.signal?.aborted || isDisposed()) { yield terminal; return; }
  if (emitted) { onExhausted(); yield terminal; return; }
  const clean = clearReplayHistory(options);
  if (clean === null) { onExhausted(); yield terminal; return; }
  // Preserve request controls, signal, identity, tool declarations, and ordinary history.
  // No usage or output from the first attempt was observed; provider-side billing may still exist.
  let retryTerminal;
  for await (const chunk of retry(sealRequest(options,clean))) {
    if (chunk?.type === 'finish') retryTerminal = chunk;
    if (chunk?.type === 'finish' && chunk.reason?.kind === 'error') onExhausted();
    yield chunk;
  }
  if (!retryTerminal) onExhausted();
}
// Fold the official, durable model/selection and request/header events; do not
// infer a switch from auxiliary LLM calls. No private or opaque reasoning is read.
export const CUTOFF_RECORD = 'plugin:dsh-invalid-replay-recovery/cutoff';
export function newCutoffState() { return {cursor:0,route:null,pending:null,cutoff:-1,assistants:new Map()}; }
const validRoute = value => record(value) && typeof value.provider === 'string' && value.provider &&
  typeof value.model === 'string' && value.model;
const sameRoute = (a,b) => a !== null && b !== null && a.provider===b.provider && a.model===b.model;
const routeOf = a => ({provider:a.provider,model:a.model});
export function foldCutoff(state,events,sessionId) {
  for (const event of events) {
    if (!Number.isSafeInteger(event.seq) || event.seq<state.cursor) continue;
    if (event.type==='assistant/message' && typeof event.data?.message?.id==='string') {
      if (!state.assistants.has(event.data.message.id)) state.assistants.set(event.data.message.id,event.seq);
    }
    if (event.type==='model/selection' && validRoute(event.data)) {
      const next=routeOf(event.data);
      if (state.route && !sameRoute(state.route,next)) state.cutoff=Math.max(state.cutoff,event.seq);
      state.route=next;
      state.pending=next;
    } else if (event.type==='request/header' && validRoute(event.data?.header?.config)) {
      const next=routeOf(event.data.header.config);
      if (state.pending) {
        // An in-flight request may still publish its old header after a selection.
        // Only the newly selected route retires that pending choice.
        if (sameRoute(state.pending,next)) {state.route=next;state.pending=null;}
      } else {
        if (state.route && !sameRoute(state.route,next)) state.cutoff=Math.max(state.cutoff,event.seq);
        state.route=next;
      }
    } else if (event.type===CUTOFF_RECORD && event.ignorable===true && event.data?.version===1 &&
      event.data.sessionId===sessionId && Number.isSafeInteger(event.data.beforeSeq) &&
      event.data.beforeSeq>=0 && event.data.beforeSeq<=event.seq) {
      state.cutoff=Math.max(state.cutoff,event.data.beforeSeq);
    }
    state.cursor=event.seq+1;
  }
  return state;
}
export function cutoffIds(state,messages) {
  return new Set(messages.filter(m=>m?.role==='assistant' && state.assistants.has(m.id) &&
    state.assistants.get(m.id)<state.cutoff).map(m=>m.id));
}
export function makeCutoffReader() {
  const cache=new WeakMap(), pending=new WeakMap();
  const read = session=>{
    const current=pending.get(session);
    if(current) return current.then(()=>read(session));
    const state=cache.get(session)??newCutoffState();
    const end=session.seq;
    if(state.cursor>=end) return Promise.resolve(state);
    const operation=(async()=>{
      // Bounded chunks; never materialize or stringify the full session.
      while(state.cursor<end){
        const start=state.cursor, limit=Math.min(end,start+256);
        const events=await session.readEvents(start,limit);
        if(events.length!==limit-start)throw new Error('Incomplete Session event read');
        foldCutoff(state,events,session.id);
        if(state.cursor!==limit) throw new Error('Invalid Session sequence');
      }
      cache.set(session,state);
      return state;
    })();
    pending.set(session,operation);
    void operation.then(()=>pending.delete(session),()=>{pending.delete(session);cache.delete(session);});
    return operation;
  };
  return read;
}
// Linked plugins resolve from their source directory, not the DSH host's pnpm tree.
// Prefer the official host's base/session-store path; only use a module owning this Session instance.
export async function appendHostPluginRecord(session,type,data,entry=process.argv[1]) {
  const spec='@deepseek-ai/dsh-session-store';
  const candidates=new Set();
  const add=(req)=>{try{candidates.add(req.resolve(spec));}catch{}};
  const local=createRequire(import.meta.url);
  if(typeof entry==='string' && isAbsolute(entry)){
    const host=createRequire(entry);
    for(const name of ['@deepseek-ai/dsh-base','@deepseek-ai/dsh-sdk-minimal']){
      try{add(createRequire(host.resolve(name)));}catch{}
    }
    add(host);
  }
  add(local);
  for(const file of candidates){
    let mod;
    try{mod=await import(pathToFileURL(file).href);}catch{continue;}
    if(typeof mod.Session!=='function' || !(session instanceof mod.Session) || typeof mod.appendPluginRecord!=='function')continue;
    // Call exactly once. Never retry an append if the real host throws.
    return mod.appendPluginRecord(session,type,data);
  }
  throw new Error('Host session-store resolution unavailable or incompatible.');
}
export const CHANNEL='/invalid-replay-recovery';
export function createManualHandler({sessions,agents,appendRecord,readCutoff}) {
  const pending=new WeakSet();
  const error=(code,message)=>({ok:false,error:{code,message,details:{}}});
  return async (method,payload,signal,peer)=>{
    if(peer?.principal?.kind!=='owner')return error('replay/forbidden','Owner access required.');
    if(method!=='confirm' || !record(payload) || Object.keys(payload).length!==2 ||
      payload.confirm!==true || typeof payload.sessionId!=='string' || !payload.sessionId || payload.sessionId.length>256)
      return error('replay/invalid','Confirmation required.');
    const agent=agents.get(payload.sessionId),session=sessions.get(payload.sessionId);
    if(!session || !agent || agent.session!==session || agent.status!=='idle')return error('replay/unavailable','Open an idle conversation first.');
    if(pending.has(session))return error('replay/busy','A cleanup is already being saved.');
    pending.add(session);
    try{
      signal?.throwIfAborted();
      if(!(await sessions.flush(session)))return error('replay/persistence','Session persistence unavailable.');
      signal?.throwIfAborted();
      if(sessions.get(session.id)!==session || agents.get(session.id)!==agent || agent.status!=='idle')
        return error('replay/unavailable','Session is no longer idle.');
      const beforeSeq=session.seq;
      const messages=session.deriveMessages();
      const count=messages.filter(message=>message.role==='assistant' && message.source?.replayState!==undefined).length;
      await appendRecord(session,CUTOFF_RECORD,{version:1,sessionId:session.id,beforeSeq});
      if(!(await sessions.flush(session)))return error('replay/persistence','Cleanup was not durably confirmed; reopen to check.');
      await readCutoff(session);
      return {ok:true,value:{count}};
    }catch{
      return error('replay/failed','Cleanup could not be confirmed. Reopen and check the session.');
    }finally{pending.delete(session);}
  };
}
export function apply(ctx) {
  let disposed = false;
  const retried = new WeakSet(), cutoffApplied = new WeakSet(), exhausted = new WeakMap();
  const readCutoff=makeCutoffReader();
  let sessionFor=()=>undefined;
  if(typeof ctx.inject === 'function') ctx.inject(['sessions'],scope=>{
    sessionFor=id=>scope.sessions.get(id);
    scope.effect(()=>()=>{sessionFor=()=>undefined;},'replay session access');
  });
  if(typeof ctx.inject === 'function') ctx.inject(['sessions','agents','connection','webServer'],scope=>{
    const handler=createManualHandler({sessions:scope.sessions,agents:scope.agents,readCutoff,
      appendRecord:appendHostPluginRecord});
    scope.connection.rpc.handle(CHANNEL,handler);
  });
  ctx.on('llm/stream', function(options,next) {
    if (retried.has(options)) return next();
    const signal = options.signal;
    // Agent turns may use one signal across multiple steps; new streams reset the previous terminal marker.
    if (signal && options.purpose === undefined) exhausted.delete(signal);
    const runtime=this;
    const recover=()=>recoverStream(options,next,clean=>{
      retried.add(clean);
      return runtime.stream(clean);
    },{
      isDisposed:()=>disposed,
      onExhausted:()=>{ if (signal) exhausted.set(signal,options.provider); }
    });
    if(cutoffApplied.has(options) || options.purpose!==undefined || !options.sessionId) return recover();
    const session=sessionFor(options.sessionId);
    if(!session) return recover();
    return (async function*(){
      const state=await readCutoff(session);
      const ids=cutoffIds(state,options.messages);
      if(!ids.size){yield* recover();return;}
      const clone=clearReplayHistory(options,ids);
      if(!clone) throw new Error('Cannot safely clear replay markers: tool-call correlation conflict.');
      const clean=sealRequest(options,clone);
      cutoffApplied.add(clean);
      yield* runtime.stream(clean);
    })();
  },{prepend:true});
  // Do not let built-in always-retry replay the same unsanitized failed step
  // immediately after this plugin has exhausted its one recovery or refused a partial response.
  ctx.on('agent/request-finish', (event,next)=>{
    if (event.reason?.kind === 'error' && event.signal && exhausted.get(event.signal) === event.config?.provider) {
      exhausted.delete(event.signal);
      return Promise.resolve(undefined);
    }
    return next();
  },{prepend:true});
  ctx.effect(()=>()=>{ disposed = true; },'invalid-replay-recovery lifetime');
}
