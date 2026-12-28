import {
  applyDecorators,
  CanActivate,
  Controller,
  createParamDecorator,
  ExecutionContext,
  Inject,
  Injectable,
  SetMetadata,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { LumenError, type StaffPermission } from '@lumen/contracts';
import { assertPermission, type Staff, type StaffPrincipal } from '@lumen/staff';
import type { Request } from 'express';
import { Public } from '../security/decorators';
import { STAFF } from '../moderation/tokens';
import { UndoneInterceptor } from './undone.interceptor';

const STAFF_PERMISSION = 'lumen:staff-permission';
type StaffRequest = Request & { staff?: StaffPrincipal };

/**
 * Sesión del personal (SEC-21): token propio del panel, nunca el de una cuenta de usuario, y la
 * función del miembro tiene que incluir el permiso de la ruta.
 */
@Injectable()
export class StaffGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(STAFF) private readonly staff: Staff,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<StaffRequest>();
    const match = /^Bearer ([A-Za-z0-9._~+/-]{16,512}=*)$/.exec(req.headers.authorization ?? '');
    const principal = match ? await this.staff.sessions.authenticate(match[1]!) : null;
    if (!principal) throw new LumenError('UNAUTHENTICATED');
    const permission = this.reflector.getAllAndOverride<StaffPermission | null>(STAFF_PERMISSION, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (permission) assertPermission(principal, permission);
    req.staff = principal;
    return true;
  }
}

/**
 * Rutas del panel interno en `v1/admin/<path>`. No usan la sesión de usuario (por eso `Public`),
 * sino la del personal, con el permiso indicado.
 */
export const AdminRoutes = (path: string, permission?: StaffPermission) =>
  applyDecorators(
    Controller(`v1/admin/${path}`),
    Public(),
    SetMetadata(STAFF_PERMISSION, permission ?? null),
    UseGuards(StaffGuard),
    UseInterceptors(UndoneInterceptor),
  );

/** Permiso propio de una ruta en vez del del controlador; `null` vale para cualquier rol. */
export const RequiresStaff = (permission: StaffPermission | null) =>
  SetMetadata(STAFF_PERMISSION, permission);

export const CurrentStaff = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): StaffPrincipal => {
    const staff = ctx.switchToHttp().getRequest<StaffRequest>().staff;
    if (!staff) throw new LumenError('UNAUTHENTICATED');
    return staff;
  },
);

/** Token del panel de la petición, para cerrar la sesión. */
export const staffToken = (req: Request) =>
  /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '';
