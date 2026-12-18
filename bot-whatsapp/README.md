# Bot de WhatsApp de SUMAQ

Ventas le envía la plantilla rellenada por WhatsApp y el bot la agenda en el sistema (la misma Agenda de la app).
Si un servicio no está en el catálogo, pregunta si crearlo, con qué nombre y a qué precio, y lo deja guardado en Servicios.

## Primera vez

1. Instalar Node.js 20 o más nuevo y, en esta carpeta: `npm install`
2. Copiar `.env.example` como `.env` y cambiar `CLAVE_BOT` por una clave propia.
3. `npm start` → aparece un QR. En el celular del bot: WhatsApp → Ajustes → Dispositivos vinculados → Vincular un dispositivo.
   (Conviene usar un número aparte del personal.)
4. Cada vendedor le escribe al número del bot, **una sola vez**: `/autorizar TU_CLAVE`. Desde ahí puede enviar plantillas.

La sesión queda guardada en `auth/` (no se sube a GitHub). La PC debe estar prendida y con internet para que el bot responda.

## Cómo se usa

Enviar la plantilla (escribir *plantilla* para que el bot la devuelva):

```
Fecha 📆: viernes 18 de diciembre
Hora de llegada⌚: 9:00am
Nombre 📛: María López
Teléfono📱: 987654321
Dirección 🧭: Av. Primavera 123, Surco
https://maps.app.goo.gl/...
Servicio 🧽: mueble en L + 3 cortinas
Precio 🏷️: 200
Método de pago 💰: Yape
```

El bot lee la plantilla con el mismo lector de "Agenda rápida" de la app, muestra el resumen y agenda al responder *sí*.
Si falta el distrito lo pregunta; si el cliente ya tenía un servicio ese día, avisa antes de duplicar.
Para un servicio que no existe pregunta: ¿lo creo? → ¿con qué nombre? → ¿qué precio? Escribir *cancelar* reinicia la conversación.

## Probar sin WhatsApp

`npm run simular` abre un chat de prueba en la consola. Lee el catálogo real pero **no guarda nada**.

## Notas

- Solo chats privados; los grupos se ignoran. Los números no autorizados no reciben respuesta.
- Usa WhatsApp Web por detrás (librería Baileys, no oficial): hay un riesgo pequeño de que WhatsApp bloquee el número.
- Guarda en el mismo Supabase de la app con la misma clave pública (como la app), así que no hay que configurar nada más.
- Para cambiar de proyecto de Supabase: `SUPABASE_URL` y `SUPABASE_KEY` en `.env`.
