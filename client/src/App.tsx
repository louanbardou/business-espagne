import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { api, type ApiResponse } from "./api";
import { mountMap, mapsSearchUrl } from "./map_helpers.mjs";

type Listing = ApiResponse<typeof api, "getListings">["listings"][number];
type Stats = ApiResponse<typeof api, "getStats">;

const SECTORS = [
  "Hostelería & Alimentación",
  "Comercio & Retail",
  "Servicios",
  "Salud & Medicina",
  "Belleza & Bienestar",
  "Automóvil",
  "Construcción",
  "Industria & Manufactura",
  "E-commerce & Tecnología",
  "Inmobiliario & Alquiler",
  "Ocio & Turismo",
  "Otro",
];

const CENTERS: { name: string; lat: number; lng: number }[] = [
  { name: "Madrid", lat: 40.4168, lng: -3.7038 },
  { name: "Barcelona", lat: 41.3874, lng: 2.1686 },
  { name: "Valencia", lat: 39.4699, lng: -0.3763 },
  { name: "Sevilla", lat: 37.3891, lng: -5.9845 },
  { name: "Málaga", lat: 36.7213, lng: -4.4214 },
  { name: "Palma", lat: 39.5696, lng: 2.6502 },
  { name: "Bilbao", lat: 43.263, lng: -2.935 },
  { name: "Alicante", lat: 38.3452, lng: -0.4815 },
  { name: "Granada", lat: 37.1773, lng: -3.5986 },
  { name: "A Coruña", lat: 43.3623, lng: -8.396 },
  { name: "Las Palmas", lat: 28.1235, lng: -15.4363 },
  { name: "Santa Cruz de Tenerife", lat: 28.4636, lng: -16.2518 },
];

const RADII = [10, 25, 50, 100, 200];

const PLATFORMS: { name: string; role: string }[] = [
  { name: "Negociera", role: "Negocios en venta y traspaso — fiches structurées les plus riches : prix, facturación, EBITDA, surface, employés, année" },
  { name: "Venta-Traspaso Negocios", role: "Le plus gros volume d'Espagne (~6 600 anuncios) — vente directe par les propriétaires, sans intermédiaires" },
  { name: "Oportalia", role: "Portal de traspasos de negocios y locales — annonces vérifiées, precio de traspaso et motivo structurés" },
  { name: "BusinessesForSale España", role: "Plateforme internationale — Asking Price, Turnover et Net Profit au format anglo-saxon" },
  { name: "Milanuncios", role: "Compra, venta y traspasos de negocios — prix et surface seulement, remplissage lent (protection anti-bot)" },
];

function fmtMoney(n: number | null, text?: string | null): string {
  if (n != null) return `${n.toLocaleString("es-ES")} €`;
  if (text) return text;
  return "No divulgado";
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString("es-ES", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function isNew(l: Listing): boolean {
  return Date.now() - new Date(l.first_seen_at).getTime() < 7 * 24 * 3600 * 1000;
}

function locationLine(l: Listing): string {
  return [l.city, l.province, l.region].filter(Boolean).join(", ");
}

function circlePolygon(lat: number, lng: number, km: number) {
  const pts: [number, number][] = [];
  const latR = km / 111.32;
  const lngR = km / (111.32 * Math.cos((lat * Math.PI) / 180));
  for (let i = 0; i <= 72; i++) {
    const t = (i / 72) * 2 * Math.PI;
    pts.push([lng + lngR * Math.cos(t), lat + latR * Math.sin(t)]);
  }
  return {
    type: "FeatureCollection" as const,
    features: [
      {
        type: "Feature" as const,
        properties: {},
        geometry: { type: "Polygon" as const, coordinates: [pts] },
      },
    ],
  };
}

function MapView({
  listings,
  center,
  radiusKm,
  onSelect,
}: {
  listings: Listing[];
  center: { lat: number; lng: number } | null;
  radiusKm: number | null;
  onSelect: (l: Listing) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const withCoords = useMemo(
    () => listings.filter((l) => l.lat != null && l.lng != null).slice(0, 500),
    [listings],
  );
  const key = useMemo(
    () =>
      withCoords.map((l) => l.id).join(",") +
      `|${center?.lat ?? ""},${center?.lng ?? ""}|${radiusKm ?? ""}|${attempt}`,
    [withCoords, center, radiusKm, attempt],
  );

  useEffect(() => {
    if (!ref.current || withCoords.length === 0) return;
    const el = ref.current;
    el.innerHTML = "";
    const places = withCoords.map((l) => ({
      label: l.title,
      locality: l.city ?? undefined,
      region: "ES",
      lat: l.lat!,
      lng: l.lng!,
    }));
    const overlays =
      center && radiusKm
        ? [
            {
              id: "radius",
              data: circlePolygon(center.lat, center.lng, radiusKm),
              layers: [
                {
                  id: "radius-fill",
                  type: "fill",
                  source: "radius",
                  paint: { "fill-color": "#0f766e", "fill-opacity": 0.12 },
                },
                {
                  id: "radius-line",
                  type: "line",
                  source: "radius",
                  paint: { "line-color": "#0f766e", "line-width": 2 },
                },
              ],
            },
          ]
        : undefined;
    const handle = mountMap(
      el,
      {
        places,
        baseStyle: "light",
        overlays,
        marker: (_p: unknown, index: number, selected: boolean) =>
          `<div class="pin${selected ? " pin--on" : ""}">${index + 1}</div>`,
        onSelectPlace: (index: number | null) => {
          if (index != null && withCoords[index]) onSelect(withCoords[index]);
        },
      },
      () => {
        // Un échec de chargement des tuiles ne doit pas condamner la carte :
        // un nouvel essai après un court délai, puis seulement le repli.
        if (attempt === 0) {
          window.setTimeout(() => setAttempt(1), 1500);
        } else {
          setUnavailable(true);
        }
      },
    );
    return () => {
      const h = handle as unknown as { remove?: () => void } | null;
      try {
        h?.remove?.();
      } catch {
        /* noop */
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (withCoords.length === 0) {
    return (
      <div className="flex h-[320px] items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface2)] px-6 text-center text-sm text-[var(--dim)]">
        Ningún anuncio geolocalizado para estos filtros.
      </div>
    );
  }
  if (unavailable) {
    return (
      <div className="flex h-[320px] items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface2)] px-6 text-center text-sm text-[var(--dim)]">
        Mapa no disponible en este dispositivo — la lista y el filtro por perímetro siguen funcionando.
      </div>
    );
  }
  return (
    <div
      ref={ref}
      className="h-[320px] w-full overflow-hidden rounded-[var(--radius)] border border-[var(--border)] md:h-[420px]"
      role="img"
      aria-label="Mapa de negocios en venta en España"
    />
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-[var(--border)] py-2">
      <dt className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">{label}</dt>
      <dd className="tnum mt-0.5 text-sm font-medium text-[var(--text)]">{children}</dd>
    </div>
  );
}

function ListingCard({
  l,
  index,
  onOpen,
  onToggleFav,
}: {
  l: Listing;
  index: number;
  onOpen: () => void;
  onToggleFav: () => void;
}) {
  const multiple =
    l.price != null && l.cash_flow != null && l.cash_flow > 0
      ? (l.price / l.cash_flow).toFixed(1)
      : null;
  return (
    <article className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[0_1px_0_rgba(22,32,46,0.05)]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-wider">
            <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[var(--accent)]">
              {l.source}
            </span>
            <span className="text-[var(--dim)]">{l.sector}</span>
            {isNew(l) && (
              <span className="rounded-full bg-[var(--amber)] px-2 py-0.5 text-white">Nuevo</span>
            )}
          </div>
          <h3 className="font-display mt-1.5 text-lg leading-snug font-semibold text-[var(--text)]">
            <span className="mr-1 text-[var(--dim)]">{index + 1}.</span> {l.title}
          </h3>
          <p className="mt-0.5 text-sm text-[var(--dim)]">{locationLine(l)}</p>
        </div>
        <button
          type="button"
          onClick={onToggleFav}
          aria-label={l.is_favorite ? `Quitar ${l.title} de favoritos` : `Añadir ${l.title} a favoritos`}
          className="shrink-0 rounded-full border border-[var(--border)] px-2.5 py-1.5 text-base leading-none"
        >
          {l.is_favorite ? "★" : "☆"}
        </button>
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-x-6 gap-y-1">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Precio</div>
          <div className="tnum text-2xl font-bold text-[var(--accent)]">{fmtMoney(l.price, l.price_text)}</div>
        </div>
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">EBITDA</div>
          <div className="tnum text-base font-semibold">{fmtMoney(l.cash_flow, l.cash_flow_text)}</div>
        </div>
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Facturación</div>
          <div className="tnum text-base font-semibold">{fmtMoney(l.revenue, l.revenue_text)}</div>
        </div>
        {multiple && (
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Múltiplo precio / EBITDA</div>
            <div className="tnum text-base font-semibold">{multiple}×</div>
          </div>
        )}
      </div>

      <dl className="mt-2 grid grid-cols-2 gap-x-4 md:grid-cols-3">
        <Field label="Alquiler mensual">{l.rent_monthly != null ? fmtMoney(l.rent_monthly) : "No divulgado"}</Field>
        <Field label="Surface">{l.surface_m2 != null ? `${l.surface_m2.toLocaleString("es-ES")} m²` : "No divulgada"}</Field>
        <Field label="Empleados">{l.employees != null ? l.employees : "No divulgado"}</Field>
        <Field label="Año de creación">{l.year_established ?? "No divulgada"}</Field>
        <Field label="Financiación del vendedor">{l.seller_financing ? "Oui" : "No mencionado"}</Field>
        <Field label="Inmueble incluido">{l.real_estate_included ? "Oui" : "Non"}</Field>
      </dl>

      {l.description && (
        <p className="mt-3 line-clamp-4 text-sm leading-relaxed text-[var(--text)]">{l.description}</p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onOpen}
          aria-label={`Ver la ficha completa de ${l.title}`}
          className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white"
        >
          Ficha completa
        </button>
        <a
          href={l.source_url}
          target="_blank"
          rel="noopener"
          aria-label={`Abrir el anuncio original en ${l.source}`}
          className="rounded-full border border-[var(--border)] px-4 py-2 text-sm font-semibold text-[var(--accent)]"
        >
          Anuncio en {l.source} ↗
        </a>
        <span className="ml-auto text-xs text-[var(--dim)]">
          {l.published_at ? `Anuncio del ${fmtDate(l.published_at)} · ` : ""}Visto el {fmtDate(l.last_seen_at)}
        </span>
      </div>
    </article>
  );
}

function DetailModal({
  l,
  onClose,
  onToggleFav,
  onSaveNote,
}: {
  l: Listing;
  onClose: () => void;
  onToggleFav: (fav: boolean, note?: string) => void;
  onSaveNote: (note: string) => void;
}) {
  const [note, setNote] = useState(l.favorite_note ?? "");
  const mapsUrl = mapsSearchUrl({
    label: l.title,
    locality: l.city ?? undefined,
    region: "ES",
    lat: l.lat ?? undefined,
    lng: l.lng ?? undefined,
  });
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 md:items-center" role="dialog" aria-modal="true" aria-label={`Ficha completa : ${l.title}`}>
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-[var(--surface)] p-5 md:rounded-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap gap-2 text-[11px] font-semibold uppercase tracking-wider">
              <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[var(--accent)]">{l.source}</span>
              <span className="text-[var(--dim)]">{l.sector}{l.sector_raw ? ` · ${l.sector_raw}` : ""}</span>
            </div>
            <h2 className="font-display mt-1 text-xl font-semibold">{l.title}</h2>
            <p className="text-sm text-[var(--dim)]">
              {locationLine(l)}
              {l.lat != null ? " · posición a nivel ciudad" : ""}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar la ficha" className="rounded-full border border-[var(--border)] px-3 py-1.5 text-sm font-semibold">
            ✕
          </button>
        </div>

        <div className="tnum mt-4 text-3xl font-bold text-[var(--accent)]">{fmtMoney(l.price, l.price_text)}</div>

        <dl className="mt-2 grid grid-cols-2 gap-x-4">
          <Field label="Facturación annuel">{fmtMoney(l.revenue, l.revenue_text)}</Field>
          <Field label="EBE">{fmtMoney(l.cash_flow, l.cash_flow_text)}</Field>
          <Field label="Alquiler mensual">{l.rent_monthly != null ? fmtMoney(l.rent_monthly) : "No divulgado"}</Field>
          <Field label="Surface">{l.surface_m2 != null ? `${l.surface_m2.toLocaleString("es-ES")} m²` : "No divulgada"}</Field>
          <Field label="Empleados">{l.employees ?? "No divulgado"}</Field>
          <Field label="Año de creación">{l.year_established ?? "No divulgada"}</Field>
          <Field label="Financiación del vendedor">{l.seller_financing ? "Oui" : "No mencionado"}</Field>
          <Field label="Inmueble incluido">{l.real_estate_included ? "Oui" : "Non"}</Field>
          <Field label="Stock / inventario">{l.inventory_text ?? "No divulgado"}</Field>
          <Field label="Contrato de alquiler">{l.lease_text ?? "No divulgado"}</Field>
          <Field label="Intermediario">{l.broker_name ?? "No divulgado"}</Field>
          <Field label="Agencia">{l.broker_company ?? "No divulgado"}</Field>
          <Field label="Anuncio publicado / actualizado">{l.published_at ? fmtDate(l.published_at) : "No divulgada"}</Field>
          <Field label="Primera vista el">{fmtDate(l.first_seen_at)}</Field>
          <Field label="Última sincronización">{fmtDate(l.last_seen_at)}</Field>
        </dl>

        {l.description && (
          <section className="mt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--dim)]">Descripción del anuncio</h3>
            <p className="mt-1 text-sm leading-relaxed whitespace-pre-line">{l.description}</p>
          </section>
        )}
        {l.facilities && (
          <section className="mt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--dim)]">Instalaciones y equipamiento</h3>
            <p className="mt-1 text-sm leading-relaxed whitespace-pre-line">{l.facilities}</p>
          </section>
        )}
        {l.support_training && (
          <section className="mt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--dim)]">Formación y acompañamiento</h3>
            <p className="mt-1 text-sm leading-relaxed whitespace-pre-line">{l.support_training}</p>
          </section>
        )}
        {l.reason_selling && (
          <section className="mt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--dim)]">Motivo del traspaso</h3>
            <p className="mt-1 text-sm leading-relaxed whitespace-pre-line">{l.reason_selling}</p>
          </section>
        )}

        <div className="mt-5 flex flex-wrap gap-2">
          <a href={l.source_url} target="_blank" rel="noopener" aria-label={`Abrir el anuncio original en ${l.source}`} className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white">
            Ver el anuncio en {l.source} ↗
          </a>
          {mapsUrl && (
            <a href={mapsUrl} target="_blank" rel="noopener" aria-label="Abrir la ubicación en Maps" className="rounded-full border border-[var(--border)] px-4 py-2 text-sm font-semibold text-[var(--accent)]">
              Abrir en Maps ↗
            </a>
          )}
          <button
            type="button"
            onClick={() => onToggleFav(!l.is_favorite, note)}
            aria-label={l.is_favorite ? "Quitar de favoritos" : "Añadir a favoritos"}
            className="rounded-full border border-[var(--border)] px-4 py-2 text-sm font-semibold"
          >
            {l.is_favorite ? "★ En tus favoritos" : "☆ Añadir a favoritos"}
          </button>
        </div>

        <div className="mt-5">
          <label htmlFor="note-favori" className="text-xs font-semibold uppercase tracking-wider text-[var(--dim)]">
            Tu nota privada
          </label>
          <textarea
            id="note-favori"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            placeholder="Ej.: llamar al intermediario, revisar el contrato de alquiler, múltiplo elevado…"
            className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-3 text-sm"
          />
          <button
            type="button"
            onClick={() => onSaveNote(note)}
            aria-label="Guardar la nota"
            className="mt-2 rounded-full bg-[var(--text)] px-4 py-2 text-sm font-semibold text-[var(--bg)]"
          >
            Guardar la nota
          </button>
        </div>
      </div>
    </div>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [sector, setSector] = useState<string>("");
  const [source, setSource] = useState<string>("");
  const [maxPrice, setMaxPrice] = useState<string>("");
  const [minCashFlow, setMinCashFlow] = useState<string>("");
  const [sort, setSort] = useState<"recent" | "price_asc" | "price_desc" | "cashflow_desc" | "revenue_desc">("recent");
  const [onlyFav, setOnlyFav] = useState(false);
  const [onlyNew, setOnlyNew] = useState(false);
  const [centerIdx, setCenterIdx] = useState<number>(-1);
  const [radius, setRadius] = useState<number>(50);
  const [perimeterOn, setPerimeterOn] = useState(false);
  const [selected, setSelected] = useState<Listing | null>(null);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const center = centerIdx >= 0 ? CENTERS[centerIdx]! : null;

  const stats = useQuery({
    queryKey: ["stats"],
    queryFn: () => api.getStats({}),
    refetchInterval: (q) => (q.state.data?.last_sync_status === "running" ? 15000 : false),
  });

  const listingsQ = useQuery({
    queryKey: [
      "listings",
      { sector, source, search, maxPrice, minCashFlow, sort, onlyFav, onlyNew, perimeterOn, centerIdx, radius },
    ],
    queryFn: () =>
      api.getListings({
        sector: sector || undefined,
        source: source || undefined,
        search: search || undefined,
        max_price: maxPrice ? Number(maxPrice) : undefined,
        min_cash_flow: minCashFlow ? Number(minCashFlow) : undefined,
        sort,
        only_favorites: onlyFav,
        only_new: onlyNew,
        center_lat: perimeterOn && center ? center.lat : undefined,
        center_lng: perimeterOn && center ? center.lng : undefined,
        radius_km: perimeterOn && center ? radius : undefined,
        limit: 5000,
      }),
  });

  const listings = listingsQ.data?.listings ?? [];
  // Garder la fiche ouverte à jour après un toggle favori
  const selectedFresh = selected ? (listings.find((l) => l.id === selected.id) ?? selected) : null;

  const favMutation = useMutation({
    mutationFn: (args: { id: number; favorite: boolean; note?: string }) =>
      api.toggleFavorite({ listing_id: args.id, favorite: args.favorite, note: args.note }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["listings"] });
      void queryClient.invalidateQueries({ queryKey: ["stats"] });
    },
  });

  const refreshMutation = useMutation({
    mutationFn: () => api.refreshListings({}),
    onSuccess: () => {
      setSyncMsg("Sincronización lanzada en las 5 plataformas — los anuncios llegan en unos minutos, la página se actualizará.");
      void queryClient.invalidateQueries({ queryKey: ["stats"] });
    },
    onError: () => setSyncMsg("La sincronización no pudo iniciarse. Inténtalo de nuevo en un momento."),
  });

  const s: Stats | undefined = stats.data;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto max-w-6xl px-4 pb-10">
        {/* Barre de marché */}
        <section className="border-b-2 border-[var(--text)] pt-5 pb-4" aria-label="Estado del mercado">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="font-display text-2xl font-bold md:text-3xl">
                {s ? `${s.total.toLocaleString("es-ES")} negocios en venta` : "Negocios en venta"} en España
              </p>
              <p className="mt-1 text-sm text-[var(--dim)]">
                {s?.median_price != null && <>Precio mediano {fmtMoney(s.median_price)} · </>}
                {s && s.new_count > 0 && <>{s.new_count} nuevo(s) esta semana · </>}
                {s?.last_sync_at
                  ? `Última sincronización: ${fmtDate(s.last_sync_at)}${s.last_sync_status === "running" ? " · sincronización en curso…" : ""}`
                  : "Ninguna sincronización por el momento"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => refreshMutation.mutate()}
              disabled={refreshMutation.isPending || s?.last_sync_status === "running"}
              aria-label="Sincronizar los anuncios de las 5 plataformas"
              className="rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {s?.last_sync_status === "running" ? "Sincronizando…" : "↻ Sincronizar"}
            </button>
          </div>
          {syncMsg && <p className="mt-2 text-sm text-[var(--accent)]">{syncMsg}</p>}
          {s && (
            <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Anuncios por fuente">
              {s.by_source.map((bs) => (
                <button
                  key={bs.source}
                  type="button"
                  onClick={() => setSource(source === bs.source ? "" : bs.source)}
                  aria-label={`Filtrar por fuente ${bs.source} (${bs.count} anuncios)`}
                  aria-pressed={source === bs.source}
                  className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${
                    source === bs.source
                      ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"
                  }`}
                >
                  {bs.source} · {bs.count}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Carte + périmètre */}
        <section className="mt-4" aria-label="Mapa y perímetro">
          <MapView
            listings={listings}
            center={perimeterOn ? center : null}
            radiusKm={perimeterOn ? radius : null}
            onSelect={(l) => setSelected(l)}
          />
          <div className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold">Perímetro:</span>
              <label className="sr-only" htmlFor="centre-perimetre">Centro del perímetro</label>
              <select
                id="centre-perimetre"
                value={centerIdx}
                onChange={(e) => {
                  setCenterIdx(Number(e.target.value));
                  setPerimeterOn(Number(e.target.value) >= 0);
                }}
                className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
              >
                <option value={-1}>Toda España</option>
                {CENTERS.map((c, i) => (
                  <option key={c.name} value={i}>
                    Alrededor de {c.name}
                  </option>
                ))}
              </select>
              {perimeterOn && center && (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Radio del perímetro en kilómetros">
                  {RADII.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRadius(r)}
                      aria-label={`Radio de ${r} kilómetros alrededor de ${center.name}`}
                      aria-pressed={radius === r}
                      className={`rounded-full px-3 py-1.5 text-sm font-semibold ${
                        radius === r ? "bg-[var(--accent)] text-white" : "bg-[var(--surface2)] text-[var(--dim)]"
                      }`}
                    >
                      {r} km
                    </button>
                  ))}
                </div>
              )}
            </div>
            {perimeterOn && center && (
              <p className="mt-2 text-sm text-[var(--dim)]">
                {listingsQ.data?.total ?? 0} anuncio(s) en un radio de {radius} km
                alrededor de {center.name}. Posiciones a nivel ciudad.
              </p>
            )}
          </div>
        </section>

        {/* Filtros */}
        <section className="mt-4" aria-label="Filtros">
          <div className="flex gap-2">
            <label className="sr-only" htmlFor="recherche">Buscar un negocio</label>
            <input
              id="recherche"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar: bar, taller, Valencia…"
              className="min-w-0 flex-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm"
            />
            <button
              type="button"
              onClick={() => setFiltersOpen(!filtersOpen)}
              aria-label="Mostrar u ocultar los filtros avanzados"
              aria-expanded={filtersOpen}
              className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-semibold"
            >
              Filtros {filtersOpen ? "▴" : "▾"}
            </button>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por sector">
            <button
              type="button"
              onClick={() => setSector("")}
              aria-label="Todos los sectores"
              aria-pressed={sector === ""}
              className={`rounded-full px-3 py-1.5 text-sm font-semibold ${sector === "" ? "bg-[var(--text)] text-[var(--bg)]" : "bg-[var(--surface)] border border-[var(--border)] text-[var(--dim)]"}`}
            >
              Todos los sectores
            </button>
            {SECTORS.map((sec) => {
              const count = s?.by_sector.find((b) => b.sector === sec)?.count ?? 0;
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setSector(sector === sec ? "" : sec)}
                  aria-label={`Sector ${sec}${count ? `, ${count} annonces` : ""}`}
                  aria-pressed={sector === sec}
                  className={`rounded-full px-3 py-1.5 text-sm font-semibold ${sector === sec ? "bg-[var(--text)] text-[var(--bg)]" : "bg-[var(--surface)] border border-[var(--border)] text-[var(--dim)]"}`}
                >
                  {sec}{count ? ` · ${count}` : ""}
                </button>
              );
            })}
          </div>

          {filtersOpen && (
            <div className="mt-3 grid grid-cols-2 gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 md:grid-cols-4">
              <div>
                <label htmlFor="prix-max" className="text-xs font-semibold uppercase tracking-wider text-[var(--dim)]">Precio máx. (€)</label>
                <input
                  id="prix-max"
                  type="number"
                  inputMode="numeric"
                  value={maxPrice}
                  onChange={(e) => setMaxPrice(e.target.value)}
                  placeholder="500000"
                  className="tnum mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="ebe-min" className="text-xs font-semibold uppercase tracking-wider text-[var(--dim)]">EBITDA mín. (€)</label>
                <input
                  id="ebe-min"
                  type="number"
                  inputMode="numeric"
                  value={minCashFlow}
                  onChange={(e) => setMinCashFlow(e.target.value)}
                  placeholder="50000"
                  className="tnum mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="tri" className="text-xs font-semibold uppercase tracking-wider text-[var(--dim)]">Ordenar por</label>
                <select
                  id="tri"
                  value={sort}
                  onChange={(e) => setSort(e.target.value as typeof sort)}
                  className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
                >
                  <option value="recent">Más recientes</option>
                  <option value="price_asc">Precio ascendente</option>
                  <option value="price_desc">Precio descendente</option>
                  <option value="cashflow_desc">EBITDA descendente</option>
                  <option value="revenue_desc">Facturación descendente</option>
                </select>
              </div>
              <div className="flex flex-col gap-2 pt-5">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} aria-label="Novedades de los últimos 7 días solamente" />
                  Novedades (7 días)
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={onlyFav} onChange={(e) => setOnlyFav(e.target.checked)} aria-label="Solo favoritos" />
                  Solo mis favoritos
                </label>
              </div>
            </div>
          )}
        </section>

        {/* Resultados */}
        <section className="mt-5" aria-label="Resultados">
          <h2 className="text-sm font-semibold text-[var(--dim)]">
            {listingsQ.isPending
              ? "Cargando anuncios…"
              : `${listingsQ.data?.total ?? 0} anuncio(s) completo(s) — toda la información divulgada por las plataformas, sin resumir`}
          </h2>
          {listingsQ.isError && (
            <p className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 text-sm">
              No se pudieron cargar los anuncios. Comprueba la conexión e inténtalo de nuevo.
            </p>
          )}
          {!listingsQ.isPending && listings.length === 0 && (
            <div className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-6 text-center">
              <p className="font-display text-lg font-semibold">Ningún anuncio para estos criterios</p>
              <p className="mx-auto mt-1 max-w-md text-sm text-[var(--dim)]">
                {s && s.total === 0
                  ? s.last_sync_status === "running"
                    ? "Sincronización en curso: los primeros anuncios españoles están llegando desde las 5 plataformas."
                    : "La base está vacía: lanza la primera sincronización para extraer los negocios españoles de las 5 plataformas."
                  : "Amplía el perímetro, quita un filtro o lanza una nueva sincronización."}
              </p>
              <button
                type="button"
                onClick={() => refreshMutation.mutate()}
                disabled={refreshMutation.isPending || s?.last_sync_status === "running"}
                aria-label="Lanzar la sincronización de anuncios"
                className="mt-4 rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                {s?.last_sync_status === "running" ? "Sincronizando…" : "↻ Sincronizar ahora"}
              </button>
            </div>
          )}
          <div className="mt-3 grid gap-4">
            {listings.map((l, i) => (
              <ListingCard
                key={l.id}
                l={l}
                index={i}
                onOpen={() => setSelected(l)}
                onToggleFav={() => favMutation.mutate({ id: l.id, favorite: !l.is_favorite, note: l.favorite_note ?? undefined })}
              />
            ))}
          </div>
        </section>

        {/* Plateformes */}
        <section className="mt-8" aria-label="Plataformas de agregación sincronizadas">
          <h2 className="font-display text-lg font-semibold">Las plataformas agregadas</h2>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Cinco plataformas españolas de traspasos y venta de empresas se sincronizan cada mañana. Haz clic en un nombre para filtrar los anuncios de esa fuente.
          </p>
          <ul className="mt-3 grid gap-2 md:grid-cols-2">
            {PLATFORMS.map((p) => {
              const count = s?.by_source.find((b) => b.source === p.name)?.count ?? 0;
              return (
                <li key={p.name} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
                  <button
                    type="button"
                    onClick={() => setSource(source === p.name ? "" : p.name)}
                    aria-label={`Filtrar por fuente ${p.name} (${count} anuncios sincronizados)`}
                    aria-pressed={source === p.name}
                    className="text-left"
                  >
                    <span className="text-sm font-semibold text-[var(--accent)]">
                      {p.name} · {count} anuncio(s)
                    </span>
                    <span className="mt-0.5 block text-sm text-[var(--dim)]">{p.role}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-xs leading-relaxed text-[var(--dim)]">
            Recensadas pero no sincronizadas: Empresite (directorio mercantil de fichas de empresas, sin negocios en venta),
            Bizalia (sobre todo perfiles de compradores «se compran…», contenido antiguo) y Reempresa (programa catalán
            de Cecot, anuncios tras su propia interfaz de búsqueda y matching, no extraíbles abiertamente).
          </p>
        </section>

        <footer className="mt-8 border-t border-[var(--border)] pt-3 text-xs leading-relaxed text-[var(--dim)]">
          Fuentes sincronizadas a diario: Negociera, Venta-Traspaso Negocios, Oportalia, BusinessesForSale España,
          Milanuncios. Cada ficha recoge la información divulgada públicamente por la plataforma de origen — un campo
          ausente se muestra como «No divulgado» en lugar de estimarse. Un mismo negocio puede aparecer en varios
          portales (difusión múltiple de las agencias): los duplicados evidentes entre fuentes se fusionan. Comprueba
          siempre el anuncio original y las cifras con el intermediario antes de decidir.
        </footer>
      </main>

      {selectedFresh && (
        <DetailModal
          l={selectedFresh}
          onClose={() => setSelected(null)}
          onToggleFav={(fav, note) => favMutation.mutate({ id: selectedFresh.id, favorite: fav, note })}
          onSaveNote={(note) => favMutation.mutate({ id: selectedFresh.id, favorite: true, note })}
        />
      )}
    </div>
  );
}
