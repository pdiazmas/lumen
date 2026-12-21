# Panel interno de LUMEN

Panel del personal (TRV-11, TRV-22): colas de verificación y moderación, fichas con acceso temporal,
decisiones motivadas y registro de accesos. Solo se entra con una llave de seguridad física
(SEC-21); las passkeys sincronizadas en la nube se rechazan.

## En local

1. En `.env`, pon `STAFF_MASTER_KEY` (`openssl rand -base64 32`) y arranca el servidor con
   `STAFF_DATABASE_URL` y `MODERATION_DATABASE_URL` (docker compose ya los define).
2. Primera invitación, solo cuando aún no hay nadie en el personal:
   `pnpm --filter @lumen/server staff:invite "Tu nombre"`.
3. `pnpm --filter @lumen/admin dev` y abre http://localhost:3001/entrar: pega el código, registra
   tu llave y entra con ella. Las siguientes invitaciones se hacen desde el panel.

`NEXT_PUBLIC_API_URL` apunta al servidor (por defecto http://localhost:3000). El panel solo está en
español: lo usa el equipo de operaciones.
