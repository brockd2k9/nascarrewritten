#!/usr/bin/env python3
"""Build a driver-only historical photo pack using exact identity checks."""
import concurrent.futures, html, json, re, time, zipfile
from pathlib import Path
from urllib.parse import quote, urlencode, urljoin
import requests

OUT=Path("driver-photo-pack")
OUT.mkdir(exist_ok=True)
S=requests.Session()
S.headers.update({"User-Agent":"NASCARRewrittenHistoricalArchive/1.0"})
COMMONS="https://commons.wikimedia.org/w/api.php"
WIKI="https://en.wikipedia.org/api/rest_v1/page/summary/"
RR="https://racersreunion.com"

def norm(s):
    return re.sub(r"[^a-z0-9]+"," ",str(s).lower()).strip()
def slug(s):
    return re.sub(r"[^a-z0-9]+","-",str(s).lower()).strip("-")
def get(url):
    for n in range(3):
        try:
            r=S.get(url,timeout=18)
            if r.status_code==429:
                time.sleep(2+n*2); continue
            r.raise_for_status()
            return r
        except Exception:
            if n==2: return None
            time.sleep(1+n)
    return None
def inventory():
    names=set()
    for p in sorted(Path("docs/canon/schedules").glob("[12][0-9][0-9][0-9].json")):
        try: data=json.loads(p.read_text())
        except Exception: continue
        races=data if isinstance(data,list) else data.get("races",[])
        for race in races:
            for e in race.get("entries",[]) or []:
                if len(e)>0 and e[0]: names.add(str(e[0]).strip())
    return sorted(names)
def save(url,name,source,page,method,detail=""):
    r=get(url)
    if not r or not r.headers.get("Content-Type","").startswith("image/"): return None
    ct=r.headers.get("Content-Type","").split(";")[0]
    ext={"image/jpeg":".jpg","image/png":".png","image/webp":".webp","image/gif":".gif"}.get(ct)
    if not ext: return None
    folder=OUT/slug(name); folder.mkdir(parents=True,exist_ok=True)
    path=folder/(str(len(list(folder.iterdir()))+1)+ext)
    path.write_bytes(r.content)
    return {"driver":name,"file":str(path),"source":source,"source_page":page,"image_url":url,"match_method":method,"detail":detail,"bytes":len(r.content)}
def rr_index():
    r=get(RR+"/driver/")
    if not r: return {}
    found={}
    for href,text in re.findall(r'<a\b[^>]*href=["\']([^"\']+)["\'][^>]*>(.*?)</a>',r.text,re.I|re.S):
        label=re.sub(r"<[^>]+>"," ",text)
        label=html.unescape(re.sub(r"\s+"," ",label)).strip()
        full=urljoin(RR,href).split("?")[0].rstrip("/")
        if full.startswith(RR+"/driver/"):
            found[full.rsplit("/",1)[-1]]=(label,full)
    return found
def rr_driver(item):
    name,slugmap=item
    row=slugmap.get(slug(name))
    if not row: return []
    label,url=row
    clean=re.sub(r"^\\s*\\d+\\s*","",label)
    clean=re.sub(r"\\s+\\d[\\d,]*\\s*$","",clean)
    if norm(clean)!=norm(name): return []
    page=get(url)
    if not page: return []
    urls=set()
    for raw in re.findall(r'<img\b[^>]*(?:src|data-src|data-lazy-src)=["\']([^"\']+)["\']',page.text,re.I):
        u=urljoin(url,html.unescape(raw)); low=u.lower()
        if "racersreunion.com" not in low and "wp-content" not in low: continue
        if any(x in low for x in ("logo","avatar","icon","gravatar","badge")): continue
        urls.add(u)
    out=[]
    for u in list(urls)[:3]:
        x=save(u,name,"RacersReunion",url,"exact-name driver profile image")
        if x: out.append(x)
    return out
def wiki_driver(name):
    r=get(WIKI+quote(name.replace(" ","_")))
    if not r: return []
    try: d=r.json()
    except Exception: return []
    if norm(d.get("title",""))!=norm(name): return []
    extract=d.get("extract","").lower()
    if not any(t in extract for t in ("nascar","stock car","racing driver","race car driver","motorsport","auto racing")): return []
    src=(d.get("originalimage") or d.get("thumbnail") or {}).get("source")
    if not src: return []
    x=save(src,name,"Wikipedia",d.get("content_urls",{}).get("desktop",{}).get("page",""),"exact article title and racing context",d.get("title",""))
    return [x] if x else []
def commons_driver(name):
    params={"action":"query","generator":"search","gsrsearch":f'"{name}" NASCAR driver',"gsrnamespace":6,
            "gsrlimit":12,"prop":"imageinfo","iiprop":"url|mime","iiurlwidth":1000,"format":"json"}
    r=get(COMMONS+"?"+urlencode(params))
    if not r: return []
    try: pages=r.json().get("query",{}).get("pages",{}).values()
    except Exception: return []
    out=[]; n=norm(name)
    for pg in pages:
        title=pg.get("title","").replace("File:",""); t=norm(title)
        if not n or n not in t: continue
        if any(w in t for w in ("logo","poster","program cover","race track","speedway map")): continue
        info=(pg.get("imageinfo") or [{}])[0]
        url=info.get("thumburl") or info.get("url")
        if not url or not info.get("mime","").startswith("image/"): continue
        x=save(url,name,"Wikimedia Commons","https://commons.wikimedia.org/wiki/"+quote(pg.get("title","").replace(" ","_")),"exact driver name in file title",title)
        if x: out.append(x)
        if len(out)>=2: break
    return out
names=inventory()
slugmap=rr_index()
print(f"Inventory: {len(names)} unique drivers; RacersReunion index: {len(slugmap)} profile entries.",flush=True)
tasks=[("rr",n) for n in names]+[("wiki",n) for n in names]+[("commons",n) for n in names]
def work(task):
    typ,name=task
    if typ=="rr": return rr_driver((name,slugmap))
    if typ=="wiki": return wiki_driver(name)
    return commons_driver(name)
results=[]
with concurrent.futures.ThreadPoolExecutor(max_workers=24) as pool:
    for i,items in enumerate(pool.map(work,tasks),1):
        results.extend(items)
        if i%150==0: print(f"Source lookups {i}/{len(tasks)}; downloaded {len(results)} images.",flush=True)
unique={}
for x in results:
    key=re.sub(r"([?&])(w|h|fit|crop|auto)=[^&]+","",x["image_url"])
    unique.setdefault(key,x)
results=list(unique.values())
found={norm(x["driver"]) for x in results}
missing=[n for n in names if norm(n) not in found]
counts={"inventory_drivers":len(names),"drivers_with_at_least_one_candidate":len(found),
        "drivers_without_candidate":len(missing),"downloaded_unique_images":len(results),
        "source_counts":{s:sum(x["source"]==s for x in results) for s in ("RacersReunion","Wikipedia","Wikimedia Commons")}}
manifest={"project":"NASCAR Rewritten","counts":counts,"results":results,"missing_drivers":missing,
          "note":"Candidates are matched by exact driver profile or exact article/file title plus racing context. They are not editorially verified headshots; inspect before live assignment."}
(OUT/"manifest.json").write_text(json.dumps(manifest,indent=2,ensure_ascii=False))
(OUT/"README.txt").write_text("NASCAR REWRITTEN DRIVER PHOTO CANDIDATES\n\nEach driver has a folder named from their exact inventory name. manifest.json records sources and match methods. These are candidates, not editorially verified headshots. Missing drivers are listed in manifest.json.\n")
zip_path=Path("NASCAR-Rewritten-Driver-Photo-Candidates.zip")
with zipfile.ZipFile(zip_path,"w",zipfile.ZIP_DEFLATED) as z:
    for p in OUT.rglob("*"):
        if p.is_file(): z.write(p,p.relative_to(OUT.parent))
print(json.dumps(counts,indent=2),flush=True)
print(f"Created {zip_path} ({zip_path.stat().st_size} bytes)",flush=True)

# Trigger dedicated driver-photo collection build.
