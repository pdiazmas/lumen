# Revisión AppSec · Moderación y panel interno (t032)

Fecha: 2026-12-21. Alcance: `core/services/moderation`, `core/services/staff`, cambios en
`core/identity` (restringir, cerrar, cola de verificación), ejecutores de Social y Citas, rutas
`apps/server/src/moderation` y `apps/server/src/admin`, y `apps/admin`.

## Autorización

- Rutas del panel: `@AdminRoutes` las marca públicas para la sesión de la app y les pone `StaffGuard`,
  que valida el token del personal y el permiso del rol en cada petición. Las acciones más delicadas
  (`access`, `audit`, `staff`) tienen su propio permiso con `@RequiresStaff`. Probado en
  `admin.e2e.test.ts`: un rol de moderación no abre el registro ni aprueba accesos.
- Ficha: exige un acceso de caso vigente; sin él responde 403. El de contacto lo aprueba otra persona
  (se rechaza aprobar el propio). Probado en `staff.test.ts` y en e2e.
- Reclamaciones: solo personas implicadas, una vez, en plazo; resolver exige otra persona. Probado en
  `moderation.test.ts`.
- Lista de accesos pendientes: solo la ve quien tiene el permiso `access` (probado en e2e).

## Validación y límites

- Todas las entradas con zod estricto (`ZodBody`, `ZodQuery`); las respuestas WebAuthn, acotadas a
  16 KB antes de pasar a la librería.
- Límites por hora en denunciar, reclamar y en el aviso público de la DSA.

## Criptografía y secretos

- `STAFF_MASTER_KEY` propia, obligatoria si hay panel; de ella salen las claves de tokens y del registro
  con `@lumen/crypto`. La verificación WebAuthn está en `@lumen/crypto/webauthn` (compartida con las
  passkeys de la identidad).
- Invitaciones y tokens solo como huellas con clave; nunca en registros ni en URLs.

## Datos personales

- El panel no muestra teléfono ni correo sin acceso de contacto, ni mensajes cifrados nunca.
- Las pruebas de Citas se descifran solo para el detalle del caso.
- El registro guarda la cuenta afectada seudonimizada.

## Hallazgos

| Gravedad | Hallazgo                                                                  | Estado                                       |
| -------- | ------------------------------------------------------------------------- | -------------------------------------------- |
| Media    | La lista de accesos pendientes se enseñaba a cualquier rol                | Corregido: solo con permiso `access`.        |
| Baja     | El aviso de la DSA compartía ruta con el centro de avisos (`/v1/notices`) | Corregido: `/v1/illegal-content`.            |
| Baja     | El token del panel vive en `sessionStorage`, legible si hubiera XSS       | Aceptado con CSP estricta con nonce (D-100). |
| Info     | El panel aún no tiene imagen de contenedor propia                         | Pendiente para el despliegue.                |

Sin hallazgos altos ni críticos abiertos.
