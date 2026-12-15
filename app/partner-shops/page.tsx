"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "../../lib/supabase/client";
import "./partner-shops.css";

type Shop={id:string;slug:string;name:string;tagline:string;description:string;categories:string[];image_urls:string[];instagram_url:string|null;discount_code:string|null;discount_text:string};

function Gallery({shop}:{shop:Shop}){
  const imgs=(shop.image_urls||[]).filter(Boolean);
  const[i,setI]=useState(0);
  if(imgs.length===0)return <div className="psGallery empty"><span>{shop.name}</span></div>;
  return <div className="psGallery">
    <img src={imgs[i]} alt={`${shop.name} – Bild ${i+1}`} loading="lazy"/>
    {imgs.length>1&&<div className="psThumbs">{imgs.map((u,n)=><button key={u+n} type="button" className={n===i?"on":""} onClick={()=>setI(n)} aria-label={`Bild ${n+1}`}><img src={u} alt="" loading="lazy"/></button>)}</div>}
  </div>;
}

function Code({code}:{code:string}){
  const[copied,setCopied]=useState(false);
  return <button type="button" className="psCode" onClick={async()=>{try{await navigator.clipboard.writeText(code);setCopied(true);setTimeout(()=>setCopied(false),1800)}catch{}}}>
    <small>RABATTCODE</small><b>{code}</b><em>{copied?"Kopiert ✓":"Tippen zum Kopieren"}</em>
  </button>;
}

export default function PartnerShopsPage(){
  const[shops,setShops]=useState<Shop[]|null>(null),[cat,setCat]=useState("Alle"),[err,setErr]=useState("");
  useEffect(()=>{document.title="Partner-Shops · Fetisch-Mode | House of Doms";void(async()=>{const s=createClient();const{data,error}=await s.rpc("get_partner_shops");if(error){setErr("Partner-Shops konnten nicht geladen werden.");setShops([]);return}setShops((data||[]) as Shop[])})()},[]);
  const cats=["Alle",...Array.from(new Set((shops||[]).flatMap(s=>s.categories||[])))];
  const list=(shops||[]).filter(s=>cat==="Alle"||(s.categories||[]).includes(cat));
  return <main className="psPage">
    <header className="psHero">
      <Link href="/" className="psBack">← House of Doms</Link>
      <span>PARTNER-SHOPS · FETISCH-MODE</span>
      <h1>Outfits, Latex & Leder<br/>von unseren Partnern.</h1>
      <p>Ausgewählte Shops für Fetisch-Kleidung, Latex, Leder und Accessoires. Mit unseren Partner-Codes sparst du beim Einkauf. Der Kauf läuft direkt beim jeweiligen Shop.</p>
    </header>
    {cats.length>2&&<nav className="psFilter">{cats.map(c=><button key={c} type="button" className={c===cat?"on":""} onClick={()=>setCat(c)}>{c}</button>)}</nav>}
    {shops===null?<p className="psInfo">Partner-Shops werden geladen …</p>:list.length===0?<p className="psInfo">{err||"Bald findest du hier unsere Partner-Shops für Fetisch-Mode."}</p>:
    <section className="psGrid">{list.map(s=><article key={s.id} className="psCard">
      <Gallery shop={s}/>
      <div className="psBody">
        {s.categories?.length>0&&<div className="psTags">{s.categories.map(c=><span key={c}>{c}</span>)}</div>}
        <h2>{s.name}</h2>
        {s.tagline&&<h3>{s.tagline}</h3>}
        {s.description&&<p>{s.description}</p>}
        {(s.discount_code||s.discount_text)&&<div className="psDeal">{s.discount_text&&<strong>{s.discount_text}</strong>}{s.discount_code&&<Code code={s.discount_code}/>}</div>}
        <div className="psActions">
          <a className="psBuy" href={`/partner-shops/go/${encodeURIComponent(s.slug)}`} target="_blank" rel="noopener sponsored">Zum Shop ↗</a>
          {s.instagram_url&&<a className="psInsta" href={s.instagram_url} target="_blank" rel="noopener">Instagram ↗</a>}
        </div>
      </div>
    </article>)}</section>}
    <aside className="psNote">
      <strong>Du hast einen Fetisch-Shop?</strong>
      <p>Werde Partner von House of Doms: Wir stellen deinen Shop hier vor, du verlinkst uns auf deiner Seite oder bei Instagram. Schreib uns über das <Link href="/impressum">Impressum</Link>.</p>
      <small>Hinweis: Links auf dieser Seite sind Partner-Links. House of Doms erhält ggf. eine Provision, für dich ändert sich der Preis nicht.</small>
    </aside>
  </main>;
}
