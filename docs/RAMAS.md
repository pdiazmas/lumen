# Ramas

| Rama  | Uso                                                                                                                       |
| ----- | ------------------------------------------------------------------------------------------------------------------------- |
| main  | Definitiva, comprobada, lista para distribuir. Solo Social y Citas al principio. Pasar a main exige la aprobación de Pau. |
| test  | Copia de main para probar funcionalidades antes de main.                                                                  |
| alpha | La app completa con todos los pilares.                                                                                    |
| beta  | Copia de alpha para probar funcionalidades nuevas. Las ramas de trabajo entran aquí por PR.                               |

Nunca se hace commit directo a estas cuatro ramas: todo entra por PR con el CI en verde.

## Protección (t003, hecha)

El repositorio es público, así que la protección no tiene coste. La regla «Ramas principales» (Settings → Rules → Rulesets) está activa en `main`, `test`, `alpha` y `beta`: no se pueden borrar, no admiten force-push y solo se cambian por PR.

Desde el 28-12-2026 la regla exige además que la comprobación «CI» esté en verde, en las cuatro ramas.

## Versión de prueba en `test` (t037)

`test` y `main` se compilan con `LUMEN_PILLARS=social,citas`:

- **App:** Metro sustituye el código de Banco, Trabajo, Comida y Tienda por `src/pillars/disabled.tsx`. `pnpm pillars:verify` exporta iOS y web y falla si queda código de otro pilar o si se pasa del presupuesto de tamaño (NFR-17). Los textos que nombran pilares (bienvenida, verificación) salen de la lista compilada.
- **Servidor:** con la misma variable, las rutas de los demás pilares responden 404 antes de autenticar y no se pueden encender desde el cliente (`@lumen/flags`). Lo prueban `security.test.ts` y los recorridos de `e2e/journeys`.
- **CI:** en los PR hacia `alpha`, `test` o `main`, y al empujar a ellas, las pruebas corren otra vez con `LUMEN_PILLARS=social,citas`. Una prueba de la app que necesita otros pilares lo dice con `compileWith()` (`src/testing/pillars.ts`).

Flujo: `beta` → `alpha` (app completa) → `test` (versión de prueba) por PR, con merge commit para que las ramas no diverjan. A `test` no pasa nada hasta que Pau haya probado esa versión en su móvil. De `test` a `main` solo con la aprobación de Pau (t039).
