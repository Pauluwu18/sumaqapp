import fs from 'node:fs';
import path from 'node:path';
import pino from 'pino';
import qrcode from 'qrcode-terminal';
import makeWASocket, { Browsers, DisconnectReason, fetchLatestBaileysVersion, useMultiFileAuthState } from '@whiskeysockets/baileys';
import { agregarAlCatalogo, existeServicio, guardarServicio, leerCatalogo } from './datos.ts';
import { procesar, AYUDA } from './flujo.ts';

// =========================================================================
// Bot de WhatsApp de SUMAQ: recibe la plantilla por chat privado y la agenda en el sistema.
// Uso: npm start  → escanear el QR con el WhatsApp del número del bot (Dispositivos vinculados).
// =========================================================================

// .env sencillo (sin dependencias)
try {
  for (const l of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && !l.trim().startsWith('#') && !(m[1] in process.env)) process.env[m[1]] = m[2];
  }
} catch {
  /* sin .env */
}

const CLAVE = process.env.CLAVE_BOT || '';
if (!CLAVE || CLAVE === 'cambia-esta-clave') {
  console.error('Falta CLAVE_BOT: copia ".env.example" como ".env" y escribe una clave propia (la usarán los vendedores para autorizarse).');
  process.exit(1);
}

const AUTH_DIR = 'auth';
const ARCHIVO_AUTORIZADOS = path.join(AUTH_DIR, 'autorizados.json');
fs.mkdirSync(AUTH_DIR, { recursive: true });
const autorizados = new Set<string>(fs.existsSync(ARCHIVO_AUTORIZADOS) ? JSON.parse(fs.readFileSync(ARCHIVO_AUTORIZADOS, 'utf8')) : []);
const guardarAutorizados = () => fs.writeFileSync(ARCHIVO_AUTORIZADOS, JSON.stringify([...autorizados]));

const dependencias = { leerCatalogo, agregarAlCatalogo, existeServicio, guardarServicio };
// Un mensaje a la vez por chat (si escriben rápido, no se mezclan las respuestas)
const colas = new Map<string, Promise<void>>();

const iniciar = async (): Promise<void> => {
  const { state, saveCreds } = await useMultiFileAuthState(path.join(AUTH_DIR, 'sesion'));
  const { version } = await fetchLatestBaileysVersion();
  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    browser: Browsers.windows('SUMAQ Bot'),
    syncFullHistory: false,
    markOnlineOnConnect: false
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      console.log('\nEscanea este QR con el WhatsApp del bot: Ajustes → Dispositivos vinculados → Vincular un dispositivo\n');
      qrcode.generate(qr, { small: true });
    }
    if (connection === 'open') console.log('✅ Bot conectado. Ya puede recibir plantillas por chat privado.');
    if (connection === 'close') {
      const codigo = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
      if (codigo === DisconnectReason.loggedOut) {
        console.error('La sesión se cerró desde el celular. Borra la carpeta "auth/sesion" y vuelve a iniciar para escanear otro QR.');
        process.exit(1);
      }
      console.log('Conexión perdida, reconectando…');
      setTimeout(() => void iniciar(), 3000);
    }
  });

  sock.ev.on('messages.upsert', ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const m of messages) {
      const chat = m.key.remoteJid;
      // Solo chats privados, mensajes de otras personas (no grupos, estados ni los propios)
      if (!chat || m.key.fromMe || chat.endsWith('@g.us') || chat === 'status@broadcast' || chat.endsWith('@broadcast')) continue;
      const texto = m.message?.conversation || m.message?.extendedTextMessage?.text || m.message?.imageMessage?.caption || '';
      if (!texto.trim()) continue;

      const previo = colas.get(chat) || Promise.resolve();
      colas.set(
        chat,
        previo.then(async () => {
          const responder = (t: string) => sock.sendMessage(chat, { text: t });
          try {
            // Autorización: el vendedor escribe una vez "/autorizar CLAVE"
            const auth = texto.trim().match(/^\/autorizar\s+(.+)$/i);
            if (auth) {
              if (auth[1].trim() === CLAVE) {
                autorizados.add(chat);
                guardarAutorizados();
                await responder(`✅ Listo, ya puedes agendar.\n\n${AYUDA}`);
              } else {
                await responder('Clave incorrecta.');
              }
              return;
            }
            if (!autorizados.has(chat)) return; // desconocidos: no se responde nada
            for (const r of await procesar(chat, texto, dependencias)) await responder(r);
          } catch (e) {
            console.error('Error atendiendo un mensaje:', e);
            await responder(`⚠️ No pude completar eso: ${(e as Error).message}`).catch(() => {});
          }
        })
      );
    }
  });
};

void iniciar();
