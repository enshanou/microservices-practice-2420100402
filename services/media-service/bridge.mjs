// Only the host worker can call the internal task lease endpoints.
import {createServer, request} from 'node:http';
import {timingSafeEqual} from 'node:crypto';
import {pipeline} from 'node:stream';
const token = Buffer.from(process.env.VIDEO_WORKER_TOKEN || '');
if (token.length < 32) throw Error('Missing worker credential');
let last = 0, metrics = '';
const route = /^\/api\/tasks\/video\/(claim|[0-9a-f-]{36}\/(file|source-file|heartbeat|transcript|failure))$/;
createServer(async (req,res)=>{
  const end = (code,body='')=>{res.writeHead(code,{'Content-Type':'text/plain; version=0.0.4; charset=utf-8'});res.end(body)};
  if (req.url==='/metrics' && req.method==='GET') {
    return Date.now()-last < 25000 ? end(200,metrics) : end(503,'media worker offline');
  }
  const provided=Buffer.from(req.headers['x-video-worker-token']||'');
  if (provided.length!==token.length || !timingSafeEqual(token,provided)) return end(403);
  if(req.url==='/snapshot' && req.method==='POST'){
    let body='';
    try{for await(const chunk of req){body+=chunk;if(body.length>16384)return end(413)}}catch{return end(400)}
    if(!body.trim() || body.trim().split('\n').some(line=>!/^courselens_media_[a-z_]+ [0-9.]+$/.test(line)))return end(400);
    metrics=body;last=Date.now();return end(204);
  }
  const path=route.exec(req.url);
  if(!path || req.method!==(path[2]==='file'?'GET':'POST'))return end(404);
  const upstream=request({hostname:'task-service',port:8080,path:req.url,method:req.method,
    headers:{...req.headers,host:'task-service:8080'},timeout:125000},r=>{
    res.writeHead(r.statusCode,r.headers);pipeline(r,res,()=>{});
  });
  upstream.on('timeout',()=>upstream.destroy());
  upstream.on('error',()=>res.headersSent?res.destroy():end(502));
  req.on('aborted',()=>upstream.destroy());
  req.pipe(upstream);
}).listen(8080);
