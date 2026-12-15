"use client";
import Link from "next/link";
import {ChangeEvent,useEffect,useState} from "react";
import {createClient} from "../../lib/supabase/client";
import "../rechnungen/rechnungen.css";
import "../eventfotos/eventfotos.css";

type W={id:string;file_url:string;kind:string;note:string;credit:string;used_at:string|null};
export default function Werbematerial(){
 const[rows,setRows]=useState<W[]>([]),[uid,setUid]=useState(""),[msg,setMsg]=useState(""),[busy,setBusy]=useState(false),[note,setNote]=useState(""),[credit,setCredit]=useState(""),[ok,setOk]=useState(false);
 useEffect(()=>{void load()},[]);
 async function load(){const c=createClient();const{data:a}=await c.auth.getUser();if(!a.user){location.href="/anmelden?next=/werbematerial";return}setUid(a.user.id);const{data,error}=await c.from("promo_material").select("id,file_url,kind,note,credit,used_at").eq("owner_id",a.user.id).order("created_at",{ascending:false});if(error){setMsg("Werbematerial wird beim nächsten Update freigeschaltet.");return}setRows((data||[]) as W[])}
 async function upload(ev:ChangeEvent<HTMLInputElement>){const files=Array.from(ev.target.files||[]).slice(0,10);ev.target.value="";if(!files.length)return;if(!ok){setMsg("Bitte zuerst bestätigen, dass House of Doms das Material für Werbung nutzen darf.");return}setBusy(true);setMsg("");const c=createClient();let n=0;
  try{for(const f of files){const video=f.type.startsWith("video/");if(!video&&!f.type.startsWith("image/"))continue;if(f.size>100*1024*1024)throw new Error(`${f.name} ist größer als 100 MB.`);const ext=(f.name.split(".").pop()||(video?"mp4":"jpg")).toLowerCase().replace(/[^a-z0-9]/g,"");const path=`${uid}/werbematerial/${Date.now()}-${Math.random().toString(36).slice(2,8)}.${ext}`;const{error}=await c.storage.from("domina-site-media").upload(path,f,{contentType:f.type});if(error)throw new Error("Hochladen fehlgeschlagen: "+error.message);
   const url=c.storage.from("domina-site-media").getPublicUrl(path).data.publicUrl;const{error:e2}=await c.from("promo_material").insert({owner_id:uid,file_url:url,kind:video?"video":"bild",note:note.trim(),credit:credit.trim(),consent:true});if(e2)throw new Error(e2.message);n++}
   setMsg(`${n} Datei${n===1?"":"en"} übergeben. Danke!`)}catch(err){setMsg(err instanceof Error?err.message:String(err))}finally{setBusy(false);await load()}}
 async function remove(w:W){if(!confirm("Datei zurückziehen?"))return;await createClient().from("promo_material").delete().eq("id",w.id);await load()}
 return <main className="rgPage"><header><Link href="/hub">← Creator-Bereich</Link><span>HOUSE OF DOMS · WERBEMATERIAL</span><h1>Werbung mit dir.</h1><p>Gib House of Doms Fotos und Videos, die wir auf Instagram, in Anzeigen und auf der Startseite zeigen dürfen. So bringen wir mehr Gäste zu dir.</p></header>
 {msg&&<p className="rgMsg">{msg}</p>}
 <section className="rgBox evUpload"><h2>Material übergeben</h2>
  <div className="rgCols"><label>Hinweis für uns (optional)<input maxLength={500} value={note} onChange={e=>setNote(e.target.value)} placeholder="z. B. bitte mit @meinname markieren"/></label><label>Foto-Credit (optional)<input maxLength={120} value={credit} onChange={e=>setCredit(e.target.value)} placeholder="z. B. Foto: Studio XY"/></label></div>
  <label style={{display:"flex",gap:10,alignItems:"flex-start"}}><input type="checkbox" style={{width:"auto",marginTop:4}} checked={ok} onChange={e=>setOk(e.target.checked)}/><span>Ich habe die Rechte an diesem Material, alle erkennbaren Personen sind einverstanden, und House of Doms darf es für Werbung nutzen. Ich kann es hier jederzeit zurückziehen.</span></label>
  <label className="evDrop">{busy?"Lädt hoch…":"+ Fotos oder Videos auswählen (je max. 100 MB)"}<input type="file" accept="image/*,video/mp4,video/quicktime,video/webm" multiple hidden onChange={upload} disabled={busy}/></label></section>
 <section className="evGrid">{rows.map(w=><figure key={w.id}>{w.used_at&&<span className="evStatus frei">VERWENDET</span>}{w.kind==="video"?<video src={w.file_url} muted playsInline controls preload="metadata"/>:<img src={w.file_url} alt=""/>}<figcaption>{w.note||" "}</figcaption><div className="evBtns"><button onClick={()=>remove(w)}>Zurückziehen</button></div></figure>)}</section></main>
}
