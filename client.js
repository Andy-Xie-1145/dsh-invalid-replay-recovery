// DSH 0.4.0-rc.2 client-module factory, matching the published Web bundle loader format.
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
      const [hovered,setHovered] = React.useState(false);
      const active = React.useRef(null);
      React.useEffect(()=>{
        setConfirmSession(null);setState({kind:'idle'});setHovered(false);
        return ()=>{active.current?.abort();active.current=null;};
      },[sessionId]);
      const busy = state.kind === 'working';
      const confirming = confirmSession === sessionId && !!sessionId;
      const open = confirming || state.kind !== 'idle';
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
      const close = ()=>{ if(!busy){setConfirmSession(null);setState({kind:'idle'});} };
      // Quiet header utility: muted text until hovered, with a floating confirmation panel so the header never expands.
      const triggerStyle={
        display:'inline-flex',alignItems:'center',justifyContent:'center',height:28,padding:'0 10px',
        border:'1px solid transparent',borderRadius:8,
        background:hovered&&!busy?'var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,0.14))':'transparent',
        color:hovered&&!busy?'var(--dsw-alias-label-secondary, inherit)':'var(--dsw-alias-label-tertiary, inherit)',
        font:'inherit',fontSize:12,lineHeight:'16px',fontWeight:400,whiteSpace:'nowrap',
        cursor:busy?'default':'pointer',opacity:busy?0.55:1
      };
      const actionStyle={
        height:28,padding:'0 12px',border:'1px solid var(--dsw-alias-border-l2, rgba(127,127,127,0.35))',borderRadius:8,
        background:'var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,0.14))',
        color:'var(--dsw-alias-label-primary, inherit)',font:'inherit',fontSize:12,lineHeight:'16px',fontWeight:500,
        whiteSpace:'nowrap',cursor:'pointer'
      };
      const panelStyle={
        position:'absolute',top:'calc(100% + 8px)',right:0,zIndex:100,boxSizing:'border-box',
        display:'flex',flexDirection:'column',gap:10,width:288,maxWidth:'calc(100vw - 32px)',
        padding:12,borderRadius:12,textAlign:'left',whiteSpace:'normal',
        border:'1px solid var(--dsw-alias-border-l1, rgba(127,127,127,0.25))',
        background:'var(--dsw-specific-menu, #222)',color:'var(--dsw-alias-label-primary, inherit)',
        boxShadow:'var(--dsw-elevation-prominent, 0 8px 24px rgba(0,0,0,0.3))',
        font:'inherit',fontSize:12,lineHeight:'18px',fontWeight:400
      };
      const statusText = busy ? tr('保存中…','Saving…') : state.kind==='done' ? tr('已清理 '+state.count+' 条历史推理记录（消息保留）。','Cleared '+state.count+' historical replay records (messages retained).') : state.kind==='error' ? tr('未确认清理成功；请在会话停止后重试。','Cleanup not confirmed; retry after the conversation is idle.') : '';
      return h('div',{style:{position:'relative',display:'inline-flex',alignItems:'center'},'aria-label':tr('清理推理标记','Clear reasoning markers')},
        h('button',{type:'button',style:triggerStyle,disabled:busy||!sessionId,'aria-expanded':open,'aria-haspopup':'dialog',
          onMouseEnter:()=>setHovered(true),onMouseLeave:()=>setHovered(false),onFocus:()=>setHovered(true),onBlur:()=>setHovered(false),
          onClick:()=>{if(busy||!sessionId)return;setState({kind:'idle'});setConfirmSession(confirming?null:sessionId);}},tr('清理历史推理标记','Clear historical reasoning markers')),
        open ? h('div',{role:'dialog','aria-label':tr('确认清理','Confirm cleanup'),style:panelStyle},
          state.kind==='idle' ? h('span',null,tr('仅清理本会话后续请求中的历史推理标记，不删除消息。','Exclude existing reasoning markers from future requests in this session; keep all messages.')) : h('span',{role:'status','aria-live':'polite'},statusText),
          state.kind==='idle' ? h('div',{style:{display:'flex',justifyContent:'flex-end',gap:6,flexWrap:'wrap'}},
            h('button',{type:'button',style:actionStyle,onClick:confirm},tr('确认清理','Confirm')),
            h('button',{type:'button',style:actionStyle,onClick:close},tr('取消','Cancel'))
          ) : busy ? null : h('div',{style:{display:'flex',justifyContent:'flex-end',gap:6}},
            h('button',{type:'button',style:actionStyle,onClick:close},tr('关闭','Close'))
          )
        ) : null
      );
    }
    function apply(ctx) {
      const connection=ctx.get('connection');
      ctx.slots.inject('conversation.session.header.utilities',()=>ctx.slots.register({
        name:'conversation.session.header.utilities',id:'dsh-invalid-replay-recovery',order:100,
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
