import { discoverCourse } from './course-discovery.mjs';

const uuid = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
const validId = new RegExp('^' + uuid + '$');
const courseRoute = new RegExp('^/api/courses/(' + uuid + ')(?:/transcript)?$');
const taskRoute = new RegExp('^/api/tasks/(?:notes/|video/)?(' + uuid
  + ')(?:/(?:cancel|status|mind-map|regenerate|retry|explain|media))?$');
const collectionRoute = new RegExp('^/api/tasks/video/collections/(' + uuid + ')/(?:stop|episodes/[0-9]+/retry)$');
const uploadRoute = new RegExp('^/api/tasks/video/upload/(' + uuid + ')$');
const userRoute = new RegExp('^/api/users/(' + uuid + ')$');
const lists = new Set(['/api/courses', '/api/courses/transcripts', '/api/tasks', '/api/tasks/notes',
  '/api/tasks/video', '/api/tasks/video/collections']);
const creates = new Set(['/api/courses', '/api/tasks', '/api/tasks/notes', '/api/tasks/video/link',
  '/api/tasks/video/collections']);

export class AccessError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function fetchJson(target, path, headers = {}) {
  if (!target) throw new AccessError(503, 'Service instance unavailable');
  const response = await fetch(new URL(path, target), {
    headers, redirect: 'error', signal: AbortSignal.timeout(5000)
  });
  if (!response.ok) throw new AccessError(response.status === 404 ? 404 : 503, 'Could not read associated resource');
  return response.json();
}

export async function authorizeFinal(incoming, claims, target, userService, taskService) {
  const { method, url } = incoming;
  const path = url.split('?', 1)[0];
  const headers = { 'x-auth-user': claims.sub, 'x-auth-role': claims.role };
  const identity = await fetchJson(userService, '/api/auth/me', headers);
  if (!validId.test(identity.userId) || identity.username !== claims.sub || identity.role !== claims.role) {
    throw new AccessError(403, 'Business identity unavailable');
  }
  const userId = identity.userId;
  const courseInstance = async () => target instanceof URL && path.startsWith('/api/courses') ? target : discoverCourse();
  const get = async p => fetchJson(p.startsWith('/api/courses') ? await courseInstance() : taskService, p, headers);
  const own = async courseId => {
    if (typeof courseId !== 'string' || !validId.test(courseId)
        || (await get('/api/courses/' + courseId)).ownerId !== userId) {
      throw new AccessError(404, 'Course or learning material does not exist');
    }
  };
  const result = { userId };
  if (path === '/api/auth/me') return { ...result, data: identity };
  if (path.startsWith('/api/notifications')) {
    const notificationPath = new RegExp('^/api/notifications/' + uuid + '/read$');
    if ((method === 'GET' && ['/api/notifications','/api/notifications/unread'].includes(path))
        || (method === 'PATCH' && (path === '/api/notifications/read-all' || notificationPath.test(path)))) return result;
    throw new AccessError(404, 'Route not found');
  }
  if (path === '/api/statistics' && method === 'GET') return result;
  if (path.startsWith('/api/health/') && method === 'GET') return {
    ...result, data: await fetchJson(target, '/actuator/health')
  };
  if (method === 'GET' && path === '/api/users') {
    return { ...result, data: [{ id: userId, displayName: identity.displayName }] };
  }
  const user = path.match(userRoute);
  if (method === 'GET' && user?.[1] === userId) return result;
  if (method === 'GET' && lists.has(path)) {
    const courses = (await get('/api/courses')).filter(row => row.ownerId === userId);
    if (path === '/api/courses') return { ...result, data: courses };
    const owned = new Set(courses.map(row => row.id));
    const rows = await get(path);
    if (path === '/api/tasks/notes' || path === '/api/tasks/video') {
      const tasks = new Set((await get('/api/tasks')).filter(row => owned.has(row.courseId)).map(row => row.id));
      return { ...result, data: rows.filter(row => tasks.has(row.taskId)) };
    }
    return { ...result, data: rows.filter(row => owned.has(row.courseId)) };
  }
  if (method === 'GET' && ['/api/tasks/notes/config', '/api/tasks/video/config'].includes(path)) return result;
  if (method === 'POST' && path === '/api/tasks/video/preview') return result;
  if (method === 'POST' && creates.has(path)) {
    let size = 0;
    const chunks = [];
    for await (const chunk of incoming) {
      size += chunk.length;
      if (size <= 16384) chunks.push(chunk);
    }
    if (size > 16384) throw new AccessError(413, 'Request body too large');
    const body = Buffer.concat(chunks);
    let object;
    try { object = JSON.parse(body); } catch { throw new AccessError(400, 'JSON body required'); }
    if (path !== '/api/courses') await own(object?.courseId);
    else if (object?.ownerId !== userId) throw new AccessError(403, 'Course must belong to the signed-in user');
    return { ...result, body };
  }
  const course = path.match(courseRoute) || path.match(uploadRoute);
  if (course) {
    await own(course[1]);
    return result;
  }
  const task = path.match(taskRoute);
  if (task) {
    await own((await get('/api/tasks/' + task[1])).courseId);
    return result;
  }
  const collection = path.match(collectionRoute);
  if (collection) {
    const row = (await get('/api/tasks/video/collections')).find(item => item.id === collection[1]);
    await own(row?.courseId);
    return result;
  }
  throw new AccessError(404, 'Route not found');
}
