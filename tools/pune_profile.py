"""Summarise data/pune/hourly.csv: which hours are covered, flow per camera, vehicle mix.
The mix printed here is PUNE_MIX in src/scenario.js. Usage: python3 tools/pune_profile.py"""
import csv, collections
C = ("car", "motorbike", "bus", "truck")
rows = list(csv.DictReader(open("data/pune/hourly.csv")))
mix = collections.Counter()
tot = collections.defaultdict(float); cov = {}
for r in rows:
    for c in C: mix[c] += int(r[c])
    k = (r["camera"], r["date"], int(r["hour"]))
    tot[k] += sum(int(r[c]) for c in C); cov[k] = float(r["minutes_covered"])
n = sum(mix.values())
print("vehicles counted:", n)
print("mix:", {c: round(mix[c] / n, 3) for c in C})
by = collections.defaultdict(list)
for k, v in tot.items():
    if cov[k] >= 30: by[k[2]].append(v * 60 / cov[k])
for h in sorted(by):
    v = sorted(by[h]); print(f"{h:02d}:00  camera-hours {len(v):3d}  median vehicles/hour per camera {v[len(v)//2]:.0f}")
