# Made-up Android-format trip (London drives, flight to New York, flight Tokyo -> Los Angeles)
import json, sys
def p(a, b): return f"{a}°, {b}°"
segs = []
def move(day, h0, h1, kind, pts):
    s, e = f"{day}T{h0}:00.000+00:00", f"{day}T{h1}:00.000+00:00"
    segs.append({"startTime": s, "endTime": e, "activity": {"start": {"latLng": p(*pts[0])}, "end": {"latLng": p(*pts[-1])}, "topCandidate": {"type": kind}}})
    segs.append({"startTime": s, "endTime": e, "timelinePath": [{"point": p(*q), "time": f"{day}T{h0[:2]}:{15*(i+1):02d}:00.000+00:00"} for i, q in enumerate(pts[1:-1])]})
move("2025-03-01", "08:00", "09:00", "IN_PASSENGER_VEHICLE", [(51.50,-0.12),(51.51,-0.20),(51.49,-0.30),(51.47,-0.45)])
move("2025-03-01", "12:00", "20:00", "FLYING", [(51.47,-0.45),(40.64,-73.78)])
move("2025-03-02", "10:00", "11:00", "IN_PASSENGER_VEHICLE", [(40.64,-73.78),(40.68,-73.90),(40.73,-73.99),(40.76,-73.98)])
move("2025-04-10", "02:00", "12:00", "FLYING", [(35.55,139.78),(33.94,-118.41)])
move("2025-04-11", "10:00", "11:00", "IN_PASSENGER_VEHICLE", [(33.94,-118.41),(34.00,-118.45),(34.05,-118.30)])
json.dump({"semanticSegments": segs}, open(sys.argv[1], "w"))
