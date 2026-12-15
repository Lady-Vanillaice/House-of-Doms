"use client";
import Link from "next/link";
import {FormEvent,useEffect,useState} from "react";
import {createClient} from "../../lib/supabase/client";
import "./rechnungen.css";

type S={sender_name:string;sender_address:string;sender_email:string;tax_number:string;vat_mode:string;account_holder:string;iban:string;bic:string;prefix:string;next_no:number;payment_days:number;footer:string};
type Inv={id:string;token:string;invoice_no:string;recipient_name:string;recipient_email:string;issue_date:string;total_cents:number;status:string};
type P={text:string;qty:string;price:string};
const LEER:S={sender_name:"",sender_address:"",sender_email:"",tax_number:"",vat_mode:"kleinunternehmer",account_holder:"",iban:"",bic:"",prefix:"R",next_no:1,payment_days:7,footer:""};
const eur=(c:number)=>(c/100).toLocaleString("de-DE",{style:"currency",currency:"EUR"});
const cent=(x:string)=>Math.round(Number(String(x).replace(/\./g,"").replace(",","."))*100)||0;

export default function Rechnungen(){
 const[tab,setTab]=useState<"liste"|"neu"|"daten">("liste"),[s,setS]=useState<S>(LEER),[rows,setRows]=useState<Inv[]>([]),[msg,setMsg]=useState(""),[busy,setBusy]=useState(false),[uid,setUid]=useState("");
 const[emp,setEmp]=useState({name:"",address:"",email:"",date:"",note:""}),[pos,setPos]=useState<P[]>([{text:"",qty:"1",price:""}]);
 useEffect(()=>{void load()},[]);
 async function load(){const c=createClient();const{data:a}=await c.auth.getUser();if(!a.user){location.href="/anmelden?next=/rechnungen";return}setUid(a.user.id);const{data:ok}=await c.rpc("cashbook_is_dom");if(!ok){setMsg("Rechnungen sind nur für Members of the House.");return}
  const[{data:st,error},{data:inv}]=await Promise.all([c.from("dom_invoice_settings").select("*").eq("owner_id",a.user.id).maybeSingle(),c.from("dom_invoices").select("id,token,invoice_no,recipient_name,recipient_email,issue_date,total_cents,status").order("created_at",{ascending:false})]);
  if(error){setMsg("Rechnungen werden beim nächsten Update freigeschaltet.");return}
  if(st)setS({...LEER,...st});else{const{data:po}=await c.from("creator_payout_settings").select("account_holder,iban,bic").eq("creator_id",a.user.id).maybeSingle();const{data:pd}=await c.from("profile_details").select("display_name").eq("user_id",a.user.id).maybeSingle();setS({...LEER,sender_name:pd?.display_name||"",account_holder:po?.account_holder||"",iban:po?.iban||"",bic:po?.bic||""});setTab("daten")}
  setRows((inv||[]) as Inv[])}
 async function saveDaten(e:FormEvent){e.preventDefault();setBusy(true);setMsg("");const c=createClient();const iban=s.iban.replace(/\s+/g,"").toUpperCase();if(iban&&!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)){setBusy(false);setMsg("Die IBAN sieht nicht richtig aus.");return}
  const{error}=await c.from("dom_invoice_settings").upsert({...s,iban,bic:s.bic.trim().toUpperCase(),owner_id:uid,updated_at:new Date().toISOString()});setBusy(false);if(error){setMsg(error.message);return}setMsg("Rechnungsdaten gespeichert.");setTab("neu")}
 const summe=pos.reduce((a,p)=>a+Math.round((Number(p.qty.replace(",","."))||0)*cent(p.price)),0);
 async function erstellen(e:FormEvent){e.preventDefault();setBusy(true);setMsg("");const c=createClient();
  const items=pos.filter(p=>p.text.trim()).map(p=>({text:p.text.trim(),qty:Number(p.qty.replace(",","."))||1,price_cents:cent(p.price)}));
  const{data,error}=await c.rpc("create_dom_invoice",{p_recipient_name:emp.name,p_recipient_address:emp.address,p_recipient_email:emp.email,p_service_date:emp.date||null,p_items:items,p_note:emp.note});
  setBusy(false);if(error){setMsg(error.message);return}const r=(data||[])[0];setMsg(`Rechnung ${r?.invoice_no} erstellt.`);setEmp({name:"",address:"",email:"",date:"",note:""});setPos([{text:"",qty:"1",price:""}]);setTab("liste");await load()}
 async function status(id:string,st:string){const c=createClient();const{error}=await c.rpc("set_dom_invoice_status",{p_id:id,p_status:st});if(error){setMsg(error.message);return}setMsg(st==="bezahlt"?"Als bezahlt markiert und ins Kassenbuch übernommen.":"Status geändert.");await load()}
 const link=(t:string)=>`${location.origin}/rechnung/${t}`;
 const teilenText=(r:Inv)=>`Hallo ${r.recipient_name}, hier ist deine Rechnung ${r.invoice_no} über ${eur(r.total_cents)}. Mit dem QR-Code kannst du direkt in deiner Banking-App überweisen: ${link(r.token)}`;
 return <main className="rgPage"><header><Link href="/hub">← Creator-Bereich</Link><span>HOUSE OF DOMS · RECHNUNGEN</span><h1>Rechnungen mit QR-Code.</h1><p>Rechnung schreiben, Link an den Gast schicken, fertig. Der Gast scannt den QR-Code mit seiner Banking-App, Betrag und Verwendungszweck sind schon ausgefüllt.</p></header>
 <nav className="rgTabs"><button className={tab==="liste"?"on":""} onClick={()=>setTab("liste")}>Meine Rechnungen</button><button className={tab==="neu"?"on":""} onClick={()=>setTab("neu")}>+ Neue Rechnung</button><button className={tab==="daten"?"on":""} onClick={()=>setTab("daten")}>Meine Rechnungsdaten</button></nav>
 {msg&&<p className="rgMsg">{msg}</p>}
 {tab==="daten"&&<form className="rgBox" onSubmit={saveDaten}><h2>Absender und Bankverbindung</h2>
  <div className="rgCols"><label>Name auf der Rechnung*<input required value={s.sender_name} onChange={e=>setS({...s,sender_name:e.target.value})}/></label><label>E-Mail (optional)<input value={s.sender_email} onChange={e=>setS({...s,sender_email:e.target.value})}/></label></div>
  <label>Anschrift*<textarea required rows={3} value={s.sender_address} onChange={e=>setS({...s,sender_address:e.target.value})} placeholder={"Straße Nr.\nPLZ Ort"}/></label>
  <div className="rgCols"><label>Steuernummer oder USt-IdNr.<input value={s.tax_number} onChange={e=>setS({...s,tax_number:e.target.value})}/></label><label>Umsatzsteuer<select value={s.vat_mode} onChange={e=>setS({...s,vat_mode:e.target.value})}><option value="kleinunternehmer">Kleinunternehmerin (§ 19, keine USt.)</option><option value="ust19">19 % USt. (im Preis enthalten)</option><option value="ust7">7 % USt. (im Preis enthalten)</option></select></label></div>
  <div className="rgCols"><label>Kontoinhaberin*<input required value={s.account_holder} onChange={e=>setS({...s,account_holder:e.target.value})}/></label><label>IBAN*<input required value={s.iban} onChange={e=>setS({...s,iban:e.target.value})}/></label></div>
  <div className="rgCols"><label>BIC (optional)<input value={s.bic} onChange={e=>setS({...s,bic:e.target.value})}/></label><label>Zahlungsziel in Tagen<input type="number" min={0} max={90} value={s.payment_days} onChange={e=>setS({...s,payment_days:Number(e.target.value)})}/></label></div>
  <div className="rgCols"><label>Kürzel vor der Nummer<input value={s.prefix} maxLength={12} onChange={e=>setS({...s,prefix:e.target.value.replace(/[^A-Za-z0-9-]/g,"")})}/></label><label>Nächste Nummer<input type="number" min={1} value={s.next_no} onChange={e=>setS({...s,next_no:Math.max(1,Number(e.target.value))})}/></label></div>
  <label>Fußzeile (optional)<input value={s.footer} onChange={e=>setS({...s,footer:e.target.value})}/></label>
  <div className="rgBtns"><button className="rgPrimary" disabled={busy}>Speichern</button><small>Nächste Rechnung: {s.prefix}{s.prefix?"-":""}{new Date().getFullYear()}-{String(s.next_no).padStart(4,"0")}</small></div></form>}
 {tab==="neu"&&<form className="rgBox" onSubmit={erstellen}><h2>Neue Rechnung</h2>
  <div className="rgCols"><label>Gast (Name)*<input required value={emp.name} onChange={e=>setEmp({...emp,name:e.target.value})}/></label><label>Leistungsdatum<input type="date" value={emp.date} onChange={e=>setEmp({...emp,date:e.target.value})}/></label></div>
  <div className="rgCols"><label>Anschrift des Gastes (optional)<textarea rows={2} value={emp.address} onChange={e=>setEmp({...emp,address:e.target.value})}/></label><label>E-Mail des Gastes (optional)<input type="email" value={emp.email} onChange={e=>setEmp({...emp,email:e.target.value})}/></label></div>
  {pos.map((p,i)=><div className="rgPos" key={i}><label>Leistung<input required={i===0} value={p.text} placeholder="z. B. Session 2 Stunden" onChange={e=>setPos(pos.map((x,j)=>j===i?{...x,text:e.target.value}:x))}/></label><label>Menge<input value={p.qty} onChange={e=>setPos(pos.map((x,j)=>j===i?{...x,qty:e.target.value}:x))}/></label><label>Preis €<input inputMode="decimal" value={p.price} placeholder="150,00" onChange={e=>setPos(pos.map((x,j)=>j===i?{...x,price:e.target.value}:x))}/></label><button type="button" onClick={()=>setPos(pos.length>1?pos.filter((_,j)=>j!==i):pos)}>✕</button></div>)}
  {pos.length<10&&<div className="rgBtns"><button type="button" onClick={()=>setPos([...pos,{text:"",qty:"1",price:""}])}>+ Position</button></div>}
  <label>Hinweis auf der Rechnung (optional)<textarea rows={2} value={emp.note} onChange={e=>setEmp({...emp,note:e.target.value})}/></label>
  <div className="rgSum"><span>Gesamt</span><span>{eur(summe)}</span></div>
  <div className="rgBtns"><button className="rgPrimary" disabled={busy||summe<=0}>Rechnung erstellen</button></div></form>}
 {tab==="liste"&&<section className="rgList">{rows.length===0?<p className="rgMsg">Noch keine Rechnungen. Lege oben eine neue an.</p>:rows.map(r=><article key={r.id}><div><b>{r.invoice_no}</b><span className={"rgStatus "+r.status}>{r.status.toUpperCase()}</span><br/><small>{r.recipient_name} · {new Date(r.issue_date+"T12:00:00").toLocaleDateString("de-DE")} · {eur(r.total_cents)}</small></div>
  <div className="rgBtns"><a href={`/api/rechnung/${r.token}/pdf`} target="_blank" rel="noreferrer">PDF</a><a href={`https://wa.me/?text=${encodeURIComponent(teilenText(r))}`} target="_blank" rel="noreferrer">WhatsApp</a><a href={`mailto:${r.recipient_email}?subject=${encodeURIComponent("Rechnung "+r.invoice_no)}&body=${encodeURIComponent(teilenText(r))}`}>E-Mail</a><button onClick={()=>navigator.clipboard?.writeText(link(r.token)).then(()=>setMsg("Link kopiert."))}>Link kopieren</button>{r.status!=="bezahlt"?<button className="rgPrimary" onClick={()=>status(r.id,"bezahlt")}>Bezahlt</button>:<button onClick={()=>status(r.id,"offen")}>Doch offen</button>}{r.status==="offen"&&<button onClick={()=>status(r.id,"storniert")}>Stornieren</button>}</div></article>)}</section>}
 </main>
}
