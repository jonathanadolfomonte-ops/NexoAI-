import test from "node:test";
import assert from "node:assert/strict";
import { crearBusquedaWeb } from "../busqueda-web.js";

function armar(extra = {}) {
  const llamadas = [];
  const fetchImpl = async (url, init) => {
    llamadas.push([url, JSON.parse(init.body)]);
    if (url.includes("firecrawl")) return { ok: true, json: async () => ({ data: { markdown: "Contenido de prueba" } }) };
    return { ok: true, json: async () => ({ content: [{ type: "text", text: "Respuesta de prueba" }] }) };
  };
  const w = crearBusquedaWeb({ env: { ANTHROPIC_API_KEY: "k", FIRECRAWL_API_KEY: "f", LIMITE_BUSQUEDAS_DIA: "2", ...extra }, fetchImpl, ahora: () => 1_800_000_000_000 });
  return { w, llamadas };
}
test("sin clave de Claude no hace nada", async () => {
  const w = crearBusquedaWeb({ env: {} });
  assert.equal(await w.manejar({ numero: "1", texto: "busca el clima en Salta" }), null);
});
test("charla comun no dispara busqueda", async () => {
  const { w, llamadas } = armar();
  assert.equal(await w.manejar({ numero: "1", texto: "hola, cómo estás hoy" }), null);
  assert.equal(await w.manejar({ numero: "1", texto: "me buscaron ayer" }), null);
  assert.equal(llamadas.length, 0);
});
test("busqueda usa la herramienta web de Claude", async () => {
  const { w, llamadas } = armar();
  assert.equal(await w.manejar({ numero: "1", texto: "buscá noticias de Tartagal" }), "Respuesta de prueba");
  assert.equal(llamadas[0][1].tools[0].name, "web_search");
});
test("link: lee con Firecrawl y resume sin busqueda", async () => {
  const { w, llamadas } = armar();
  await w.manejar({ numero: "1", texto: "resumí https://ejemplo.com/nota" });
  assert.ok(llamadas[0][0].includes("firecrawl"));
  assert.equal(llamadas[1][1].tools, undefined);
});
test("links internos se rechazan", async () => {
  const { w, llamadas } = armar();
  assert.equal(await w.manejar({ numero: "1", texto: "mirá http://127.0.0.1:3000/x" }), "Ese link no lo puedo abrir.");
  assert.equal(llamadas.length, 0);
});
test("limite por numero; el dueno no tiene limite", async () => {
  const { w } = armar();
  for (let i = 0; i < 2; i++) await w.manejar({ numero: "1", texto: "buscá el clima en Salta" });
  assert.match(await w.manejar({ numero: "1", texto: "buscá el clima en Salta" }), /Mañana puedo seguir/);
  assert.equal(await w.manejar({ numero: "2", texto: "buscá el clima en Salta" }), "Respuesta de prueba");
  for (let i = 0; i < 5; i++) assert.equal(await w.manejar({ numero: "D", texto: "buscá el clima en Salta", esDueno: true }), "Respuesta de prueba");
});
test("tope total diario", async () => {
  const { w } = armar({ LIMITE_BUSQUEDAS_TOTAL_DIA: "2" });
  await w.manejar({ numero: "1", texto: "buscá algo" });
  await w.manejar({ numero: "2", texto: "buscá algo" });
  assert.match(await w.manejar({ numero: "3", texto: "buscá algo" }), /máximo de búsquedas/);
});
