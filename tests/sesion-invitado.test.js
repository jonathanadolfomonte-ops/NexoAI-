import test from "node:test";
import assert from "node:assert/strict";
import { crearSesionInvitado } from "../sesion-invitado.js";

function armar() {
  let t = 1_000_000;
  const salida = [];
  const s = crearSesionInvitado({
    env: { CLAVE_INVITADO: "clave-de-prueba", PROTOCOLO_NUMERO: "5493870000001", PROTOCOLO_MENSAJE: "Estoy bien.", PROTOCOLO_NOMBRE: "Ana" },
    enviar: async (n, x) => salida.push([n, x]),
    enviarProtocolo: async (n, x) => (salida.push(["PROTO " + n, x]), true),
    numeroDueno: "DUENO",
    ahora: () => t,
  });
  return { s, salida, avanzar: (ms) => (t += ms) };
}
const G = "5493870000009";
const ANA = "5493870000001";

test("sin clave no hay sesion", async () => {
  const { s } = armar();
  assert.equal(await s.manejar(G, "activa protocolo ojo de halcon"), false);
});
test("clave, protocolo por audio, respuesta y salida", async () => {
  const { s, salida } = armar();
  await s.manejar(G, "Hola Lindsy código de verificación clave-de-prueba");
  assert.ok(s.haySesion(G));
  await s.manejar(G, "Activá protocolo ojo de halcón.", "id", true);
  assert.ok(salida.some(([n, x]) => n === "PROTO " + ANA && x === "Estoy bien."));
  await s.manejar(ANA, "ok, te espero", "id", true);
  assert.ok(salida.some(([n, x]) => n === G && x.includes("Ana respondió")));
  await s.manejar(G, "decile que estamos de acuerdo", "id", true);
  assert.ok(salida.some(([n, x]) => n === "PROTO " + ANA && x.endsWith("estamos de acuerdo")));
  await s.manejar(G, "salir");
  assert.equal(s.haySesion(G), false);
});
test("tres claves erroneas bloquean aun con la correcta", async () => {
  const { s } = armar();
  for (let i = 0; i < 3; i++) await s.manejar(G, "hola lindsy codigo 1111");
  await s.manejar(G, "hola lindsy codigo clave-de-prueba");
  assert.equal(s.haySesion(G), false);
});
test("la clave por audio no abre y la sesion vence", async () => {
  const { s, avanzar } = armar();
  await s.manejar(G, "hola lindsy codigo clave-de-prueba", "id", true);
  assert.equal(s.haySesion(G), false);
  await s.manejar(G, "hola lindsy codigo clave-de-prueba");
  avanzar(16 * 60 * 1000);
  assert.equal(s.haySesion(G), false);
});
