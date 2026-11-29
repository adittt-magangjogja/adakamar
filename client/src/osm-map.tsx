// Peta OpenStreetMap gratis: Leaflet + tile OpenStreetMap
// (https://tile.openstreetmap.org) — tanpa kunci API, tanpa biaya, dan
// atribusi "© OpenStreetMap contributors" selalu tampil di sudut peta
// (kontrol atribusi Leaflet) sesuai syarat OpenStreetMap.

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

// Penanda digambar dengan divIcon (CSS) agar tidak bergantung pada berkas
// gambar penanda bawaan Leaflet yang sering rusak saat dibundel.
const pinIcon = L.divIcon({
  className: "osm-pin-wrap",
  html: '<span class="osm-pin" aria-hidden="true"></span>',
  iconSize: [30, 42],
  iconAnchor: [15, 40],
});

// Titik tengah bawaan saat belum ada koordinat: Yogyakarta (kota
// peluncuran pertama adakamar.id).
const DEFAULT_CENTER: [number, number] = [-7.797068, 110.370529];

export function OsmMap({
  lat,
  lng,
  label,
  onPick,
  height = 220,
  focusZoom,
}: {
  /** null = belum ada titik; peta tampil tanpa penanda. */
  lat: number | null;
  lng: number | null;
  label?: string;
  /** Bila diisi, peta bisa diklik & penanda bisa digeser untuk memilih titik. */
  onPick?: (lat: number, lng: number) => void;
  height?: number;
  focusZoom?: number;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  const initialRef = useRef({ lat, lng });

  // Buat peta sekali saat komponen tampil.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;
    const init = initialRef.current;
    const hasPoint = init.lat != null && init.lng != null;
    const map = L.map(el, {
      center: hasPoint ? [init.lat!, init.lng!] : DEFAULT_CENTER,
      zoom: hasPoint ? 15 : 12,
      scrollWheelZoom: false,
    });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
    }).addTo(map);
    mapRef.current = map;

    const placeMarker = (la: number, ln: number) => {
      if (markerRef.current) {
        markerRef.current.setLatLng([la, ln]);
      } else {
        const marker = L.marker([la, ln], {
          icon: pinIcon,
          draggable: onPickRef.current != null,
          title: label ?? "Lokasi",
        }).addTo(map);
        marker.on("dragend", () => {
          const p = marker.getLatLng();
          onPickRef.current?.(p.lat, p.lng);
        });
        markerRef.current = marker;
      }
    };
    if (hasPoint) placeMarker(init.lat!, init.lng!);
    if (onPickRef.current) {
      map.on("click", (e: L.LeafletMouseEvent) => {
        placeMarker(e.latlng.lat, e.latlng.lng);
        onPickRef.current?.(e.latlng.lat, e.latlng.lng);
      });
    }
    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ikuti perubahan koordinat dari luar (mis. tombol "Pakai lokasi saya"
  // atau ketikan manual di formulir).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || lat == null || lng == null) return;
    const current = markerRef.current?.getLatLng();
    if (current && Math.abs(current.lat - lat) < 1e-9 && Math.abs(current.lng - lng) < 1e-9) {
      return;
    }
    if (markerRef.current) {
      markerRef.current.setLatLng([lat, lng]);
    } else {
      const marker = L.marker([lat, lng], {
        icon: pinIcon,
        draggable: onPickRef.current != null,
        title: label ?? "Lokasi",
      }).addTo(map);
      marker.on("dragend", () => {
        const p = marker.getLatLng();
        onPickRef.current?.(p.lat, p.lng);
      });
      markerRef.current = marker;
    }
    map.setView([lat, lng], focusZoom ?? map.getZoom());
  }, [lat, lng, label, focusZoom]);

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={label ? `Peta OpenStreetMap: ${label}` : "Peta OpenStreetMap"}
      className="w-full overflow-hidden rounded-2xl ring-1 ring-[var(--border)]"
      style={{ height }}
    />
  );
}
