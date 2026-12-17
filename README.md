# Escáner A4

App web para el celular que escanea documentos: sacás una foto de la hoja, detecta los bordes, corrige la perspectiva, la deja derecha en tamaño A4 y exporta todo a PDF. Se instala como aplicación y **funciona sin internet**.

## Qué hace

- Cámara propia (trasera) con la hoja marcada en vivo, **nivel de burbuja respecto al suelo** en el centro de la pantalla (grados y hacia qué lado está inclinado) y **disparo automático** solo cuando el celular está a nivel (3° o menos), quieto y con la hoja encuadrada.
- También toma fotos desde la galería (varias a la vez).
- Detección de la hoja con OpenCV (bordes, contornos, umbral y color del fondo), con ajuste manual de esquinas y lados, y lupa.
- Corrección de perspectiva a A4 (vertical u horizontal, automático).
- **Texto derecho**: endereza las líneas de texto y gira la hoja si quedó de costado (se puede desactivar).
- Filtros: **Documento** (fondo blanco parejo, sin sombras), **Color** y **B/N**.
- Ordenar, girar y quitar páginas. Las páginas quedan guardadas en el celular aunque se cierre la app, hasta tocar **Borrar todo y empezar de nuevo**.
- PDF de varias páginas en A4: **Descargar** o **Compartir** (WhatsApp, Drive, mail…).
- Todo se procesa en el teléfono: las fotos no se suben a ningún lado.

## Actualizar

Si cambiás archivos, subí el número `VERSION` en `sw.js` y `APP_VERSION` en `app.js`. La app se actualiza sola la próxima vez que se abre con internet, y muestra la versión debajo del título.

## Archivos

| Archivo | Para qué |
|---|---|
| `index.html` | Pantallas y estilos |
| `app.js` | Lógica: cámara, sensores, enderezado, texto derecho, filtros, PDF |
| `detect-worker.js` | Detección de la hoja con OpenCV, en segundo plano |
| `vendor/opencv.js` | OpenCV.js 4.10 (Apache 2.0) |
| `sw.js` | Guarda la app en el teléfono para usarla sin internet |
| `manifest.webmanifest` | Nombre, ícono y modo app para instalarla |
| `vendor/jspdf.umd.min.js` | Librería jsPDF 2.5.1 (MIT) para generar el PDF |
| `icons/` | Íconos de la app |
