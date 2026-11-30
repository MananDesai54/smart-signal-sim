"""Turn the Pune traffic-count dataset (Mendeley xnf2k6n288, CC BY 4.0) into hourly flows.

The raw CSVs hold running totals per direction and vehicle class, repeated for every
frame. We add up the positive increments (a drop means the counter restarted) and
bucket them by clock hour. Usage: python3 tools/aggregate_pune.py raw/traffic.zip
Writes data/pune/hourly.csv: junction,camera,date,hour,direction,minutes_covered,car,motorbike,bus,truck
"""
import csv, io, sys, zipfile, collections, re

CLASSES = ("car", "motorbike", "bus", "truck")
JUNCTION = {"a": "Alankar Chowk", "j": "Jehangir Chowk", "r": "RTO Chowk"}

def secs(t):
    h, m, s = t.split(":")
    return int(h) * 3600 + int(m) * 60 + int(s)

def main(zip_path, out_path="data/pune/hourly.csv"):
    flows = collections.Counter()          # (cam, day, hour, dir, cls) -> vehicles
    covered = collections.defaultdict(set)  # (cam, day, hour) -> set of seconds with data
    with zipfile.ZipFile(zip_path) as z:
        names = sorted(n for n in z.namelist() if n.endswith(".csv"))
        for name in names:
            m = re.search(r"/([ajr]\d)_(\d\d)(_one)?\.csv$", name)
            if not m:
                continue
            cam, day = m.group(1), int(m.group(2))
            last = {}
            with z.open(name) as f:
                for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8")):
                    t, d = row.get("Time") or "", row.get("Direction") or ""
                    if not t or not d:
                        continue
                    s = secs(t)
                    hour = s // 3600
                    covered[(cam, day, hour)].add(s)
                    for c in CLASSES:
                        v = int(row.get(c) or 0)
                        prev = last.get((d, c))
                        if prev is None:
                            inc = 0          # first reading of a file: baseline only
                        elif v >= prev:
                            inc = v - prev
                        else:
                            inc = v          # counter restarted
                        last[(d, c)] = v
                        if inc:
                            flows[(cam, day, hour, d, c)] += inc
            print("done", name, file=sys.stderr)
    keys = sorted({k[:4] for k in flows} | {(c, dy, h, d) for (c, dy, h) in covered for d in ("UP", "DOWN", "LEFT", "RIGHT")})
    with open(out_path, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["junction", "camera", "date", "hour", "direction", "minutes_covered", *CLASSES])
        for cam, day, hour, d in keys:
            mins = round(len(covered[(cam, day, hour)]) / 60, 1)
            w.writerow([JUNCTION[cam[0]], cam, f"2023-01-{day:02d}", hour, d, mins,
                        *(flows[(cam, day, hour, d, c)] for c in CLASSES)])

if __name__ == "__main__":
    main(*sys.argv[1:])
