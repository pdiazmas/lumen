// @ts-check
/**
 * Proceso con el modelo que reconoce desnudos (`src/nudity.ts`). Recibe imágenes RGB de
 * 224 × 224 y contesta con sus probabilidades.
 */
const { loadGraphModel } = require('@tensorflow/tfjs-converter');
const tf = require('@tensorflow/tfjs-core');
const { setWasmPaths } = require('@tensorflow/tfjs-backend-wasm');
const { readFile } = require('node:fs/promises');
const { dirname, join, sep } = require('node:path');

const SIDE = 224;

async function load() {
  setWasmPaths(dirname(require.resolve('@tensorflow/tfjs-backend-wasm')) + sep);
  await tf.setBackend('wasm');
  const { modelTopology, weightSpecs, format } = JSON.parse(
    await readFile(join(__dirname, 'model.json'), 'utf8'),
  );
  const weights = await readFile(join(__dirname, 'weights.bin'));
  return loadGraphModel({
    load: async () => ({
      ...{ modelTopology, weightSpecs, format },
      weightData: new Uint8Array(weights).buffer,
    }),
  });
}

process.once('message', async (/** @type {Uint8Array[]} */ images) => {
  const net = await load();
  const scores = images.map((pixels) =>
    tf.tidy(() => {
      const image = tf.tensor(pixels, [1, SIDE, SIDE, 3], 'int32');
      const result = net.predict(tf.div(tf.cast(image, 'float32'), 255));
      return Array.from(/** @type {tf.Tensor} */ (result).dataSync());
    }),
  );
  process.send?.(scores);
});
