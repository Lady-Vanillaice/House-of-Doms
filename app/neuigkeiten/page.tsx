"use client";
import Link from "next/link";
import {useEffect,useState} from "react";
import {createClient} from "../../lib/supabase/client";
import "./neuigkeiten.css";

type N={id:string;title:string;body:string;image_urls:string[];link_url:string|null;link_label:string;publish_at:string;pinned:boolean;is_read:boolean};
export default function Neuigkeiten(){
 const[rows,setRows]=useState<N[]|null>(null),[msg,setMsg]=useState("");
 useEffect(()=>{void load()},[]);
 async function load(){const s=createClient();const{data:a}=await s.auth.getUser();if(!a.user){location.href="/anmelden?next=/neuigkeiten";return}const{data,error}=await s.rpc("get_platform_news");if(error){setMsg("Neuigkeiten sind gleich da. Bitte später noch einmal schauen.");setRows([]);return}const list=(data||[]) as N[];setRows(list);if(list.some(n=>!n.is_read))await s.rpc("mark_platform_news_read",{p_id:null})}
 const neu=(rows||[]).filter(n=>!n.is_read).length;
 return <main className="newsPage"><header><Link href="/hub">← Creator-Bereich</Link><span>HOUSE OF DOMS · NEUIGKEITEN</span><h1>Neu im House.</h1><p>Neue Funktionen, Aktionen und Hinweise für alle Members of the House.</p></header>
 {msg&&<p className="newsEmpty">{msg}</p>}
 {rows&&rows.length>0&&<div className="newsTools"><span>{neu>0?`${neu} neue Neuigkeit${neu===1?"":"en"}`:"Alles gelesen"}</span></div>}
 <section className="newsList">{rows===null?<p className="newsEmpty">Lädt…</p>:rows.length===0&&!msg?<p className="newsEmpty">Noch keine Neuigkeiten.</p>:rows.map(n=><article key={n.id} className={n.is_read?"":"unread"}><small>{n.pinned?"📌 ANGEHEFTET · ":""}{new Date(n.publish_at).toLocaleDateString("de-DE",{day:"numeric",month:"long",year:"numeric"})}</small><h2>{n.title}</h2>{n.body&&<p>{n.body}</p>}{n.image_urls.length>0&&<div className="newsImgs">{n.image_urls.map(u=><img key={u} src={u} alt=""/>)}</div>}{n.link_url&&<Link className="newsLink" href={n.link_url}>{n.link_label||"Ansehen"} →</Link>}</article>)}</section></main>
}
