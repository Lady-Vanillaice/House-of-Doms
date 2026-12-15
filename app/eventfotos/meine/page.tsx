"use client";
import Link from "next/link";
import {ChangeEvent,useEffect,useState} from "react";
import {createClient} from "../../../lib/supabase/client";
import "../../rechnungen/rechnungen.css";
import "../eventfotos.css";

type F={id:string;image_url:string;caption:string;event_name:string;event_date:string|null;status:string;auch_agentur:boolean};
const LABEL:Record<string,string>={pruefung:"IN PRÜFUNG",frei:"FREIGEGEBEN",abgelehnt:"ABGELEHNT"};
export default function MeineEventfotos(){
 const[rows,setRows]=useState<F[]>([]),[uid,setUid]=useState(""),[agentur,setAgentur]=useState(false),[msg,setMsg]=useState(""),[busy,setBusy]=useState(false);
 const[eventName,setEventName]=useState(""),[datum,setDatum]=useState(""),[caption,setCaption]=useState(""),[auchAgentur,setAuchAgentur]=useState(true);
 useEffect(()=>{void load()},[]);
 async function load(){const c=createClient();const{data:a}=await c.auth.getUser();if(!a.user){location.href="/anmelden?next=/eventfotos/meine";return}setUid(a.user.id);setAgentur(Boolean((a.user.user_metadata as any)?.agentur?.aktiv));const{data,error}=await c.from("event_photos").select("id,image_url,caption,event_name,event_date,status,auch_agentur").eq("owner_id",a.user.id).order("created_at",{ascending:false});if(error){setMsg("Eventfotos werden beim nächsten Update freigeschaltet.");return}setRows((data||[]) as F[])}
 async function upload(ev:ChangeEvent<HTMLInputElement>){const files=Array.from(ev.target.files||[]).slice(0,12);ev.target.value="";if(!files.length)return;setBusy(true);setMsg("");const c=createClient();let n=0;
  try{for(const f of files){if(!f.type.startsWith("image/"))continue;if(f.size>15*1024*1024)throw new Error(`${f.name} ist größer als 15 MB.`);const ext=(f.name.split(".").pop()||"jpg").toLowerCase().replace(/[^a-z0-9]/g,"");const path=`${uid}/eventfotos/${Date.now()}-${Math.random().toString(36).slice(2,8)}.${ext}`;const{error}=await c.storage.from("domina-site-media").upload(path,f,{contentType:f.type});if(error)throw new Error("Hochladen fehlgeschlagen: "+error.message);
   const url=c.storage.from("domina-site-media").getPublicUrl(path).data.publicUrl;const{error:e2}=await c.from("event_photos").insert({owner_id:uid,image_url:url,caption:caption.trim(),event_name:eventName.trim(),event_date:datum||null,auch_agentur:agentur&&auchAgentur});if(e2)throw new Error(e2.message);n++}
   setMsg(`${n} Foto${n===1?"":"s"} hochgeladen. Nach der Freigabe erscheinen sie in der Galerie und auf deiner Homepage.`)}catch(err){setMsg(err instanceof Error?err.message:String(err))}finally{setBusy(false);await load()}}
 async function remove(f:F){if(!confirm("Foto löschen?"))return;await createClient().from("event_photos").delete().eq("id",f.id);await load()}
 return <main className="rgPage"><header><Link href="/hub">← Creator-Bereich</Link><span>HOUSE OF DOMS · MEINE EVENTFOTOS</span><h1>Zeig deine Auftritte.</h1><p>Fotos von Shows, Partys und Events. Nach kurzer Prüfung erscheinen sie in der Galerie <Link href="/eventfotos" style={{color:"#cda45c"}}>Aus dem House</Link> und auf deiner Homepage.</p></header>
 {msg&&<p className="rgMsg">{msg}</p>}
 <section className="rgBox evUpload"><h2>Neue Fotos</h2>
  <div className="rgCols"><label>Event (optional)<input maxLength={120} value={eventName} onChange={e=>setEventName(e.target.value)} placeholder="z. B. Torture Ship Hamburg"/></label><label>Datum (optional)<input type="date" value={datum} onChange={e=>setDatum(e.target.value)}/></label></div>
  <label>Bildunterschrift (optional)<input maxLength={200} value={caption} onChange={e=>setCaption(e.target.value)}/></label>
  {agentur&&<label style={{display:"flex",gap:10,alignItems:"center"}}><input type="checkbox" style={{width:"auto"}} checked={auchAgentur} onChange={e=>setAuchAgentur(e.target.checked)}/>Auch bei der Agentur zeigen (in deinem Agentur-Profil)</label>}
  <label className="evDrop">{busy?"Lädt hoch…":"+ Fotos auswählen (bis zu 12, je max. 15 MB)"}<input type="file" accept="image/*" multiple hidden onChange={upload} disabled={busy}/></label>
  <small style={{color:"#a99b89"}}>Bitte nur Fotos, auf denen alle erkennbaren Personen mit der Veröffentlichung einverstanden sind.</small></section>
 <section className="evGrid">{rows.map(f=><figure key={f.id}><span className={"evStatus "+f.status}>{LABEL[f.status]}</span><img src={f.image_url} alt=""/><figcaption>{f.event_name}{f.event_name&&f.caption?" · ":""}{f.caption}{f.auch_agentur?" · auch Agentur":""}</figcaption><div className="evBtns"><button onClick={()=>remove(f)}>Löschen</button></div></figure>)}</section></main>
}
