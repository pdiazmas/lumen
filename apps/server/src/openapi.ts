import {
  OpenAPIRegistry,
  OpenApiGeneratorV31,
  extendZodWithOpenApi,
} from '@asteasolutions/zod-to-openapi';
import {
  AccountBundlesResponseSchema,
  BestFriendsRequestSchema,
  BestFriendsSchema,
  FollowResponseSchema,
  PeoplePageSchema,
  SocialProfileSchema,
  SocialProfileUpdateSchema,
  AccountSchema,
  AckRequestSchema,
  AttachmentUploadResponseSchema,
  ReportRequestSchema,
  CallJoinResponseSchema,
  CreatedResponseSchema,
  BackupInfoResponseSchema,
  DirectorySearchResponseSchema,
  InboxResponseSchema,
  PreKeyCountResponseSchema,
  PublicProfileSchema,
  RegisterDeviceRequestSchema,
  RegisterDeviceResponseSchema,
  SendMessageRequestSchema,
  SendMessageResponseSchema,
  UploadPreKeysRequestSchema,
  AuthResultSchema,
  BlockedAccountsResponseSchema,
  BlockRequestSchema,
  ConsentHistoryResponseSchema,
  ConsentsResponseSchema,
  DataExportRequestSchema,
  DataExportSchema,
  DeleteAccountRequestSchema,
  EnableSecondFactorRequestSchema,
  ErrorResponseSchema,
  HealthResponseSchema,
  ModeSettingsSchema,
  ModesResponseSchema,
  NotificationPrefsSchema,
  PendingRecoverySchema,
  RecoveryFinishRequestSchema,
  RecoveryRequestSchema,
  RecoveryStartRequestSchema,
  RecoveryStartResponseSchema,
  RecoveryStatusSchema,
  OtpStartRequestSchema,
  OtpStartResponseSchema,
  OtpVerifyRequestSchema,
  PasskeyLoginRequestSchema,
  PasskeyOptionsResponseSchema,
  PasskeyRegisterRequestSchema,
  PasskeySchema,
  RefreshRequestSchema,
  SecondFactorLoginRequestSchema,
  SessionSchema,
  SessionTokensSchema,
  SetUsernameRequestSchema,
  UnfreezeRequestSchema,
  UpdateConsentsRequestSchema,
  UpdateModeRequestSchema,
  UsernameAvailabilitySchema,
  VerificationResultSchema,
  VerificationStartResponseSchema,
  ActivitySchema,
  HighlightDetailSchema,
  HighlightListSchema,
  HighlightSaveSchema,
  PollVoteSchema,
  StoryAnswerSchema,
  StoryCreateSchema,
  StoryInsightsSchema,
  StoryListSchema,
  StorySchema,
  StoryTraySchema,
  CollectionCreateSchema,
  CollectionSchema,
  CommentCreateSchema,
  CommentPageSchema,
  CommentSchema,
  HashtagInfoSchema,
  LikeResponseSchema,
  MediaSchema,
  PostCreateSchema,
  PostPageSchema,
  PostSchema,
  PostUpdateSchema,
  ProfilePhotoSchema,
  SaveRequestSchema,
  SavedOverviewSchema,
} from '@lumen/contracts';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { EnabledPillarsResponseSchema } from './flags/flags.controller';

extendZodWithOpenApi(z);

type Method = 'get' | 'post' | 'put' | 'delete';
interface Route {
  method: Method;
  path: string;
  summary: string;
  body?: z.ZodType;
  response?: z.ZodType;
  /** Rutas privadas: exigen token de acceso. */
  auth?: boolean;
}

/** Rutas del módulo de identidad (NUC-01 a NUC-04, NUC-11, NUC-13). */
const IDENTITY_ROUTES: Route[] = [
  {
    method: 'post',
    path: '/v1/auth/otp/start',
    summary: 'Enviar código de un solo uso',
    body: OtpStartRequestSchema,
    response: OtpStartResponseSchema,
  },
  {
    method: 'post',
    path: '/v1/auth/otp/verify',
    summary: 'Verificar el código: alta o entrada',
    body: OtpVerifyRequestSchema,
    response: AuthResultSchema,
  },
  {
    method: 'post',
    path: '/v1/auth/second-factor',
    summary: 'Contraseña de dos pasos',
    body: SecondFactorLoginRequestSchema,
    response: AuthResultSchema,
  },
  {
    method: 'post',
    path: '/v1/auth/passkey/options',
    summary: 'Reto para entrar con passkey',
    response: PasskeyOptionsResponseSchema,
  },
  {
    method: 'post',
    path: '/v1/auth/passkey/verify',
    summary: 'Entrar con passkey',
    body: PasskeyLoginRequestSchema,
    response: AuthResultSchema,
  },
  {
    method: 'post',
    path: '/v1/auth/refresh',
    summary: 'Renovar tokens (rotación)',
    body: RefreshRequestSchema,
    response: SessionTokensSchema,
  },
  { method: 'get', path: '/v1/account', summary: 'Mi cuenta', response: AccountSchema, auth: true },
  {
    method: 'get',
    path: '/v1/account/username-availability/{username}',
    summary: '¿Está libre el nombre?',
    response: UsernameAvailabilitySchema,
    auth: true,
  },
  {
    method: 'put',
    path: '/v1/account/username',
    summary: 'Elegir nombre de usuario',
    body: SetUsernameRequestSchema,
    auth: true,
  },
  {
    method: 'put',
    path: '/v1/account/second-factor',
    summary: 'Activar dos pasos',
    body: EnableSecondFactorRequestSchema,
    auth: true,
  },
  {
    method: 'delete',
    path: '/v1/account/second-factor',
    summary: 'Desactivar dos pasos',
    auth: true,
  },
  {
    method: 'get',
    path: '/v1/account/passkeys',
    summary: 'Mis passkeys',
    response: z.array(PasskeySchema),
    auth: true,
  },
  {
    method: 'post',
    path: '/v1/account/passkeys/options',
    summary: 'Reto para crear passkey',
    response: PasskeyOptionsResponseSchema,
    auth: true,
  },
  {
    method: 'post',
    path: '/v1/account/passkeys',
    summary: 'Crear passkey',
    body: PasskeyRegisterRequestSchema,
    response: PasskeySchema,
    auth: true,
  },
  { method: 'delete', path: '/v1/account/passkeys/{id}', summary: 'Eliminar passkey', auth: true },
  {
    method: 'get',
    path: '/v1/account/sessions',
    summary: 'Sesiones abiertas',
    response: z.array(SessionSchema),
    auth: true,
  },
  {
    method: 'delete',
    path: '/v1/account/sessions',
    summary: 'Cerrar todas las demás sesiones',
    auth: true,
  },
  { method: 'delete', path: '/v1/account/sessions/{id}', summary: 'Cerrar una sesión', auth: true },
  {
    method: 'post',
    path: '/v1/identity-verification',
    summary: 'Empezar la verificación de identidad',
    response: VerificationStartResponseSchema,
    auth: true,
  },
  {
    method: 'post',
    path: '/v1/identity-verification/{sessionId}/complete',
    summary: 'Resultado de la verificación',
    response: VerificationResultSchema,
    auth: true,
  },
  {
    method: 'get',
    path: '/v1/modes',
    summary: 'Modos y su privacidad',
    response: ModesResponseSchema,
    auth: true,
  },
  {
    method: 'put',
    path: '/v1/modes/{mode}',
    summary: 'Cambiar un modo',
    body: UpdateModeRequestSchema,
    response: ModeSettingsSchema,
    auth: true,
  },
  {
    method: 'get',
    path: '/v1/consents',
    summary: 'Consentimientos vigentes',
    response: ConsentsResponseSchema,
    auth: true,
  },
  {
    method: 'put',
    path: '/v1/consents',
    summary: 'Conceder o retirar consentimientos',
    body: UpdateConsentsRequestSchema,
    response: ConsentsResponseSchema,
    auth: true,
  },
  {
    method: 'get',
    path: '/v1/consents/history',
    summary: 'Historial de consentimientos con fecha y versión',
    response: ConsentHistoryResponseSchema,
    auth: true,
  },
  {
    method: 'post',
    path: '/v1/privacy/export',
    summary: 'Copia de mis datos',
    body: DataExportRequestSchema,
    response: DataExportSchema,
    auth: true,
  },
  {
    method: 'delete',
    path: '/v1/account',
    summary: 'Borrar mi cuenta',
    body: DeleteAccountRequestSchema,
    auth: true,
  },
  {
    method: 'get',
    path: '/v1/blocks',
    summary: 'Personas bloqueadas',
    response: BlockedAccountsResponseSchema,
    auth: true,
  },
  {
    method: 'post',
    path: '/v1/blocks',
    summary: 'Bloquear en todos los pilares',
    body: BlockRequestSchema,
    auth: true,
  },
  { method: 'delete', path: '/v1/blocks/{accountId}', summary: 'Desbloquear', auth: true },
  {
    method: 'get',
    path: '/v1/notification-preferences',
    summary: 'Preferencias de avisos',
    response: NotificationPrefsSchema,
    auth: true,
  },
  {
    method: 'put',
    path: '/v1/notification-preferences',
    summary: 'Cambiar las preferencias de avisos',
    body: NotificationPrefsSchema,
    response: NotificationPrefsSchema,
    auth: true,
  },
  { method: 'post', path: '/v1/account/freeze', summary: 'Bloqueo de emergencia', auth: true },
  {
    method: 'post',
    path: '/v1/account/unfreeze',
    summary: 'Reactivar la cuenta',
    body: UnfreezeRequestSchema,
    auth: true,
  },
  {
    method: 'get',
    path: '/v1/account/recovery',
    summary: 'Recuperación en curso',
    response: PendingRecoverySchema,
    auth: true,
  },
  {
    method: 'delete',
    path: '/v1/account/recovery',
    summary: 'Cancelar la recuperación',
    auth: true,
  },
  {
    method: 'post',
    path: '/v1/recovery',
    summary: 'Empezar la recuperación',
    body: RecoveryStartRequestSchema,
    response: RecoveryStartResponseSchema,
  },
  {
    method: 'post',
    path: '/v1/recovery/verify',
    summary: 'Comprobar la identidad',
    body: RecoveryRequestSchema,
    response: RecoveryStatusSchema,
  },
  {
    method: 'post',
    path: '/v1/recovery/status',
    summary: 'Estado de la recuperación',
    body: RecoveryRequestSchema,
    response: RecoveryStatusSchema,
  },
  {
    method: 'post',
    path: '/v1/recovery/finish',
    summary: 'Terminar y entrar',
    body: RecoveryFinishRequestSchema,
    response: AuthResultSchema,
  },
];

/** Directorio y mensajería cifrada (NUC-02, MSG-01, MSG-28). */
const MESSAGING_ROUTES: Route[] = [
  {
    method: 'get',
    path: '/v1/directory',
    summary: 'Buscar personas por @usuario',
    response: DirectorySearchResponseSchema,
    auth: true,
  },
  {
    method: 'get',
    path: '/v1/profiles/{accountId}',
    summary: 'Perfil público',
    response: PublicProfileSchema,
    auth: true,
  },
  {
    method: 'put',
    path: '/v1/messaging/device',
    summary: 'Dar de alta las claves públicas del dispositivo',
    body: RegisterDeviceRequestSchema,
    response: RegisterDeviceResponseSchema,
    auth: true,
  },
  {
    method: 'post',
    path: '/v1/messaging/prekeys',
    summary: 'Subir más prekeys',
    body: UploadPreKeysRequestSchema,
    auth: true,
  },
  {
    method: 'get',
    path: '/v1/messaging/prekeys',
    summary: 'Prekeys que quedan',
    response: PreKeyCountResponseSchema,
    auth: true,
  },
  {
    method: 'get',
    path: '/v1/messaging/keys/{accountId}',
    summary: 'Paquetes de claves de una cuenta',
    response: AccountBundlesResponseSchema,
    auth: true,
  },
  {
    method: 'post',
    path: '/v1/messaging/messages',
    summary: 'Enviar sobres cifrados',
    body: SendMessageRequestSchema,
    response: SendMessageResponseSchema,
    auth: true,
  },
  {
    method: 'get',
    path: '/v1/messaging/messages',
    summary: 'Sobres pendientes',
    response: InboxResponseSchema,
    auth: true,
  },
  {
    method: 'post',
    path: '/v1/messaging/messages/ack',
    summary: 'Confirmar la recepción',
    body: AckRequestSchema,
    auth: true,
  },
  {
    method: 'get',
    path: '/v1/messaging/backup/info',
    summary: 'Estado de la copia cifrada',
    response: BackupInfoResponseSchema,
    auth: true,
  },
  { method: 'put', path: '/v1/messaging/backup', summary: 'Subir la copia cifrada', auth: true },
  { method: 'get', path: '/v1/messaging/backup', summary: 'Bajar la copia cifrada', auth: true },
  { method: 'delete', path: '/v1/messaging/backup', summary: 'Borrar la copia', auth: true },
  {
    method: 'put',
    path: '/v1/messaging/attachments',
    summary: 'Subir un adjunto cifrado',
    response: AttachmentUploadResponseSchema,
    auth: true,
  },
  {
    method: 'get',
    path: '/v1/messaging/attachments/{id}',
    summary: 'Bajar un adjunto cifrado',
    auth: true,
  },
  {
    method: 'post',
    path: '/v1/messaging/reports',
    summary: 'Denunciar a una cuenta desde el chat, con los mensajes que elige compartir',
    body: ReportRequestSchema,
    response: CreatedResponseSchema,
    auth: true,
  },
  {
    method: 'post',
    path: '/v1/messaging/calls',
    summary: 'Crear una sala de llamada o un enlace para unirse',
    response: CreatedResponseSchema,
    auth: true,
  },
  {
    method: 'post',
    path: '/v1/messaging/calls/{id}/join',
    summary: 'Pase de 10 minutos para entrar en la sala; los medios van cifrados en los móviles',
    response: CallJoinResponseSchema,
    auth: true,
  },
];

/** Pilar Social: perfil, seguir y mejores amigos (SOC-01, SOC-02, SOC-03). */
const SOCIAL_ROUTES: Route[] = (
  [
    {
      method: 'get',
      path: '/v1/social/profile',
      summary: 'Perfil social propio',
      response: SocialProfileSchema,
    },
    {
      method: 'put',
      path: '/v1/social/profile',
      summary: 'Editar nombre, biografía, enlace y privacidad',
      body: SocialProfileUpdateSchema,
      response: SocialProfileSchema,
    },
    {
      method: 'get',
      path: '/v1/social/profiles/{username}',
      summary: 'Perfil social por @usuario',
      response: SocialProfileSchema,
    },
    {
      method: 'get',
      path: '/v1/social/profiles/{accountId}/followers',
      summary: 'Seguidores (paginado; las cuentas privadas solo para quien las sigue)',
      response: PeoplePageSchema,
    },
    {
      method: 'get',
      path: '/v1/social/profiles/{accountId}/following',
      summary: 'Seguidos (paginado)',
      response: PeoplePageSchema,
    },
    {
      method: 'post',
      path: '/v1/social/follows/{accountId}',
      summary: 'Seguir o pedir seguir a una cuenta privada',
      response: FollowResponseSchema,
    },
    {
      method: 'delete',
      path: '/v1/social/follows/{accountId}',
      summary: 'Dejar de seguir o retirar la solicitud',
    },
    {
      method: 'delete',
      path: '/v1/social/followers/{accountId}',
      summary: 'Eliminar a un seguidor',
    },
    {
      method: 'get',
      path: '/v1/social/follow-requests',
      summary: 'Solicitudes para seguirte',
      response: PeoplePageSchema,
    },
    {
      method: 'post',
      path: '/v1/social/follow-requests/{accountId}',
      summary: 'Aceptar una solicitud',
    },
    {
      method: 'delete',
      path: '/v1/social/follow-requests/{accountId}',
      summary: 'Rechazar una solicitud',
    },
    {
      method: 'get',
      path: '/v1/social/best-friends',
      summary: 'Mejores amigos y sugeridos',
      response: BestFriendsSchema,
    },
    {
      method: 'put',
      path: '/v1/social/best-friends',
      summary: 'Guardar la lista de mejores amigos',
      body: BestFriendsRequestSchema,
      response: BestFriendsSchema,
    },
    {
      method: 'put',
      path: '/v1/social/profile/photo',
      summary: 'Poner o quitar la foto de perfil',
      body: ProfilePhotoSchema,
      response: SocialProfileSchema,
    },
    {
      method: 'put',
      path: '/v1/social/media',
      summary: 'Subir una foto (se limpia de metadatos y se vuelve a codificar)',
      response: MediaSchema,
    },
    {
      method: 'get',
      path: '/v1/social/media/{id}',
      summary: 'Ver una foto (JPEG) si puedes ver lo que la usa',
    },
    {
      method: 'post',
      path: '/v1/social/posts',
      summary: 'Publicar un carrusel',
      body: PostCreateSchema,
      response: PostSchema,
    },
    {
      method: 'get',
      path: '/v1/social/posts/{id}',
      summary: 'Ver una publicación',
      response: PostSchema,
    },
    {
      method: 'put',
      path: '/v1/social/posts/{id}',
      summary: 'Editar o reordenar una publicación propia',
      body: PostUpdateSchema,
      response: PostSchema,
    },
    {
      method: 'delete',
      path: '/v1/social/posts/{id}',
      summary: 'Borrar una publicación propia',
    },
    {
      method: 'get',
      path: '/v1/social/profiles/{accountId}/posts',
      summary: 'Publicaciones de un perfil (paginado)',
      response: PostPageSchema,
    },
    {
      method: 'get',
      path: '/v1/social/feed',
      summary: 'Feed: para-ti, siguiendo o amigos (paginado)',
      response: PostPageSchema,
    },
    {
      method: 'post',
      path: '/v1/social/posts/{id}/like',
      summary: 'Me gusta',
      response: LikeResponseSchema,
    },
    {
      method: 'delete',
      path: '/v1/social/posts/{id}/like',
      summary: 'Quitar el me gusta',
      response: LikeResponseSchema,
    },
    {
      method: 'get',
      path: '/v1/social/posts/{id}/comments',
      summary: 'Comentarios (paginado)',
      response: CommentPageSchema,
    },
    {
      method: 'post',
      path: '/v1/social/posts/{id}/comments',
      summary: 'Comentar',
      body: CommentCreateSchema,
      response: CommentSchema,
    },
    {
      method: 'delete',
      path: '/v1/social/comments/{id}',
      summary: 'Borrar un comentario propio o de tu publicación',
    },
    {
      method: 'post',
      path: '/v1/social/comments/{id}/like',
      summary: 'Me gusta en un comentario',
    },
    {
      method: 'delete',
      path: '/v1/social/comments/{id}/like',
      summary: 'Quitar el me gusta de un comentario',
    },
    {
      method: 'put',
      path: '/v1/social/posts/{id}/save',
      summary: 'Guardar en «Todo» o en una colección',
      body: SaveRequestSchema,
    },
    {
      method: 'delete',
      path: '/v1/social/posts/{id}/save',
      summary: 'Quitar de guardados',
    },
    {
      method: 'get',
      path: '/v1/social/saved',
      summary: 'Guardados: «Todo» y colecciones',
      response: SavedOverviewSchema,
    },
    {
      method: 'get',
      path: '/v1/social/saved/posts',
      summary: 'Publicaciones guardadas (paginado)',
      response: PostPageSchema,
    },
    {
      method: 'post',
      path: '/v1/social/collections',
      summary: 'Crear una colección',
      body: CollectionCreateSchema,
      response: CollectionSchema,
    },
    {
      method: 'delete',
      path: '/v1/social/collections/{id}',
      summary: 'Borrar una colección (sus guardados siguen en «Todo»)',
    },
    {
      method: 'get',
      path: '/v1/social/hashtags/{tag}',
      summary: 'Datos de una etiqueta',
      response: HashtagInfoSchema,
    },
    {
      method: 'get',
      path: '/v1/social/hashtags/{tag}/posts',
      summary: 'Publicaciones con una etiqueta: destacadas o recientes',
      response: PostPageSchema,
    },
    {
      method: 'post',
      path: '/v1/social/hashtags/{tag}/follow',
      summary: 'Seguir una etiqueta',
      response: HashtagInfoSchema,
    },
    {
      method: 'delete',
      path: '/v1/social/hashtags/{tag}/follow',
      summary: 'Dejar de seguir una etiqueta',
      response: HashtagInfoSchema,
    },
    {
      method: 'get',
      path: '/v1/social/activity',
      summary: 'Actividad: solicitudes, me gusta, comentarios, menciones y seguidores',
      response: ActivitySchema,
    },
    {
      method: 'post',
      path: '/v1/social/stories',
      summary: 'Publicar una historia de 24 horas',
      body: StoryCreateSchema,
      response: StorySchema,
    },
    {
      method: 'get',
      path: '/v1/social/stories/tray',
      summary: 'Fila de historias del feed',
      response: StoryTraySchema,
    },
    {
      method: 'get',
      path: '/v1/social/stories/mine',
      summary: 'Historias propias, también caducadas',
      response: StoryListSchema,
    },
    {
      method: 'get',
      path: '/v1/social/profiles/{accountId}/stories',
      summary: 'Historias activas de un perfil',
      response: StoryListSchema,
    },
    {
      method: 'get',
      path: '/v1/social/stories/{id}',
      summary: 'Ver una historia',
      response: StorySchema,
    },
    { method: 'post', path: '/v1/social/stories/{id}/view', summary: 'Marcar como vista' },
    {
      method: 'post',
      path: '/v1/social/stories/{id}/poll',
      summary: 'Votar en la encuesta',
      body: PollVoteSchema,
      response: StorySchema,
    },
    {
      method: 'post',
      path: '/v1/social/stories/{id}/answers',
      summary: 'Responder a la pregunta',
      body: StoryAnswerSchema,
    },
    {
      method: 'get',
      path: '/v1/social/stories/{id}/insights',
      summary: 'Vistas, votos y respuestas de una historia propia',
      response: StoryInsightsSchema,
    },
    { method: 'delete', path: '/v1/social/stories/{id}', summary: 'Borrar una historia propia' },
    {
      method: 'get',
      path: '/v1/social/profiles/{accountId}/highlights',
      summary: 'Destacadas de un perfil',
      response: HighlightListSchema,
    },
    {
      method: 'get',
      path: '/v1/social/highlights/{id}',
      summary: 'Ver una destacada',
      response: HighlightDetailSchema,
    },
    {
      method: 'post',
      path: '/v1/social/highlights',
      summary: 'Crear una destacada',
      body: HighlightSaveSchema,
      response: HighlightDetailSchema,
    },
    {
      method: 'put',
      path: '/v1/social/highlights/{id}',
      summary: 'Editar una destacada propia',
      body: HighlightSaveSchema,
      response: HighlightDetailSchema,
    },
    { method: 'delete', path: '/v1/social/highlights/{id}', summary: 'Borrar una destacada' },
  ] satisfies Omit<Route, 'auth'>[]
).map((route) => ({ ...route, auth: true }));

const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });

function register(registry: OpenAPIRegistry, route: Route) {
  const error = { description: 'Error', ...json(ErrorResponseSchema) };
  registry.registerPath({
    method: route.method,
    path: route.path,
    summary: route.summary,
    security: route.auth ? [{ bearer: [] }] : [],
    request: route.body ? { body: json(route.body) } : undefined,
    responses: {
      ...(route.response
        ? { 200: { description: 'OK', ...json(route.response) } }
        : { 204: { description: 'Hecho' } }),
      400: error,
      401: error,
      429: error,
    },
  });
}

/** Documento OpenAPI generado desde los esquemas de packages/contracts. */
export function buildOpenApi() {
  const registry = new OpenAPIRegistry();
  const error = { content: { 'application/json': { schema: ErrorResponseSchema } } };
  registry.registerPath({
    method: 'get',
    path: '/v1/health',
    summary: 'Comprobación de vida',
    responses: {
      200: { description: 'OK', content: { 'application/json': { schema: HealthResponseSchema } } },
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/v1/flags/pillars',
    summary: 'Pilares activos para el contexto actual (TRV-18)',
    responses: {
      200: {
        description: 'OK',
        content: { 'application/json': { schema: EnabledPillarsResponseSchema } },
      },
      429: { description: 'Demasiadas peticiones', ...error },
    },
  });
  registry.registerComponent('securitySchemes', 'bearer', { type: 'http', scheme: 'bearer' });
  [...IDENTITY_ROUTES, ...MESSAGING_ROUTES, ...SOCIAL_ROUTES].forEach((route) =>
    register(registry, route),
  );
  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: { title: 'LUMEN API', version: '0.0.0' },
    servers: [{ url: 'http://localhost:3000' }],
  });
}

if (require.main === module) {
  const out = join(__dirname, '../../../docs/api');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'openapi.json'), `${JSON.stringify(buildOpenApi(), null, 2)}\n`);
  process.stdout.write('docs/api/openapi.json generado\n');
}
