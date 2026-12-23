"""Write the app's researched sponsor list from extract_sponsors.py output.

Usage: python3 -I finish.py out.json src/simulation/data/sponsors-researched.json

A hand check of the extracted names (2026-12-23):
- EXCLUDE drops what is not a sponsoring company: people, teams, races,
  fragments of a longer name, and series sponsors named in passing.
- SAME folds spellings of one company into one entry (the earliest year and
  both sources are kept).
- RENAME gives a fragment its full name where the sentence shows it.
Industry stays unknown (null).
"""
import json, re, sys

EXCLUDE = {
    "34 of 36", "Andreas Bakkerud", "BBQ", "BBQ Sauce", "Billy Ray Cyrus", "Cartoon", "Driving the Red Bull", "Energy Drink", "Ice Cream",
    "Indian Gambling", "Information Council", "Inn Daytona", "JGR", "RCR", "John Menard", "Maple Syrup", "Presidential campaign", "Rent", "Robin Larsson",
    "Rock", "Soap", "Soap. 2015", "South American", "Speedweeks", "Tracy Lawrence", "XE", "Stake's", "Shell/Pennzoil", "Winston", "Hunter-Reay's",
    "Jayski's Silly Season Site", "Your Daddy", "Bullets", "Eye Barbecue Sauce", "Nextel",
}
SAME = {
    "AC-Delco": "ACDelco", "Alugard": "Alugard Antifreeze", "Bojangles Fried Chicken": "Bojangles",
    "Caterpillar Inc": "Caterpillar", "Go Daddy": "GoDaddy", "GoDaddy.com": "GoDaddy", "Citi Financial": "CitiFinancial", "Citifinancial": "CitiFinancial",
    "Delco Remy America": "Delco Remy", "Delphi Corporation": "Delphi", "DeWalt Tools": "DeWalt", "Exide Batteries": "Exide", "GMAC Financial Services": "GMAC",
    "Good Sam Club": "Good Sam", "Kendall Oil": "Kendall Motor Oil", "Eastman Kodak": "Kodak", "Kodiak tobacco": "Kodiak", "Mahindra Tractors": "Mahindra",
    "Mars, Inc": "Mars, Incorporated", "Meineke Car Care Centers": "Meineke", "Miccosukee": "Miccosukee Indian Gaming & Resort", "Miller beer": "Miller Brewing Company",
    "Miller": "Miller Brewing Company", "NAPA": "NAPA Auto Parts", "National Automotive Parts Association": "NAPA Auto Parts", "Progressive Insurance": "Progressive Auto Insurance",
    "Raybestos Brakes": "Raybestos", "Red Bull Energy Drink": "Red Bull", "Red Man Tobacco": "Red Man", "Serta Mattresses": "Serta", "Smithfield's": "Smithfield Foods",
    "Sta-Bil Ethanol Treatment": "Sta-Bil", "Texas Pete Sauces": "Texas Pete", "TIC Financial Industries": "TIC Financial Systems", "Uncle Bob's": "Uncle Bob's Self Storage",
    "Verizon Communications": "Verizon", "Virginia State Lottery": "Virginia Lottery", "Wrangler Jeans": "Wrangler", "Zachry": "Zachry Group", "Hardwick's": "Hardwick",
    "World Championship Wrestling": "WCW", "Butt Paste": "Boudreaux's Butt Paste", "Boudreaux's": "Boudreaux's Butt Paste", "KLOVE": "K-Love", "Advocare": "AdvoCare",
    "Aaron's Company": "Aaron's", "Geico": "GEICO", "Lowes": "Lowe's", "Can-Am motorcycles": "Can-Am", "BRP Inc": "Bombardier Recreational Products",
    "Caterpillar Inc.": "Caterpillar", "MAXallence Energy": "Maxelence", "Bayer Select": "Bayer", "C&J Energy": "C&J Energy Services", "CMR": "CMR Construction & Roofing",
    "Alert Today Florida": "Alert Today, Alive Tomorrow", "Arrowhead Cigarettes": "Arrowhead Electronic Cigarettes", "Virginia-based Arrowhead Electronic Cigarettes": "Arrowhead Electronic Cigarettes",
    "Arrowhead": "Arrowhead Electronic Cigarettes", "Utah-based AERO Exhaust": "AERO Exhaust", "Mohawk Northeast": "Mohawk", "Speed Stick GEAR": "Speed Stick",
    "Pilot Travel Centers": "Pilot Flying J", "Sprint Corporation": "Sprint", "Sirius Satellite Radio": "SiriusXM", "Delco": "Delco Remy",
}
RENAME = {"Napa Regal Ride": "NAPA Regal Ride"}

src, dst = sys.argv[1], sys.argv[2]
merged = {}
for r in json.load(open(src)):
    name = r["name"]
    if name in EXCLUDE:
        continue
    name = RENAME.get(name, SAME.get(name, name))
    key = re.sub(r"[^a-z0-9]+", "", name.lower())
    e = merged.get(key)
    if not e:
        merged[key] = {"name": name, "industry": None, "firstYear": r["firstYear"], "source": r["source"]}
    else:
        e["firstYear"] = min(e["firstYear"], r["firstYear"])
        if r["source"] not in e["source"] and len(e["source"]) < 600:
            e["source"] = (e["source"] + "; " + r["source"])[:1000]
out = sorted(merged.values(), key=lambda x: (x["firstYear"], x["name"].lower()))
json.dump(out, open(dst, "w"), indent=1, ensure_ascii=False)
open(dst, "a").write("\n")
print(len(out), "sponsors written")
