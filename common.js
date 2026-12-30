const $ = s => document.querySelector(s);
const params = new URLSearchParams(location.search);
const pin = params.get("pin") || sessionStorage.getItem("sv_pin") || "";
let ws, currentState = null, joined = false;
function connect(role, playerId, name) {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  ws = new WebSocket(`${proto}//${location.host}`);
  ws.onopen = () => ws.send(JSON.stringify({type:"join",role,pin,playerId,name}));
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.type === "state") { currentState = m.state; render(m.state); }
    if (m.type === "joined") { joined = true; sessionStorage.setItem("sv_pin",pin); onJoined?.(m); }
    if (m.type === "error") alert(m.message);
  };
  ws.onclose = () => { joined=false; setTimeout(()=>connect(role,playerId,name),1800); };
}
function send(type, data={}) { if(ws?.readyState===WebSocket.OPEN) ws.send(JSON.stringify({type,...data})); }
function money(n){return new Intl.NumberFormat("ru-RU").format(n)+" очк.";}