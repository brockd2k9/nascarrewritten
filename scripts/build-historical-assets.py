#!/usr/bin/env python3
"""Collect historical NASCAR media from team-history archive pages, Wikipedia and Wikimedia Commons."""
import concurrent.futures, html, json, os, re, time, zipfile
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urljoin, quote, urlparse
import requests
from difflib import SequenceMatcher

ROOT = Path(".")
OUT = Path("nascar-assets")
for folder in ("drivers", "teams", "manufacturers", "tracks"):
    (OUT / folder).mkdir(parents=True, exist_ok=True)
S = requests.Session()
S.headers.update({"User-Agent":"NASCARRewrittenArchive/2.0 (personal historical archive)"})
COMMONS = "https://commons.wikimedia.org/w/api.php"
WIKI = "https://en.wikipedia.org/api/rest_v1/page/summary/"
AA = "https://www.asphaltarchives.com"
TIMEOUT = 25

def slug(s):
    return re.sub(r"[^a-z0-9]+","-",str(s).lower()).strip("-")[:90] or "asset"
def norm(s):
    return re.sub(r"[^a-z0-9]+"," ",str(s).lower()).strip()
def score(a,b):
    a,b=norm(a),norm(b)
    if not a or not b: return 0
    if a in b or b in a: return 1
    aa,bb=set(a.split()),set(b.split())
    return max(len(aa&bb)/max(1,len(aa)),SequenceMatcher(None,a,b).ratio())
def get(url):
    for i in range(3):
        try:
            r=S.get(url,timeout=TIMEOUT)
            if r.status_code in (429,500,502,503,504):
                time.sleep(i+1); continue
            r.raise_for_status()
            return r
        except Exception:
            if i==2: return None
            time.sleep(i+1)
    return None

class PageParser(HTMLParser):
    def __init__(self):
        super().__init__(); self.links=[]; self.images=[]; self.cur=None
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag=="a" and a.get("href"):
            self.cur={"href":urljoin(AA,a["href"]),"text":""}
            self.links.append(self.cur)
        if tag=="img":
            src=a.get("data-src") or a.get("data-image") or a.get("src")
            if src and not src.startswith("data:"):
                self.images.append((urljoin(AA,src),a.get("alt","")))
            ss=a.get("srcset","")
            for item in ss.split(","):
                u=item.strip().split(" ")[0]
                if u.startswith("http"): self.images.append((u,a.get("alt","")))
    def handle_data(self,data):
        if self.cur: self.cur["text"] += data.strip()+" "
    def handle_endtag(self,tag):
        if tag=="a": self.cur=None


class RRParser(HTMLParser):
    def __init__(self):
        super().__init__(); self.links=[]; self.images=[]; self.cur=None
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag=="a" and a.get("href"):
            self.cur={"href":urljoin("https://racersreunion.com",a["href"]),"text":""}
            self.links.append(self.cur)
        if tag=="img":
            src=a.get("data-src") or a.get("data-lazy-src") or a.get("src")
            if src and not src.startswith("data:"):
                self.images.append((urljoin("https://racersreunion.com",src),a.get("alt","")))
            for item in a.get("srcset","").split(","):
                u=item.strip().split(" ")[0]
                if u.startswith("http"): self.images.append((u,a.get("alt","")))
    def handle_data(self,data):
        if self.cur: self.cur["text"] += data.strip()+" "
    def handle_endtag(self,tag):
        if tag=="a": self.cur=None


def scrape_racersreunion_search(name):
    """Search the archive's full photo index for a named driver and extract matching photo pages."""
    q=quote(name)
    url=f"https://racersreunion.com/?s={q}&post_type=rr_photo"
    r=get(url)
    if not r: return []
    p=RRParser(); p.feed(r.text)
    candidates=[]
    for a in p.links:
        href=a["href"].split("?")[0]
        label=re.sub(r"\\s+"," ",a["text"]).strip()
        if not href.startswith("https://racersreunion.com/") or href.rstrip("/") in ("https://racersreunion.com","https://racersreunion.com/photos"): continue
        sc=score(name,label)
        if sc>=0.55:
            candidates.append((sc,href,label))
    # Search result page sometimes exposes image URLs directly in alt text.
    direct=[]
    for image_url,alt in p.images:
        sc=score(name,alt)
        if sc>=0.72 and "racersreunion.com" in image_url:
            direct.append((sc,image_url,alt))
    out=[]; seen=set()
    for sc,href,label in sorted(candidates,reverse=True)[:8]:
        detail=get(href)
        if not detail: continue
        og=re.search(r"""<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)""",detail.text,re.I)
        if not og:
            og=re.search(r"""<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']""",detail.text,re.I)
        if not og: continue
        image_url=html.unescape(og.group(1))
        if image_url in seen: continue
        seen.add(image_url)
        rec={"category":"drivers","name":name,"status":"photo_candidate",
             "source":"RacersReunion photo archive search","source_page":href,
             "source_url":image_url,"matched_caption":label,
             "match_score":round(sc,3),"match_method":"name-matched archive photo result"}
        saved=save_url(image_url,OUT/"drivers"/(slug(name)+"-rr-search-"+str(len(out)+1)),rec)
        if saved: out.append(saved)
        if len(out)>=3: break
    for sc,image_url,alt in direct:
        if image_url in seen: continue
        seen.add(image_url)
        rec={"category":"drivers","name":name,"status":"photo_candidate",
             "source":"RacersReunion photo archive search","source_page":url,
             "source_url":image_url,"alt":alt,"match_score":round(sc,3),
             "match_method":"exact-name image alt"}
        saved=save_url(image_url,OUT/"drivers"/(slug(name)+"-rr-search-"+str(len(out)+1)),rec)
        if saved: out.append(saved)
        if len(out)>=3: break
    return out

def scrape_racersreunion(drivers):
    """Collect photo candidates only from exact-name driver archive profiles."""
    base="https://racersreunion.com/driver/"
    r=get(base)
    if not r: return [],0
    directory=RRParser(); directory.feed(r.text)
    wanted={norm(x):x for x in drivers}
    profiles={}
    for a in directory.links:
        href=a["href"].split("?")[0].rstrip("/")+"/"
        tail=href.rstrip("/").rsplit("/",1)[-1]
        key=next((norm(n) for n in drivers if slug(n)==tail),None)
        if href.startswith(base) and key and key not in profiles:
            profiles[key]=(next(n for n in drivers if norm(n)==key),href)
    print(f"RacersReunion: exact-name profiles matched {len(profiles)} of {len(drivers)} inventory drivers.",flush=True)
    out=[]
    def fetch_profile(item):
        name,url=item
        page=get(url+"?post_type=rr_photo")
        found=[]
        if not page: return found
        parser=RRParser(); parser.feed(page.text)
        seen=set(); n=0
        for image_url,alt in parser.images:
            low=image_url.lower()
            if not any(x in low for x in ("racersreunion","wp-content","uploads")): continue
            if any(x in low for x in ("avatar","logo","icon","gravatar")): continue
            canonical=re.sub(r"[-_]\\d+x\\d+(?=\\.(?:jpg|jpeg|png|webp))","",image_url,flags=re.I)
            if canonical in seen: continue
            seen.add(canonical)
            rec={"category":"drivers","name":name,"status":"photo_candidate",
                 "source":"RacersReunion driver archive","source_page":url,
                 "source_url":image_url,"alt":alt,"match_method":"exact driver profile"}
            saved=save_url(image_url,OUT/"drivers"/(slug(name)+"-racersreunion-"+str(n+1)),rec)
            if saved:
                found.append(saved); n+=1
            if n>=4: break
        return found
    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
        for i,found in enumerate(pool.map(fetch_profile,profiles.values()),1):
            out.extend(found)
            if i%25==0: print(f"RacersReunion profiles processed {i}/{len(profiles)}; candidates saved {len(out)}",flush=True)
    profile_names={norm(n) for n,u in profiles.values()}
    missing=[n for n in drivers if norm(n) not in profile_names]
    print(f"RacersReunion photo-index fallback: searching {len(missing)} remaining driver names.",flush=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=20) as pool:
        for i,found in enumerate(pool.map(scrape_racersreunion_search,missing),1):
            out.extend(found)
            if i%100==0: print(f"RacersReunion photo searches {i}/{len(missing)}; candidates saved {len(out)}",flush=True)
    return out,len(profiles)

def inventory():
    drivers,teams,makes=set(),set(),set()
    for p in sorted(Path("docs/canon/schedules").glob("[12][0-9][0-9][0-9].json")):
        try: data=json.loads(p.read_text())
        except Exception: continue
        races=data if isinstance(data,list) else data.get("races",[])
        for race in races:
            for e in race.get("entries",[]) or []:
                if len(e)>0 and e[0]: drivers.add(str(e[0]).strip())
                if len(e)>1 and e[1]: teams.add(str(e[1]).strip())
                if len(e)>3 and e[3]: makes.add(str(e[3]).strip())
    tracks=set()
    p=Path("docs/canon/schedules/tracks.json")
    if p.exists():
        raw=json.loads(p.read_text())
        for t in raw if isinstance(raw,list) else raw.get("tracks",[]):
            if t.get("name"): tracks.add(t["name"].strip())
    return sorted(drivers),sorted(teams),sorted(makes),sorted(tracks)

def ext_for(response,url):
    ct=response.headers.get("Content-Type","").split(";")[0].lower()
    ext={ "image/jpeg":".jpg","image/png":".png","image/webp":".webp","image/gif":".gif","image/svg+xml":".svg"}.get(ct)
    if ext: return ext
    path=urlparse(url).path
    e=Path(path).suffix.lower()
    return e if e in (".jpg",".jpeg",".png",".webp",".gif",".svg") else ".jpg"

def save_url(url,pathbase,record):
    r=get(url)
    if not r or not r.headers.get("Content-Type","").startswith("image/"):
        return None
    ext=ext_for(r,url); path=pathbase.with_suffix(ext)
    path.parent.mkdir(parents=True,exist_ok=True)
    if not path.exists(): path.write_bytes(r.content)
    record["file"]=str(path); record["bytes"]=len(r.content)
    return record

def scrape_asphalt():
    """Follow each season's actual team links, then download image assets from team-history pages."""
    results=[]; seen_pages=set(); page_urls=[]
    for year in range(1949,1992):
        url=f"{AA}/{year}cup"
        r=get(url)
        if not r: continue
        p=PageParser(); p.feed(r.text)
        for link in p.links:
            href=link["href"].split("?")[0].rstrip("/")
            if "asphaltarchives.com/" not in href or href==AA: continue
            tail=href.rsplit("/",1)[-1]
            if not re.match(r"^\d+-",tail): continue
            if href not in seen_pages:
                seen_pages.add(href); page_urls.append((year,href,link["text"].strip()))
    print(f"Asphalt Archives: found {len(page_urls)} distinct team-history pages from season pages.",flush=True)
    for i,(year,url,linktext) in enumerate(page_urls,1):
        r=get(url)
        if not r: continue
        p=PageParser(); p.feed(r.text)
        title=re.search(r"<title[^>]*>(.*?)</title>",r.text,re.I|re.S)
        team=html.unescape(re.sub(r"\s*[-|].*$","",title.group(1))).strip() if title else linktext
        team= re.sub(r"\s*[-|].*$","",team).strip() or linktext
        imgs=[]
        for u,alt in p.images:
            if "images.squarespace-cdn.com" in u and u not in imgs: imgs.append(u)
        for j,u in enumerate(imgs,1):
            rec={"category":"teams","name":team,"season_page_year":year,"source":"The Asphalt Archives","source_page":url,"source_url":u,"alt":""}
            saved=save_url(u,OUT/"teams"/(slug(team)+"-"+str(j)),rec)
            if saved: results.append(saved)
        if i%25==0: print(f"Team profile pages processed {i}/{len(page_urls)}; images saved {len(results)}",flush=True)
    return results, len(page_urls)

def commons_image(name,category):
    terms={"drivers":f'"{name}" NASCAR driver portrait',"teams":f'"{name}" NASCAR team logo',
           "manufacturers":f'"{name}" automobile logo',"tracks":f'"{name}" speedway race track'}
    params={"action":"query","generator":"search","gsrsearch":terms[category],"gsrnamespace":6,
            "gsrlimit":15,"prop":"imageinfo","iiprop":"url|size|mime","iiurlwidth":1000,"format":"json"}
    r=get(COMMONS+"?"+__import__("urllib.parse").parse.urlencode(params))
    if not r: return []
    return list(r.json().get("query",{}).get("pages",{}).values())

def process_person(item):
    name,cat=item
    if cat=="drivers":
        r=get(WIKI+quote(name.replace(" ","_")))
        if r:
            data=r.json()
            # Do not accept a disambiguation/redirect to an unrelated person.
            if norm(data.get("title",""))==norm(name):
                src=(data.get("originalimage") or data.get("thumbnail") or {}).get("source")
                if src:
                    rec={"category":cat,"name":name,"source":"Wikipedia page summary",
                         "source_page":data.get("content_urls",{}).get("desktop",{}).get("page"),
                         "source_url":src,"matched_title":data.get("title"),
                         "match_method":"exact Wikipedia article title","status":"photo_candidate"}
                    saved=save_url(src,OUT/cat/slug(name),rec)
                    if saved: return saved
    pages=commons_image(name,cat); best=None
    for pg in pages:
        info=(pg.get("imageinfo") or [{}])[0]; title=pg.get("title","").replace("File:","")
        if not info.get("mime","").startswith("image/"): continue
        sc=score(name,title)
        if cat=="drivers" and any(x in title.lower() for x in ("logo","race car","car number","track","speedway")): sc-=.25
        if best is None or sc>best[0]: best=(sc,title,info.get("thumburl") or info.get("url"))
    if not best or best[0] < (0.86 if cat=="drivers" else 0.42):
        return {"category":cat,"name":name,"status":"not_found","source":"Wikipedia/Wikimedia search"}
    sc,title,url=best
    rec={"category":cat,"name":name,"source":"Wikimedia Commons","source_url":url,"matched_title":title,"match_score":round(sc,3),"status":"photo_candidate" if cat=="drivers" else "downloaded"}
    saved=save_url(url,OUT/cat/slug(name),rec)
    return saved or {"category":cat,"name":name,"status":"download_failed","source_url":url}

drivers,teams,makes,tracks=inventory()
print(f"Inventory: {len(drivers)} drivers, {len(teams)} teams, {len(makes)} manufacturers, {len(tracks)} tracks.",flush=True)
team_results,team_pages=scrape_asphalt()
rr_results,rr_profiles=scrape_racersreunion(drivers)
items=[(x,"drivers") for x in drivers]+[(x,"manufacturers") for x in makes]+[(x,"tracks") for x in tracks]
results=list(team_results)+list(rr_results)
with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
    for i,res in enumerate(pool.map(process_person,items),1):
        results.append(res)
        if i%50==0: print(f"Other assets processed {i}/{len(items)}",flush=True)
downloaded=sum("file" in x for x in results)
counts={"drivers":len(drivers),"teams":len(teams),"manufacturers":len(makes),"tracks":len(tracks),
        "team_profile_pages_scraped":team_pages,"racersreunion_driver_profiles_matched":rr_profiles,"racersreunion_photo_candidates":len(rr_results),"downloaded_files":downloaded,
        "drivers_downloaded":sum(x.get("category")=="drivers" and "file" in x for x in results),
        "team_images_downloaded":sum(x.get("category")=="teams" and "file" in x for x in results),
        "manufacturer_images_downloaded":sum(x.get("category")=="manufacturers" and "file" in x for x in results),
        "track_images_downloaded":sum(x.get("category")=="tracks" and "file" in x for x in results)}
manifest={"project":"NASCAR Rewritten","inventory_basis":"1949-1991 committed season schedules and tracks catalog.",
          "method":"Team image assets collected from linked Asphalt Archives historical team pages; driver candidates include exact-name RacersReunion driver profiles plus Wikipedia/Wikimedia Commons. RacersReunion items are archive photo candidates, not guaranteed headshots; inspect before use.",
          "counts":counts,"results":results}
(OUT/"manifest.json").write_text(json.dumps(manifest,indent=2,ensure_ascii=False))
(OUT/"README.txt").write_text("NASCAR REWRITTEN HISTORICAL IMAGE COLLECTION\n\nFolders: drivers, teams, manufacturers, tracks.\nmanifest.json records sources and download details. Driver images from RacersReunion are photo candidates tied to exact-name driver archive profiles, not guaranteed headshots. Review before adding to the live site.\n")
zip_path=Path("nascar-rewritten-historical-assets.zip")
with zipfile.ZipFile(zip_path,"w",zipfile.ZIP_DEFLATED) as z:
    for p in OUT.rglob("*"):
        if p.is_file(): z.write(p,p.relative_to(OUT.parent))
print(json.dumps(counts,indent=2),flush=True)
print(f"Created {zip_path} ({zip_path.stat().st_size} bytes)",flush=True)
