# Catálogo de desarrollo · lote 1

Consulta del 23 de diciembre de 2026. Manifiesto tipado en [manifest.ts](../../src/database/manifest.ts). Las cantidades siguientes corresponden a entradas preparadas, no a una certificación del inventario. Verificar la base con npm run db:catalog:status.

| Fabricante | Mercado y año | Fuente oficial |
|---|---|---|
| Honda | EE. UU. 2025 | [Rebel 500 ABS](https://powersports.honda.com/motorcycle/cruiser/rebel-500/2025/rebel-500-abs) y [CBR500R](https://powersports.honda.com/motorcycle/sport/cbr500r/2025/cbr500r) |
| Kawasaki | EE. UU. 2025 | [Ninja 500](https://www.kawasaki.com/en-us/products/ProductSpecSheetPDF/2025-ninja-500) |
| Yamaha | Europa 2025 | [MT-07 manual y peso específico Y-AMT](https://cdn2.yamaha-motor.eu/prod/product-assets/2025/MT07A/Factsheets/2025-MT07A_en.pdf#page=4) |
| K&N | EE. UU. | [KN-204-1](https://www.knfilters.com/kn-204-1-oil-filter?pr_rd_page=1), [KN-303](https://www.knfilters.com/kn-303-oil-filter), [KN-171C](https://www.knfilters.com/kn-171c-oil-filter), [KN-138](https://www.knfilters.com/kn-138-oil-filter) |

Clasificación BOTH para [Honda](https://powersports.honda.com/en/faqs), [Yamaha](https://www.yamaha-motor.eu/gb/en/service-support/parts-catalogue/) y [Kawasaki](https://www.kawasaki.com/en-us/owner-center/parts). Las 25 categorías proceden del alcance MP-13. Se conserva MPN real y SKU interno CRT independiente. Los productos son DRAFT, CONSULT y OUT_OF_STOCK como estado preventivo, sin afirmar existencias. No se deduce compatibilidad. No hay imágenes con permiso de reutilización confirmado. No se descargaron archivos. Las URLs documentan procedencia y no se emplean como imágenes remotas.

## Operación

- npm run db:catalog:sources valida estructura, claves y dominios del manifiesto sin volver a consultar páginas revisadas. No detecta cambios remotos.
- npm run db:seed:catalog -- 20 procesa hasta veinte referencias nuevas. Repetir para continuar o ejecutar sin límite explícito para el lote inicial de 38 referencias. Las entradas conocidas se conservan y una colisión manual se remite a revisión.
- npm run db:seed:demo prepara cinco fichas DEMO nuevas sin disponibilidad ni precio. No se crearon fichas usadas ficticias.
- scripts/local-access.ps1 -Bootstrap inicializa el primer administrador y utiliza sus credenciales solo en memoria para preparar borradores. -Editorial permite reanudar con la cuenta existente. No publicar estas muestras. El método de pago permanece deshabilitado.
- npm run db:catalog:verify comprueba relaciones de procedencia y referencias de medios. npm run db:catalog:status muestra cantidades reales.
- Las compras, clientes, movimientos, tickets, notificaciones y reportes sintéticos se preparan solo en tests/integration/purchases.test.ts con PostgreSQL de pruebas. Nunca importar esas identidades o ventas en desarrollo.

Quedan por ampliar fabricantes, mercado peruano, variantes, códigos comerciales y fotografías con licencia. No se trasladan datos entre mercados.

## Lote 2 (MP-14, consultado 2026-12-24)

Archivos en data/catalog/mp14 (ver RESEARCH_SUMMARY.md allí para pendientes por registro y sources.json para las 106 fuentes). 21 marcas de motocicleta, 20 de producto, 46 modelos o variantes, 26 productos y 13 fichas DEMO de mercado PE. Sin precios, stock, compatibilidades ni imágenes. La investigación la realizó una herramienta externa y las fuentes no se han comprobado de nuevo desde el repositorio: revisar antes de publicar, en especial los registros VERIFIED_OFFICIAL_SPEC_PARTIAL.
