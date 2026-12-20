# Modelo de amenazas · Núcleo de identidad (fase 1, STRIDE)

Alcance: registro, acceso, sesiones, verificación, modos, consentimientos, privacidad, bloqueos, congelación y recuperación. Proveedores simulados y datos sintéticos.

| Amenaza                  | Ejemplo                               | Mitigación                                                                                                   |
| ------------------------ | ------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Suplantación             | Robo de token de sesión               | Tokens opacos de vida corta, guardados como resumen; refresco rotatorio y revocación al reutilizarlo.        |
| Suplantación             | Fuerza bruta de códigos               | Límite por hora por contacto y throttler en las rutas de acceso; el código se guarda como resumen con clave. |
| Suplantación             | Recuperar la cuenta de otro           | Verificación de identidad, espera de 24 h, aviso a los contactos y cancelación desde una sesión activa.      |
| Suplantación             | Reactivar una cuenta congelada robada | Selfie posterior a la congelación más passkey o contraseña.                                                  |
| Manipulación             | Ajustes de modo no permitidos         | Validación en el servidor contra las opciones de cada modo (Citas: solo verificados).                        |
| Repudio                  | «Yo no acepté eso»                    | Historial de consentimientos con fecha y versión, solo de inserción.                                         |
| Divulgación              | Enumerar cuentas                      | La recuperación responde igual exista o no la cuenta.                                                        |
| Divulgación              | Robo de la base de datos              | Contactos y destinos sellados con subclaves derivadas de la clave maestra; búsquedas por resumen con clave.  |
| Divulgación              | Tokens en web                         | Solo en memoria (D-22); en el móvil, SecureStore.                                                            |
| Denegación de servicio   | Exportaciones o borrados en bucle     | 3 por hora por cliente.                                                                                      |
| Elevación de privilegios | Usar una cuenta congelada             | AuthGuard devuelve `ACCOUNT_FROZEN` salvo en las rutas marcadas `@AllowFrozen()`.                            |

Pendiente: detección de duplicado de SIM, límites por usuario y dispositivo, y proveedor real de verificación.
