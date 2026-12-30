import test from "node:test";
import assert from "node:assert/strict";
import { gzipSync, gunzipSync } from "node:zlib";
import { isOwnedProject, decodeProject, encodeProject, checkArchive } from "../../src/sync/task-project.js";

const id="bp-task-" + "0".repeat(28);
const gzip=text=>gzipSync(text).toString("base64");
function fixture() {
  const payload={taskBoardId:id,activeLayoutId:id,layouts:{[id]:{id}},containers:{},
    items:{a:{id:"a",origin:{number:24},links:["https://example.invalid/"]}}};
  return {id,payload,visibility:"private",sourceType:"user",role:"owner",tags:["bike-packing:private-tasks-v1"],
    ownerId:"work",isDefault:false};
}
test("a project must be a dedicated tagged private list of its current owner",async()=>{
  const data=fixture();
  assert.ok(isOwnedProject(data,"work"));
  for (const change of [{ownerId:"other"},{isDefault:true},{role:"editor"},{visibility:"public"},
    {id:"trip"},{tags:[]},{sourceType:"template"}]) {
    await assert.rejects(decodeProject({...data,...change},id,"work"));
  }
  data.payload.layouts.other={id:"other"};
  await assert.rejects(decodeProject(data,id,"work"));
});
test("MCP gzip rows reopen intact, including Unicode, blank lines, comments, links and numbers",async()=>{
  const data=fixture();
  const note="Строка 📌\n\n".repeat(900);
  const comments=[{text:"Обсуждение",author:"X",id:"101"}];
  data.payload.taskTextGzip=gzip(JSON.stringify([["a",note,comments]]));
  const decoded=await decodeProject(data,id,"work");
  assert.ok(data.payload.taskTextGzip);
  assert.deepEqual(decoded.payload.items.a,{...data.payload.items.a,note,comments});
  for(let i=0;i<60;i++) decoded.payload.items["n"+i]={id:"n"+i,note,comments};
  const saved=await encodeProject(decoded.payload,id);
  const rows=JSON.parse(gunzipSync(Buffer.from(saved.taskTextGzip,"base64")));
  assert.deepEqual(rows[0],["a",note,comments]);
  assert.equal(rows.length,61);
  assert.deepEqual((await decodeProject({...data,payload:saved},id,"work")).payload,decoded.payload);
  assert.equal(saved.items.a.note,undefined);
});
test("archived cards keep their text, placement and completion on a browser save",()=>{
  const {payload}=fixture();
  payload.items.a.origin.archived=true;
  payload.items.a.note="Archive";
  payload.layouts[id].arrangement={items:{a:"x"},packedItems:{a:true},containers:{x:{itemIds:["a"]}}};
  const next=structuredClone(payload);
  next.items.a.categories=[];
  checkArchive(payload,next,id);
  next.items.a.note="changed";
  assert.throws(()=>checkArchive(payload,next,id));
  next.items.a.note="Archive";
  next.layouts[id].arrangement.packedItems={};
  assert.throws(()=>checkArchive(payload,next,id));
  delete next.items.a;
  assert.throws(()=>checkArchive(payload,next,id));
});
test("legacy per-card notes open, corrupt or ambiguous text is never merged",async()=>{
  const data=fixture();
  data.payload.items.a.taskNoteGzip=gzip("Первая версия");
  assert.equal((await decodeProject(data,id,"work")).payload.items.a.note,"Первая версия");
  data.payload.items.a.taskNoteGzip=gzip("a".repeat(300000));
  await assert.rejects(decodeProject(data,id,"work"));
  delete data.payload.items.a.taskNoteGzip;
  for (const block of ["!",gzip("x".repeat(2100000)),gzip(JSON.stringify([["missing","",[]]])),
      gzip(JSON.stringify([["a","",[]],["a","",[]]])),gzip(JSON.stringify([["a","",[{}]]]))]) {
    data.payload.taskTextGzip=block;
    await assert.rejects(decodeProject(data,id,"work"));
  }
  data.payload.taskTextGzip=gzip(JSON.stringify([["a","",[]]]));
  data.payload.items.a.note="duplicate";
  await assert.rejects(decodeProject(data,id,"work"));
  delete data.payload.taskTextGzip;
  data.payload.items.a.note="x".repeat(65537);
  await assert.rejects(encodeProject(data.payload,id));
});
