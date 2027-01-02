// Sesion desde un numero prestado y respuestas protegidas con Codigo Sombra.
import crypto from "node:crypto";

const DURACION_MS = 15 * 60 * 1000;
const REENVIO_MS = 24 * 60 * 60 * 1000;
const BLOQUEO_MS = 24 * 60 * 60 * 1000;
const MAX_FALLOS_NUMERO = 3;
const MAX_FALLOS_TOTAL = 10;
const AAD_SOMBRA = Buffer.from("NEXOAI-CODIGO-SOMBRA-V1");

// Órdenes del invitado, escritas o dictadas (la transcripción no siempre es exacta).
const PROTOCOLO = /^(?:activa|activar) (?:el )?protocolo ojos? de h?al[cs]on$/;
const PROTOCOLO_CON_TEXTO = /^\W*(?:(?:hola\W+)?lind[sz]e?y\W+)?(?:activa|activá|activar)\s+(?:el\s+)?protocolo\s+ojos?\s+de\s+h?al[cs][oó]n\W+(?:y\s+)?el\s+mensaje\s+(?:es|ser[aá]|ser[ií]a)\W+(.+)$/is;
const DECILE = /^\s*(?:(?:hola\s+)?lind[sz]e?y[\s,.:]*)?(?:dec[ií]r?le|dile|av[ií]sar?le|cont[eé]star?le|responderle|resp[oó]ndele)(?:\s+a(?:l contacto)?(?:\s+llamad[oa])?\s+\p{Lu}\p{L}+)?[\s,:]+(?:que\s+)?(.+)$/isu;
const PEDIDO_FINAL = /[\s,.;]*(?:env[ií]al[oa]|m[aá]ndal[oa])(?:,?\s*por favor)?[\s.!]*$/i;
const ACCESO = /^(?:hola lindsy )?codigo(?: de verif(?:ic)?acion)? ([0-9]{8})$/;
const limpiar = (t) =>
  String(t || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const ultimos10 = (n) => String(n || "").replace(/\D/g, "").slice(-10);
const huella = (t) => crypto.createHash("sha256").update(String(t)).digest();

function cifrarCodigoSombra(texto, pem) {
  if (!pem) throw new Error("Falta PROTOCOLO_CLAVE_PUBLICA");
  const llave = crypto.createPublicKey(String(pem).replace(/\\n/g, "\n"));
  if (llave.asymmetricKeyType !== "rsa" || (llave.asymmetricKeyDetails?.modulusLength || 0) < 3072) {
    throw new Error("La clave publica debe ser RSA de al menos 3072 bits");
  }
  const claveSimetrica = crypto.randomBytes(32);
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", claveSimetrica, nonce);
  cipher.setAAD(AAD_SOMBRA);
  const datos = Buffer.concat([cipher.update(String(texto), "utf8"), cipher.final()]);
  const claveEnvuelta = crypto.publicEncrypt({
    key: llave,
    padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
    oaepHash: "sha256",
  }, claveSimetrica);
  const sobre = {
    v: 1,
    alg: "RSA-OAEP-256+A256GCM",
    key: claveEnvuelta.toString("base64url"),
    nonce: nonce.toString("base64url"),
    tag: cipher.getAuthTag().toString("base64url"),
    data: datos.toString("base64url"),
  };
  return "SOMBRA1." + Buffer.from(JSON.stringify(sobre)).toString("base64url");
}

export function crearSesionInvitado({ env = process.env, enviar, enviarProtocolo, numeroDueno, ahora = Date.now }) {
  const clave = String(env.CLAVE_INVITADO || "");
  const destino = String(env.PROTOCOLO_NUMERO || "").replace(/\D/g, "");
  const mensaje = String(env.PROTOCOLO_MENSAJE || "").trim();
  const nombre = String(env.PROTOCOLO_NOMBRE || "El contacto").trim();
  const clavePublica = String(env.PROTOCOLO_CLAVE_PUBLICA || "");
  const sesiones = new Map();
  const fallos = new Map();
  const porConfirmar = new Map();
  let fallosTotales = [];
  let reenvio = null;

  const activa = /^[0-9]{8}$/.test(clave);
  console.log("[SESION INVITADO] Configuración segura:", JSON.stringify({
    claveConfigurada: activa,
    destinoConfigurado: Boolean(destino),
    mensajeConfigurado: Boolean(mensaje),
    nombreConfigurado: Boolean(nombre),
    cifradoConfigurado: Boolean(clavePublica),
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
      numeroTerminaEn: String(numero || "").replace(/\D/g, "").slice(-4),
    }));
    if (!coincide) {
      const veces = (fallos.get(numero)?.veces || 0) + 1;
      fallos.set(numero, { veces, ts: ahora() });
      fallosTotales.push(ahora());
      await enviar(numero, "No pude verificar ese código.", phoneNumberId);
      if (veces === MAX_FALLOS_NUMERO) {
        await enviar(numeroDueno, "⚠️ Lindsy: se bloqueó un número por 24 h tras tres claves erróneas.", phoneNumberId);
      }
      return;
    }
    fallos.delete(numero);
    porConfirmar.delete(numero);
    sesiones.set(numero, ahora() + DURACION_MS);
    await enviar(numero, "¡Hola Zony! Sí, decime qué necesitás.\n\nAl terminar escribí *salir* y borrá este chat.", phoneNumberId);
    await enviar(numeroDueno, "🔐 Lindsy: se abrió una sesión con tu clave desde un número invitado.", phoneNumberId);
  }

  async function ordenDeInvitado(numero, texto, phoneNumberId, desdeAudio) {
    const t = limpiar(texto).replace(/^(hola )?(lindsy )?/, "");
    sesiones.set(numero, ahora() + DURACION_MS);
    if (/^(salir|cerrar( la)? sesion|chau)( lindsy)?$/.test(t)) {
      sesiones.delete(numero);
      porConfirmar.delete(numero);
      if (reenvio?.invitado === numero) reenvio = null;
      await enviar(numero, "Listo, sesión cerrada. Borrá este chat del teléfono.", phoneNumberId);
      return;
    }
    let cuerpo = null;
    const pendiente = porConfirmar.get(numero);
    porConfirmar.delete(numero);
    if (pendiente && /^(si|dale|confirmo|envialo|mandalo)( por favor)?$/.test(t)) cuerpo = pendiente;
    else if (pendiente && /^no$/.test(t)) {
      await enviar(numero, "Listo, no envié nada.", phoneNumberId);
      return;
    } else if (PROTOCOLO.test(t)) cuerpo = mensaje;
    else {
      const m = String(texto).match(PROTOCOLO_CON_TEXTO) || String(texto).match(DECILE);
      const dicho = m?.[1].replace(PEDIDO_FINAL, "").trim();
      if (dicho) {
        cuerpo = "Te escribe Lindsy de parte de Zony: " + dicho;
        // Un audio puede transcribirse mal: se muestra el texto y no sale hasta confirmar.
        if (desdeAudio) {
          porConfirmar.set(numero, cuerpo);
          await enviar(numero, "🎙️ Voy a mandarle a " + nombre + ":\n\n" + cuerpo + "\n\n¿Lo envío? Respondé *sí* o *no*.", phoneNumberId);
          return;
        }
      }
    }
    if (cuerpo === null) {
      await enviar(numero, "No envié nada. Puedo hacer esto:\n• *Activa protocolo ojo de halcón*\n• *Decile que …*\n• *Salir*", phoneNumberId);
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
        ? "📤 WhatsApp aceptó el mensaje para " + nombre + " (todavía no confirma que le haya llegado):\n\n" + cuerpo
        : "⚠️ No pude enviarle el mensaje a " + nombre + ".",
      phoneNumberId
    );
  }

  return {
    // Devuelve true si el mensaje ya quedó atendido por este módulo.
    async manejar(numero, texto, phoneNumberId, desdeAudio = false) {
      const pareceCodigo = /c[oó]digo|verificaci[oó]n/i.test(String(texto || ""));
      const acceso = !desdeAudio && limpiar(texto).match(ACCESO);
      if (pareceCodigo) {
        console.log("[SESION INVITADO] Mensaje de posible acceso:", JSON.stringify({
          moduloActivo: activa,
          coincideFormato: Boolean(acceso),
          desdeAudio: Boolean(desdeAudio),
          numeroTerminaEn: String(numero || "").replace(/\D/g, "").slice(-4),
        }));
      }
      if (!activa) return false;
      if (acceso) {
        await intentoDeAcceso(numero, acceso[1], phoneNumberId);
        return true;
      }

      // La respuesta del contacto se reconoce antes de comprobar la sesión del invitado.
      // Solo se devuelve al número que inició el protocolo y siempre cifrada.
      if (this.esRespuesta(numero)) {
        try {
          const sobre = cifrarCodigoSombra(texto, clavePublica);
          await enviar(reenvio.invitado, sobre, reenvio.phoneNumberId);
        } catch (err) {
          console.error("[CODIGO SOMBRA] No se pudo cifrar o entregar la respuesta:", err.message);
          // Fallo cerrado: nunca enviar el texto original como alternativa.
        }
        return true;
      }

      if (abierta(numero)) {
        await ordenDeInvitado(numero, texto, phoneNumberId, desdeAudio);
        return true;
      }
      return false;
    },
    esRespuesta(numero) {
      return Boolean(reenvio?.invitado && reenvio.hasta > ahora() && destino && ultimos10(numero) === ultimos10(destino));
    },
    haySesion: abierta,
  };
}
