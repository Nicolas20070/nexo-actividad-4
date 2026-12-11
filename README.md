# Nexo

Prototipo evolutivo para el seguimiento contractual y la evaluación de proveedores de servicios.

Autor: Jhoan Nicolás Oviedo Hernández · Corporación Universitaria Iberoamericana.

## Proyecto de Software · Entrega final individual

La [actividad 6 y su manual técnico en PDF](docs/proyecto-software/Nexo_Actividad_6_Manual_Tecnico.pdf) continúan la [formulación de la actividad 2](docs/proyecto-software/Actividad_2_Formulacion.pdf) y el [prototipo de la actividad 4](docs/proyecto-software/Actividad_4_Prototipo.pdf). El [modelo orientado a objetos](server/modelo) implementa la evaluación ponderada y la vigencia. Las pruebas se ejecutan con `npm test`.

## Actividad 4 de Desarrollo de Aplicaciones Web

La versión **0.2.0** continúa el prototipo de seguimiento contractual. Integra rutas con React Router, un cliente Axios, estado de sesión con Context API y Hooks, y una especificación OpenAPI consultable en Swagger UI. El servidor Express conserva los registros en SQLite y sirve la interfaz compilada y la API en el mismo origen.

- [Documento de la actividad en Word](docs/Actividad_4_Nexo_APA7.docx)
- [Contrato OpenAPI](server/swagger/openapi.json)
- Interfaz local: http://localhost:4173
- Swagger UI: http://localhost:4173/docs/api

La ejecución de esta versión usa SQLite. El repositorio conserva la migración PostgreSQL del prototipo como referencia para una etapa posterior.

## Requisitos

- Node.js 24 o superior y npm.
- Navegador actualizado.
- Internet para descargar las dependencias con `npm ci`. Después, el modo local funciona sin internet.

## Instalación y ejecución en Windows

1. Extraer todo el ZIP en una carpeta propia, por ejemplo `Documentos\Nexo`.
2. Abrir esa carpeta en VS Code. En la terminal, seleccionar **Command Prompt / Símbolo del sistema**.
3. Ejecutar:

```bash
npm ci
npm run build
npm start
```

4. Mantener abierta la terminal y visitar **http://localhost:4173**.
5. Para detener el servidor: `Ctrl+C` en la terminal.

También puede ejecutarse `Iniciar_Windows.bat`, que instala dependencias si hace falta, compila y arranca el servidor. Si Windows muestra una consulta para descargar o ejecutar Node, instalarlo desde su web oficial. No es necesario modificar las políticas de PowerShell.

## Accesos locales de demostración

En la pantalla de ingreso local, elige uno de los tres perfiles de demostración y pulsa **Entrar al espacio**. Para el recorrido completo, selecciona **Gestor contractual**.

## Recorrido de demostración

1. Entrar como administrador y revisar los indicadores.
2. Abrir **Proveedores**, crear un proveedor y comprobar que el NIT no se duplique.
3. Abrir **Contratos**, crear un contrato ligado al proveedor y entrar a su expediente.
4. En **Documentos**, cargar un PDF; registrar un RUT sin vencimiento y una póliza con fecha final.
5. En el expediente documental, agregar otra revisión y descargar las dos versiones.
6. En el contrato, registrar una modificación de fecha con motivo y evidencia; revisar el centro de atención.
7. Crear una evaluación con notas 4, 5, 4, 3 y 4. Con los pesos iniciales, el resultado es 82/100.
8. Crear un compromiso desde la evaluación. Para marcarlo cumplido, registrar evidencia.
9. Revisar calendario, exportar contratos y abrir el historial de cambios.
10. En **Configuración**, descargar un respaldo JSON y ensayar su recuperación en una copia de prueba del proyecto.
11. Cerrar sesión y entrar como consulta. Comprobar que no aparecen acciones de escritura; el servidor también las rechaza por API.

## Datos y archivos

El primer inicio crea automáticamente 10 proveedores, 20 contratos, 30 PDFs ficticios, 30 evaluaciones y 10 compromisos. Las fechas se distribuyen alrededor del día de creación de la base, en hora de Colombia.

- Base: `data/nexo.sqlite`.
- Archivos: `data/files/`.
- Al cerrar o recargar el navegador, los datos permanecen en el servidor.
- Al reiniciar Node, se conserva la misma base.
- No eliminar la carpeta `data` si se desean conservar los registros.
- El respaldo descargado incluye documentos y datos de negocio; no incluye contraseñas ni sesiones.

## Reglas implementadas

- Fechas: `America/Bogota`, días calendario, vence hoy y vencido diferenciados.
- Contrato en renovación conserva su fecha hasta registrar modificación.
- El estado de vigencia se calcula aparte del trámite contractual.
- RUT sin vencimiento; revisión interna claramente separada de caducidad.
- Revisiones documentales inmutables y PDFs de máximo 10 MB.
- Evaluaciones de cinco criterios, pesos que suman 100 %, notas de 1 a 5; resultado `sum(peso × nota) / 5`.
- Evaluaciones históricas conservan pesos y notas originales.
- Cierre de obligaciones y compromisos requiere evidencia.
- Acceso validado en servidor; sesiones de ocho horas, cookies HttpOnly y protección CSRF.
- Las alertas se derivan de los registros con claves estables, por lo que recalcularlas no genera duplicados.
- En la versión local, la comprobación programada existe mientras Node está ejecutándose. No se afirma que haya una tarea cloud desplegada.

## Desarrollo

```bash
npm run dev
```

La interfaz se abre en http://localhost:5173 y el servidor API se conserva en el puerto 4173. Si se cambia el puerto de la API, ajustar el proxy en `vite.config.ts`. Para la ejecución normal, usar `npm run build` seguido de `npm start`.

## Comprobaciones

```bash
npm test
npm run typecheck
npm run build
```

Las pruebas utilizan un directorio temporal; no modifican los datos de demostración. El proyecto incorpora pruebas de reglas, de API y del esquema PostgreSQL en un entorno embebido. Las últimas no equivalen a una validación en Supabase alojado.

## Probar la API desde Swagger UI

1. Con Nexo activo, abre http://localhost:4173/docs/api.
2. Ejecuta **POST /login** con la cuenta de demostración. El navegador conserva la cookie de sesión.
3. Ejecuta **GET /data** para consultar contratos, proveedores y sus identificadores.
4. En **POST /records/{table}**, usa `table=contracts`, un `supplier_id` real de la respuesta anterior y un código nuevo. Copia el valor `csrf` de la sesión en el encabezado `X-CSRF-Token`. Un contrato válido devuelve `201`.
5. Abre **Contratos** en la interfaz, consulta el expediente y recarga su URL.

El contrato OpenAPI cubre las rutas de sesión y el recorrido contractual documentado. Incluye el ajuste de fecha con motivo y evidencia.

## Entorno local con Docker

Con Docker activo, ejecuta desde la raíz del repositorio:

```bash
docker build -t nexo-actividad-4 .
docker run --rm -p 127.0.0.1:4173:4173 -v nexo-datos:/app/data nexo-actividad-4
```

Visita http://localhost:4173. El volumen `nexo-datos` guarda SQLite y los archivos. El contenedor y las cuentas de prueba están orientados a la demostración local. El repositorio contiene el código y el Word. La demostración de la aplicación se ejecuta localmente.
