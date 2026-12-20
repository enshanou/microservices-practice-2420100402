import { createServer } from 'node:http';
import { performance } from 'node:perf_hooks';

const labelRoutes = ['/api/health', '/api/auth', '/api/users', '/api/courses', '/api/tasks',
  '/api/notifications', '/api/statistics'];
const durations = new Map();

export function observe(incoming, response) {
  const start = performance.now();
  const path = incoming.url.split('?', 1)[0];
  const route = labelRoutes.find(prefix => path === prefix || path.startsWith(prefix + '/')) ?? 'other';
  const method = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].includes(incoming.method) ? incoming.method : 'OTHER';
  let recorded = false;
  const record = () => {
    if (recorded) return;
    recorded = true;
    const status = response.writableFinished ? response.statusCode : 499;
    const labels = 'method="' + method + '",uri="' + route + '",status="' + status + '"';
    const entry = durations.get(labels) ?? { count: 0, seconds: 0 };
    entry.count++;
    entry.seconds += (performance.now() - start) / 1000;
    durations.set(labels, entry);
  };
  response.on('finish', record);
  response.on('close', record);
}

export function startMetrics(port) {
  if (!port) return;
  createServer((req, res) => {
    if (req.method !== 'GET' || req.url !== '/metrics') {
      res.writeHead(404).end();
      return;
    }
    const lines = [
      '# HELP http_server_requests_seconds HTTP request duration',
      '# TYPE http_server_requests_seconds summary'
    ];
    for (const [labels, { count, seconds }] of durations) {
      lines.push('http_server_requests_seconds_count{' + labels + '} ' + count);
      lines.push('http_server_requests_seconds_sum{' + labels + '} ' + seconds);
    }
    res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4; charset=utf-8' });
    res.end(lines.join('\n') + '\n');
  }).listen(port, '0.0.0.0');
}
