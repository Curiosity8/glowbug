(()=>{
const lobby=$('lobby'),login=$('login'),who=$('who');
if(!CONFIG.apiKey){who.textContent='Add your Firebase settings to config.js for online play';return}
const auth=firebase.auth(),db=firebase.firestore(),rooms=db.collection('rooms'),now=()=>firebase.firestore.FieldValue.serverTimestamp();
let room=null,unList=null,filter='All';
const say=m=>who.textContent=m,fail=e=>say(e.message);
const el=(tag,text,parent,click)=>{const e=document.createElement(tag);e.textContent=text;e.onclick=click||null;parent.append(e);return e};
el('style',`.lb{width:min(92vw,400px);display:flex;flex-direction:column;gap:8px}
.lb .row{display:flex;align-items:center;gap:10px;justify-content:space-between}
.lb .list{height:min(36vh,300px);overflow-y:auto;border:1px solid #ffffff22;border-radius:14px;padding:6px}
.lb .list .row{padding:8px 10px;border-bottom:1px solid #ffffff14;text-align:left}
.lb .list b{flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.lb button{padding:7px 16px;font-size:.95rem}
.lb .tabs{display:flex;gap:6px;justify-content:center}
.lb .tabs button{background:#ffffff18;color:#eefbf3}
.lb .tabs button.on{background:#f4f7a1;color:#123c46}
.lb .tag{font-size:.8rem;padding:2px 8px;border-radius:99px;background:#ffffff18}
.lb .tag.r{background:#ffcf4a;color:#222}
.lb .empty{padding:24px;opacity:.7}`,document.head);
const nick=()=>(auth.currentUser.displayName||'Player').split(' ')[0].slice(0,16);
const leave=el('button','Leave game (you lose)',document.querySelector('main'),()=>{if(room&&confirm('Forfeit this game?'))end(1-room.me,'forfeit')});
leave.hidden=true;

// Chat: one room for the lobby, and a private one for each match.
const panel=el('div','',document.body),toggle=el('button','💬 Chat',document.body,()=>{panel.hidden=!panel.hidden;toggle.textContent='💬 Chat';logBox.scrollTop=logBox.scrollHeight});
toggle.style.cssText='position:fixed;right:10px;bottom:calc(10px + env(safe-area-inset-bottom,0px));z-index:31;padding:10px 16px';
panel.style.cssText='position:fixed;right:10px;bottom:calc(64px + env(safe-area-inset-bottom,0px));z-index:30;width:min(300px,88vw);background:#12223a;border:1px solid #ffffff33;border-radius:16px;padding:10px;text-align:left';
const title=el('b','',panel),logBox=el('div','',panel);
logBox.style.cssText='height:200px;overflow-y:auto;margin:8px 0;overflow-wrap:anywhere;font-size:.95rem';
const input=el('input','',panel);input.maxLength=200;input.placeholder='Say something';
input.style.cssText='width:100%;box-sizing:border-box;padding:8px;font:inherit;font-size:16px;border-radius:8px;border:0';
let channel=null,unChat=null,sent=0;
panel.hidden=true;toggle.hidden=true;
function chat(id){
  if(id===channel)return;
  channel=id;if(unChat)unChat();unChat=null;logBox.replaceChildren();input.value='';
  toggle.hidden=!id;if(!id){panel.hidden=true;return}
  title.textContent=id=='lobby'?'Lobby chat':'Match chat';
  let first=true;
  unChat=db.collection('chats').doc(id).collection('messages').orderBy('at','desc').limit(30).onSnapshot(q=>{
    logBox.replaceChildren();
    for(const d of q.docs.slice().reverse()){const m=d.data(),line=el('div','',logBox);el('b',m.name+': ',line);el('span',m.text,line)}
    logBox.scrollTop=logBox.scrollHeight;
    if(!first&&panel.hidden&&q.docChanges().some(c=>c.type=='added'&&c.doc.data().uid!=auth.currentUser?.uid))toggle.textContent='💬 New message';
    first=false;
  },fail);
}
input.onkeydown=e=>{
  // isComposing: don't send while Korean or other input is still being typed.
  if(e.key!='Enter'||e.isComposing)return;
  const text=input.value.trim();if(!text||!channel||Date.now()-sent<1000)return;
  sent=Date.now();input.value='';
  db.collection('chats').doc(channel).collection('messages').add({uid:auth.currentUser.uid,name:nick(),text,at:now()}).catch(fail);
};

function showLobby(msg){
  if(room){room.un();clearInterval(room.beat);clearInterval(room.count);room=null}
  if(net){net=null;state='idle'}
  leave.hidden=true;$('cover').hidden=false;lobby.replaceChildren();if(unList)unList();
  const u=auth.currentUser;say(msg||(u?'Lobby: '+nick():'Sign in to play online'));
  chat(u?'lobby':null);
  if(!u)return;
  lobby.className='lb';
  const top=el('div','',lobby);top.className='row';
  const label=el('label',' Rated',top),rated=document.createElement('input');rated.type='checkbox';label.prepend(rated);
  el('button','+ Create game',top,()=>create(rated.checked));
  const tabs=el('div','',lobby);tabs.className='tabs';
  const list=el('div','',lobby);list.className='list';
  let open=[];
  const draw=()=>{
    tabs.replaceChildren();
    for(const f of ['All','Rated','Casual'])el('button',f,tabs,()=>{filter=f;draw()}).className=f==filter?'on':'';
    list.replaceChildren();
    const shown=open.filter(([,r])=>filter=='All'||r.rated==(filter=='Rated'));
    if(!shown.length)el('div','No open games. Create one!',list).className='empty';
    for(const [ref,r] of shown){
      const row=el('div','',list);row.className='row';
      el('b',r.hostName,row);el('span',r.rated?'Rated':'Casual',row).className=r.rated?'tag r':'tag';
      el('button','Join',row,()=>join(ref));
    }
  };
  draw();
  unList=rooms.where('status','==','open').onSnapshot(q=>{
    open=q.docs.map(d=>[d.ref,d.data()]).filter(([,r])=>{const seen=r.ping&&r.ping[0];return r.host!=u.uid&&seen&&Date.now()-seen.toMillis()<=90000})
      .sort((x,y)=>x[1].hostName.localeCompare(y[1].hostName));
    draw();
  },fail);
}
async function create(rated){
  try{
    audio();const ref=rooms.doc();
    await ref.set({host:auth.currentUser.uid,hostName:nick(),guest:'',guestName:'',rated,status:'open',seed:1+Math.floor(Math.random()*1e6),moves:{},ping:{0:now()}});
    watch(ref,0);
  }catch(e){fail(e)}
}
async function join(ref){
  try{
    audio();
    await db.runTransaction(async tx=>{
      const r=(await tx.get(ref)).data();
      if(r.status!='open')throw new Error('That game was just taken');
      tx.update(ref,{guest:auth.currentUser.uid,guestName:nick(),status:'matched','ping.1':now()});
    });
    watch(ref,1);
  }catch(e){fail(e)}
}
const cancel=()=>room&&room.ref.update({status:'cancelled'}).catch(fail);
const end=(winner,reason)=>room&&room.ref.update({status:'done',winner,reason,scores:[...total]}).catch(()=>{});

function watch(ref,me){
  if(unList)unList();
  lobby.replaceChildren();say('Waiting for an opponent…');el('button','Cancel',lobby,cancel);
  room={ref,me,d:null,started:false};
  room.beat=setInterval(()=>ref.update({['ping.'+me]:now()}).catch(()=>{}),5000);
  room.un=ref.onSnapshot(snap=>{
    const d=snap.data();room.d=d;
    if(d.status=='cancelled')return showLobby('Game cancelled');
    if(d.status=='done')return over(d);
    if(d.status!='matched')return;
    if(room.started){if(net){net.moves=d.moves;tryApply()}}
    else if(!room.count)countdown();
    const a=d.ping[me],b=d.ping[1-me];
    if(!snap.metadata.hasPendingWrites&&a&&b&&a.toMillis()-b.toMillis()>30000)end(me,'forfeit');
  },fail);
}
function countdown(){
  chat(room.ref.id);
  let n=5;
  const tick=()=>{
    if(!n){clearInterval(room.count);return begin()}
    say((room.me?room.d.hostName:room.d.guestName)+' is ready. Starting in '+n--);
  };
  lobby.replaceChildren();el('button','Cancel match',lobby,cancel);
  room.count=setInterval(tick,1000);tick();
}
function begin(){
  const d=room.d;room.started=true;cpu=false;total=[0,0];round=1;
  net={me:room.me,seed:d.seed,moves:d.moves,ref:room.ref,names:[d.hostName,d.guestName],
    stop(){},over:t=>end(t[0]==t[1]?-1:t[0]>t[1]?0:1,'score')};
  $('cover').hidden=true;leave.hidden=false;newRound();
}
async function over(d){
  const {ref,me}=room;
  // Both devices try to save. The rules allow only the first.
  await db.collection('matches').doc(ref.id).set({players:[d.host,d.guest],names:[d.hostName,d.guestName],winner:d.winner,reason:d.reason,scores:d.scores,rated:d.rated,at:now()}).catch(()=>{});
  if(!room||room.ref!==ref)return;
  showLobby((d.winner<0?'Tie game':d.winner==me?'You win':'You lose')+(d.reason=='forfeit'?' by forfeit':' '+d.scores[me]+' to '+d.scores[1-me]));
}
addEventListener('pagehide',()=>{if(!room)return;if(room.started)end(1-room.me,'forfeit');else cancel()});
login.hidden=false;
login.onclick=()=>auth.currentUser?auth.signOut():auth.signInWithPopup(new firebase.auth.GoogleAuthProvider()).catch(fail);
auth.onAuthStateChanged(u=>{login.textContent=u?'Sign out':'Sign in with Google';showLobby()});
})();
