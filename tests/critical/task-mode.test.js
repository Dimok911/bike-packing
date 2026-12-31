import test from "node:test";
import assert from "node:assert/strict";
import { createTaskAccess, matchesTaskAccount } from "../../src/auth/task-access.js";
import { TASK_LAYOUT_ID, isTaskLayout, preserveClosedColumns, taskSearchRecord } from "../../src/state/task-layout.js";
import { taskArchive, archiveMatches } from "../../src/ui/task-archive.js";
import { taskDetails, taskView } from "../../src/ui/task-mode.js";

test("closing a column keeps its position and cards out of visible placement changes", () => {
  const original = Object.freeze(["a","b","c","d"]);
  const closed = {origin:{archived:true}};
  const containers = {a:{},b:closed,c:{},d:closed};
  assert.deepEqual(preserveClosedColumns(original,["c","a"],containers),["c","b","a","d"]);
  assert.deepEqual(preserveClosedColumns(original,["c","a","x"],containers),["c","b","a","d","x"]);
});

test("archive reads only the current board, including archived cards in active columns", () => {
  const arrangement = {rootContainerIds:["a","b"],containers:{
    a:{itemIds:["1","2","foreign"]},b:{itemIds:["3"]}},items:{1:"a",2:"a",3:"b"}};
  const state = {activeLayoutId:"work",layouts:{work:{arrangement},other:{arrangement}},
    containers:{a:{},b:{origin:{archived:true}}},items:{
      1:{name:"✅ 052 · Name",origin:{archived:true,number:123}},2:{name:"Active"},
      3:{name:"VID-010 · Video",origin:{archived:true}},foreign:{origin:{archived:true}}}};
  const before = structuredClone(state);
  assert.equal(taskArchive(state,"other"),null);
  const {groups,cards} = taskArchive(state,"work");
  assert.deepEqual(groups.map(g=>[g.closed,g.count]),[[false,1],[true,1]]);
  assert.ok(archiveMatches(cards[0],"№52") && archiveMatches(cards[0],"#123"));
  assert.ok(archiveMatches(cards[1],"10") && !archiveMatches(cards[1],"1"));
  assert.deepEqual(state,before);
});

test("task publication is opt-in for unset cards and independent of completion", () => {
  const item = { id: "card", name: "Example", publication: "unpublished", done: true };
  assert.equal(taskDetails(item, false, false), "");
  assert.equal(taskDetails({id:"new",name:"New"}, true, false), "");
  const numbered = taskDetails({...item, origin: {number: 30}, note: "Keep me"}, false, false);
  assert.match(numbered, /#30/);
  assert.match(numbered, /Keep me/);
  assert.doesNotMatch(numbered, /task-stage|Не опубликовано/);
  assert.match(taskDetails({...item, publication:"pending"}, false, false), /value="pending" selected>Ожидает публикации/);
  assert.match(taskDetails({...item, publication:"published",done:false}, true, true), /disabled>.*value="published" selected>Published/);
  try {
    taskView.showAllStages = true;
    assert.match(taskDetails(item, false, false), /value="unpublished" selected>Без отметки/);
    assert.equal(taskDetails(item, true, true), "");
    assert.equal(item.publication, "unpublished");
  } finally {
    taskView.showAllStages = false;
  }
});
import { moveItemInLayoutArrangement, createGroupFromItemsInState } from "../../src/state/layout-ops.js";

const owner = {id:"worker",email:"worker@example.invalid"};
const other = {id:"personal",email:"other@example.invalid"};
const session = {id:"verified"};
const code = "x".repeat(43);

test("only the current eligible work account can request a code, and only on demand", async () => {
  let calls = 0, actual = other;
  const gate = createTaskAccess({
    current:()=>owner, match:user=>user.id===owner.id,
    apiFetch:async (path,options)=>{
      if (path==="/auth/me") return {user:actual,session};
      assert.equal(path,"/auth/request-magic-link");
      assert.equal(JSON.parse(options.body).email,owner.email);
      calls++;
    }
  });
  assert.equal(await matchesTaskAccount(other),false);
  await assert.rejects(gate.send(owner,"ru"));
  actual = owner;
  await gate.check(owner);
  assert.equal(calls,0);
  await gate.send(owner,"ru");
  assert.equal(calls,1);
});

test("reject an invalid code, a different principal, missing session or changed account",async()=>{
  let current = owner, result, confirmations=0;
  const gate = createTaskAccess({
    current:()=>current, match:()=>true, apiFetch:async()=>({user:owner,session}),
    confirm:async()=>{confirmations++;return result;}
  });
  await assert.rejects(gate.verify(owner,"short"));
  assert.equal(confirmations,0);
  for (const payload of [{ok:true,user:other,session},{ok:true,user:owner},{ok:false,user:owner,session}]) {
    result={status:200,payload};
    await assert.rejects(gate.verify(owner,code));
  }
  result={status:200,payload:{ok:true,user:owner,session}};
  current=other;
  await assert.rejects(gate.verify(owner,code));
  current=owner;
  await gate.verify(owner,code);
});

test("card metadata is searchable and escaped, missing notes have no placeholder",()=>{
  const item={id:"test",name:"<name>",note:"<script>",origin:{number:24},comments:[{text:"<svg>"}]};
  assert.match(taskSearchRecord(item).note,/#24 <svg>/);
  assert.doesNotMatch(taskDetails(item,false,false),/<script>|<svg>|<name>/);
  assert.doesNotMatch(taskDetails({...item,note:" "},true,true),/class="task-note"/);
  assert.equal(isTaskLayout("work-tasks-other"),false);
});

test("moving and grouping completed cards retains marks, ordinary packing keeps original rules",()=>{
  for(const id of [TASK_LAYOUT_ID,"trip"]) {
    const placement = key=>({itemIds:[key],order:[{type:"item",id:key}],childIds:[]});
    const layout = {id,arrangement:{items:{one:"a",two:"b"},packedItems:{one:true,two:true},
      containers:{a:placement("one"),b:placement("two")}}};
    const state = {layouts:{[id]:layout},items:{one:{},two:{}},containers:{a:{},b:{}},collapsedContainers:{}};
    assert.equal(moveItemInLayoutArrangement(state,layout,"one","b"),true);
    assert.equal(!!layout.arrangement.packedItems.one,id===TASK_LAYOUT_ID);
    assert.ok(createGroupFromItemsInState(state,id,"one","two",{groupId:"group"}));
    assert.deepEqual(layout.arrangement.packedItems,id===TASK_LAYOUT_ID?{one:true,two:true}:{});
  }
});
