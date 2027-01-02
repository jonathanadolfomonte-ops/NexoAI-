import test from "node:test";
import assert from "node:assert/strict";
import { crearSesionInvitado } from "../sesion-invitado.js";

test("despues de salir, el contacto vuelve a ser atendido normalmente", async () => {
  const enviados = [];
  const s = crearSesionInvitado({
    env: { CLAVE_INVITADO: "12345678", PROTOCOLO_NUMERO: "5491100000001", PROTOCOLO_MENSAJE: "hola" },
    enviar: async (n) => { enviados.push(n); },
    enviarProtocolo: async () => true,
    numeroDueno: "5491100000009",
  });
  await s.manejar("5491100000002", "codigo 12345678", "id");
  await s.manejar("5491100000002", "decile que llego tarde", "id");
  assert.equal(s.esRespuesta("5491100000001"), true);
  await s.manejar("5491100000002", "salir", "id");
  assert.equal(s.esRespuesta("5491100000001"), false);
  assert.equal(await s.manejar("5491100000001", "hola", "id"), false);
  assert.ok(!enviados.includes(null));
});
