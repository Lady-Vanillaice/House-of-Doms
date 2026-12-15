"use client";
import Link from "next/link";
import {FormEvent,useEffect,useRef,useState} from "react";
import {createClient} from "../../lib/supabase/client";
import "./frage.css";

type Msg={id:string;from:"gast"|"team"|"begruessung";text:string;at:string};
type Chat={token:string;name:string;has_email:boolean;status:string;messages:Msg[]};
const KEY="hod-frage-chat",RE=/^[a-f0-9]{32}$/;
const zeit=(iso:string)=>new Intl.DateTimeFormat("de-DE",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",timeZone:"Europe/Berlin"}).format(new Date(iso));

export default function Frage(){
 const[token,setToken]=useState<string|null>(null),[chat,setChat]=useState<Chat|null>(null),[gruss,setGruss]=useState(""),[aktiv,setAktiv]=useState(true),[eingeloggt,setEingeloggt]=useState(false);
 const[name,setName]=useState(""),[email,setEmail]=useState(""),[text,setText]=useState(""),[hp,setHp]=useState(""),[busy,setBusy]=useState(false),[err,setErr]=useState("");
 const listRef=useRef<HTMLDivElement>(null);
 useEffect(()=>{(async()=>{const s=createClient();let t:string|null=null;try{const u=new URL(location.href);const q=u.searchParams.get("chat");if(q&&RE.test(q)){localStorage.setItem(KEY,q);u.searchParams.delete("chat");history.replaceState(history.state,"",u.pathname)}const st=localStorage.getItem(KEY);if(st&&RE.test(st))t=st}catch{}
  setToken(t);const[{data:g},{data:a}]=await Promise.all([s.rpc("get_support_greeting"),s.auth.getUser()]);const gr=(g||[])[0];if(gr){setGruss(gr.greeting);setAktiv(gr.enabled)}setEingeloggt(!!a.user)})()},[]);
 useEffect(()=>{let stop=false;const load=async()=>{if(!token&&!eingeloggt)return;const{data}=await createClient().rpc("get_support_chat",{p_token:token});if(stop)return;if(data){setChat(data as Chat);if(!token){setToken((data as Chat).token);try{localStorage.setItem(KEY,(data as Chat).token)}catch{}}}};void load();const i=setInterval(()=>void load(),15000);return()=>{stop=true;clearInterval(i)}},[token,eingeloggt]);
 useEffect(()=>{listRef.current?.scrollTo({top:listRef.current.scrollHeight})},[chat?.messages.length]);
 async function send(e:FormEvent){e.preventDefault();if(!text.trim()||busy)return;setBusy(true);setErr("");const{data,error}=await createClient().rpc("send_support_message",{p_token:token,p_name:name,p_email:email,p_text:text,p_website:hp});setBusy(false);if(error){setErr(error.message);return}const c=data as Chat;setChat(c);setToken(c.token);try{localStorage.setItem(KEY,c.token)}catch{}setText("")}
 const msgs:Msg[]=chat?.messages??(gruss?[{id:"g",from:"begruessung",text:gruss,at:new Date().toISOString()}]:[]);
 const neu=!chat;
 return <main className="fgPage"><header><Link href="/" style={{color:"#cda45c",textDecoration:"none"}}>← House of Doms</Link><span>FRAGE AN HOUSE OF DOMS</span><h1>Frag uns einfach.</h1><p>Ob Anmeldung, Buchung, Bezahlung oder als Member of the House: Schreib uns hier, wir antworten so schnell wie möglich.</p></header>
 <section className="fgChat"><div className="fgList" ref={listRef}>{msgs.map(m=><div key={m.id} className={"fgMsg "+m.from}>{m.from!=="gast"&&<b>HOUSE OF DOMS</b>}{m.text}{m.id!=="g"&&<small>{zeit(m.at)}</small>}</div>)}</div>
 {aktiv?<form className="fgForm" onSubmit={send}>
  {neu&&!eingeloggt&&<div className="fgCols"><input placeholder="Dein Name*" value={name} onChange={e=>setName(e.target.value)} maxLength={60}/><input type="email" placeholder="E-Mail für die Antwort (optional)" value={email} onChange={e=>setEmail(e.target.value)}/></div>}
  <input className="fgHp" tabIndex={-1} autoComplete="off" value={hp} onChange={e=>setHp(e.target.value)} aria-hidden="true" placeholder="Website"/>
  <textarea rows={3} placeholder="Deine Frage…" value={text} onChange={e=>setText(e.target.value)} maxLength={2000}/>
  {err&&<p className="fgErr">{err}</p>}
  <button disabled={busy||!text.trim()}>{busy?"Sendet…":"Frage senden"}</button>
  <p className="fgHint">{eingeloggt?"Die Antwort bekommst du hier und als Mitteilung.":"Ohne E-Mail findest du die Antwort hier auf dieser Seite, in diesem Browser."}</p>
 </form>:<p className="fgForm fgHint">Der Chat ist gerade pausiert. Bitte versuch es später noch einmal.</p>}</section></main>
}
