# A2N · file del marchio

Generati dal brand book del 12 dicembre 2026 (tavole 04 e 05).

| File | Uso |
| --- | --- |
| `a2n-marchio-bianco.svg` | Marchio su fondo scuro: barra laterale a 96 px, telefono a 78 px |
| `a2n-marchio-scuro.svg` | Marchio su fondo chiaro (#0A1022) |
| `foto-duo-sfocata.jpg` | Fondo di icona e avvio, e copertina quando il file non ne ha una |
| `icon-1024.png`, `icon-512.png`, `icon-192.png` | Icona dell'app (marchio al 70% della larghezza) |
| `icon-maskable-512.png` | Icona Android adattiva (marchio al 56%, dentro l'area sicura) |
| `apple-touch-icon-180.png` | Icona iPhone nella schermata Home |
| `favicon-32.png` | Scheda del browser |
| `avvio-*.png` | Schermata di avvio iPhone (marchio al 64% della larghezza) |

## Manifest (Phoenix: `priv/static/manifest.webmanifest`)

```json
{
  "name": "A2N",
  "short_name": "A2N",
  "display": "standalone",
  "background_color": "#101012",
  "theme_color": "#101012",
  "icons": [
    {"src": "/images/icon-192.png", "sizes": "192x192", "type": "image/png"},
    {"src": "/images/icon-512.png", "sizes": "512x512", "type": "image/png"},
    {"src": "/images/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}
  ]
}
```

## Nel `<head>` del layout

```html
<link rel="icon" href="/images/favicon-32.png" sizes="32x32">
<link rel="apple-touch-icon" href="/images/apple-touch-icon-180.png">
<link rel="apple-touch-startup-image" href="/images/avvio-1179x2556.png" media="(device-width: 393px) and (device-height: 852px) and (-webkit-device-pixel-ratio: 3)">
<link rel="apple-touch-startup-image" href="/images/avvio-1290x2796.png" media="(device-width: 430px) and (device-height: 932px) and (-webkit-device-pixel-ratio: 3)">
<link rel="apple-touch-startup-image" href="/images/avvio-1170x2532.png" media="(device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3)">
```
