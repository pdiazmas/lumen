/* global json, http, output, API_URL -- los da Maestro al ejecutar el script */
// Código de verificación que el servidor de desarrollo deja en /v1/dev/outbox (datos sintéticos).
const outbox = json(http.get(`${API_URL}/v1/dev/outbox`).body);
output.code = outbox.items[0].vars.code;
