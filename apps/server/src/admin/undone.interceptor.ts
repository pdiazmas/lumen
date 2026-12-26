import type { StaffPrincipal } from '@lumen/staff';
import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { catchError, type Observable } from 'rxjs';
import { AdminAccess } from './access';

/** Lo que se anota antes de hacerlo y luego falla lleva una segunda línea que lo dice (SOP-10). */
@Injectable()
export class UndoneInterceptor implements NestInterceptor {
  constructor(private readonly access: AdminAccess) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const { staff } = ctx.switchToHttp().getRequest<{ staff?: StaffPrincipal }>();
    return next.handle().pipe(
      catchError(async (error: unknown) => {
        // Si esta línea tampoco sale, manda el fallo de verdad.
        if (staff) await this.access.undone(staff).catch(() => undefined);
        throw error;
      }),
    );
  }
}
