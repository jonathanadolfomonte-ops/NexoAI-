import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { crearSesionInvitado } from "../sesion-invitado.js";

const par = crypto.generateKeyPairSync("rsa", {
  modulusLength: 3072,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

function descifrar(token) {
  assert.match(token, /^SOMBRA1\./);
  const sobre = JSON.parse(Buffer.from(token.slice(8), "base64url").toString("utf8"));
  assert.equal(sobre.v, 1);
  assert.equal(sobre.alg, "RSA-OAEP-256+A256GCM");
  const clave = crypto.privateDecrypt({
    key: par.privateKey,
    padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
    oaepHash: "sha256",
  }, Buffer.from(sobre.key, "base64url"));
  const decipher = crypto.createDecipheriv("aes-256-gcm", clave, Buffer.from(sobre.nonce, "base64url"));
  decipher.setAAD(Buffer.from("NEXOAI-CODIGO-SOMBRA-V1"));
  decipher.setAuthTag(Buffer.from(sobre.tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(sobre.data, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

function armar({ clavePublica = par.publicKey } = {}) {
  let t = 1_000_000;
  const salida = [];
  const s = crearSesionInvitado({
    env: {
      CLAVE_INVITADO: "58186317",
      PROTOCOLO_NUMERO: "5493870000001",
      PROTOCOLO_MENSAJE: "Estoy bien.",
      PROTOCOLO_NOMBRE: "Zoe",
      PROTOCOLO_CLAVE_PUBLICA: clavePublica,
    },
    enviar: async (n, x) => salida.push([n, x]),
    enviarProtocolo: async (n, x) => (salida.push(["PROTO " + n, x]), true),
    numeroDueno: "DUENO",
    ahora: () => t,
  });
  return { s, salida, avanzar: (ms) => (t += ms) };
}
const G = "5493870000009";
const ZOE = "5493870000001";

test("sin sesion ni codigo no procesa ordenes", async () => {
  const { s } = armar();
  assert.equal(await s.manejar(G, "activa protocolo ojo de halcon"), false);
});
test("codigo, protocolo y respuesta cifrada de Zoe sin sesion de invitada", async () => {
  const { s, salida } = armar();
  await s.manejar(G, "Hola Lindsy código de verificación 58186317");
  assert.ok(s.haySesion(G));
  await s.manejar(G, "Activá protocolo ojo de halcón", "id", true);
  assert.ok(salida.some(([n, x]) => n === "PROTO " + ZOE && x === "Estoy bien."));
  const atendida = await s.manejar(ZOE, "Bueno, cuidate", "id", false);
  assert.equal(atendida, true);
  const mensaje = salida.find(([n, x]) => n === G && String(x).startsWith("SOMBRA1."));
  assert.ok(mensaje, "la respuesta debe volver como sobre cifrado");
  assert.equal(String(mensaje[1]).includes("Bueno, cuidate"), false);
  assert.equal(descifrar(mensaje[1]), "Bueno, cuidate");
  await s.manejar(G, "decile que estamos de acuerdo", "id", true);
  await s.manejar(G, "sí", "id", true);
  assert.ok(salida.some(([n, x]) => n === "PROTO " + ZOE && x.endsWith("estamos de acuerdo")));
  await s.manejar(G, "salir");
  assert.equal(s.haySesion(G), false);
});
test("un número distinto de Zoe no se trata como respuesta", async () => {
  const { s, salida } = armar();
  await s.manejar(G, "hola lindsy codigo 58186317");
  await s.manejar(G, "activa protocolo ojo de halcon");
  const atendida = await s.manejar("5493870000999", "texto privado");
  assert.equal(atendida, false);
  assert.equal(salida.some(([n, x]) => n === G && String(x).startsWith("SOMBRA1.")), false);
});
test("tres claves erróneas bloquean aun con la correcta", async () => {
  const { s } = armar();
  for (let i = 0; i < 3; i++) await s.manejar(G, "hola lindsy codigo 11111111");
  await s.manejar(G, "hola lindsy codigo 58186317");
  assert.equal(s.haySesion(G), false);
});
test("la clave por audio no abre y la sesion vence", async () => {
  const { s, avanzar } = armar();
  await s.manejar(G, "hola lindsy codigo 58186317", "id", true);
  assert.equal(s.haySesion(G), false);
  await s.manejar(G, "hola lindsy codigo 58186317");
  avanzar(16 * 60 * 1000);
  assert.equal(s.haySesion(G), false);
});
test("si falta la clave publica nunca devuelve la respuesta en texto claro", async () => {
  const { s, salida } = armar({ clavePublica: "" });
  await s.manejar(G, "hola lindsy codigo 58186317");
  await s.manejar(G, "activa protocolo ojo de halcon");
  await s.manejar(ZOE, "respuesta confidencial");
  assert.equal(salida.some(([n, x]) => n === G && String(x).includes("respuesta confidencial")), false);
});
