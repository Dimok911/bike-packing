import test from "node:test";
import assert from "node:assert/strict";
import { createListEvents } from "../../src/sync/list-events.js";

function fixture(refresh,catalog) {
  let index = 0;
  const timers = new Map(), sockets = [];
  const input = { target: { userId: "work", listId: "list-1" }, editing: false };
  const events = createListEvents({
    current: () => input.target, busy: () => input.editing, refresh, catalog,
    later(callback, ms) { timers.set(++index, { callback, ms }); return index; },
    cancel: id => timers.delete(id), random: () => 0,
    connect(url) {
      const ws = { url, closed:false, close() { this.closed=true; } };
      sockets.push(ws);
      return ws;
    }
  });
  const advance = ms => {
    const next = [...timers].find(([,v])=>v.ms===ms);
    assert.ok(next, "missing timer " + ms);
    timers.delete(next[0]);
    return next[1].callback();
  };
  events.update();
  return { input, events, advance, timers, sockets };
}

test("project events refresh only the selector and ignore stale subscriptions",async()=>{
  const received=[];
  let checks=0;
  const {input,events,sockets,advance}=fixture(async()=>{checks++},signal=>received.push(signal));
  const ws=sockets[0];
  assert.equal(events.connected(),false);
  ws.onopen();
  await advance(50);
  assert.equal(events.connected(),true);
  input.editing=true;
  ws.onmessage({data:"projects"});
  input.target={userId:"another",listId:"different"};
  ws.onmessage({data:"projects"});
  events.update();
  assert.equal(events.connected(),false);
  assert.equal(checks,1);
  assert.deepEqual(received,["ready","projects","closed"]);
  events.stop();
});

test("coalesce a burst, defer during edits and run one more check for an in-flight event", async () => {
  let count=0, release;
  const pending = new Promise(resolve=>{release=resolve;});
  const {input,events,advance,sockets,timers}=fixture(async()=>{ count++; await pending; });
  const ws=sockets[0];
  assert.ok(ws.url.endsWith("/lists/list-1/events"));
  ws.onopen();
  for(let n=0;n<12;n++) ws.onmessage({data:"changed"});
  input.editing=true;
  await advance(50);
  assert.equal(count,0);
  input.editing=false;
  const running=advance(500);
  ws.onmessage({data:"changed"});
  ws.onmessage({data:"changed"});
  assert.equal(count,1);
  release();
  await running;
  await advance(50);
  assert.equal(count,2);
  events.stop();
  assert.equal(timers.size,0);
});

test("an editor opened during a check delays the retry until close", async () => {
  let checks = 0;
  const {input,events,advance,sockets} = fixture(async () => {
    if (++checks === 1) input.editing = true;
  });
  sockets[0].onopen();
  await advance(50);
  await advance(50);
  assert.equal(checks,1);
  input.editing = false;
  await advance(500);
  assert.equal(checks,2);
  events.stop();
});

test("cancel outdated signals and connection attempts on account switch or sign-out", async () => {
  let count=0;
  const {input,events,advance,sockets,timers}=fixture(async()=>{count++});
  const first=sockets[0];
  first.onopen();
  const late=first.onmessage;
  input.target={userId:"trip",listId:"list-2"};
  await advance(50);
  assert.ok(first.closed);
  late({data:"changed"});
  assert.equal(sockets.length,2);
  assert.ok(sockets[1].url.endsWith("/lists/list-2/events"));
  sockets[1].onopen();
  input.target=null;
  events.update();
  assert.equal(count,0);
  assert.ok(sockets[1].closed);
  assert.equal(timers.size,0);
});

test("timeout and disconnect use backoff, reconnect catches missed writes",async()=>{
  let count=0;
  const {events,advance,sockets,timers}=fixture(async()=>{count++});
  advance(10000);
  assert.ok(sockets[0].closed);
  events.update();
  assert.equal(sockets.length,1);
  advance(1000);
  sockets[1].onclose();
  advance(2000);
  sockets[2].onopen();
  await advance(50);
  assert.equal(count,1);
  sockets[2].onmessage({data:'{"card":"ignored"}'});
  events.stop();
  assert.equal(timers.size,0);
});
