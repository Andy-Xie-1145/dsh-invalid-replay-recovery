// DSH rc.5 client-module factory, matching the published Web bundle loader format.
window.__ModuleLoader__.load({
  id: 'dsh-invalid-replay-recovery',
  factory: require => {
    const React = require('react');
    const h = React.createElement;
    const inject = ['slots','connection'];
    function ReplayCleanupButton({sessionId, clear, lang}) {
      const zh = (lang || navigator.language || '').toLowerCase().startsWith('zh');
      const tr = (ch,en)=>zh?ch:en;
      const [confirmSession,setConfirmSession] = React.useState(null);
      const [state,setState] = React.useState({kind:'idle'});
      const active = React.useRef(null);
      React.useEffect(()=>{
        setConfirmSession(null);setState({kind:'idle'});
        return ()=>{active.current?.abort();active.current=null;};
      },[sessionId]);
      const confirm = async ()=>{
        if (confirmSession!==sessionId || active.current || !sessionId) return;
        const controller = new AbortController();active.current=controller;
        setConfirmSession(null);setState({kind:'working'});
        try {
          const value=await clear(controller.signal);
          if(!controller.signal.aborted)setState({kind:'done',count:value.count});
        }catch{
          if(!controller.signal.aborted)setState({kind:'error'});
        }finally{if(active.current===controller)active.current=null;}
      };
      const buttonStyle={padding:'4px 8px',border:'1px solid var(--dsw-alias-border-l4, #888)',borderRadius:6,background:'transparent',color:'inherit',font:'inherit',cursor:'pointer'};
      const busy=state.kind==='working';
      return h('div',{style:{boxSizing:'border-box',width:'100%',maxWidth:'calc(var(--dsh-composer-card-max-width, 912px) + 2 * var(--dsh-composer-side-clearance, 16px))',marginInline:'auto',paddingInline:'var(--dsh-composer-side-clearance, 16px)',display:'flex',alignItems:'center',gap:8,flexWrap:'wrap',fontSize:12},'aria-label':tr('清理推理标记','Clear reasoning markers')},
        h('button',{type:'button',style:buttonStyle,disabled:busy||!sessionId,onClick:()=>{setState({kind:'idle'});setConfirmSession(sessionId)}},tr('清理历史推理标记','Clear historical reasoning markers')),
        confirmSession===sessionId && sessionId ? h('span',{role:'group','aria-label':tr('确认清理','Confirm cleanup'),style:{display:'inline-flex',alignItems:'center',gap:6,flexWrap:'wrap'}},
          h('span',null,tr('仅清理本会话后续请求中的历史推理标记，不删除消息。','Exclude existing reasoning markers from future requests in this session; keep all messages.')),
          h('button',{type:'button',style:buttonStyle,onClick:confirm},tr('确认清理','Confirm')),
          h('button',{type:'button',style:buttonStyle,onClick:()=>setConfirmSession(null)},tr('取消','Cancel'))
        ):null,
        h('span',{role:'status','aria-live':'polite'},busy?tr('保存中…','Saving…'):state.kind==='done'?tr('已清理 '+state.count+' 条历史推理记录（消息保留）。','Cleared '+state.count+' historical replay records (messages retained).'):state.kind==='error'?tr('未确认清理成功；请在会话停止后重试。','Cleanup not confirmed; retry after the conversation is idle.'):'')
      );
    }
    function apply(ctx) {
      const connection=ctx.get('connection');
      ctx.slots.inject('conversation.input.dock',()=>ctx.slots.register({
        name:'conversation.input.dock',id:'dsh-invalid-replay-recovery',order:40,
        inject:(sessionId)=>({lang:navigator.language,clear:async signal=>{
          const result=await connection.rpc.call('/invalid-replay-recovery','confirm',{sessionId,confirm:true},signal);
          if(!result?.ok||!Number.isSafeInteger(result.value?.count)||result.value.count<0)throw new Error('Cleanup not confirmed');
          return result.value;
        }})
      },ReplayCleanupButton));
    }
    return {inject,apply};
  },
  meta:()=>({stylesheets:{}})
});
