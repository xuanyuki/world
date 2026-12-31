"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs"), vm = require("node:vm"), path = require("node:path");
const html = fs.readFileSync(path.join(__dirname, "../web/standalone-system.html"), "utf8");
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
new vm.Script(script);
const values = script.slice(script.indexOf("const valid="), script.indexOf("const ranges="));
const series = script.slice(script.indexOf("function series("), script.indexOf("function node("));
const download = script.slice(script.indexOf("$('export').onclick"), script.indexOf("new ResizeObserver("));
const save = {}, link = {click(){this.clicked=true}};
let exported;
const env = {
  $:id=>{assert.equal(id,"export");return save},
  document:{createElement:tag=>{assert.equal(tag,"a");return link}},
  URL:{createObjectURL:blob=>{exported=blob;return "blob:export"}},
  Blob, setTimeout:()=>{}, seconds:3600
};
vm.runInNewContext(values+series+download,env);
assert.equal(env.format(1,0),"0%");
assert.equal(env.format(2,1536),"1.5 GiB");
assert.equal(env.format(6,1024*2048),"2 MiB/s");
assert.equal(env.format(5,1),"已连接");
assert.equal(env.format(6,null),"—");
const rows=Array.from({length:1441},(_,i)=>[i*60,i===1440?null:i,...Array(19).fill(null)]);
for(const [span,n] of [[3600,60],[21600,360],[86400,1440]]){
  const trace=env.series(rows,1,span);
  assert.equal(trace.data.length,n);
  assert.equal(trace.count,n-1);
  assert.equal(trace.high,1439);
  assert.equal(trace.low,1441-n);
  assert.equal(trace.avg,(trace.low+trace.high)/2);
}
assert.equal(env.series([],1,3600).avg,null);
assert.equal(env.series([[1,2],[3,null],[61,6]],1,60).avg,4);
env.records=[rows[0],rows.at(-1)];
save.onclick();
assert.ok(link.clicked);
assert.match(link.download,/3600s_19700102080000\.csv$/);
exported.text().then(csv=>{
  const data=csv.split("\r\n").map(s=>s.split(","));
  assert.equal(data.length,3);
  assert.ok(data.every(r=>r.length===21));
  assert.equal(data[1][0],"1970-01-01 08:00:00");
  assert.equal(data[1][1],"0");
  assert.equal(data[2][1],"");
  console.log("System chart windows, missing values and export passed.");
}).catch(error=>{console.error(error);process.exitCode=1});
