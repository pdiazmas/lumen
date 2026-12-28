import { createServer, type Server } from 'node:http';
import type { NextFunction, Request, Response } from 'express';
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from '@prometheus-io/client';

/**
 * Métricas por pilar (NFR-12) en formato Prometheus: duración y resultado de cada petición, con el
 * área (social, citas o núcleo) como única etiqueta de ruta para no disparar la cardinalidad. Nada
 * de personas ni de contenido: ni rutas con identificadores, ni cuentas, ni IP.
 */
export const metricsRegistry = new Registry();
collectDefaultMetrics({ register: metricsRegistry });

const PILLAR_PREFIXES = new Set(['social', 'citas', 'banco', 'trabajo', 'comida', 'tienda']);

const duration = new Histogram({
  name: 'lumen_http_request_duration_seconds',
  help: 'Duración de las peticiones HTTP por área',
  labelNames: ['area', 'method', 'status'] as const,
  buckets: [0.01, 0.025, 0.05, 0.1, 0.2, 0.3, 0.5, 1, 2.5],
  registers: [metricsRegistry],
});

const errors = new Counter({
  name: 'lumen_http_server_errors_total',
  help: 'Respuestas 5xx por área',
  labelNames: ['area'] as const,
  registers: [metricsRegistry],
});

/** Tareas de fondo que han fallado: devoluciones, pagos programados, borrados por plazo… */
export const failedTasks = new Counter({
  name: 'lumen_tasks_failed_total',
  help: 'Tareas de fondo fallidas',
  labelNames: ['task'] as const,
  registers: [metricsRegistry],
});

/** Una tarea atascada no falla: se nota en que lleva horas sin acabar bien. */
export const lastTaskSuccess = new Gauge({
  name: 'lumen_task_last_success_seconds',
  help: 'Última vez que cada tarea de fondo acabó bien',
  labelNames: ['task'] as const,
  registers: [metricsRegistry],
});

/** Uno si la última pasada falló: al contrario que el contador, sobrevive a los reinicios. */
export const taskFailing = new Gauge({
  name: 'lumen_task_failing',
  help: 'Tareas de fondo cuya última pasada ha fallado',
  labelNames: ['task'] as const,
  registers: [metricsRegistry],
});

/** Códigos y avisos por correo y SMS: si no salen, no entra nadie nuevo. */
export const sentMessages = new Counter({
  name: 'lumen_messages_total',
  help: 'Correos y SMS entregados al proveedor o rechazados por él',
  labelNames: ['channel', 'result'] as const,
  registers: [metricsRegistry],
});

/** Canales en directo abiertos por dispositivos identificados. */
export const openStreams = new Gauge({
  name: 'lumen_stream_connections',
  help: 'Canales de avisos en directo abiertos',
  registers: [metricsRegistry],
});

/** `/v1/social/feed` → social; todo lo que no es de un pilar es del núcleo. */
export function areaOf(path: string): string {
  const segment = path.split('/')[2] ?? '';
  return PILLAR_PREFIXES.has(segment) ? segment : 'nucleo';
}

export function metricsMiddleware(req: Request, res: Response, next: NextFunction) {
  const end = duration.startTimer();
  // `close` salta siempre; `finish`, no si quien pide se cansa de esperar.
  res.on('close', () => {
    const area = areaOf(req.path);
    const status = res.writableFinished ? `${Math.floor(res.statusCode / 100)}xx` : 'cortada';
    end({ area, method: req.method, status });
    if (res.statusCode >= 500) errors.inc({ area });
  });
  next();
}

/**
 * Las métricas se sirven en un puerto aparte que solo ve la red interna (METRICS_PORT), nunca en el
 * de la API pública.
 */
export function startMetricsServer(port: number, host: string): Server {
  return createServer((req, res) => {
    if (req.method !== 'GET' || req.url !== '/metrics') {
      res.writeHead(404).end();
      return;
    }
    void metricsRegistry.metrics().then((body) => {
      res.writeHead(200, { 'Content-Type': metricsRegistry.contentType }).end(body);
    });
  }).listen(port, host);
}
