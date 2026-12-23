# MP-05 · Implementación

El módulo src/modules/catalog incorpora 22 operaciones administrativas y 4 públicas bajo products. Incluye filtros paginados, precio exacto, disponibilidad separada de publicación, compatibilidades declaradas y contacto desde BusinessSettings. PUBLIC_SITE_ORIGIN es opcional.

La migración 202612230004-product-catalog crea siete tablas, una vista de categorías visibles y amplía media_references. Se reutilizan permisos de gestión, se incorpora lectura para auditor y owner y se amplía la auditoría transaccional. Sin cambios a migraciones publicadas ni dependencias nuevas.

Consultar OpenAPI, README y [decisiones](../planning/DECISIONS.md). Sin cambios al frontend, pedidos, inventario, promociones ni analítica. Publicado en main como b8d3d63. El cierre automático de macroprompts queda documentado en AGENTS.md.
