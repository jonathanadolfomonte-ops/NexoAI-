import test from "node:test";
import assert from "node:assert/strict";
import { crearSesionInvitado } from "../sesion-invitado.js";

const INVITADO = "5491100000002";
async function abrir() {
  const salidas = [], protocolo = [];
  const s = crearSesionInvitado({
    env: { CLAVE_INVITADO: "12345678", PROTOCOLO_NUMERO: "5491100000001", PROTOCOLO_MENSAJE: "fijo" },
    enviar: async (_n, t) => { salidas.push(t); },
    enviarProtocolo: async (_d, t) => { protocolo.push(t); return true; },
    numeroDueno: "5491100000009",
  });
  await s.manejar(INVITADO, "codigo 12345678", "id");
  const decir = (t, audio = true) => s.manejar(INVITADO, t, "id", audio);
  return { salidas, protocolo, decir };
}

test("protocolo dictado con mensaje propio: pide confirmacion y envia con si", async () => {
  const { protocolo, decir } = await abrir();
  await decir("Activa protocolo ojos de halcón. El mensaje será estoy bien, ya voy en un rato, descansen tranquilas. Envíalo por favor.");
  assert.equal(protocolo.length, 0);
  await decir("Sí.");
  assert.deepEqual(protocolo, ["Te escribe Lindsy de parte de Zony: estoy bien, ya voy en un rato, descansen tranquilas"]);
});

test("un no cancela el envio", async () => {
  const { protocolo, decir } = await abrir();
  await decir("Decile a Zoe que ya voy");
  await decir("no", false);
  await decir("sí", false);
  assert.equal(protocolo.length, 0);
});

test("texto escrito sale directo y el protocolo solo usa el mensaje fijo", async () => {
  const { protocolo, decir } = await abrir();
  await decir("Decile que ya voy", false);
  await decir("Activá protocolo ojos de halcón.");
  assert.deepEqual(protocolo, ["Te escribe Lindsy de parte de Zony: ya voy", "fijo"]);
});

test("una frase no reconocida avisa que no se envio nada", async () => {
  const { salidas, protocolo, decir } = await abrir();
  await decir("Hola, que tal");
  assert.equal(protocolo.length, 0);
  assert.match(salidas.at(-1), /^No envié nada/);
});

test("acepta la transcripcion con infinitivo: Decirle a Zoe que", async () => {
  const { protocolo, decir } = await abrir();
  await decir("Decirle a Zoe que estoy bien, que en un ratito ya voy");
  await decir("sí");
  assert.deepEqual(protocolo, ["Te escribe Lindsy de parte de Zony: estoy bien, que en un ratito ya voy"]);
});
