# 📱 SPLASH - App Agenda Móvil

Aplicación web móvil optimizada para teléfonos inteligentes (diseñada para agendar servicios de manera rápida y sencilla, señalar qué personas/operarios acudirán al servicio y compartir por WhatsApp con un solo toque).

---

## 🚀 Funcionalidades Principales

1. **Creación Rápida de Agendas (Móvil):**
   - Selector táctil de fecha (Hoy, Mañana o calendario nativo).
   - Turnos rápidos: ☀️ Mañana, 🌅 Tarde, ⏱️ Extras, más hora estimada.
   - Detección inteligente de cliente frecuente por número de teléfono.
   - Ubicación con lista de distritos y campo de dirección con referencia.
   - Sugerencias rápidas de servicios y precios en soles (S/).

2. **Asignación de Personas / Operarios:**
   - Chips visuales táctiles para marcar quién o quiénes irán a atender el servicio.
   - Pestaña de **Personas** para registrar nuevos colaboradores (nombre, cargo, teléfono y color identificador).

3. **Acciones de Guardado Duales:**
   - 🟢 **Guardar y compartir agenda:** Guarda en la base de datos y abre inmediatamente el modal de WhatsApp con la plantilla de confirmación lista para enviar al cliente o al operario asignado.
   - 💾 **Solo guardar:** Guarda la cita y actualiza la agenda del día.

4. **Tablero Diario de Agenda:**
   - Navegación rápida entre días (`< Hoy >`).
   - Filtros por turno (Mañana, Tarde, Extras).
   - Botones directos de 1 toque: 📞 Llamar, 💬 WhatsApp, 🗺️ Abrir dirección en Google Maps.
   - Cambio de estado: Pendiente, En camino, Realizado, Cancelado.

5. **Base de Datos Supabase + Modo Local Offline:**
   - Conexión nativa con **Supabase** (`@supabase/supabase-js`).
   - Si aún no tienes Supabase configurado, la app funciona de inmediato en **Modo Local (LocalStorage)** para que puedas probarla sin esperas.

---

## 🛠️ Cómo Iniciar la App

Abre tu terminal en esta carpeta (`C:\Users\M.S.I\OneDrive\Documentos\app agenda`) y ejecuta:

```bash
npm run dev
```

La app estará corriendo en:
- En tu PC: `http://localhost:3000`
- **En tu teléfono celular (en la misma red Wi-Fi):** Abre el navegador de tu celular y entra a la dirección de red que te muestra la terminal (ejemplo: `http://192.168.1.XX:3000`).

---

## ⚡ Cómo Configurar Supabase

1. Entra a [supabase.com](https://supabase.com) y crea un nuevo proyecto.
2. Ve a la sección **SQL Editor** en Supabase.
3. Abre el archivo `supabase_schema.sql` incluido en esta carpeta, copia todo su contenido y ejecútalo en Supabase. Esto creará automáticamente las tablas:
   - `operarios`
   - `clientes`
   - `servicios_agenda`
   - `servicio_operarios`
4. En Supabase, ve a **Project Settings -> API** y copia:
   - `Project URL`
   - `anon public key`
5. Puedes agregarlos al archivo `.env` o introducirlos directamente desde la app en el botón **"Supa"** de la barra inferior.

## 📍 Distancias con OpenRouteService (sugerencia de operario)

La sugerencia de operario por distancia (Ajustes → *Sugerir operario por distancia*) funciona sin esto, aproximando por distrito. Con la Edge Function **`ubicacion`** mejora así:

- Lee la **ubicación exacta** de los links de Google Maps, incluidos los cortos (`maps.app.goo.gl/...`), y la guarda con el servicio.
- Calcula los **km y minutos por calles** entre los servicios del día con [OpenRouteService](https://openrouteservice.org) (plan gratis).

La clave de OpenRouteService queda guardada solo en Supabase, nunca en la app.

### 1. Clave de OpenRouteService
1. Crea una cuenta gratis en https://account.heigit.org y genera una clave (plan *Standard*).

### 2. Crear la función (desde el panel de Supabase, sin instalar nada)
1. Supabase → tu proyecto → **Edge Functions** → **Deploy a new function** → **Via Editor**.
2. Nombre: `ubicacion` (exactamente así).
3. Borra el código de ejemplo y pega el contenido de `supabase/functions/ubicacion/index.ts`.
4. **Deploy**.

### 3. Guardar la clave como secreto
1. Edge Functions → **Secrets** → **Add new secret**.
2. Nombre: `ORS_API_KEY` · Valor: la clave de OpenRouteService → **Save**.

Con la CLI sería: `supabase secrets set ORS_API_KEY=...` y `supabase functions deploy ubicacion`.

> Si la función no está creada o falla, la app no se rompe: sigue usando la distancia aproximada por distrito.
