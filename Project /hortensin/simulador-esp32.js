// =====================================================
//  Simulador del ESP32 de la maceta
//  Hace lo mismo que hará el ESP32 de verdad, pero rápido:
//   - Manda una lectura cada 5 segundos (el real, cada minuto)
//   - La tierra se va secando poco a poco
//   - Pregunta si alguien pidió un trago y lo "riega" en 4 pasos
//   - Si la tierra llega a nivel crítico, se riega solo
//
//  Uso:   npm run simulador
//  Para probar "revisa el depósito":   npm run simulador:sin-agua
//
//  También sirve de guía para programar el ESP32: las rutas y los
//  datos que manda son exactamente los que espera la API.
// =====================================================

const PLANTA = require('./public/js/planta');
const API = process.env.API || 'http://localhost:3000';
const SEGUNDOS_ENTRE_LECTURAS = 5;
const SEGUNDOS_ENTRE_CONSULTAS = 3;
const SIN_AGUA = process.argv.includes('--sin-agua');

let suelo = 52; // índice de humedad del suelo (0 a 100)
let umbrales = { aviso: 35, critico: 20 }; // la API manda los de config.js
let ocupado = false; // true mientras está regando
let paso = 0;

const esperar = (s) => new Promise((r) => setTimeout(r, s * 1000));
const redondear = (n) => Math.round(n * 10) / 10;
const hora = () => new Date().toLocaleTimeString('es-MX', { hour12: false });

async function api(metodo, ruta, cuerpo) {
  const resp = await fetch(API + ruta, {
    method: metodo,
    headers: { 'Content-Type': 'application/json' },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const datos = await resp.json();
  if (!resp.ok) throw new Error(datos.error || `HTTP ${resp.status}`);
  return datos;
}

// Lo que mediría el DHT11 (sube y baja suavecito, como en un día)
function leerDHT11() {
  paso++;
  return {
    temperatura_c: redondear(23 + 2.5 * Math.sin(paso / 40) + (Math.random() - 0.5) * 0.4),
    humedad_aire_pct: redondear(58 - 8 * Math.sin(paso / 40) + (Math.random() - 0.5) * 1.5),
  };
}

// Lo que mediría el sensor capacitivo (la tierra se seca con el tiempo)
function leerSuelo() {
  if (!ocupado) suelo = Math.max(0, suelo - (0.4 + Math.random() * 0.4));
  return redondear(suelo);
}

// Riego por pulsos: riega, espera, mide, repite (máximo 3 pulsos)
async function regarPorPulsos() {
  for (let pulso = 1; pulso <= 3; pulso++) {
    console.log(`   💧 Pulso ${pulso}: bomba encendida 2 s`);
    await esperar(2);
    if (!SIN_AGUA) suelo = Math.min(100, suelo + 14 + Math.random() * 6);
    console.log(`   ⏳ Esperando a que baje el agua… humedad: ${redondear(suelo)}`);
    await esperar(1);
    if (suelo >= umbrales.aviso + 25) break;
  }
}

async function mandarLectura() {
  if (ocupado) return;
  const lectura = { ...leerDHT11(), humedad_suelo_indice: leerSuelo() };
  try {
    const r = await api('POST', '/lecturas', lectura);
    if (r.umbrales) umbrales = r.umbrales;
    const caritas = { feliz: PLANTA.emoji, sed: '🍂', critico: '🥀' };
    console.log(
      `[${hora()}] ${caritas[r.animo]} suelo ${lectura.humedad_suelo_indice} | ` +
        `${lectura.temperatura_c} °C | aire ${lectura.humedad_aire_pct} %`
    );

    // Nivel crítico: el ESP32 decide regar solo
    if (lectura.humedad_suelo_indice < umbrales.critico) {
      ocupado = true;
      console.log('🚨 ¡Nivel crítico! Me sirvo un traguito solito…');
      const antes = redondear(suelo);
      const inicio = Date.now();
      await regarPorPulsos();
      const despues = redondear(suelo);
      await api('POST', '/riegos/resultado', {
        origen: 'automatico',
        humedad_antes: antes,
        humedad_despues: despues,
        resultado: despues - antes >= 5 ? 'llego' : 'seca',
        duracion_s: Math.round((Date.now() - inicio) / 1000),
      });
      console.log(`✅ Riego automático reportado (${antes} → ${despues})`);
      ocupado = false;
    }
  } catch (err) {
    console.log(`[${hora()}] ⚠️  No pude mandar la lectura: ${err.message}`);
  }
}

async function revisarPedidos() {
  if (ocupado) return;
  try {
    const r = await api('GET', '/riegos/pendiente');
    if (!r.pendiente) return;
    ocupado = true;
    console.log(`\n🙋 Alguien pidió un trago desde la página (riego ${r.id})`);

    console.log('   1. Solicitar: pedido recibido');
    console.log('   2. Medir…');
    await esperar(2);
    const antes = redondear(suelo);
    console.log(`      humedad antes: ${antes}`);

    let resultado;
    if (antes >= umbrales.aviso) {
      console.log('      La tierra ya está húmeda, no hace falta regar.');
      resultado = 'adelantado';
    } else {
      console.log('   3. Regar…');
      await regarPorPulsos();
      console.log('   4. Comprobar…');
      await esperar(2);
      resultado = suelo - antes >= 5 ? 'llego' : 'seca';
    }
    const despues = redondear(suelo);
    await api('POST', '/riegos/resultado', {
      id: r.id,
      humedad_antes: antes,
      humedad_despues: despues,
      resultado,
    });
    console.log(`✅ Resultado reportado: ${resultado} (${antes} → ${despues})\n`);
  } catch (err) {
    console.log(`[${hora()}] ⚠️  No pude revisar pedidos: ${err.message}`);
  } finally {
    ocupado = false;
  }
}

console.log(`🤖 Simulador del ESP32 conectado a ${API}`);
if (SIN_AGUA) console.log('🚱 Modo "depósito vacío": la bomba suena pero la tierra no se moja');
console.log('   Para detenerlo: Ctrl + C\n');

mandarLectura();
setInterval(mandarLectura, SEGUNDOS_ENTRE_LECTURAS * 1000);
setInterval(revisarPedidos, SEGUNDOS_ENTRE_CONSULTAS * 1000);
