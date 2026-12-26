/** El cambio desplegado: lo dice Render o, en máquina propia, `lumen.sh`. */
export const VERSION = (
  process.env.RENDER_GIT_COMMIT ||
  process.env.LUMEN_COMMIT ||
  'desarrollo'
).slice(0, 10);
