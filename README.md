# Escáner A4

App web para el celular que escanea documentos: sacás una foto de la hoja, detecta los bordes, corrige la perspectiva, la deja derecha en tamaño A4 y exporta todo a PDF. Se instala como aplicación y **funciona sin internet**.

## Qué hace

- Cámara propia con vista en vivo (cámara trasera), o fotos desde la galería (varias a la vez).
- Detección automática de la hoja y ajuste manual de las 4 esquinas, con lupa.
- Corrección de perspectiva a A4 (vertical u horizontal, automático).
- Filtros: **Documento** (fondo blanco parejo, sin sombras), **Color** y **B/N**.
- Ordenar, girar y quitar páginas.
- PDF de varias páginas en A4: **Descargar** o **Compartir** (WhatsApp, Drive, mail…).
- Todo se procesa en el teléfono: las fotos no se suben a ningún lado.

## Publicarla con GitHub Pages

1. El repositorio tiene que ser **público** para usar GitHub Pages gratis:
   *Settings → General → Danger Zone → Change visibility → Public*.
2. *Settings → Pages → Build and deployment*: Source **Deploy from a branch**, Branch **main**, carpeta **/ (root)** → Save.
3. En uno o dos minutos queda en: `https://ivogvillalba5-arch.github.io/escaner-a4/`

## Instalarla en el celular

- **Android (Chrome):** abrí el link → menú ⋮ → **Instalar app** (o "Agregar a la pantalla principal").
- **iPhone (Safari):** abrí el link → botón Compartir → **Agregar a inicio**.

Abrila una vez con internet; después anda sin conexión. La primera vez que uses la cámara te va a pedir permiso.

## Actualizar

Si cambiás archivos, subí el número de versión en `sw.js` (`escaner-a4-v1` → `v2`) para que el celular descargue la versión nueva.

## Archivos

| Archivo | Para qué |
|---|---|
| `index.html` | Toda la app (interfaz, detección, enderezado, filtros, PDF) |
| `sw.js` | Guarda la app en el teléfono para usarla sin internet |
| `manifest.webmanifest` | Nombre, ícono y modo app para instalarla |
| `vendor/jspdf.umd.min.js` | Librería jsPDF 2.5.1 (MIT) para generar el PDF |
| `icons/` | Íconos de la app |
