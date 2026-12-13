"use client";

/** Place search box (OSM Nominatim) for setting a point on the shared map. */
import { useState } from "react";
import { MapPin, Search } from "lucide-react";
import { searchPlaces, type PlaceResult } from "@/lib/map/geocode";
import { Button } from "@/components/ui/Button";

export default function PlaceSearch({ onPick, label = "Search a place" }: {
  onPick: (lat: number, lng: number, name: string) => void;
  label?: string;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<PlaceResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function run() {
    const s = q.trim();
    if (!s) return;
    setBusy(true); setMsg(null); setResults([]);
    try {
      const r = await searchPlaces(s);
      if (!r.length) setMsg("No results. Try a barangay, street or landmark.");
      setResults(r);
    } catch { setMsg("Search failed. Check the internet connection."); }
    finally { setBusy(false); }
  }

  return (
    <div className="ws-pick">
      <form style={{ display: "flex", gap: 6 }} onSubmit={e => { e.preventDefault(); void run(); }}>
        <input className="ws-input" style={{ flex: 1, minWidth: 0 }} aria-label={label} placeholder={label}
          value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === "Escape") { setResults([]); setMsg(null); } }} />
        <Button size="sm" icon={Search} type="submit" loading={busy}>Search</Button>
      </form>
      {(results.length > 0 || msg) && (
        <ul className="ws-pop ws-pick__list" role="listbox" aria-label="Places" style={{ listStyle: "none", margin: 0, padding: "4px 0" }}>
          {msg && <li className="atlas-soft" style={{ padding: "6px 12px" }}>{msg}</li>}
          {results.map(r => (
            <li key={`${r.lat},${r.lon}`}>
              <button type="button" role="option" aria-selected={false} className="ws-menu__item"
                onClick={() => { onPick(parseFloat(r.lat), parseFloat(r.lon), r.display_name.split(",")[0]); setResults([]); setQ(r.display_name.split(",")[0]); }}>
                <MapPin size={14} strokeWidth={1.75} aria-hidden />
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.display_name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
