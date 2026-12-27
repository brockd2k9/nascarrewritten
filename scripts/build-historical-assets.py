#!/usr/bin/env python3
"""Build a personal-use historical NASCAR image pack from public Wikimedia media.

Only high-confidence title matches are downloaded. Unmatched records remain in the
manifest rather than being filled with guessed or fabricated artwork.
"""
import concurrent.futures, json, os, re, time, zipfile
from pathlib import Path
from urllib.parse import quote
import requests
from difflib import SequenceMatcher

ROOT = Path(".")
OUT = Path("nascar-assets")
(OUT / "drivers").mkdir(parents=True, exist_ok=True)
for folder in ("teams", "manufacturers", "tracks"):
    (OUT / folder).mkdir(parents=True, exist_ok=True)

S = requests.Session()
S.headers.update({"User-Agent": "NASCARRewrittenPersonalArchive/1.0 (historical image collection; contact via repository)"})
API = "https://commons.wikimedia.org/w/api.php"
TIMEOUT = 12

def slug_title(s):
    return re.sub(r"[^a-z0-9]+", " ", str(s).lower()).strip()

def collect():
    drivers, teams, makes = set(), set(), set()
    for p in sorted(Path("docs/canon/schedules").glob("[12][0-9][0-9][0-9].json")):
        try:
            data = json.loads(p.read_text())
        except Exception:
            continue
        races = data if isinstance(data, list) else data.get("races", [])
        for race in races:
            for entry in race.get("entries", []) or []:
                if len(entry) > 0 and entry[0]: drivers.add(str(entry[0]).strip())
                if len(entry) > 1 and entry[1]: teams.add(str(entry[1]).strip())
                if len(entry) > 3 and entry[3]: makes.add(str(entry[3]).strip())
    tracks = set()
    p = Path("docs/canon/schedules/tracks.json")
    if p.exists():
        raw = json.loads(p.read_text())
        for t in raw if isinstance(raw, list) else raw.get("tracks", []):
            if t.get("name"): tracks.add(t["name"].strip())
    return sorted(drivers), sorted(teams), sorted(makes), sorted(tracks)

def commons_candidates(query, category):
    # Wikimedia Commons file namespace only; category-specific terms reduce false matches.
    q = query
    if category == "teams": q += " NASCAR racing team logo"
    elif category == "manufacturers": q += " automobile manufacturer logo"
    elif category == "tracks": q += " speedway racetrack logo"
    params = {"action":"query","generator":"search","gsrsearch":q,"gsrnamespace":6,
              "gsrlimit":8,"prop":"imageinfo","iiprop":"url|size|mime","iiurlwidth":900,
              "format":"json"}
    for attempt in range(2):
        try:
            r = S.get(API, params=params, timeout=TIMEOUT)
            if r.status_code in (429, 503):
                time.sleep(1 * (attempt + 1)); continue
            r.raise_for_status()
            pages = list(r.json().get("query", {}).get("pages", {}).values())
            return pages
        except Exception:
            time.sleep(1 * (attempt + 1))
    return []

def score(name, title):
    a, b = slug_title(name), slug_title(title)
    if not a or not b: return 0
    if a in b: return 1.0
    at, bt = set(a.split()), set(b.split())
    overlap = len(at & bt) / max(1, len(at))
    return max(overlap, SequenceMatcher(None, a, b).ratio())

def process(item):
    name, category = item
    pages = commons_candidates(name, category)
    best = None
    for page in pages:
        info = (page.get("imageinfo") or [{}])[0]
        title = page.get("title", "").replace("File:", "")
        mime = info.get("mime", "")
        if not mime.startswith("image/"): continue
        sc = score(name, title)
        # For portraits, avoid logos and require a near-exact person-name match.
        if category == "drivers":
            if sc < 0.82: continue
            if any(w in title.lower() for w in ("logo", "car number", "race car", "nascar logo")): continue
        elif sc < 0.68:
            continue
        url = info.get("thumburl") or info.get("url")
        if not url: continue
        if best is None or sc > best[0]: best = (sc, title, url, info.get("width"), info.get("height"))
    if not best:
        return {"category":category,"name":name,"status":"not_found","source":"Wikimedia Commons search"}
    sc, title, url, width, height = best
    try:
        r = S.get(url, timeout=TIMEOUT); r.raise_for_status()
        ext = {"image/jpeg":".jpg","image/png":".png","image/webp":".webp","image/gif":".gif"}.get(r.headers.get("Content-Type","").split(";")[0], ".img")
        safe = re.sub(r"[^a-z0-9]+","-",name.lower()).strip("-")[:90] or "asset"
        path = OUT / category / (safe + ext)
        path.write_bytes(r.content)
        return {"category":category,"name":name,"status":"downloaded","file":str(path),
                "matched_commons_title":title,"match_score":round(sc,3),
                "source_url":url,"width":width,"height":height}
    except Exception as e:
        return {"category":category,"name":name,"status":"download_failed","matched_commons_title":title,"source_url":url,"error":str(e)}

drivers, teams, makes, tracks = collect()
items = ([ (x,"drivers") for x in drivers ] +
         [ (x,"teams") for x in teams ] +
         [ (x,"manufacturers") for x in makes ] +
         [ (x,"tracks") for x in tracks ])
print(f"Inventory: {len(drivers)} drivers, {len(teams)} teams, {len(makes)} manufacturers, {len(tracks)} tracks; {len(items)} searches.", flush=True)
results = []
# Keep concurrency moderate; Wikimedia API may throttle. Every item gets an explicit result.
with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
    for i, result in enumerate(pool.map(process, items), 1):
        results.append(result)
        if i % 25 == 0: print(f"Processed {i}/{len(items)}", flush=True)
manifest = {
    "project":"NASCAR Rewritten",
    "inventory_basis":"Committed season schedules (1949-1991) and track catalog in the repository branch used for this run.",
    "warning":"This is a best-effort personal-use image pack. Every downloaded match is recorded with its source and match score. Review images before publishing; search matches are not editorial verification or a rights clearance.",
    "counts":{"drivers":len(drivers),"teams":len(teams),"manufacturers":len(makes),"tracks":len(tracks),
              "downloaded":sum(x["status"]=="downloaded" for x in results),
              "not_found":sum(x["status"]=="not_found" for x in results),
              "download_failed":sum(x["status"]=="download_failed" for x in results)},
    "results":results
}
(OUT / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False))
(OUT / "README.txt").write_text(
    "NASCAR REWRITTEN — HISTORICAL IMAGE COLLECTION\n\n"
    "Folders: drivers, teams, manufacturers, tracks.\n"
    "manifest.json records every inventory item, match, source URL, score, and miss.\n"
    "Images are downloaded from Wikimedia Commons. Matches are automated and require review.\n"
    "This pack is for personal use; verify source terms before public redistribution.\n"
)
zip_path = Path("nascar-rewritten-historical-assets.zip")
with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
    for p in OUT.rglob("*"):
        if p.is_file(): z.write(p, p.relative_to(OUT.parent))
print(json.dumps(manifest["counts"], indent=2))
print(f"Created {zip_path} ({zip_path.stat().st_size} bytes)")
