// Prueba la conversación en la consola, sin WhatsApp. Lee el catálogo real; NO agenda de verdad
// (solo muestra lo que se guardaría) y los servicios nuevos se simulan sin tocar el catálogo.
import readline from 'node:readline/promises';
import { leerCatalogo } from './datos.ts';
import { procesar } from './flujo.ts';

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
console.log('Simulador del bot. Pega la plantilla en UNA línea con "\\n" entre campos, o escribe respuestas. Ctrl+C para salir.\n');
const dep = {
  leerCatalogo,
  agregarAlCatalogo: async (nombre: string, precio: number, etiqueta: string) => {
    console.log(`   [simulado] catálogo += ${nombre} S/${precio} (etiqueta "${etiqueta}")`);
    return { id: 'sub-sim', categoria_id: 'cat-otros', nombre, precio_sugerido: precio } as any;
  },
  existeServicio: async () => false,
  guardarServicio: async (s: unknown) => {
    console.log('   [simulado] se guardaría:', JSON.stringify(s, null, 2));
    return 'simulado-0000';
  }
};
process.stdout.write('tú > ');
for await (const crudo of rl) {
  const linea = crudo.replace(/\\n/g, '\n');
  console.log(`   (tú) ${crudo.slice(0, 70)}`);
  for (const r of await procesar('consola', linea, dep)) console.log(`\nbot > ${r}\n`);
  process.stdout.write('tú > ');
}
