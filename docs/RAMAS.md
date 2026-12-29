# Ramas

| Rama    | Qué lleva                                            | Para qué                                                                            |
| ------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `beta`  | App completa: todos los pilares                      | Probar lo nuevo. Las ramas de trabajo entran aquí. La sirve el servidor online.     |
| `alpha` | App completa: todos los pilares                      | La app entera y estable. Recibe de `beta` lo que ya ha pasado sus pruebas.          |
| `test`  | Versión pública: Social y Tienda, los demás apagados | Ensayar lo que se va a publicar. Pau lo prueba antes en su móvil.                   |
| `main`  | Versión pública: Social y Tienda, los demás apagados | La definitiva, lista para distribuir. Solo cambia con la aprobación expresa de Pau. |

Son las únicas ramas fijas. El código es el mismo en las cuatro; lo que cambia es la edición.

## Edición de cada rama

`packages/contracts/src/edition.json` dice qué pilares lleva la rama: `all` en `beta` y `alpha`, `social,tienda` en `test` y `main`. La app y el servidor la usan sin configurar nada; `LUMEN_PILLARS` la cambia en una prueba. `pnpm edition:check` falla en el CI si un PR lleva a una rama la edición de otra.

`alpha` y `test` son las únicas vecinas con ediciones distintas. Como el archivo solo se cambió en `test`, al fusionar `alpha` en `test` Git conserva la de `test`.

En la edición pública:

- **App:** Metro sustituye el código de los pilares apagados por `src/pillars/disabled.tsx`. `pnpm pillars:verify` exporta iOS y web y falla si queda código de otro pilar o si se pasa del presupuesto de tamaño (NFR-17). Los textos que nombran pilares salen de la lista compilada.
- **Servidor:** las rutas de los demás pilares responden 404 antes de autenticar y no se pueden encender desde el cliente (`@lumen/flags`). Lo prueban `security.test.ts` y los recorridos de `e2e/journeys`.
- **CI:** en los PR hacia `alpha`, `test` o `main`, y al empujar a ellas, las pruebas corren otra vez con `LUMEN_PILLARS=social,tienda`. Una prueba de la app que necesita otros pilares lo dice con `compileWith()` (`src/testing/pillars.ts`).

## Cómo sube un cambio

1. Una rama corta desde `beta`, con nombre claro: `feat/banco-bizum`, `fix/chat-sin-red`. Entra en `beta` por PR, con squash. GitHub la borra al fusionarla.
2. `beta` → `alpha` → `test`, por PR directo entre ramas y con merge commit, para que no diverjan. A `test` no pasa nada hasta que Pau haya probado esa versión en su móvil.
3. `test` → `main`, con merge commit y la aprobación de Pau (t039), tras la puerta de lanzamiento de AGENTS.md.
4. **Urgencias:** `hotfix/…` sale de `main`, vuelve a `main` y después se lleva a `test`, `alpha` y `beta`. A `alpha` y `beta`, solo el arreglo (`git cherry-pick`), para no llevarles la edición pública.

## Versiones

Cada publicación en `main` lleva una etiqueta `vMAYOR.MENOR.PARCHE` y una nota en GitHub Releases con lo que cambia. La primera será `v1.0.0`. Una urgencia sube el último número; una función nueva, el segundo.

## Protección (t003, hecha)

La regla «Ramas principales» (Settings → Rules → Rulesets) está activa en las cuatro: no se pueden borrar, no admiten force-push y solo se cambian por PR con la comprobación «CI» en verde.
