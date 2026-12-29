# lumen.

Superapp que une Social, Banco, Trabajo, Citas, Comida y Tienda en una sola cuenta verificada.

Código propio. Las reglas de trabajo están en [AGENTS.md](AGENTS.md).

## Ramas

| Rama    | Qué lleva            | Para qué                                   |
| ------- | -------------------- | ------------------------------------------ |
| `beta`  | App completa         | Probar lo nuevo. Es la más avanzada.       |
| `alpha` | App completa         | La app entera, estable.                    |
| `test`  | Solo Social y Tienda | Ensayar la versión pública.                |
| `main`  | Solo Social y Tienda | La versión pública, lista para distribuir. |

El código sube siempre en ese orden y por pull request. Cómo funciona, en [docs/RAMAS.md](docs/RAMAS.md).

## Empezar

```sh
nvm use                 # Node 24 (y ffmpeg instalado para las pruebas de vídeo)
corepack enable && pnpm install
pnpm check              # todas las comprobaciones
docker compose up       # entorno local (copia antes .env.example a .env)
pnpm --filter @lumen/mobile start
```

Progreso en [docs/PROGRESO.md](docs/PROGRESO.md) y decisiones en [docs/DECISIONES.md](docs/DECISIONES.md).
