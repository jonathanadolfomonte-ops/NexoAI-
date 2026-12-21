// Sesion desde un numero prestado, con clave, y "protocolo ojo de halcon".
// La clave, el destinatario y el mensaje van en variables de entorno (este repositorio es publico).
import crypto from "node:crypto";

const DURACION_MS = 15 * 60 * 1000;
const REENVIO_MS = 24 * 60 * 60 * 1000;
const BLOQUEO_MS = 24 * 60 * 60 * 1000;
const MAX_FALLOS_NUMERO = 3;
const MAX_FALLOS_TOTAL = 10;

const ACCESO = /^(?:hola lindsy )?codigo(?: de verif(?:ic)?acion)? ([0-9]{8})$/;
const limpiar = (t) =>
  String(t || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const ultimos10 = (n) => String(n || "").replace(/\D/g, "").slice(-10);
const huella = (t) => crypto.createHash("sha256").update(String(t)).digest();

export function crearSesionInvitado({ env = process.env, enviar, enviarProtocolo, numeroDueno, ahora = Date.now }) {
  const clave = String(env.CLAVE_INVITADO || "");
  const destino = String(env.PROTOCOLO_NUMERO || "").replace(/\D/g, "");
  const mensaje = String(env.PROTOCOLO_MENSAJE || "").trim();
  const nombre = String(env.PROTOCOLO_NOMBRE || "El contacto").trim();
  const sesiones = new Map(); // numero invitado -> vencimiento
  const fallos = new Map(); // numero -> { veces, ts }
  let fallosTotales = []; // momentos de cada clave erronea
  let reenvio = null; // { invitado, hasta, phoneNumberId }

  const activa = clave.length >= 8;
  console.log("[SESION INVITADO] Configuración segura:", JSON.stringify({
    claveConfigurada: activa,
    destinoConfigurado: Boolean(destino),
    mensajeConfigurado: Boolean(mensaje),
    nombreConfigurado: Boolean(nombre),
  }));
  const abierta = (n) => (sesiones.get(n) || 0) > ahora();

  async function intentoDeAcceso(numero, intento, phoneNumberId) {
    const f = fallos.get(numero);
    if (f && ahora() - f.ts > BLOQUEO_MS) fallos.delete(numero);
    fallosTotales = fallosTotales.filter((t) => ahora() - t < BLOQUEO_MS);
    if ((fallos.get(numero)?.veces || 0) >= MAX_FALLOS_NUMERO || fallosTotales.length >= MAX_FALLOS_TOTAL) return;
    const coincide = crypto.timingSafeEqual(huella(intento), huella(clave));
    console.log("[SESION INVITADO] Resultado de verificación:", JSON.stringify({
      claveCoincide: coincide,
      numeroTerminaEn: String(numero || "").replace(/\\D/g, "").slice(-4),
    }));
    if (!coincide) {
      const veces = (fallos.get(numero)?.veces || 0) + 1;
      fallos.set(numero, { veces, ts: ahora() });
      fallosTotales.push(ahora());
      await enviar(numero, "No pude verificar ese código.", phoneNumberId);
      if (veces === MAX_FALLOS_NUMERO) {
        await enviar(numeroDueno, `⚠️ Lindsy: bloqueé a +${numero} por 24 h tras ${veces} claves erróneas.`, phoneNumberId);
      }
      return;
    }
    fallos.delete(numero);
    sesiones.set(numero, ahora() + DURACION_MS);
    await enviar(numero, "¡Hola Zony! Sí, decime qué necesitás.\n\nAl terminar escribí *salir* y borrá este chat.", phoneNumberId);
    await enviar(numeroDueno, `🔐 Lindsy: se abrió una sesión con tu clave desde +${numero}.`, phoneNumberId);
  }

  async function ordenDeInvitado(numero, texto, phoneNumberId) {
    const t = limpiar(texto).replace(/^(hola )?(lindsy )?/, "");
    sesiones.set(numero, ahora() + DURACION_MS);
    if (/^(salir|cerrar( la)? sesion|chau)( lindsy)?$/.test(t)) {
      sesiones.delete(numero);
      if (reenvio?.invitado === numero) reenvio.invitado = null;
      await enviar(numero, "Listo, sesión cerrada. Borrá este chat del teléfono.", phoneNumberId);
      return;
    }
    let cuerpo = null;
    if (/^(activa|activar|activá) (el )?protocolo ojo de h?al[cs]on$/.test(t)) cuerpo = mensaje;
    else {
      const m = String(texto).match(/^\s*(?:lindsy[\s,:]*)?(?:dec[ií]le|dile|cont[eé]stale|resp[oó]ndele)\s+(?:que\s+)?(.+)$/is);
      if (m) cuerpo = `Te escribe Lindsy de parte de Zony: ${m[1].trim()}`;
    }
    if (cuerpo === null) {
      await enviar(numero, "Puedo hacer esto:\n• *Activa protocolo ojo de halcón*\n• *Decile que …*\n• *Salir*", phoneNumberId);
      return;
    }
    if (!destino || !cuerpo) {
      await enviar(numero, "El protocolo todavía no está configurado.", phoneNumberId);
      return;
    }
    reenvio = { invitado: numero, hasta: ahora() + REENVIO_MS, phoneNumberId };
    const ok = await enviarProtocolo(destino, cuerpo, phoneNumberId);
    await enviar(
      numero,
      ok
        ? `📤 WhatsApp aceptó el mensaje para ${nombre} (todavía no confirma que le haya llegado):\n\n${cuerpo}`
        : `⚠️ No pude enviarle el mensaje a ${nombre}.`,
      phoneNumberId
    );
  }

  return {
    // Devuelve true si el mensaje ya quedo atendido aca.
    async manejar(numero, texto, phoneNumberId, desdeAudio = false) {
      const pareceCodigo = /c[oó]digo|verificaci[oó]n/i.test(String(texto || ""));
      const acceso = !desdeAudio && limpiar(texto).match(ACCESO);
      if (pareceCodigo) {
        console.log("[SESION INVITADO] Mensaje de posible acceso:", JSON.stringify({
          moduloActivo: activa,
          coincideFormato: Boolean(acceso),
          desdeAudio: Boolean(desdeAudio),
          textoNormalizadoSeguro: limpiar(texto).replace(/\\d/g, "•").slice(0, 100),
          numeroTerminaEn: String(numero || "").replace(/\\D/g, "").slice(-4),
        }));
      }
      if (!activa) return false;
      if (acceso) {
        await intentoDeAcceso(numero, acceso[1], phoneNumberId);
        return true;
      }
      if (abierta(numero)) {
        await ordenDeInvitado(numero, texto, phoneNumberId);
        return true;
      }
      if (this.esRespuesta(numero)) {
        const aviso = `💬 ${nombre} respondió${desdeAudio ? " (audio)" : ""}: “${String(texto).slice(0, 700)}”`;
        const invitado = reenvio.invitado && abierta(reenvio.invitado) ? reenvio.invitado : null;
        if (invitado) await enviar(invitado, aviso, reenvio.phoneNumberId);
        await enviar(numeroDueno, aviso, reenvio.phoneNumberId);
        return true;
      }
      return false;
    },
    esRespuesta(numero) {
      return Boolean(reenvio && reenvio.hasta > ahora() && destino && ultimos10(numero) === ultimos10(destino));
    },
    haySesion: abierta,
  };
}
