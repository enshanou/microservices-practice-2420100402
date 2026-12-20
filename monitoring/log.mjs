import {createServer} from 'node:http';
createServer(async(req,res)=>{
  if(req.method!=='POST'||req.url!=='/events')return res.writeHead(404).end();
  let body='';
  try {
    for await(const part of req){body+=part;if(body.length>262144)return res.writeHead(413).end()}
    for(const {status,labels,annotations} of JSON.parse(body).alerts)
      console.log(JSON.stringify({at:new Date().toISOString(),status,rule:labels.alertname,instance:labels.instance,message:annotations.summary}));
    res.writeHead(204).end();
  } catch {res.writeHead(400).end()}
}).listen(8080);
