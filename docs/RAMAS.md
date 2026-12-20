# Ramas

| Rama  | Uso                                                                                                                       |
| ----- | ------------------------------------------------------------------------------------------------------------------------- |
| main  | Definitiva, comprobada, lista para distribuir. Solo Social y Citas al principio. Pasar a main exige la aprobación de Pau. |
| test  | Copia de main para probar funcionalidades antes de main.                                                                  |
| alpha | La app completa con todos los pilares.                                                                                    |
| beta  | Copia de alpha para probar funcionalidades nuevas. Las ramas de trabajo entran aquí por PR.                               |

Nunca se hace commit directo a estas cuatro ramas: todo entra por PR con el CI en verde.

## Protección (pendiente, t003)

GitHub solo permite proteger ramas de un repositorio privado con un plan de pago (GitHub Pro, unos 4 $/mes) o si el repositorio es público. Por la regla de coste cero, la tarea t003 está bloqueada hasta que Pau decida.

Cuando se pueda, en GitHub → Settings → Rules → Rulesets → New branch ruleset, para `main`, `test`, `alpha` y `beta`:

1. Restrict deletions y Block force pushes.
2. Require a pull request before merging (1 aprobación en main y test).
3. Require status checks to pass: «Calidad», «Seguridad» y «SBOM y análisis del contenedor».
4. Require linear history.
