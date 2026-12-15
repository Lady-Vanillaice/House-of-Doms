"use client";
import Link from "next/link";
import {FormEvent,useEffect,useState} from "react";
import {createClient} from "../../lib/supabase/client";
import "../rechnungen/rechnungen.css";

type P={id?:string;title:string;description:string;items:string[];price_cents:number;compare_cents:number|null;validity_text:string;is_active:boolean;sort_order:number};
const LEER:P={title:"",description:"",items:[""],price_cents:0,compare_cents:null,validity_text:"",is_active:true,sort_order:100};
const eur=(c:number)=>(c/100).toLocaleString("de-DE",{style:"currency",currency:"EUR"});
const cent=(x:string)=>Math.round(Number(String(x).replace(/\./g,"").replace(",","."))*100)||0;
const euroText=(c:number|null)=>c?String(c/100).replace(".",","):"";
const VORLAGEN:P[]=[
 {...LEER,title:"Kennenlernen",description:"Für deinen ersten Besuch im Studio.",items:["Vorgespräch 15 Min.","Session 60 Min.","Nachgespräch"],price_cents:30000},
 {...LEER,title:"3er-Erziehungspaket",description:"Drei Sessions, die aufeinander aufbauen.",items:["3 × Session à 2 Std.","Aufgaben zwischen den Terminen"],price_cents:150000,compare_cents:180000,validity_text:"3 Monate gültig"},
];

export default function Pakete(){
 const[rows,setRows]=useState<P[]>([]),[edit,setEdit]=useState<P|null>(null),[uid,setUid]=useState(""),[msg,setMsg]=useState(""),[calc,setCalc]=useState(true),[preis,setPreis]=useState(""),[statt,setStatt]=useState(""),[slug,setSlug]=useState("");
 useEffect(()=>{void load()},[]);
 async function load(){const c=createClient();const{data:a}=await c.auth.getUser();if(!a.user){location.href="/anmelden?next=/pakete";return}setUid(a.user.id);const[{data,error},{data:site}]=await Promise.all([c.from("dom_packages").select("*").order("sort_order").order("price_cents"),c.from("domina_sites").select("slug,price_calculator_enabled").eq("owner_id",a.user.id).maybeSingle()]);if(error){setMsg("Pakete werden beim nächsten Update freigeschaltet.");return}setRows((data||[]) as P[]);if(site){setSlug(site.slug);setCalc(site.price_calculator_enabled!==false)}}
 function start(p:P){setEdit({...p,items:p.items.length?p.items:[""]});setPreis(euroText(p.price_cents));setStatt(euroText(p.compare_cents))}
 async function save(e:FormEvent){e.preventDefault();if(!edit)return;const c=createClient();const payload={owner_id:uid,title:edit.title.trim(),description:edit.description.trim(),items:edit.items.map(x=>x.trim()).filter(Boolean),price_cents:cent(preis),compare_cents:statt?cent(statt):null,validity_text:edit.validity_text.trim(),is_active:edit.is_active,sort_order:edit.sort_order,updated_at:new Date().toISOString()};
  if(payload.price_cents<100){setMsg("Bitte einen Paketpreis eingeben.");return}if(payload.compare_cents&&payload.compare_cents<=payload.price_cents)payload.compare_cents=null;
  const{error}=edit.id?await c.from("dom_packages").update(payload).eq("id",edit.id):await c.from("dom_packages").insert(payload);if(error){setMsg(error.message);return}setEdit(null);setMsg("Paket gespeichert.");await load()}
 async function remove(p:P){if(!p.id||!confirm(`„${p.title}“ löschen?`))return;await createClient().from("dom_packages").delete().eq("id",p.id);setEdit(null);await load()}
 async function toggleCalc(v:boolean){setCalc(v);const{error}=await createClient().from("domina_sites").update({price_calculator_enabled:v}).eq("owner_id",uid);setMsg(error?error.message:v?"Preisrechner auf deiner Homepage ist an.":"Preisrechner ist aus.")}
 return <main className="rgPage"><header><Link href="/hub">← Creator-Bereich</Link><span>HOUSE OF DOMS · PREISRECHNER & PAKETE</span><h1>Preise, die Gäste verstehen.</h1><p>Auf deiner Homepage rechnen Gäste mit deinen Preisen aus den Buchungseinstellungen selbst aus, was ihre Wunsch-Session kostet. Dazu zeigst du feste Pakete mit Paketpreis.</p></header>
 {msg&&<p className="rgMsg">{msg}</p>}
 <section className="rgBox"><h2>Preisrechner</h2><label style={{display:"flex",gap:10,alignItems:"center",fontSize:"1rem",color:"#f4eee5"}}><input type="checkbox" style={{width:"auto"}} checked={calc} onChange={e=>void toggleCalc(e.target.checked)} disabled={!slug}/>Preisrechner auf meiner Homepage zeigen</label><small style={{color:"#a99b89"}}>{slug?<>Preise änderst du unter <Link href="/kalender/einstellungen" style={{color:"#cda45c"}}>Kalender → Einstellungen</Link>. Ansehen: <Link href={`/d/${slug}#preise`} style={{color:"#cda45c"}}>deine Homepage</Link></>:<>Lege zuerst deine <Link href="/homepage-builder" style={{color:"#cda45c"}}>Creator-Seite</Link> an.</>}</small></section>
 {!edit&&<div className="rgBtns" style={{marginTop:22}}><button className="rgPrimary" onClick={()=>start(LEER)}>+ Neues Paket</button>{rows.length===0&&VORLAGEN.map(v=><button key={v.title} onClick={()=>start(v)}>Vorlage: {v.title}</button>)}</div>}
 {edit&&<form className="rgBox" onSubmit={save}><h2>{edit.id?"Paket bearbeiten":"Neues Paket"}</h2>
  <div className="rgCols"><label>Name des Pakets*<input required maxLength={100} value={edit.title} onChange={e=>setEdit({...edit,title:e.target.value})}/></label><label>Gültigkeit (optional)<input maxLength={80} placeholder="z. B. 3 Monate gültig" value={edit.validity_text} onChange={e=>setEdit({...edit,validity_text:e.target.value})}/></label></div>
  <label>Kurzbeschreibung<textarea rows={2} maxLength={1000} value={edit.description} onChange={e=>setEdit({...edit,description:e.target.value})}/></label>
  <fieldset style={{border:"1px solid #2a2219",padding:12,display:"grid",gap:8}}><legend style={{color:"#cda45c",fontSize:12,letterSpacing:".1em"}}>ENTHALTEN</legend>{edit.items.map((it,i)=><div key={i} style={{display:"flex",gap:8}}><input value={it} placeholder="z. B. 3 × Session à 2 Std." onChange={e=>setEdit({...edit,items:edit.items.map((x,j)=>j===i?e.target.value:x)})}/><button type="button" className="rgBtns" style={{background:"#1a1410",color:"#f2e8da",border:"1px solid #3b3022",padding:"0 12px"}} onClick={()=>setEdit({...edit,items:edit.items.length>1?edit.items.filter((_,j)=>j!==i):[""]})}>✕</button></div>)}{edit.items.length<10&&<div className="rgBtns"><button type="button" onClick={()=>setEdit({...edit,items:[...edit.items,""]})}>+ Punkt</button></div>}</fieldset>
  <div className="rgCols"><label>Paketpreis €*<input required inputMode="decimal" value={preis} onChange={e=>setPreis(e.target.value)} placeholder="1500"/></label><label>Statt-Preis € (optional, durchgestrichen)<input inputMode="decimal" value={statt} onChange={e=>setStatt(e.target.value)} placeholder="1800"/></label></div>
  <label style={{display:"flex",gap:10,alignItems:"center"}}><input type="checkbox" style={{width:"auto"}} checked={edit.is_active} onChange={e=>setEdit({...edit,is_active:e.target.checked})}/>Auf der Homepage zeigen</label>
  <div className="rgBtns"><button className="rgPrimary">Speichern</button><button type="button" onClick={()=>setEdit(null)}>Abbrechen</button>{edit.id&&<button type="button" onClick={()=>remove(edit)}>Löschen</button>}</div></form>}
 <section className="rgList">{rows.map(p=><article key={p.id}><div><b>{p.title}</b>{!p.is_active&&<span className="rgStatus storniert">AUS</span>}<br/><small>{eur(p.price_cents)}{p.compare_cents?` statt ${eur(p.compare_cents)}`:""}{p.validity_text?` · ${p.validity_text}`:""} · {p.items.filter(Boolean).join(", ")}</small></div><div className="rgBtns"><button onClick={()=>start(p)}>Bearbeiten</button></div></article>)}</section></main>
}
