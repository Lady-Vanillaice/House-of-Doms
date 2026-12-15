"use client";
import Link from "next/link";
import {useEffect,useState} from "react";
import {createClient} from "../../lib/supabase/client";
import "../rechnungen/rechnungen.css";
import "./eventfotos.css";

type F={id:string;image_url:string;caption:string;event_name:string;event_date:string|null;member_name:string|null;member_slug:string|null};
export default function Eventfotos(){
 const[rows,setRows]=useState<F[]|null>(null);
 useEffect(()=>{void createClient().rpc("get_event_photos",{p_slug:null,p_limit:120}).then(({data})=>setRows((data||[]) as F[]))},[]);
 return <main className="rgPage"><header><Link href="/discover">← Discover</Link><span>HOUSE OF DOMS · EVENTFOTOS</span><h1>Aus dem House.</h1><p>Bilder von Shows, Partys und Auftritten unserer Members of the House.</p></header>
 {rows===null?<p className="rgMsg">Lädt…</p>:rows.length===0?<p className="rgMsg">Bald gibt es hier die ersten Eventfotos.</p>:<section className="evGrid">{rows.map(f=><figure key={f.id}><img src={f.image_url} alt={f.caption||f.event_name||"Eventfoto"} loading="lazy"/><figcaption>{f.event_name&&<b>{f.event_name}</b>}{f.event_name&&f.caption?" · ":""}{f.caption}{f.member_slug&&<><br/><Link href={`/d/${f.member_slug}`}>{f.member_name}</Link></>}</figcaption></figure>)}</section>}</main>
}
