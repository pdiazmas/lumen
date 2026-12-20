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

Cuando el CI lleve un tiempo estable, conviene añadir a la regla «Require status checks to pass» con «Calidad», «Seguridad» y «SBOM y análisis del contenedor».
