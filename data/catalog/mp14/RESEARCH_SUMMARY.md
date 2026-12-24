# Clínica Racing Team — MP-14 · Resumen de Investigación de Catálogo

Fecha de consulta: **2026-12-24**
Estado de todos los registros nuevos: **`DRAFT`** (y productos con **`CONSULT`**, `price: null`, `currency: "PEN"`, `availability: "OUT_OF_STOCK"`, `fitment: "UNSPECIFIED"`, `images: []`).

> **Alcance y restricciones cumplidas:**
> - Solo se inspeccionaron en modo lectura los archivos MP-13 del backend (`docs/data/CATALOG_SOURCES.md`, `src/database/manifest.ts`, `src/database/catalog.ts`, `src/database/catalog-cli.ts`, `src/modules/catalog/schema.ts`, `src/modules/catalog/editor.ts`, `src/modules/motorcycles/schema.ts`, `src/modules/workshop/schema.ts` y migraciones `0004`/`0005`).
> - No se modificó ningún archivo del repositorio `Clinica-Racing-Team-BackEnd`.
> - No se accedió a PostgreSQL.
> - No se realizaron commits ni push.
> - No se descargaron imágenes ni se emplearon URLs remotas como medios del catálogo.

---

## 1. Cantidades exactas (Lote 1 existente + Lote 2 MP-14 nuevo)

| Entidad | Lote 1 (existente) | MP-14 (nuevo) | Total proyectado | Objetivo | Estado |
|---|---:|---:|---:|---|---|
| Marcas de motocicletas (`MOTORCYCLE` + `BOTH`) | 3 (`Honda`, `Kawasaki`, `Yamaha` — `BOTH`) | **21** (`MOTORCYCLE`) | **24** | Hasta 24 | ✅ Cumplido |
| Marcas de productos (`PRODUCT` + `BOTH`) | 4 (`Honda`, `Kawasaki`, `Yamaha` — `BOTH`; `K&N` — `PRODUCT`) | **20** (`PRODUCT`) | **24** | Hasta 24 | ✅ Cumplido |
| Modelos / variantes de motocicletas | 5 | **46** | **51** | 30–50 nuevas | ✅ Cumplido |
| Productos reales | 4 (`KN-204-1`, `KN-303`, `KN-171C`, `KN-138`) | **26** | **30** | 20–30 reales | ✅ Cumplido |
| Fuentes registradas (`sources.json`) | — | **106** | **106** | Trazabilidad por registro | ✅ Cumplido |
| Dominios oficiales únicos | 4 (whitelist MP-13) | **49 nuevos** | **51** (2 de Lote 1 reutilizados) | Fuentes oficiales | ✅ Cumplido |

### Nota sobre `classification` en marcas
- Las 3 marcas del lote 1 (`Honda`, `Kawasaki`, `Yamaha`) ya están registradas como `BOTH` y **no se duplican**.
- Para mantener **exactamente 24 marcas válidas para motocicletas** y **exactamente 24 marcas válidas para productos** sin superar ningún tope, las 21 marcas nuevas de motos se clasifican inicialmente como `MOTORCYCLE` y las 20 marcas nuevas de repuestos/accesorios como `PRODUCT`.
- Si más adelante se importan repuestos OEM de marcas como Suzuki, BMW Motorrad, Ducati, KTM, Triumph o CFMOTO, el editor MP-13 permite promover `MOTORCYCLE` → `BOTH` sin conflicto.

### Desglose de modelos nuevos por fabricante (46)
| Marca | Cantidad | Mercados principales |
|---|---:|---|
| Honda | 6 | PE (2), US (4) |
| Yamaha | 6 | PE (1), US (2), EU (2), GLOBAL (1) |
| Suzuki | 5 | PE (1), GLOBAL (4) |
| CFMOTO | 5 | PE (5) |
| Kawasaki | 4 | EU (4) |
| BMW Motorrad | 4 | PE (4) |
| Ducati | 4 | GLOBAL (4) |
| KTM | 4 | GLOBAL (4) |
| Triumph | 4 | UK (4) |
| Aprilia | 1 | GLOBAL (1) |
| Royal Enfield | 1 | GLOBAL (1) |
| Benelli | 1 | GLOBAL (1) |
| Bajaj | 1 | GLOBAL (1) |
| **Total** | **46** | PE: 13 · GLOBAL: 17 · EU: 6 · US: 6 · UK: 4 |

### Desglose de productos nuevos por marca (26)
| Marca | Cantidad | Categorías MP-13 utilizadas |
|---|---:|---|
| Brembo | 3 | `bombas-de-freno` (1), `pastillas` (2) |
| Motul | 3 | `lubricantes` (2), `frenos` (1) |
| Liqui Moly | 3 | `lubricantes` (2), `mantenimiento` (1) |
| NGK | 3 | `bujias` (3) |
| D.I.D | 3 | `cadenas` (3) |
| Pirelli | 3 | `neumaticos` (3) |
| Dunlop | 2 | `neumaticos` (2) |
| K&N (nuevos, no lote 1) | 2 | `filtros` (2) |
| Supersprox | 2 | `coronas` (1), `pinones` (1) |
| HealTech Electronics | 2 | `quickshifters` (1), `electronica` (1) |
| **Total** | **26** | 13 categorías distintas |

---

## 2. Adaptación al esquema e importador MP-13

Los archivos respetan las restricciones verificadas de `src/modules/catalog/schema.ts`, `src/modules/motorcycles/schema.ts` y `src/database/catalog.ts`:

1. **Claves naturales estables (`naturalKey`, `key`)**: slugs ASCII en minúsculas, ≤ 120 caracteres.
2. **Referencias simbólicas en lugar de UUIDs**: `brandKey`, `categoryKey` y `manufacturerKey` deben resolverse contra el mapa de `catalog_origins` / `brands` / `product_categories` durante la importación MP-14.
3. **Validación `commercialText` y texto plano**:
   - Se corrigió una ocurrencia de `>` en la descripción de `motul-300v-road-racing-10w40-1l` (`FZG FLS > 14` → `FZG FLS superior a 14`) porque MP-13 prohíbe `<` y `>`.
   - Ninguna cadena de motocicletas contiene patrones prohibidos por `commercialText` (DNI, VIN, 8+ dígitos consecutivos, `@`).
4. **Valores preventivos obligatorios en productos**: `status: "DRAFT"`, `priceMode: "CONSULT"`, `price: null`, `currency: "PEN"`, `availability: "OUT_OF_STOCK"`, `fitment: "UNSPECIFIED"`, `compatibilities: []`, `images: []`.
5. **Whitelist de dominios en `src/database/catalog.ts`**:
   - MP-13 solo permite 4 dominios: `powersports.honda.com`, `www.kawasaki.com`, `cdn2.yamaha-motor.eu`, `www.knfilters.com`.
   - Para importar MP-14, el importador deberá ampliar la lista con los **49 dominios nuevos** documentados en `sources.json` → `meta.newDomainsRequiredForMp14Importer`.

---

## 3. Posibles duplicados revisados (Lote 1 vs MP-14)

No se detectaron duplicados. Se excluyeron explícitamente:

- **Marcas lote 1:** `honda`, `kawasaki`, `yamaha`, `k-n` (listadas en `existingBatch1` solo como referencia de conteo).
- **Modelos lote 1:** `honda-rebel-500-abs-us-2025`, `honda-cbr500r-us-2025`, `kawasaki-ninja-500-us-2025`, `yamaha-mt-07-manual-eu-2025`, `yamaha-mt-07-y-amt-eu-2025`.
- **Productos lote 1:** `KN-204-1`, `KN-303`, `KN-171C`, `KN-138`.
- **Variante cercana documentada:** `cfmoto-450sr-global-2025` (base) y `cfmoto-450sr-s-global-2025` (variante `S` con TCS y basculante monobrazo) son variantes distintas y poseen `identity_key` diferente en `motorcycle_models`.

---

## 4. Datos pendientes y limitaciones de verificación

1. **Imágenes y licencias:** Todos los registros tienen `images: []` y `imageInfo.licenseStatus: "PENDING_PERMISSION"`. Se requiere autorización escrita de cada fabricante/distribuidor o fotografías propias del taller antes de publicar.
2. **Precios, stock y moneda real de venta:** No se investigaron ni inventaron precios ni existencias (`CONSULT` / `null` / `OUT_OF_STOCK`).
3. **Compatibilidades producto ↔ moto:** Todos los productos tienen `fitment: "UNSPECIFIED"` y `compatibilities: []`. La compatibilidad debe cargarse solo tras verificar contra los catálogos oficiales de aplicación (Brembo Parts, K&N, NGK, Supersprox, HealTech).
4. **EAN / UPC:** No se incluyeron códigos EAN/UPC porque requieren verificación exacta con dígito de control por mercado y presentación.
5. **URLs de modelos dinámicos / SPA / cambio de MY:**
   - **KTM (`390 Duke`, `990 Duke`, `890 Adventure R`, `1390 Super Duke R`), Aprilia (`RS 660`), Royal Enfield (`Himalayan 450`), Benelli (`TRK 502X`), Bajaj (`Dominar 400`), Yamaha (`NMAX Connected 155`) y Honda (`XR190L`)** referencian URLs raíz o catálogos oficiales generales porque los sitios oficiales usan SPA o rutas regionales variables; quedaron marcados como `VERIFIED_OFFICIAL_SPEC_PARTIAL` cuando falta sub-URL fija.
   - **Yamaha EU (`MT-03`, `MT-09`, `YZF-R3`, `YZF-R7`, `Ténéré 700`)**: las URLs vivas actuales de `yamaha-motor.eu` apuntan a ediciones MY2026/MY2027; confirmar URLs archivadas MY2025 o fichas locales de Perú.
6. **Campos técnicos pendientes específicos destacados:**
   - `dunlop-sportmax-roadsmart-iv-120-70-zr17`: falta código MPN oficial Dunlop (`identifiers: []`).
   - `kn-filter-kn-164`: confirmar altura exacta (55 mm vs 65 mm según fichas consultadas).
   - `did-525vx3-chain`: confirmar tracción vigente (9,220 lb vs 9,980 lb) y especificar cantidad de eslabones/eslabón de unión al crear variantes comerciales.
   - `did-520zvm-x-chain`: confirmar transición comercial a `520ZVM-X2`.
   - `motul-7100-4t-10w40-1l`, `liqui-moly-motorbike-4t-synth-10w50-street-race-1l`, `liqui-moly-motorbike-4t-10w40-street-1l`: confirmar código comercial exacto importado al mercado peruano.
   - Varias motos tienen `powerKw`, `weightKg` o dimensiones pendientes cuando la fuente oficial del mercado no las publica en unidades métricas homogéneas (evitando conversiones o mezclas entre mercados).

---

## 5. Archivos generados

Todos los archivos fueron creados en `C:\Users\Alonzo\Desktop\Clinica Racing Team\gemini-catalog-mp14\`:

- `motorcycle-brands.json`
- `product-brands.json`
- `motorcycles.json`
- `products.json`
- `sources.json`
- `RESEARCH_SUMMARY.md`
