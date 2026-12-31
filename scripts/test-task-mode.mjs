import { chromium } from "playwright";
import { gzipSync, gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { TASK_LAYOUT_ID } from "../src/state/task-layout.js";

// Test the built release with no network. Replace only the UI account selector
// in the work fixture, never in the published files or the negative test.
const base = "https://vniipo-help.ru/bike-packing/";
const hash = text => createHash("sha256").update(text).digest("hex");
const selector = readFileSync("src/auth/task-access.js","utf8").match(/const workSelector = "([a-f0-9]{64})"/)[1];
const files = Object.fromEntries(["app.js","styles.css","index.html"].map(name =>
  [name,readFileSync("www/vniipo-help.ru/bike-packing/"+name,"utf8")]));
assert.ok(files["app.js"].includes(selector));
const token = "z".repeat(43);
async function run(browser,work,mobile) {
  const page = await browser.newPage({ locale:mobile?"ru-RU":"en-US", serviceWorkers:"block",
    viewport: mobile ? {width:390,height:844} : {width:1440,height:940}, isMobile:mobile, hasTouch:mobile });
  page.setDefaultTimeout(process.argv.includes("--projects") ? 20000 : 5000);
  const errors = [];
  page.on("pageerror",err=>{errors.push(err.message);console.log(err.message,err.stack?.slice(0,320));});
  const user = {id:"test-user",email:(work?"worker":"personal")+"@example.invalid"};
  const auth = {ok:true,user,session:{id:"test-session",expiresAt:"2099-01-01T00:00:00Z"}};
  const id = TASK_LAYOUT_ID;
  const roots = ["todo","doing","done"];
  const layout = {id,name:"Demo-packing",rootContainerIds:roots,arrangement:{
    rootContainerIds:roots,items:{card:"doing",empty:"todo"},itemQuantities:{card:1,empty:1},packedItems:{},
    itemQuantityMigrationVersion:3,containers:Object.fromEntries(roots.map((key,i)=>{
      const itemIds = [["empty"],["card"],[]][i];
      return [key,{parentId:"",childIds:[],itemIds,order:itemIds.map(id=>({type:"item",id}))}];
    }))
  }};
  const payload = {items:{card:{id:"card",name:"Проверить подключение MCP",quantity:1,weight:0,
    note:"Первая строка\nВторая строка\nТретья строка\nЧетвёртая строка",publication:"unpublished",
    comments:[{text:"Feedback"}],origin:{number:125}},empty:{id:"empty",name:"Другой пример",quantity:1,weight:0}},
    containers:Object.fromEntries(roots.map((key,i)=>[key,{id:key,name:["К выполнению","В работе","Готово"][i],weight:0}])),
    locations:[],categories:[],layouts:{[id]:layout},activeLayoutId:id};
  const record = {id:"demo-list",title:"Test",visibility:"private",payload};
  const live = process.argv.includes("--live");
  const projects = process.argv.includes("--projects");
  const pushed = projects && process.argv.includes("--push");
  const projectId = "bp-task-" + "b".repeat(28);
  const meta = {id:projectId,title:"VDOC",isDefault:false,sourceType:"user",role:"owner",visibility:"private",
    ownerId:user.id,tags:["bike-packing:private-tasks-v1"]};
  const invalid = {...meta,id:"bp-task-"+"a".repeat(28),ownerId:"another",title:"Other"};
  const noteText = "Описание ".repeat(910) + "Конец длинной заметки";
  let project, projectReads=0, projectPuts=0, revoked=false;
  const extra = {...meta,id:"bp-task-"+"c".repeat(28),title:"New project"};
  let catalog = [invalid,meta,record], projectSocket, catalogReads=0;
  if (projects) {
    const data = structuredClone(payload);
    const board = data.layouts[id];
    delete data.layouts[id];
    data.activeLayoutId = data.taskBoardId = board.id = projectId;
    board.name = meta.title;
    data.layouts[projectId] = board;
    const history = ["closed1","closed2","closed3"];
    board.rootContainerIds = [...roots,...history];
    board.arrangement.rootContainerIds = [...board.rootContainerIds];
    for (const key of history) {
      data.containers[key]={id:key,name:"History "+key,weight:0,origin:{archived:true}};
      board.arrangement.containers[key]={parentId:"",childIds:[],itemIds:[],order:[]};
    }
    const rows = [];
    for(let i=0; i<284; i++) {
      const key = i===0 ? "card" : i===1 ? "empty" : "fixture-"+i;
      if (i>=2) {
        const a = board.arrangement;
        const dest = i<198 ? "todo" : i<202 ? "closed1" : i<281 ? "closed2" : "closed3";
        a.items[key]=dest; a.itemQuantities[key]=1;
        a.containers[dest].itemIds.push(key);
        a.containers[dest].order.push({type:"item",id:key});
      }
      data.items[key]={id:key,name:"Project item "+i,quantity:1,weight:0,
        origin:{number:i+1,archived:i>=197},publication:"unpublished",links:["https://example.invalid/"+i]};
      rows.push([key,i ? "Текст ".repeat(387) : noteText,i<268 ? [{text:"Comment "+i}] : []]);
    }
    data.items["fixture-197"].name="PR №991 · Archived <test>";
    data.items["fixture-197"].links.push("javascript:void(0)");
    rows[197][2][0].text="Needle <b>example</b>";
    rows[283][1]+="End of history";
    data.taskTextGzip = gzipSync(JSON.stringify(rows)).toString("base64");
    project = {...meta,stateRevision:7,updatedAt:new Date().toISOString(),payload:data};
  }
  let socket, loads = 0, subscriptions = 0, polls = 0;
  if (live) Object.assign(record,{stateRevision:1,updatedAt:new Date().toISOString()});
  await page.routeWebSocket(/.*/, ws => {
    if (projects && ws.url().endsWith("/lists/"+projectId+"/events")) {
      projectSocket = ws;
      return;
    }
    if (projects && ws.url().endsWith("/lists/demo-list/events")) return;
    assert.ok(live);
    assert.equal(ws.url(),"wss://api.vniipo-help.ru/letters-vniipo/api/bike-packing/lists/demo-list/events");
    socket = ws;
    subscriptions++;
  });
  let sent, resume;
  const firstWrite = new Promise(resolve=>{sent=resolve;});
  const response = new Promise(resolve=>{resume=resolve;});
  async function acceptWrite() {
    writes.push(structuredClone(record));
    if (writes.length===1) {
      sent();
      await response;
    }
  }
  let mails = 0, verifies = 0;
  const writes = [];
  await page.route("**/*",async route=>{
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    if (req.url()===base) loads++;
    if (req.url().startsWith(base)) {
      const file = path.slice("/bike-packing/".length) || "index.html";
      if (!Object.hasOwn(files,file)) return route.abort();
      const body = work && file==="app.js" ? files[file].replace(selector,hash("bike:task-ui:v1:"+hash(user.email))) : files[file];
      return route.fulfill({body,contentType:({"app.js":"text/javascript","styles.css":"text/css","index.html":"text/html"})[file]+"; charset=utf-8"});
    }
    if (path.startsWith("/shared-ui/")) return route.fulfill({body:"",contentType:"text/javascript"});
    let json = {ok:true}, status = 200;
    if (req.method()!=="OPTIONS") {
      if (path.endsWith("/readyz")) json = {ok:true,service:"vniipo-auth",database:"ready"};
      else if (path.endsWith("/auth/me")) json = auth;
      else if (path.endsWith("/auth/request-magic-link")) { mails++; assert.equal(req.postDataJSON().email,user.email); }
      else if (path.endsWith("/auth/verify-magic-link")) {
        verifies++;
        if (req.postDataJSON().token===token) json=auth;
        else { status=401;json={ok:false}; }
      }
      else if (path.endsWith("/bike-packing/authorization")) json = {ok:true,authorization:{version:1,role:"user",capabilities:[]}};
      else if (path.endsWith("/bike-packing/lists")) {
        catalogReads++;
        json = {ok:true,lists:projects?catalog:[record],liveEvents:live || projects,projectEvents:pushed};
      }
      else if (projects && revoked && path.endsWith("/"+projectId)) {
        assert.equal(req.method(),"GET");
        status=403;
        json={ok:false};
      }
      else if (projects && path.endsWith("/"+projectId)) {
        if(req.method()==="PUT") {
          const body=req.postDataJSON();
          assert.equal(body.baseStateRevision,project.stateRevision);
          assert.equal(body.forceOverwrite,false);
          assert.deepEqual(body.affectedLayoutIds,[projectId]);
          projectPuts++;
          project={...project,stateRevision:project.stateRevision+1,payload:body.payload,updatedAt:new Date().toISOString()};
        } else projectReads++;
        json={ok:true,list:project};
      }
      else if (projects && path.endsWith("/"+projectId+"/freshness"))
        json={ok:true,liveEvents:true,stateRevision:project.stateRevision,listId:projectId,updatedAt:project.updatedAt};
      else if (live && path.endsWith("/freshness")) {
        polls++;
        json={ok:true,liveEvents:true,listId:record.id,stateRevision:record.stateRevision,updatedAt:record.updatedAt};
      }
      else if (live && path.endsWith("/changes")) json={ok:true,fallbackRequired:true};
      else if (path.endsWith("/demo-list") || path.endsWith("/demo-list/state")) {
        if (req.method()!=="GET") {
          record.payload = req.postDataJSON().payload;
          await acceptWrite();
        }
        json = {ok:true,record,liveEvents:live};
      }
      else if (path.endsWith("/history")) json = {ok:true,history:[]};
      else if (path.endsWith("/items/sync") || path.endsWith("/layouts/sync")) {
        // Test entity confirmation and the legacy fallback separately.
        const kind = path.endsWith("/items/sync")?"items":"layouts";
        const rows = req.postDataJSON()[kind];
        if (!mobile) {
          for (const row of rows) record.payload[kind][row.id] = row.payload;
          await acceptWrite();
          json = {ok:true,upserted:rows.map(row=>row.id)};
        }
      }
    }
    return route.fulfill({status,json,headers:{"access-control-allow-origin":new URL(base).origin,
      "access-control-allow-credentials":"true","access-control-allow-headers":"*","access-control-allow-methods":"GET,POST,PUT,OPTIONS,PATCH"}});
  });
  const click3 = async () => {
    const title = page.locator(".topbar h1");
    if (mobile) { for(let i=0;i<3;i++) await title.tap(); }
    else await title.click({clickCount:3});
  };
  const submit = page.locator(".task-access button[type=submit]");
  const card = page.locator('#packingView [data-item-id="card"]');
  try {
    if (mobile) await page.addInitScript(()=>localStorage.setItem("bike-packing-language-v1","ru"));
    if (projects && work) await page.addInitScript(()=>{
      // No real worker in this offline harness. Trigger a new release mid-edit.
      const worker = new EventTarget();
      const registration = new EventTarget();
      registration.update = async()=>{};
      worker.controller = {};
      worker.register = async()=>registration;
      Object.defineProperty(navigator,"serviceWorker",{value:worker});
      const original = window.setInterval.bind(window);
      window.catalogTicks = [];
      window.setInterval=(fn,ms,...args)=>{
        if(ms===30000) window.catalogTicks.push(fn);
        return original(fn,ms,...args);
      };
    });
    await page.goto(base);
    await card.waitFor();
    if (projects) {
      assert.equal(projectReads,0);
      if (!work) {
        assert.equal(await page.locator("#taskProject").count(),0);
        assert.equal(await page.locator("#taskArchiveButton").isVisible(),false);
        return;
      }
      await page.locator(".task-entry").waitFor();
      await click3();
      await submit.click();
      await page.locator(".task-access input").fill(token);
      await submit.click();
      const picker=page.locator("#taskProject");
      await picker.locator('option[value="'+projectId+'"]').waitFor({state:"attached"});
      assert.equal(await picker.locator("option").count(),2);
      await picker.selectOption(projectId);
      const note=card.locator(".task-note");
      await note.waitFor({timeout:15000});
      assert.equal(await picker.inputValue(),projectId);
      const initialLoads=loads;
      const added=picker.locator('option[value="'+extra.id+'"]');
      const wake=async event=>{
        if (pushed) {
          projectSocket.send("projects");
          return;
        }
        await page.waitForTimeout(1600);
        await page.evaluate(name=>window.dispatchEvent(new Event(name)),event);
      };
      catalog.push(extra);
      await wake("focus");
      await added.waitFor({state:"attached"});
      assert.equal(await added.textContent(),extra.title);
      assert.equal(await picker.inputValue(),projectId);
      assert.equal(await picker.locator("option").count(),3);
      assert.equal(loads,initialLoads);
      extra.title="Scheduled update";
      const beforeTick=catalogReads;
      await page.waitForTimeout(1600);
      await page.evaluate(()=>{for (const tick of window.catalogTicks) tick();});
      if (pushed) {
        await page.waitForTimeout(250);
        assert.equal(catalogReads,beforeTick);
        assert.equal(await added.textContent(),"New project");
        for(let i=0;i<6;i++) projectSocket.send("projects");
      }
      await added.filter({hasText:"Scheduled update"}).waitFor({state:"attached"});
      assert.equal(catalogReads,beforeTick+1);
      assert.ok(projectSocket);
      project.payload.containers.done.name="Updated via MCP";
      project.stateRevision++;
      project.updatedAt=new Date().toISOString();
      projectSocket.send("changed");
      await page.locator("#packingView").getByText("Updated via MCP",{exact:true}).first().waitFor({state:"attached"});
      assert.equal(loads,initialLoads);
      assert.equal(projectPuts,0);
      assert.ok((await note.textContent()).length < 400);
      assert.equal(await page.locator('#packingView [data-item-id="fixture-283"]').count(),0);
      assert.equal(await page.locator('#packingView [data-item-id="fixture-197"]').count(),0);
      assert.equal(await page.locator("#packingView").getByText(/History closed/).count(),0);
      const archive=page.locator("#taskArchiveButton"), panel=page.locator("dialog.task-archive[open]");
      await archive.click();
      await panel.waitFor();
      const tabs=panel.locator(".archive-tabs button"), query=panel.locator("input");
      const results=panel.locator(".archive-results strong"), detail=panel.locator(".archive-detail");
      assert.match(await tabs.first().innerText(),/87$/);
      assert.match(await tabs.last().innerText(),/3$/);
      assert.ok(await panel.evaluate(p=>p.scrollWidth<=p.clientWidth && p.getBoundingClientRect().left>=0 && p.getBoundingClientRect().right<=innerWidth+1));
      assert.equal(await results.count(),40);
      await panel.locator(".archive-results button").last().click();
      assert.equal(await results.count(),80);
      for(const q of ["#284","end of history","Project item 283","№991","needle"]) {
        await query.fill(q);
        assert.equal(await results.count(),1);
        assert.match(await results.first().innerText(),/991|283/);
      }
      await results.first().click();
      assert.match(await detail.innerText(),/Needle <b>example<\/b>/);
      assert.deepEqual(await detail.locator("a").evaluateAll(links=>links.map(a=>a.href)),["https://example.invalid/197"]);
      assert.equal(await detail.locator("input,select,textarea,b").count(),0);
      await detail.locator("button").click();
      assert.equal(await query.inputValue(),"needle");
      await tabs.last().click();
      assert.equal(await results.count(),3);
      await results.last().click();
      assert.equal(await results.count(),3);
      await page.keyboard.press("Escape");
      await panel.waitFor({state:"detached"});
      await archive.click();
      await panel.locator(".archive-bar button").click();
      await panel.waitFor({state:"detached"});
      assert.equal(projectPuts,0);
      await note.click();
      assert.equal(await note.textContent(),noteText);
      await note.click();
      await card.locator(".item-title").click();
      const draft=page.locator("#itemDialog[open] #itemNote");
      assert.equal(await draft.inputValue(),noteText);
      await draft.fill(noteText+" — исправлено");
      await page.evaluate(()=>navigator.serviceWorker.dispatchEvent(new Event("controllerchange")));
      await page.locator("#applyAppUpdate").waitFor({state:"attached"});
      await page.locator("#applyAppUpdate").evaluate(button=>button.click());
      assert.equal(await draft.inputValue(),noteText+" — исправлено");
      const previousReads=projectReads;
      extra.title="Renamed project";
      await wake("online");
      await added.filter({hasText:"Renamed project"}).waitFor({state:"attached"});
      assert.equal(await draft.inputValue(),noteText+" — исправлено");
      assert.equal(projectReads,previousReads);
      assert.equal(await picker.inputValue(),projectId);
      assert.equal(loads,initialLoads);
      await page.locator("#saveItemBtn").click();
      for(let i=0; i<100 && !projectPuts; i++) await page.waitForTimeout(100);
      assert.equal(projectPuts,1);
      const rows=JSON.parse(gunzipSync(Buffer.from(project.payload.taskTextGzip,"base64")));
      assert.equal(rows.length,284);
      assert.equal(rows.flatMap(r=>r[2]).length,268);
      assert.deepEqual(rows.find(r=>r[0]==="card")[2],[{text:"Comment 0"}]);
      assert.equal(rows.find(r=>r[0]==="card")[1],noteText+" — исправлено");
      assert.equal(project.payload.items.card.origin.number,1);
      assert.equal(project.payload.containers.done.name,"Updated via MCP");
      catalog = [invalid,meta,record];
      await page.waitForTimeout(1600);
      const beforeFocus=catalogReads;
      await picker.dispatchEvent("pointerdown");
      await picker.dispatchEvent("focus");
      if (pushed) projectSocket.send("projects");
      await added.waitFor({state:"detached"});
      assert.equal(catalogReads,beforeFocus+1);
      assert.equal(loads,initialLoads);
      assert.equal(await picker.inputValue(),projectId);
      assert.equal(project.payload.items["fixture-197"].origin.archived,true);
      assert.equal(project.payload.containers.closed3.origin.archived,true);
      assert.deepEqual(project.payload.layouts[projectId].arrangement.containers.closed3.itemIds,["fixture-281","fixture-282","fixture-283"]);
      assert.deepEqual(project.payload.items.card.links,["https://example.invalid/0"]);
      await page.reload();
      await note.waitFor({timeout:15000});
      await note.click();
      assert.equal(await note.textContent(),noteText+" — исправлено");
      await note.click();
      await picker.selectOption("");
      await page.getByText("Проверить подключение MCP",{exact:true}).first().waitFor();
      assert.equal(await archive.isVisible(),false);
      assert.equal(writes.length,0);
      assert.equal(projectPuts,1);
      assert.equal(mails,1);
      revoked=true;
      const before=loads;
      await picker.selectOption(projectId);
      for(let i=0;i<200 && loads<before+2;i++) await page.waitForTimeout(100);
      assert.equal(loads,before+2);
      await page.getByText("Проверить подключение MCP",{exact:true}).first().waitFor();
      assert.equal(writes.length,0);
      assert.equal(projectPuts,1);
      console.log("VDOC fixture: 284 cards, 268 comments, edited long note, switch back, 403 without fallback writes");
      return;
    }
    if (live) {
      const until = async predicate => {
        for(let i=0;i<100 && !predicate();i++) await page.waitForTimeout(50);
        assert.ok(predicate());
      };
      await until(()=>socket && polls>0);
      if (work) {
        await page.locator(".task-entry").waitFor();
        await click3();
        await submit.click();
        await page.locator(".task-access input").fill(token);
        await submit.click();
        await page.locator("body.task-mode").waitFor();
      }
      function changeServer(key) {
        const a = layout.arrangement;
        a.items[key]="todo"; a.itemQuantities[key]=1;
        a.containers.todo.itemIds.push(key);
        a.containers.todo.order.push({type:"item",id:key});
        payload.items[key]={id:key,name:"New "+key,quantity:1,weight:0,note:"",publication:"pending"};
        record.stateRevision++;
        record.updatedAt=new Date().toISOString();
      }
      const start = Date.now();
      changeServer("remote");
      for(let n=0;n<6;n++) socket.send("changed");
      await page.locator('#packingView [data-item-id="remote"]').waitFor({state:"attached"});
      const elapsed=Date.now()-start;
      assert.ok(elapsed<3000);
      assert.equal(subscriptions,1);
      await card.locator(".item-title").click();
      const draft = page.locator("#itemDialog[open] #itemNote");
      await draft.fill("Unsaved draft");
      const beforeEdit = polls;
      changeServer("deferred");
      socket.send("changed");
      await page.waitForTimeout(750);
      assert.equal(await draft.inputValue(),"Unsaved draft");
      assert.equal(polls,beforeEdit);
      const deferred = page.locator('#packingView [data-item-id="deferred"]');
      assert.equal(await deferred.count(),0);
      await page.keyboard.press("Escape");
      await page.locator("#confirmDialog[open] #confirmCancelBtn").click();
      await deferred.waitFor({state:"attached"});
      await socket.close();
      changeServer("missed");
      await page.locator('#packingView [data-item-id="missed"]').waitFor({state:"attached"});
      assert.equal(subscriptions,2);
      assert.equal(loads,1);
      assert.equal(writes.length,0);
      assert.equal(await page.locator("body.task-mode").count(),Number(work));
      console.log(work?"Tasks":"Packing",elapsed,"ms, caught up after reconnect, no reload");
      return;
    }
    if (!work) {
      await click3();
      assert.equal(await page.locator(".task-entry,.task-access,.task-details").count(),0);
      assert.equal(mails,0);
      return;
    }
    await page.locator(".task-entry").waitFor();
    await click3();
    await submit.waitFor();
    assert.equal(mails,0);
    await page.keyboard.press("Escape");
    await submit.waitFor({state:"detached"});
    await click3();
    await submit.click();
    await page.locator(".task-access input").fill("x".repeat(43));
    await submit.click();
    await page.locator('.task-access [role="alert"]').waitFor();
    assert.equal(await page.locator("body.task-mode").count(),0);
    await page.locator(".task-access input").fill(token);
    await submit.click();
    await page.locator("body.task-mode").waitFor();
    assert.equal(mails,1);
    assert.equal(verifies,2);
    assert.match(await page.locator(".topbar h1").innerText(),/Tasks|Задачи/);
    assert.equal(await page.locator("#unpackAllBtn").isVisible(),false);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    const note = card.locator(".task-note");
    assert.equal(await page.locator("#packingView .task-note").count(),1);
    assert.ok(await note.evaluate(el=>el.scrollHeight>el.clientHeight));
    await note.click();
    assert.equal(await note.getAttribute("aria-expanded"),"true");
    for (const field of ["photos","notes","notes","photos"]) {
      await page.locator('[data-task-toggle="'+field+'"]').click();
      if (field==="photos") assert.ok(await note.isVisible());
    }
    await page.locator("#searchInput").fill("Feedback");
    await page.locator('#packingView [data-item-id="empty"]').waitFor({state:"hidden"});
    await card.waitFor();
    await page.locator("#searchInput").fill("");
    await page.locator('#packingView [data-item-id="empty"]').waitFor();
    assert.equal(await card.locator(".task-stage").count(),0);
    await page.locator('[data-task-toggle="showAllStages"]').click();
    await card.locator(".task-stage").selectOption("pending");
    await page.locator('[data-task-toggle="showAllStages"]').click();
    assert.equal(await card.locator(".task-stage").inputValue(),"pending");
    await Promise.race([firstWrite,page.waitForTimeout(5000)]);
    assert.ok(writes.length);
    await card.locator("[data-toggle-packed]").click();
    await card.locator(".pack-toggle.packed").waitFor();
    await page.locator('[data-task-toggle="onlyOpen"]').click();
    await card.waitFor({state:"hidden"});
    await page.locator('[data-task-toggle="onlyOpen"]').click();
    await card.waitFor();
    if (!mobile) {
      const target = page.locator('#packingView .dropzone[data-container-id="todo"]');
      await card.locator("[data-item-drag]").dragTo(target);
      await target.locator('[data-item-id="card"] .pack-toggle.packed').waitFor();
    }
    resume();
    const deadline = Date.now()+10000;
    while (Date.now()<deadline) {
      const current = writes.at(-1)?.payload?.layouts?.[id]?.arrangement;
      if (current?.packedItems?.card && current?.items?.card===(mobile?"doing":"todo")) break;
      await page.waitForTimeout(100);
    }
    const saved = writes.at(-1)?.payload;
    assert.equal(saved?.layouts?.[id]?.arrangement?.items?.card,mobile?"doing":"todo");
    assert.equal(saved.layouts[id].arrangement.packedItems.card,true);
    assert.equal(saved.items.card.publication,"pending");
    await page.reload();
    await page.locator("body.task-mode").waitFor();
    await card.locator(".pack-toggle.packed").waitFor();
    assert.equal(await card.locator(".task-stage").inputValue(),"pending");
    await click3();
    await submit.click();
    await page.locator("body.task-mode").waitFor({state:"detached"});
    assert.equal(mails,1);
  } catch(e) {
    console.log((await page.locator("body").innerText()).slice(0,520));
    throw e;
  } finally {resume();await page.close();assert.deepEqual(errors,[]);}
}
for(const channel of ["chrome","msedge"]) {
  const browser = await chromium.launch({channel,headless:true});
  try { for(const work of [false,true]) await run(browser,work,channel==="msedge"); }
  finally {await browser.close();}
  console.log(channel,"ok");
}
