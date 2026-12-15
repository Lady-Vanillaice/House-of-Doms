"use client";
import Link from "next/link";
import {useEffect,useState} from "react";
import {createClient} from "../../../lib/supabase/client";
import "../admin.css";
import "../../eventfotos/eventfotos.css";

type F={id:string;member_name:string;image_url:string;caption:string;event_name:string;event_date:string|null;auch_agentur:boolean;agentur_synced:boolean;status:string;created_at:string};
const LABEL:Record<string,string>={pruefung:"NEU",frei:"FREI",abgelehnt:"ABGELEHNT"};
export default function EventfotosAdmin(){
 const[rows,setRows]=useState<F[]>([]),[msg,setMsg]=useState(""),[gate,setGate]=useState("");
 useEffect(()=>{void load()},[]);
 async function load(){const{data,error}=await createClient().rpc("admin_event_photos");if(error){setGate(error.message.includes("Admin")?"Kein Plattform-Admin-Zugriff.":"Eventfotos werden beim nächsten Update freigeschaltet.");return}setRows((data||[]) as F[])}
 async function sync(id:string,loeschen=false){const r=await fetch("/api/eventfotos/agentur",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id,loeschen})});const j=await r.json().catch(()=>({}));return r.ok?(j.hinweis||""):(j.error||"Agentur nicht erreichbar")}
 async function review(f:F,status:string){const{error}=await createClient().rpc("admin_review_event_photo",{p_id:f.id,p_status:status});if(error){setMsg(error.message);return}let h="";if(f.auch_agentur||f.agentur_synced)h=await sync(f.id);setMsg((status==="frei"?"Freigegeben.":"Abgelehnt.")+(h?` Agentur: ${h}`:f.auch_agentur&&status==="frei"?" Auch bei der Agentur.":""));await load()}
 async function remove(f:F){if(!confirm("Foto endgültig löschen?"))return;if(f.agentur_synced)await sync(f.id,true);await createClient().from("event_photos").delete().eq("id",f.id);await load()}
 if(gate)return <main className="platformAdmin"><header><Link href="/plattform-admin">← Plattform-Admin</Link><h1>Eventfotos</h1></header><section className="adminGate">{gate}</section></main>;
 const offen=rows.filter(r=>r.status==="pruefung").length;
 return <main className="platformAdmin"><header><Link href="/plattform-admin">← Plattform-Admin</Link><span>EVENTFOTOS</span><h1>Eventfotos prüfen</h1><p>{offen} neue Fotos. Freigegebene erscheinen in <Link href="/eventfotos">/eventfotos</Link> und auf der Homepage des Members, mit Haken auch bei der Agentur.</p></header>
 {msg&&<p className="adminGate">{msg}</p>}
 <section className="evGrid">{rows.map(f=><figure key={f.id}><span className={"evStatus "+f.status}>{LABEL[f.status]}</span><a href={f.image_url} target="_blank" rel="noreferrer"><img src={f.image_url} alt=""/></a><figcaption><b>{f.member_name}</b>{f.event_name?` · ${f.event_name}`:""}{f.caption?` · ${f.caption}`:""}{f.auch_agentur?<><br/>{f.agentur_synced?"✓ bei der Agentur":"auch Agentur gewünscht"}</>:null}</figcaption><div className="evBtns">{f.status!=="frei"&&<button className="ok" onClick={()=>review(f,"frei")}>Freigeben</button>}{f.status!=="abgelehnt"&&<button onClick={()=>review(f,"abgelehnt")}>Ablehnen</button>}<button onClick={()=>remove(f)}>Löschen</button></div></figure>)}</section></main>
}
