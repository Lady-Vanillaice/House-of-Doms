"use client";
import Link from "next/link";
import {useEffect,useState} from "react";
import {createClient} from "../../../lib/supabase/client";
import "../admin.css";
import "../../eventfotos/eventfotos.css";

type W={id:string;member_name:string;file_url:string;kind:string;note:string;credit:string;used_at:string|null;created_at:string};
export default function WerbematerialAdmin(){
 const[rows,setRows]=useState<W[]>([]),[gate,setGate]=useState(""),[filter,setFilter]=useState("alle");
 useEffect(()=>{void load()},[]);
 async function load(){const{data,error}=await createClient().rpc("admin_promo_material");if(error){setGate(error.message.includes("Admin")?"Kein Plattform-Admin-Zugriff.":"Werbematerial wird beim nächsten Update freigeschaltet.");return}setRows((data||[]) as W[])}
 async function used(w:W){await createClient().from("promo_material").update({used_at:w.used_at?null:new Date().toISOString()}).eq("id",w.id);await load()}
 if(gate)return <main className="platformAdmin"><header><Link href="/plattform-admin">← Plattform-Admin</Link><h1>Werbematerial</h1></header><section className="adminGate">{gate}</section></main>;
 const list=rows.filter(w=>filter==="alle"||(filter==="neu"?!w.used_at:w.kind===filter));
 return <main className="platformAdmin"><header><Link href="/plattform-admin">← Plattform-Admin</Link><span>WERBEMATERIAL</span><h1>Werbematerial der Members</h1><p>Fotos und Videos, die Members für Werbung freigegeben haben. Zieht ein Member etwas zurück, verschwindet es hier.</p><p>{["alle","neu","bild","video"].map(f=><button key={f} onClick={()=>setFilter(f)} style={{marginRight:8,background:filter===f?"#8b1421":"#1a1410",color:"#fff",border:"1px solid #3b3022",padding:"6px 12px",cursor:"pointer"}}>{f==="alle"?"Alle":f==="neu"?"Noch nicht verwendet":f==="bild"?"Bilder":"Videos"}</button>)}</p></header>
 <section className="evGrid">{list.map(w=><figure key={w.id}>{w.used_at&&<span className="evStatus frei">VERWENDET</span>}{w.kind==="video"?<video src={w.file_url} muted playsInline controls preload="metadata"/>:<img src={w.file_url} alt=""/>}<figcaption><b>{w.member_name}</b> · {new Date(w.created_at).toLocaleDateString("de-DE")}{w.note&&<><br/>{w.note}</>}{w.credit&&<><br/><i>{w.credit}</i></>}</figcaption><div className="evBtns"><a href={w.file_url} download target="_blank" rel="noreferrer">Herunterladen</a><button onClick={()=>used(w)}>{w.used_at?"Nicht verwendet":"Als verwendet markieren"}</button></div></figure>)}</section></main>
}
