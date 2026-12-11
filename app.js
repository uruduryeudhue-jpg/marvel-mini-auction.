// Add your Supabase project URL and anon key below after completing README.md.
const SUPABASE_URL = "YOUR_SUPABASE_URL";
const SUPABASE_ANON_KEY = "YOUR_SUPABASE_ANON_KEY";
const configured = SUPABASE_URL.startsWith("https://") && !SUPABASE_URL.includes("YOUR_") && !SUPABASE_ANON_KEY.includes("YOUR_");
const db = configured ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

const CHARACTERS = [
  ["Iron Man","Avenger • Tech genius","IM"],["Captain America","Avenger • Super soldier","CA"],
  ["Thor","Avenger • God of Thunder","TH"],["Hulk","Avenger • Powerhouse","HK"],
  ["Spider-Man","Hero • Friendly neighborhood","SM"],["Black Panther","Hero • Wakanda","BP"],
  ["Doctor Strange","Hero • Master of mystic arts","DS"],["Scarlet Witch","Hero • Reality powers","SW"],
  ["Black Widow","Avenger • Master spy","BW"],["Loki","Asgardian • God of mischief","LK"],
  ["Thanos","Villain • Titan","TN"],["Star-Lord","Guardian • Leader","SL"],
  ["Captain Marvel","Hero • Cosmic power","CM"],["Ant-Man","Hero • Size changer","AM"],
  ["Wolverine","X-Men • Mutant","WO"],["Deadpool","Hero • Mercenary","DP"]
];

let state = {room:null, player:null, token:null, hostToken:null, channel:null, timerId:null};
const $ = id => document.getElementById(id);
const money = n => `${Number(n||0).toFixed(0)} Cr`;
function toast(msg){$("toast").textContent=msg;$("toast").classList.remove("hidden");setTimeout(()=>$("toast").classList.add("hidden"),2600)}
function showGame(){ $("setup").classList.add("hidden");$("game").classList.remove("hidden"); }
function showSetup(){ $("game").classList.add("hidden");$("setup").classList.remove("hidden"); }
function character(){return state.room ? CHARACTERS[state.room.current_index] : null}
function isHost(){return !!state.hostToken}
function currentHighest(){return Number(state.room?.highest_bid||0)}
function currentBidder(){return state.room?.highest_bidder_id||null}

async function createRoom(){
  if(!db) return toast("Connect Supabase first. Open README.md for setup.");
  const name=$("nameInput").value.trim(); if(!name)return toast("Enter your manager name.");
  const {data,error}=await db.rpc("create_auction_room",{p_name:name});
  if(error)return toast(error.message);
  state.token=data.player_token;state.hostToken=data.host_token;state.player={id:data.player_id,name};state.roomId=data.room_id;
  await loadRoom(); showGame(); subscribe(); toast("Room created! Share the code with friends.");
}
async function joinRoom(){
  if(!db)return toast("Connect Supabase first. Open README.md for setup.");
  const name=$("nameInput").value.trim(),code=$("codeInput").value.trim().toUpperCase();
  if(!name||!code)return toast("Enter your name and room code.");
  const {data,error}=await db.rpc("join_auction_room",{p_code:code,p_name:name});
  if(error)return toast(error.message);
  state.token=data.player_token;state.player={id:data.player_id,name};state.roomId=data.room_id;
  await loadRoom();showGame();subscribe();toast("Joined auction room!");
}
async function loadRoom(){
  const [{data:room,error:rErr},{data:players,error:pErr}] = await Promise.all([
    db.from("auction_rooms").select("*").eq("id",state.roomId).single(),
    db.from("auction_players").select("*").eq("room_id",state.roomId).order("joined_at")
  ]);
  if(rErr||pErr)return toast((rErr||pErr).message);
  state.room=room;state.players=players;render();
}
function subscribe(){
  if(state.channel)db.removeChannel(state.channel);
  state.channel=db.channel("room-"+state.roomId)
    .on("postgres_changes",{event:"*",schema:"public",table:"auction_rooms",filter:"id=eq."+state.roomId},loadRoom)
    .on("postgres_changes",{event:"*",schema:"public",table:"auction_players",filter:"room_id=eq."+state.roomId},loadRoom)
    .subscribe();
  if(state.timerId)clearInterval(state.timerId);
  state.timerId=setInterval(renderTimer,500);
}
function render(){
  if(!state.room)return;
  $("roomCode").textContent=state.room.code;$("roomStatus").textContent=state.room.status.toUpperCase();
  $("playerCount").textContent=state.players.length;
  const c=character();
  $("characterName").textContent=c?c[0]:(state.room.status==="finished"?"Auction complete!":"Waiting for host…");
  $("characterRole").textContent=c?c[1]:"All lots have been auctioned.";
  $("heroArt").innerHTML=c?`<div class="hero-placeholder">${c[2]}<br><b>${c[0].toUpperCase()}</b></div>`:'<div class="hero-placeholder">MARVEL<br><b>AUCTION</b></div>';
  $("currentBid").textContent=money(currentHighest());
  const leader=state.players.find(p=>p.id===currentBidder());
  $("bidLeader").textContent=leader?leader.name:"No bids yet";
  $("bidBtn").disabled=state.room.status!=="live"||!c||state.room.highest_bidder_id===state.player.id||Number(state.player.purse)<=currentHighest();
  $("bidBtn").textContent=`BID ${money(currentHighest()+1)}`;
  $("startBtn").classList.toggle("hidden",!isHost()||state.room.status!=="waiting");
  $("nextBtn").classList.toggle("hidden",!isHost()||state.room.status!=="live");
  $("auctionMessage").textContent=state.room.status==="waiting"?(isHost()?"You are host. Start when everyone has joined.":"Waiting for host to start the auction."):"Bids increase by 1 Cr. Host sells the current lot.";
  $("playersList").innerHTML=state.players.map(p=>`<div class="player"><div><div class="player-name">${escapeHtml(p.name)} ${p.id===state.player.id?'<span class="you">(you)</span>':''}</div><div class="player-meta">${(p.squad||[]).length} characters</div></div><strong>${money(p.purse)}</strong></div>`).join("");
  const me=state.players.find(p=>p.id===state.player.id);if(me)state.player=me;
  const squad=me?.squad||[];
  $("squadCount").textContent=squad.length;
  $("squadList").innerHTML=squad.length?squad.map(n=>`<div class="squad-item"><span class="squad-icon">★</span><strong>${escapeHtml(n)}</strong></div>`).join(""):'<p class="muted small">No characters purchased yet.</p>';
  renderTimer();
}
function renderTimer(){
  const end=state.room?.ends_at;
  if(!end||state.room.status!=="live"){$("timer").innerHTML='--<small>SEC</small>';return}
  const left=Math.max(0,Math.ceil((new Date(end).getTime()-Date.now())/1000));
  $("timer").innerHTML=`${left}<small>SEC</small>`;
}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
async function bid(){
  const {error}=await db.rpc("place_auction_bid",{p_room_id:state.roomId,p_player_token:state.token});
  if(error)toast(error.message);else toast("Bid placed!");
}
async function start(){
  const {error}=await db.rpc("start_auction",{p_room_id:state.roomId,p_host_token:state.hostToken});
  if(error)toast(error.message);else toast("Auction started!");
}
async function next(){
  const {error}=await db.rpc("sell_and_advance_lot",{p_room_id:state.roomId,p_host_token:state.hostToken});
  if(error)toast(error.message);else toast("Lot closed.");
}
function leave(){if(state.channel)db.removeChannel(state.channel);if(state.timerId)clearInterval(state.timerId);state={room:null,player:null,token:null,hostToken:null,channel:null,timerId:null};showSetup()}
$("createBtn").onclick=createRoom;$("joinBtn").onclick=joinRoom;$("bidBtn").onclick=bid;$("startBtn").onclick=start;$("nextBtn").onclick=next;$("leaveBtn").onclick=leave;
$("copyCodeBtn").onclick=()=>navigator.clipboard?.writeText(state.room?.code||"").then(()=>toast("Room code copied!"));
if(!configured){$("configNote").textContent="Online mode is not connected yet. Follow the 5-minute Supabase setup in README.md, then add your project URL and anon key to app.js.";$("createBtn").disabled=true;$("joinBtn").disabled=true;}
