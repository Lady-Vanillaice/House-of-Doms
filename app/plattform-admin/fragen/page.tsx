"use client";
import Link from "next/link";
import {FormEvent,useEffect,useRef,useState} from "react";
import {createClient} from "../../../lib/supabase/client";
import "../admin.css";
import "../../frage/frage.css";

type Row={id:string;name:string;email:string|null;is_member:boolean;status:string;updated_at:string;unread:number;last_text:string|null;last_from:string|null};
type Msg={id:string;from:string;text:string;at:string};
type Chat={id:string;name:string;email:string|null;is_member:boolean;status:string;messages:Msg[]};
const zeit=(iso:string)=>new Intl.DateTimeFormat("de-DE",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",timeZone:"Europe/Berlin"}).format(new Date(iso));

export default function FragenAdmin(){
 const[rows,setRows]=useState<Row[]>([]),[sel,setSel]=useState<string|null>(null),[chat,setChat]=useState<Chat|null>(null),[text,setText]=useState(""),[msg,setMsg]=useState(""),[gate,setGate]=useState(""),[gruss,setGruss]=useState(""),[aktiv,setAktiv]=useState(true),[zeigGruss,setZeigGruss]=useState(false);
 const listRef=useRef<HTMLDivElement>(null);
 useEffect(()=>{const c=new URL(location.href).searchParams.get("c");if(c)setSel(c);void load();void(async()=>{const{data}=await createClient().rpc("get_support_greeting");const g=(data||[])[0];if(g){setGruss(g.greeting);setAktiv(g.enabled)}})();const i=setInterval(()=>void load(),20000);return()=>clearInterval(i)},[]);
 useEffect(()=>{if(sel)void open(sel)},[sel]);
 useEffect(()=>{listRef.current?.scrollTo({top:listRef.current.scrollHeight})},[chat?.messages.length]);
 async function load(){const{data,error}=await createClient().rpc("admin_support_chats");if(error){setGate(error.message.includes("Admin")?"Kein Plattform-Admin-Zugriff.":"Der Chat wird beim nächsten Update freigeschaltet.");return}setRows((data||[]) as Row[])}
 async function open(id:string){const{data,error}=await createClient().rpc("admin_support_chat",{p_chat_id:id});if(error){setMsg(error.message);return}setChat(data as Chat);await load()}
 async function reply(e:FormEvent){e.preventDefault();if(!chat||!text.trim())return;const{data,error}=await createClient().rpc("admin_reply_support_chat",{p_chat_id:chat.id,p_text:text});if(error){setMsg(error.message);return}setText("");setMsg(data?"Antwort gesendet, Gast bekommt eine E-Mail.":"Antwort gesendet.");await open(chat.id)}
 async function status(st:string){if(!chat)return;await createClient().rpc("admin_set_support_chat_status",{p_chat_id:chat.id,p_status:st});await open(chat.id)}
 async function saveGruss(e:FormEvent){e.preventDefault();const{error}=await createClient().rpc("admin_set_support_greeting",{p_greeting:gruss,p_enabled:aktiv});setMsg(error?error.message:"Begrüßung gespeichert.");setZeigGruss(false)}
 if(gate)return <main className="platformAdmin"><header><Link href="/plattform-admin">← Plattform-Admin</Link><h1>Fragen an House of Doms</h1></header><section className="adminGate">{gate}</section></main>;
 return <main className="platformAdmin"><header><Link href="/plattform-admin">← Plattform-Admin</Link><span>FRAGEN</span><h1>Fragen an House of Doms</h1><p>Gäste und Members fragen über <Link href="/frage">/frage</Link>. Neue Fragen kommen als Mitteilung und Push. <button style={{background:"none",border:0,color:"#dfb56b",cursor:"pointer",font:"inherit",textDecoration:"underline"}} onClick={()=>setZeigGruss(!zeigGruss)}>Begrüßung bearbeiten</button></p></header>
 {msg&&<p className="adminGate">{msg}</p>}
 {zeigGruss&&<form className="fgChat fgForm" onSubmit={saveGruss}><b>Automatische Begrüßung</b><textarea rows={4} value={gruss} onChange={e=>setGruss(e.target.value)} maxLength={1000}/><label style={{display:"flex",gap:8,alignItems:"center"}}><input type="checkbox" checked={aktiv} onChange={e=>setAktiv(e.target.checked)} style={{width:"auto"}}/>Chat eingeschaltet</label><button>Speichern</button></form>}
 <section className="fgAdmin"><aside>{rows.length===0?<p>Noch keine Fragen.</p>:rows.map(r=><button key={r.id} className={sel===r.id?"on":""} onClick={()=>setSel(r.id)}><span><b>{r.name}</b> {r.is_member?<small>· Konto</small>:<small>· Gast{r.email?" mit E-Mail":""}</small>}</span>{r.unread>0&&<em>{r.unread} neu</em>}<small>{r.status==="erledigt"?"✓ erledigt · ":""}{zeit(r.updated_at)}</small><small>{(r.last_text||"").slice(0,80)}</small></button>)}</aside>
 <div>{chat?<div className="fgChat"><div style={{padding:"14px 20px",borderBottom:"1px solid #3b3022",display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}><b>{chat.name}</b><small style={{color:"#a99b89"}}>{chat.is_member?"hat ein Konto":"Gast"}{chat.email?` · ${chat.email}`:""}</small><span style={{marginLeft:"auto"}}>{chat.status==="offen"?<button onClick={()=>status("erledigt")}>Als erledigt markieren</button>:<button onClick={()=>status("offen")}>Wieder öffnen</button>}</span></div>
  <div className="fgList" ref={listRef}>{chat.messages.map(m=><div key={m.id} className={"fgMsg "+(m.from==="gast"?"team":m.from==="team"?"gast":"begruessung")}>{m.from==="begruessung"&&<b>AUTOMATISCHE BEGRÜSSUNG</b>}{m.text}<small>{zeit(m.at)}</small></div>)}</div>
  <form className="fgForm" onSubmit={reply}><textarea rows={3} placeholder="Antwort…" value={text} onChange={e=>setText(e.target.value)}/><button disabled={!text.trim()}>Antworten</button></form></div>:<p className="adminGate">Links eine Frage auswählen.</p>}</div></section></main>
}
