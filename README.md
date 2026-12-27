# lumen.

Superapp que une Social, Banco, Trabajo, Citas, Comida y Tienda en una sola cuenta verificada.

Código propio. Las reglas de trabajo están en [AGENTS.md](AGENTS.md).

## Empezar

```sh
nvm use                 # Node 24 (y ffmpeg instalado para las pruebas de vídeo)
corepack enable && pnpm install
pnpm check              # todas las comprobaciones
docker compose up       # entorno local (copia antes .env.example a .env)
pnpm --filter @lumen/mobile start
```

Progreso en [docs/PROGRESO.md](docs/PROGRESO.md), decisiones en [docs/DECISIONES.md](docs/DECISIONES.md) y ramas en [docs/RAMAS.md](docs/RAMAS.md).
