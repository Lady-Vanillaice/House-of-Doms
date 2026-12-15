"use client";
import Link from "next/link";
import {FormEvent,useEffect,useState} from "react";
import {createClient} from "../../lib/supabase/client";
import "../rechnungen/rechnungen.css";

type S={enabled:boolean;delay_days:number;subject:string;body:string};
type Log={id:string;guest_name:string;created_at:string};
const LEER:S={enabled:false,delay_days:3,subject:"Schön, von dir gehört zu haben",body:"Hallo {name},\n\ndanke für deine Nachricht an {domina}. Hast du noch Fragen oder möchtest du einen Termin vereinbaren? Schreib mir einfach im Chat, ich freue mich, von dir zu hören."};
export default function NachfassMail(){
 const[s,setS]=useState<S>(LEER),[uid,setUid]=useState(""),[log,setLog]=useState<Log[]>([]),[name,setName]=useState("dir"),[msg,setMsg]=useState(""),[busy,setBusy]=useState(false);
 useEffect(()=>{void(async()=>{const c=createClient();const{data:a}=await c.auth.getUser();if(!a.user){location.href="/anmelden?next=/nachfass-mail";return}setUid(a.user.id);
  const[{data:st,error},{data:lg},{data:site}]=await Promise.all([c.from("dom_follow_up_settings").select("enabled,delay_days,subject,body").eq("owner_id",a.user.id).maybeSingle(),c.from("dom_follow_up_log").select("id,guest_name,created_at").order("created_at",{ascending:false}).limit(30),c.from("domina_sites").select("display_name").eq("owner_id",a.user.id).maybeSingle()]);
  if(error){setMsg("Die Nachfass-Mail wird beim nächsten Update freigeschaltet.");return}if(st)setS(st as S);setLog((lg||[]) as Log[]);if(site?.display_name)setName(site.display_name)})()},[]);
 async function save(e:FormEvent){e.preventDefault();setBusy(true);const{error}=await createClient().from("dom_follow_up_settings").upsert({...s,owner_id:uid,updated_at:new Date().toISOString()});setBusy(false);setMsg(error?error.message:s.enabled?"Gespeichert. Die Nachfass-Mail ist eingeschaltet.":"Gespeichert. Die Nachfass-Mail ist aus.")}
 const vorschau=s.body.replaceAll("{name}","Tom").replaceAll("{domina}",name);
 return <main className="rgPage"><header><Link href="/hub">← Creator-Bereich</Link><span>HOUSE OF DOMS · NACHFASS-MAIL</span><h1>Gäste nicht vergessen.</h1><p>Wer dir über den Chat auf deiner Homepage geschrieben, seine E-Mail angegeben und danach nicht gebucht hat, bekommt nach ein paar Tagen einmalig eine freundliche Mail von dir. Mit Link zurück in euren Chat.</p></header>
 {msg&&<p className="rgMsg">{msg}</p>}
 <form className="rgBox" onSubmit={save}><h2>Einstellungen</h2>
  <label style={{display:"flex",gap:10,alignItems:"center",fontSize:"1rem",color:"#f4eee5"}}><input type="checkbox" checked={s.enabled} onChange={e=>setS({...s,enabled:e.target.checked})} style={{width:"auto"}}/>Nachfass-Mail einschalten</label>
  <div className="rgCols"><label>Nach wie vielen Tagen?<select value={s.delay_days} onChange={e=>setS({...s,delay_days:Number(e.target.value)})}>{[1,2,3,4,5,7,10,14].map(d=><option key={d} value={d}>{d} {d===1?"Tag":"Tage"}</option>)}</select></label><label>Betreff<input maxLength={120} value={s.subject} onChange={e=>setS({...s,subject:e.target.value})}/></label></div>
  <label>Text ({"{name}"} = Name des Gastes, {"{domina}"} = dein Name)<textarea rows={6} maxLength={2000} value={s.body} onChange={e=>setS({...s,body:e.target.value})}/></label>
  <div style={{border:"1px dashed #3b3022",padding:16,whiteSpace:"pre-wrap",color:"#d3c7b8",lineHeight:1.6}}><small style={{color:"#cda45c",letterSpacing:".1em"}}>VORSCHAU</small><br/><b>{s.subject}</b><br/><br/>{vorschau}<br/><br/><span style={{color:"#a99b89"}}>Über den Link unten kommst du zurück zu meiner Seite. Dort kannst du dich auch von solchen Mails abmelden.</span><br/><span style={{color:"#cda45c"}}>→ Link zum Chat</span></div>
  <div className="rgBtns"><button className="rgPrimary" disabled={busy}>Speichern</button><small style={{color:"#a99b89"}}>Jede Adresse bekommt höchstens eine Mail in 30 Tagen. Wer inzwischen gebucht hat, bekommt keine.</small></div></form>
 <section className="rgBox"><h2>Zuletzt nachgefasst</h2>{log.length===0?<p style={{color:"#a99b89",margin:0}}>Noch keine Nachfass-Mails verschickt.</p>:log.map(l=><div key={l.id} style={{display:"flex",justifyContent:"space-between"}}><span>{l.guest_name}</span><small style={{color:"#a99b89"}}>{new Date(l.created_at).toLocaleDateString("de-DE")}</small></div>)}</section></main>
}
