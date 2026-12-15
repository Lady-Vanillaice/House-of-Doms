"use client";

import Link from "next/link";
import { ChangeEvent, FormEvent, useEffect, useState } from "react";
import { createClient } from "../../../lib/supabase/client";
import "../admin.css";
import "../partner-shops/partner-admin.css";

type News={id?:string;title:string;body:string;image_urls:string[];link_url:string|null;link_label:string;is_published:boolean;publish_at:string;pinned:boolean;auch_agentur:boolean;agentur_titel?:string|null;created_at?:string};
const nowLocal=()=>{const d=new Date();d.setMinutes(d.getMinutes()-d.getTimezoneOffset());return d.toISOString().slice(0,16)};
const toLocal=(iso:string)=>{const d=new Date(iso);d.setMinutes(d.getMinutes()-d.getTimezoneOffset());return d.toISOString().slice(0,16)};
const empty=():News=>({title:"",body:"",image_urls:[],link_url:null,link_label:"",is_published:true,publish_at:nowLocal(),pinned:false,auch_agentur:false});

export default function NewsAdmin(){
  const[rows,setRows]=useState<News[]>([]),[edit,setEdit]=useState<News|null>(null),[msg,setMsg]=useState(""),[gate,setGate]=useState(""),[busy,setBusy]=useState(false);
  useEffect(()=>{void load()},[]);
  async function load(){const s=createClient();const{data:u}=await s.auth.getUser();if(!u.user){setGate("Bitte zuerst anmelden.");return}const{data:ok}=await s.rpc("is_platform_admin",{p_user:u.user.id});if(!ok){setGate("Kein Plattform-Admin-Zugriff.");return}const{data,error}=await s.from("platform_news").select("*").order("pinned",{ascending:false}).order("publish_at",{ascending:false});if(error){setMsg(error.message.includes("platform_news")?"Die Datenbank-Tabelle für Neuigkeiten wird beim nächsten Deploy angelegt.":error.message);return}setRows((data||[]) as News[])}
  function set<K extends keyof News>(k:K,v:News[K]){setEdit(e=>e?{...e,[k]:v}:e)}
  async function upload(ev:ChangeEvent<HTMLInputElement>){if(!edit)return;const files=Array.from(ev.target.files||[]);ev.target.value="";if(!files.length)return;setBusy(true);setMsg("");try{const s=createClient();const{data:u}=await s.auth.getUser();if(!u.user)throw new Error("Nicht angemeldet");const urls:string[]=[];for(const f of files.slice(0,6-edit.image_urls.length)){if(f.size>8*1024*1024)throw new Error(`${f.name} ist größer als 8 MB.`);const ext=(f.name.split(".").pop()||"jpg").toLowerCase().replace(/[^a-z0-9]/g,"");const path=`${u.user.id}/neuigkeiten/${Date.now()}-${Math.random().toString(36).slice(2,8)}.${ext}`;const{error}=await s.storage.from("domina-site-media").upload(path,f,{contentType:f.type,upsert:false});if(error)throw new Error("Hochladen fehlgeschlagen: "+error.message);urls.push(s.storage.from("domina-site-media").getPublicUrl(path).data.publicUrl)}setEdit(e=>e?{...e,image_urls:[...e.image_urls,...urls]}:e)}catch(err){setMsg(err instanceof Error?err.message:String(err))}finally{setBusy(false)}}
  async function sync(id:string,loeschen=false){const r=await fetch("/api/neuigkeiten/agentur",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id,loeschen})});const j=await r.json().catch(()=>({}));return r.ok?"":(j.error||"Agentur nicht erreichbar")}
  async function save(e:FormEvent){e.preventDefault();if(!edit)return;setBusy(true);setMsg("");const s=createClient();const payload={title:edit.title.trim(),body:edit.body.trim(),image_urls:edit.image_urls,link_url:(edit.link_url||"").trim()||null,link_label:edit.link_label.trim(),is_published:edit.is_published,publish_at:new Date(edit.publish_at).toISOString(),pinned:edit.pinned,auch_agentur:edit.auch_agentur,updated_at:new Date().toISOString()};
    const q=edit.id?s.from("platform_news").update(payload).eq("id",edit.id).select("id").single():s.from("platform_news").insert(payload).select("id").single();
    const{data,error}=await q;if(error){setBusy(false);setMsg(error.message);return}
    const id=(data as {id:string}).id;let hinweis="Gespeichert.";
    if(edit.auch_agentur||edit.agentur_titel){const f=await sync(id);hinweis=f?`Gespeichert, aber Agentur-Abgleich fehlgeschlagen: ${f}`:edit.auch_agentur&&edit.is_published?"Gespeichert und bei der Agentur veröffentlicht.":"Gespeichert, bei der Agentur entfernt."}
    setBusy(false);setEdit(null);setMsg(hinweis);await load()}
  async function remove(n:News){if(!n.id||!window.confirm(`„${n.title}“ wirklich löschen?`))return;if(n.agentur_titel){const f=await sync(n.id,true);if(f){setMsg(`Nicht gelöscht: Bei der Agentur konnte der Beitrag nicht entfernt werden (${f}). Bitte später nochmal versuchen.`);return}}const s=createClient();const{error}=await s.from("platform_news").delete().eq("id",n.id);if(error){setMsg(error.message);return}setEdit(null);await load()}
  if(gate)return <main className="platformAdmin"><header><Link href="/plattform-admin">← Plattform-Admin</Link><h1>Neuigkeiten</h1></header><section className="adminGate">{gate}</section></main>;
  return <main className="platformAdmin paShops">
    <header><Link href="/plattform-admin">← Plattform-Admin</Link><span>NEUIGKEITEN</span><h1>Neuigkeiten für Members of the House</h1><p>Beiträge erscheinen unter <Link href="/neuigkeiten">/neuigkeiten</Link> mit Zähler im Creator-Bereich. Mit Haken „auch bei der Agentur“ sehen ihn zusätzlich alle Members mit Agentur-Konto in ihrem Agentur-Profil.</p></header>
    {msg&&<p className="paMsg">{msg}</p>}
    {!edit&&<button className="paPrimary" onClick={()=>setEdit(empty())}>+ Neue Neuigkeit schreiben</button>}
    {edit&&<form className="paForm" onSubmit={save}>
      <h2>{edit.id?"Neuigkeit bearbeiten":"Neue Neuigkeit"}</h2>
      <label>Überschrift*<input required maxLength={150} value={edit.title} onChange={e=>set("title",e.target.value)}/></label>
      <label>Text<textarea rows={6} maxLength={5000} value={edit.body} onChange={e=>set("body",e.target.value)}/></label>
      <fieldset><legend>BILDER (BIS 6)</legend><div className="paImgs">{edit.image_urls.map((u,i)=><figure key={u}><img src={u} alt=""/><div><button type="button" onClick={()=>set("image_urls",edit.image_urls.filter((_,j)=>j!==i))}>✕</button></div></figure>)}{edit.image_urls.length<6&&<label className="paUpload">{busy?"Lädt…":"+ Bild"}<input type="file" accept="image/*" multiple hidden onChange={upload}/></label>}</div></fieldset>
      <div className="paCols"><label>Link (optional, z. B. /heute-frei)<input value={edit.link_url||""} onChange={e=>set("link_url",e.target.value)}/></label><label>Text auf dem Knopf<input maxLength={60} value={edit.link_label} onChange={e=>set("link_label",e.target.value)} placeholder="Jetzt ansehen"/></label></div>
      <div className="paCols"><label>Sichtbar ab<input type="datetime-local" value={edit.publish_at} onChange={e=>set("publish_at",e.target.value)}/></label><div style={{display:"grid",gap:8,alignContent:"end"}}><label className="paCheck"><input type="checkbox" checked={edit.is_published} onChange={e=>set("is_published",e.target.checked)}/>Veröffentlicht</label><label className="paCheck"><input type="checkbox" checked={edit.pinned} onChange={e=>set("pinned",e.target.checked)}/>Oben anheften</label></div></div>
      <label className="paCheck"><input type="checkbox" checked={edit.auch_agentur} onChange={e=>set("auch_agentur",e.target.checked)}/>Auch bei der Agentur zeigen (nur für Members mit Agentur-Haken)</label>
      <div className="paBtns"><button className="paPrimary" disabled={busy}>Speichern</button><button type="button" onClick={()=>setEdit(null)}>Abbrechen</button>{edit.id&&<button type="button" className="paDanger" onClick={()=>remove(edit)}>Löschen</button>}</div>
    </form>}
    <section className="paList">{rows.length===0&&!edit?<p>Noch keine Neuigkeiten.</p>:rows.map(n=><article key={n.id}>{n.image_urls[0]?<img src={n.image_urls[0]} alt=""/>:<div className="paNoImg">✦</div>}<div className="paInfo"><h3>{n.pinned?"📌 ":""}{n.title}</h3><em>{n.is_published?(new Date(n.publish_at)>new Date()?`geplant für ${new Date(n.publish_at).toLocaleString("de-DE")}`:`veröffentlicht ${new Date(n.publish_at).toLocaleDateString("de-DE")}`):"Entwurf"}{n.auch_agentur?" · auch bei der Agentur":""}</em><p>{n.body.slice(0,180)}{n.body.length>180?"…":""}</p><div className="paBtns"><button onClick={()=>setEdit({...n,publish_at:toLocal(n.publish_at),link_label:n.link_label||""})}>Bearbeiten</button></div></div></article>)}</section>
  </main>;
}
