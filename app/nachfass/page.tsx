"use client";
import Link from "next/link";
import {useEffect,useState} from "react";
import {createClient} from "../../lib/supabase/client";
import "../frage/frage.css";

type L={slug:string;domina:string;opted_out:boolean};
export default function Nachfass(){
 const[t,setT]=useState(""),[l,setL]=useState<L|null>(null),[done,setDone]=useState(false),[err,setErr]=useState("");
 useEffect(()=>{const tok=new URL(location.href).searchParams.get("t")||"";setT(tok);void(async()=>{const{data}=await createClient().rpc("follow_up_landing",{p_token:tok});const r=(data||[])[0] as L|undefined;if(r){setL(r);setDone(r.opted_out)}else setErr("Dieser Link ist nicht mehr gültig.")})()},[]);
 async function abmelden(){const{data,error}=await createClient().rpc("follow_up_optout",{p_token:t});if(error||!data){setErr("Das hat leider nicht geklappt.");return}setDone(true)}
 return <main className="fgPage"><header><span>HOUSE OF DOMS</span><h1>{l?`Zurück zu ${l.domina}`:"House of Doms"}</h1></header>
 {err&&<p className="fgErr">{err}</p>}
 {l&&<section className="fgChat fgForm" style={{gap:16}}>
  <Link href={`/d/${l.slug}?chat=${t}`} style={{background:"#8b1421",color:"#fff",padding:"14px 18px",textDecoration:"none",fontWeight:800,textAlign:"center"}}>Zum Chat mit {l.domina}</Link>
  {done?<p className="fgHint">Du bekommst keine weiteren Nachfass-Mails mehr. Danke!</p>:<button type="button" onClick={abmelden} style={{background:"transparent",border:"1px solid #3b3022",color:"#cbbba8"}}>Keine weiteren Mails dieser Art</button>}
 </section>}</main>
}
