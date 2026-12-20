// Solo para jest: el cargador de @signalapp/libsignal-client-linux usa import.meta.dirname, que no
// existe al transformarlo a CommonJS. Este carga el mismo binario oficial desde su carpeta.
const path = require('node:path');
const load = require('node-gyp-build');

module.exports = {
  default: load(path.dirname(require.resolve('@signalapp/libsignal-client-linux/package.json'))),
};
