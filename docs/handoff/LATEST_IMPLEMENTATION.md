# MP-09 · Implementación

F01–F05, F07, F11 y F18 cubren la base de invitados, datos y compras. H01–H07 separan cuentas, clientes y participantes. G01, G03, G05–G11 y G17 incorporan pago completo declarado, métodos configurables, control de intentos y comprobantes privados. G08 queda parcial hasta conciliación. Ver [reglas](../architecture/BUSINESS_RULES.md).

43 operaciones nuevas. La migración crea diez tablas, amplía media_references y registra permisos. Los cambios de capacidad se serializan por evento. La actividad comercial impide cancelar o archivar el evento. Sin cambios al frontend, migraciones publicadas ni dependencias. Sin proveedores reales, emisión, aprobación ni ingresos.
