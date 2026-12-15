"use client";

import Link from "next/link";
import { ChangeEvent, FormEvent, useEffect, useState } from "react";
import { createClient } from "../../../lib/supabase/client";
import "../admin.css";
import "./partner-admin.css";

type Shop={id?:string;slug:string;name:string;tagline:string;description:string;categories:string[];image_urls:string[];shop_url:string;affiliate_url:string|null;discount_code:string|null;discount_text:string;instagram_url:string|null;commission_note:string;contact_note:string;backlink_status:string;is_active:boolean;sort_order:number;click_count?:number;last_click_at?:string|null};
const SITE="https://www.house-of-doms.com";
const empty:Shop={slug:"",name:"",tagline:"",description:"",categories:[],image_urls:[],shop_url:"",affiliate_url:null,discount_code:null,discount_text:"",instagram_url:null,commission_note:"",contact_note:"",backlink_status:"offen",is_active:true,sort_order:100};
const backlinkLabel:Record<string,string>={offen:"Noch nicht angefragt",angefragt:"Angefragt",eingebaut:"Banner auf Homepage",instagram:"Erwähnung auf Instagram",beides:"Homepage + Instagram"};
const toSlug=(x:string)=>x.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g,"").replace(/ß/g,"ss").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,60);
const orNull=(x:string|null)=>{const t=String(x||"").trim();return t?t:null};

function badgeHtml(s:Shop){return `<a href="${SITE}/?ref=${s.slug}" target="_blank" rel="noopener"><img src="${SITE}/partner-badge.svg" alt="Offizieller Partner von House of Doms" width="320" height="96"></a>`}
function instaText(s:Shop){return `Wir sind jetzt offizieller Partner von House of Doms 🖤 Die Plattform für Members of the House, Studios und Langzeiterziehung. Schaut vorbei: www.house-of-doms.com${s.discount_code?` – und mit dem Code ${s.discount_code} spart ihr bei uns.`:""} #fetisch #domina #houseofdoms`}

export default function PartnerShopsAdmin(){
  const[rows,setRows]=useState<Shop[]>([]),[edit,setEdit]=useState<Shop|null>(null),[msg,setMsg]=useState(""),[gate,setGate]=useState(""),[busy,setBusy]=useState(false),[copied,setCopied]=useState("");
  useEffect(()=>{void load()},[]);
  async function load(){const s=createClient();const{data:u}=await s.auth.getUser();if(!u.user){setGate("Bitte zuerst anmelden.");return}const{data:ok}=await s.rpc("is_platform_admin",{p_user:u.user.id});if(!ok){setGate("Kein Plattform-Admin-Zugriff.");return}const{data,error}=await s.from("partner_shops").select("*").order("sort_order").order("name");if(error){setMsg(error.message);return}setRows((data||[]) as Shop[])}
  function set<K extends keyof Shop>(k:K,v:Shop[K]){setEdit(e=>e?{...e,[k]:v}:e)}
  async function upload(ev:ChangeEvent<HTMLInputElement>){if(!edit)return;const files=Array.from(ev.target.files||[]);ev.target.value="";if(!files.length)return;setBusy(true);setMsg("");try{const s=createClient();const{data:u}=await s.auth.getUser();if(!u.user)throw new Error("Nicht angemeldet");const urls:string[]=[];for(const f of files.slice(0,8-edit.image_urls.length)){if(f.size>8*1024*1024)throw new Error(`${f.name} ist größer als 8 MB.`);const ext=(f.name.split(".").pop()||"jpg").toLowerCase().replace(/[^a-z0-9]/g,"");const path=`${u.user.id}/partner-shops/${Date.now()}-${Math.random().toString(36).slice(2,8)}.${ext}`;const{error}=await s.storage.from("domina-site-media").upload(path,f,{contentType:f.type,upsert:false});if(error)throw new Error("Hochladen fehlgeschlagen: "+error.message);urls.push(s.storage.from("domina-site-media").getPublicUrl(path).data.publicUrl)}setEdit(e=>e?{...e,image_urls:[...e.image_urls,...urls].slice(0,8)}:e)}catch(e:any){setMsg(e.message||String(e))}finally{setBusy(false)}}
  function moveImg(i:number,d:number){if(!edit)return;const a=[...edit.image_urls];const j=i+d;if(j<0||j>=a.length)return;[a[i],a[j]]=[a[j],a[i]];set("image_urls",a)}
  async function save(e:FormEvent){e.preventDefault();if(!edit)return;setBusy(true);setMsg("");const s=createClient();const slug=edit.slug||toSlug(edit.name);const payload={slug,name:edit.name.trim(),tagline:edit.tagline.trim(),description:edit.description.trim(),categories:edit.categories.map(c=>c.trim()).filter(Boolean),image_urls:edit.image_urls,shop_url:edit.shop_url.trim(),affiliate_url:orNull(edit.affiliate_url),discount_code:orNull(edit.discount_code),discount_text:edit.discount_text.trim(),instagram_url:orNull(edit.instagram_url),commission_note:edit.commission_note.trim(),contact_note:edit.contact_note.trim(),backlink_status:edit.backlink_status,is_active:edit.is_active,sort_order:Number(edit.sort_order)||100,updated_at:new Date().toISOString()};const{error}=edit.id?await s.from("partner_shops").update(payload).eq("id",edit.id):await s.from("partner_shops").insert(payload);setBusy(false);if(error){setMsg(error.message.includes("https")||error.message.includes("check")?"Bitte alle Links mit https:// eingeben.":error.message);return}setEdit(null);setMsg("Gespeichert.");await load()}
  async function remove(s0:Shop){if(!s0.id||!window.confirm(`${s0.name} wirklich löschen?`))return;const s=createClient();const{error}=await s.from("partner_shops").delete().eq("id",s0.id);if(error){setMsg(error.message);return}setEdit(null);await load()}
  async function copy(key:string,text:string){try{await navigator.clipboard.writeText(text);setCopied(key);setTimeout(()=>setCopied(""),1800)}catch{}}
  if(gate)return <main className="platformAdmin"><header><Link href="/plattform-admin">← Plattform-Admin</Link><h1>Partner-Shops</h1></header><section className="adminGate">{gate}</section></main>;
  return <main className="platformAdmin paShops">
    <header><Link href="/plattform-admin">← Plattform-Admin</Link><span>PARTNER-SHOPS</span><h1>Fetisch-Mode-Partner</h1><p>Shops mit Bildern, Kauf-Link, Rabattcode und Provision. Öffentlich unter <Link href="/partner-shops">/partner-shops</Link>.</p></header>
    {msg&&<p className="paMsg">{msg}</p>}
    {!edit&&<button className="paPrimary" onClick={()=>setEdit({...empty})}>+ Neuen Partner-Shop anlegen</button>}
    {edit&&<form className="paForm" onSubmit={save}>
      <h2>{edit.id?`${edit.name} bearbeiten`:"Neuer Partner-Shop"}</h2>
      <div className="paCols">
        <label>Name des Shops*<input required value={edit.name} onChange={e=>{set("name",e.target.value);if(!edit.id)set("slug",toSlug(e.target.value))}}/></label>
        <label>Kurzer Satz (z. B. „Latex nach Maß aus Berlin“)<input value={edit.tagline} onChange={e=>set("tagline",e.target.value)}/></label>
      </div>
      <label>Beschreibung<textarea rows={4} value={edit.description} onChange={e=>set("description",e.target.value)}/></label>
      <label>Kategorien (mit Komma trennen, z. B. Latex, Leder, Dessous)<input value={edit.categories.join(", ")} onChange={e=>set("categories",e.target.value.split(","))}/></label>
      <fieldset><legend>Bilder ({edit.image_urls.length}/8) – das erste ist das Titelbild</legend>
        <div className="paImgs">{edit.image_urls.map((u,i)=><figure key={u}><img src={u} alt=""/><div><button type="button" onClick={()=>moveImg(i,-1)} disabled={i===0}>←</button><button type="button" onClick={()=>set("image_urls",edit.image_urls.filter(x=>x!==u))}>✕</button><button type="button" onClick={()=>moveImg(i,1)} disabled={i===edit.image_urls.length-1}>→</button></div></figure>)}
        {edit.image_urls.length<8&&<label className="paUpload">{busy?"Lädt …":"+ Bilder hochladen"}<input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={upload} disabled={busy}/></label>}</div>
      </fieldset>
      <fieldset><legend>Links</legend>
        <label>Shop-Link*<input required type="url" placeholder="https://…" value={edit.shop_url} onChange={e=>set("shop_url",e.target.value)}/></label>
        <label>Provisions-/Affiliate-Link (optional – wird statt Shop-Link genutzt)<input type="url" placeholder="https://…?ref=houseofdoms" value={edit.affiliate_url||""} onChange={e=>set("affiliate_url",e.target.value)}/></label>
        <label>Instagram des Shops<input type="url" placeholder="https://instagram.com/…" value={edit.instagram_url||""} onChange={e=>set("instagram_url",e.target.value)}/></label>
      </fieldset>
      <fieldset><legend>Rabatt für Besucher</legend><div className="paCols">
        <label>Rabattcode<input value={edit.discount_code||""} placeholder="HOD10" onChange={e=>set("discount_code",e.target.value.toUpperCase())}/></label>
        <label>Text dazu<input value={edit.discount_text} placeholder="10 % auf alles" onChange={e=>set("discount_text",e.target.value)}/></label>
      </div></fieldset>
      <fieldset><legend>Intern (nur für dich sichtbar)</legend>
        <label>Provision / Absprache<input value={edit.commission_note} placeholder="z. B. 10 % Provision, monatliche Abrechnung" onChange={e=>set("commission_note",e.target.value)}/></label>
        <label>Kontakt / Notizen<textarea rows={2} value={edit.contact_note} onChange={e=>set("contact_note",e.target.value)}/></label>
        <div className="paCols">
          <label>Gegen-Werbung<select value={edit.backlink_status} onChange={e=>set("backlink_status",e.target.value)}>{Object.entries(backlinkLabel).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
          <label>Reihenfolge (kleiner = weiter oben)<input type="number" value={edit.sort_order} onChange={e=>set("sort_order",Number(e.target.value))}/></label>
        </div>
        <label className="paCheck"><input type="checkbox" checked={edit.is_active} onChange={e=>set("is_active",e.target.checked)}/> Öffentlich anzeigen</label>
      </fieldset>
      <div className="paBtns"><button className="paPrimary" disabled={busy}>Speichern</button><button type="button" onClick={()=>setEdit(null)}>Abbrechen</button>{edit.id&&<button type="button" className="paDanger" onClick={()=>remove(edit)}>Löschen</button>}</div>
    </form>}
    <section className="paList">{rows.length===0&&!edit?<p>Noch keine Partner-Shops angelegt.</p>:rows.map(s=><article key={s.id}>
      {s.image_urls?.[0]?<img src={s.image_urls[0]} alt=""/>:<div className="paNoImg">{s.name.slice(0,1)}</div>}
      <div className="paInfo">
        <h3>{s.name} {!s.is_active&&<em>(ausgeblendet)</em>}</h3>
        <p><b>{s.click_count||0}</b> Klicks zum Shop{s.last_click_at?` · zuletzt ${new Date(s.last_click_at).toLocaleDateString("de-DE")}`:""}</p>
        <p>{s.discount_code?`Code ${s.discount_code}`:"Kein Rabattcode"} · {s.affiliate_url?"Provisions-Link aktiv":"Kein Provisions-Link"}{s.commission_note?` · ${s.commission_note}`:""}</p>
        <p>Gegen-Werbung: <b>{backlinkLabel[s.backlink_status]||s.backlink_status}</b></p>
        <div className="paBtns"><button onClick={()=>setEdit({...s,categories:s.categories||[],image_urls:s.image_urls||[]})}>Bearbeiten</button><button onClick={()=>copy(`b-${s.id}`,badgeHtml(s))}>{copied===`b-${s.id}`?"Kopiert ✓":"Banner-Code für Shop kopieren"}</button><button onClick={()=>copy(`i-${s.id}`,instaText(s))}>{copied===`i-${s.id}`?"Kopiert ✓":"Instagram-Text kopieren"}</button></div>
      </div>
    </article>)}</section>
    <section className="paBadge"><h2>So sieht das Partner-Banner aus</h2><img src="/partner-badge.svg" alt="Partner von House of Doms" width={320} height={96}/><p>Über „Banner-Code kopieren“ bekommst du den fertigen HTML-Schnipsel für die Homepage des Shops. Besucher, die darüber kommen, landen mit <code>?ref=shopname</code> auf House of Doms.</p></section>
  </main>;
}
