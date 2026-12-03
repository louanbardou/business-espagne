# Data Plan

## Context provenance
- `Regarde la map que t'as faite pour la californie` + `Dans Space` (prior user statements; the existing Business Californie and Business France Spaces were read — France's actions.ts/schema.ts/DATA-PLAN.md are the structural model: listings + favorites + sync_runs tables, getListings/getStats/toggleFavorite/refreshListings/saveListings actions, agent-driven sync via ctx.agent.spawnTask with expectsAction saveListings, Meta map with numbered pins and radius overlay, miss-count retirement after 2 absences, 500-listing target)
- `Et en parallèle tu peux faire la même chose pour l'Espagne ?` (verbatim build request; this artifact is the Spain mirror: traspasos + venta de empresas)
- `For Spain the market is called "traspasos" plus "venta de empresas". Candidate sources to verify and implement, ranked by what you find: BusinessesForSale Spain, Milanuncios, Empresite, plus any dedicated Spanish traspaso marketplaces with public structured listings. Verify each source actually lists businesses for sale in Spain with public access before implementing it, and drop any that are only directories or advice sites.` (handed-off source research in the follow-up brief; drove the verification probes below and the Empresite exclusion)
- Refresh trigger handed off with the build: `daily sync every morning around 7h Europe/Paris, like the Business Californie platform`

## Tested sources
### BusinessesForSale España (spain.businessesforsale.com)
**Used by**: refreshListings (sync agent) -> saveListings
**Test command**: `browser.search "spain.businessesforsale.com businesses for sale in Spain listings"`
**Sample output**: Category pages with structured rows: Location (city, province), `Asking Price: €25,000`, `Turnover: Under €100K`, `Net Profit: Under €50K`; Freehold/Leasehold price variants; ranges (`€100K - €250K`) and `On request` / `Undisclosed` values confirmed
**Processing**: Same Asking Price / Turnover / Net Profit schema family as BizBuySell in California — the California/France field mapping is reused. Exact amounts -> price/revenue/cash_flow (Net Profit tient lieu d'EBITDA); ranges and bands -> price_text/revenue_text/cash_flow_text with the number null; `On request`/`Undisclosed` -> null + text. Monthly rent stated in text -> rent_monthly

### Negociera (negociera.es)
**Used by**: refreshListings -> saveListings
**Test command**: `browser.search "traspaso de negocios España comprar empresa en venta anuncios"` (result 2: negociera.es/negocios)
**Sample output**: Listing cards with the richest structured schema found in Spain: type badge VENTA/TRASPASO, `Venta 5.000.000 €`, `Fact. anual: 5.700.000 €`, `EBITDA: 1.600.000 €`, surface 950m², employees 30, year 1990, city + province (`Coruña, A, A Coruña`), sector line (`Mayoristas y distribuidores`), long description with rent (`3.000 €/mes`) and seller support (`acompañará al comprador entre 6 y 12 meses`)
**Processing**: Best financial depth in Spain. Map Precio -> price, Fact. anual -> revenue, EBITDA -> cash_flow, m² -> surface_m2, empleados -> employees, año -> year_established; VENTA/TRASPASO kept in sector_raw/title context; rent and support mined from the detail text only when explicitly stated

### Venta-Traspaso de Negocios (socialasturias.es)
**Used by**: refreshListings -> saveListings
**Test command**: `browser.open https://socialasturias.es/venta-traspaso-negocios/de-propietario/` and `browser.open https://socialasturias.es/`
**Sample output**: Spain-wide marketplace, counter `España (6677)` listings, categories Agricultura/Producción/Comercio/Alimentación/Servicios/Internet; per-listing price (`€550 000`, ranges `€144 000 - €216 000`), city + autonomous community + province in the URL path and facets, full description, listing refs `ES058753`; some listings carry control notes (`Estado: Vendido`) that must be skipped
**Processing**: Biggest Spain volume, direct-from-owner (`de propietario`, sin intermediarios). Price exact -> price, range -> price_text; city/province/region from the page facets; sector from the platform category; facturación/beneficio neto mined from detail pages only when stated (seen: `Facturación: €600…` truncated bands stay text); skip listings marked Vendido

### Oportalia (oportalia.es)
**Used by**: refreshListings -> saveListings
**Test command**: `browser.search "reempresa empreses en venda Catalunya anuncis"` (result 2: oportalia.es detail page OPRT-3021)
**Sample output**: Verified traspaso portal: detail page with structured `Datos del anuncio` block — Referencia OPRT-3021, Categoría, Ubicación `Barcelona, Barcelona`, `Precio de traspaso 74.989 €`, `Motivo del traspaso`, plus facturación/beneficio operativo in the description (`Facturación anual: aprox. 38.000 €`, `Beneficio operativo anual: aprox. 19.000 €`), `Verificado por Oportalia` badge
**Processing**: Precio de traspaso -> price; facturación -> revenue and beneficio operativo -> cash_flow only from the explicit `Datos económicos` lines; motivo -> reason_selling; referencia kept in the source URL identity

### Milanuncios (www.milanuncios.com — Compra, venta y traspasos de negocios)
**Used by**: refreshListings -> saveListings (best-effort slow fill)
**Test command**: `browser.search "\"milanuncios.com\" traspasos negocios bar restaurante"`
**Sample output**: Category pages and detail pages with structured price (`637.000 €`), city + province (`Barcelona (Barcelona)`), surface (`285 m²`, `€/m²`), long descriptions containing `Precio de traspaso: 60.000€`, `Renta mensual del alquiler: 4.280€`, agency name (`Gestiona Inmo Olaya`), contract length; NO structured revenue/EBITDA
**Processing**: Slow, gentle browser fill like Leboncoin in France / BizBuySell in California (strong anti-bot expected). Only disclosed fields: price, surface, city/province, rent from the explicit `Alquiler:`/`Renta mensual` lines, broker agency; revenue/cash_flow stay null -> `No divulgado`. If a run is blocked, the run report says so and other sources compensate; no account, no login, no bypass tooling

### Platform landscape reference (for the in-app platform directory)
**Used by**: client platform directory section (static, labelled)
**Test command**: the searches above
**Sample output**: 5 synchronised platforms verified with public structured listings; exclusions verified: Empresite (directorio mercantil de fichas de empresas — directory only, no businesses for sale), Bizalia (mostly buyer profiles `se compran…`, stale content), Reempresa (Catalan Cecot programme, listings behind its own search/matching interface — not openly extractable in the probes)
**Processing**: Directory lists the 5 synchronised platforms with live counts from getStats, plus the exclusions with their reason, mirroring the France directory pattern

## Web-search sources
### Spanish traspaso / venta de empresas platforms landscape
**Delivered by**: refreshListings sync-agent instructions + client platform directory
**Checked with**: browser_search queries above; results returned real listing pages with structured price/revenue/EBITDA/province fields for Negociera, BusinessesForSale España and Venta-Traspaso, a full structured detail page for Oportalia, and structured classified pages for Milanuncios

## Agent-task sources
### Daily listing extraction across the 5 platforms
**Delivered by**: refreshListings action -> ctx.agent.spawnTask (expectsAction: saveListings) -> saveListings action
**Checked with**: California and France artifacts' identical, working pattern (refreshListings spawns the agent with per-source state, batch saves of 100-150, complete:true closes the run and ages absent listings)

### 2026-only regime (user request, 3 Dec 2026: « je veux un maximum d'annonces, si possible toutes les annonces de tous les sites de 2026 »)
**Delivered by**: refreshListings (agent instructions) + saveListings (enforcement) + getListings (read filter), mirroring the Business France 2026 regime shipped the same day
**Processing**: The 500-listing cap is REMOVED. Only listings whose publication or last-update date is in 2026 are imported: the sync agent must extract the platform-displayed date into `published_at` (ISO date; relative dates converted; most recent of publication/update wins) and skip any listing whose date cannot be reliably established. saveListings hard-rejects any batch row without a valid 2026 `published_at`, purges already-stored rows whose known date is not 2026 when a run completes, and getListings never displays a row whose known date is not 2026. Collection order is most-recent-first per platform, walking result pages deeper (province/category) until dates leave 2026; target per run is the maximum number of new unique 2026 listings (at least 300 when the platforms allow). The publication date is shown on every card and in the detail modal. Rows imported before this regime have `published_at` null: they stay visible until the sync re-sees them with a date, and age out via the miss-count rule below

## Long-term data behavior
- **Refresh policy**: Daily cron `business-espagne-daily-sync` at ~07:00 Europe/Paris calling refreshListings (space_action, silent), plus the manual Sincronizar button. Each run upserts by (source, source_url), prioritises least-represented sources, collects ALL 2026 listings with no total cap, and retires listings absent from 2 consecutive complete runs (miss_count) — an absence only counts once a listing has not been seen for more than 14 days, since a run no longer revisits older listings
- **Growth**: Listings accumulate run over run with no cap; favorites and their private notes are never touched by sync; cross-source duplicates merged on (normalised title + province + price) so the same business on two portals is not double-counted
- **Ordering**: Default sort = publication/update date desc (published_at, falling back to first_seen_at); alternatives price asc/desc, EBITDA desc, revenue desc. `Nuevo` = first_seen_at within 7 days
- **Time semantics**: first_seen_at / last_seen_at are sync instants rendered viewer-local in es-ES; published_at is the platform-displayed publication or last-update date of the listing itself, stored as its own field and shown on the card

## Rejected approaches
- **Tried**: Including Empresite (empresite.eleconomista.es) as a synchronised source, as the handoff listed it as a candidate
  **Why rejected**: Verified by probe: it is a mercantile company directory (fichas by razón social, actividad, provincia) with no businesses-for-sale listings — the handoff itself orders dropping directory-only sources. It appears in the in-app directory as excluded, with that reason
- **Tried**: Including Bizalia as a source
  **Why rejected**: Probed detail page is a buyer profile (`Buscamos empresas…`, transaction type Fusión, last updated years ago) — a demand board, not public for-sale listings with prices
- **Tried**: Direct HTTP scraping of the platforms inside a server action
  **Why rejected**: Several platforms are JS-heavy or anti-bot protected (Milanuncios especially); the California/France model's agent-driven browsing (search + public page opens, gentle pace, no accounts) is the proven channel and degrades honestly per source

Imagery not needed: listing cards are data fiches like California/France (no per-listing photos are copied — source photos stay on the platforms and each card links out to the original anuncio); the map uses the bundled Meta maps assets.
