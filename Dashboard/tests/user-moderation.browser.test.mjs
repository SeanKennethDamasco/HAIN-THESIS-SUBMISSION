import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { chromium } from "playwright";
const root = resolve(process.env.HAIN_TEST_BUILD || "");
if (!process.env.HAIN_TEST_BUILD || !process.env.HAIN_TEST_CHROMIUM) throw Error("Set HAIN_TEST_BUILD and HAIN_TEST_CHROMIUM");
let browser, server, base;
before(async () => {
  server = createServer(async (req,res) => {
    const pathname = new URL(req.url,"http://localhost").pathname;
    const path = resolve(root,"."+(pathname === "/" ? "/index.html" : pathname));
    if (!path.startsWith(root+sep)) return res.writeHead(403).end();
    try { const body=await readFile(path); res.writeHead(200,{"content-type":({".html":"text/html",".js":"text/javascript",".css":"text/css",".png":"image/png",".jpg":"image/jpeg",".svg":"image/svg+xml"})[extname(path)] || "application/octet-stream"}); res.end(body); }
    catch { res.writeHead(404).end(); }
  });
  await new Promise(done=>server.listen(0,"127.0.0.1",done));
  base="http://127.0.0.1:"+server.address().port;
  browser=await chromium.launch({executablePath:process.env.HAIN_TEST_CHROMIUM,headless:true,args:["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1","--disable-background-networking"]});
});
after(async()=>{ await browser?.close(); if(server) await new Promise(done=>server.close(done)); });
async function setup(status="active", initialView="users") {
  const ctx=await browser.newContext({serviceWorkers:"block"});
  const report={report_id:"report-1",report_type:"post",reason_category:"spam",reason_text:"Synthetic report note",status:"pending",created_at:"2025-01-01T00:00:00Z",resolution:null,resolution_notes:null,reporter:{display_name:"Synthetic reporter",email:"reporter@example.test",profile_image_url:null},target_owner:{display_name:"Synthetic offender",email:"offender@example.test",profile_image_url:null},target:{id:"post-1",title:"Synthetic post",description:"Fixture content",image_url:null,status:"approved",post_type:"text",created_at:"2025-01-01T00:00:00Z"}};
  const state={user:{user_id:"test-user-1",display_name:"synthetic",email:"user@example.test",status,subscription_tier:"free",created_at:"2025-01-01",profile_image_url:null},report,mode:"success",listMode:"success",profileMode:"success",calls:[],reportCalls:[],reportQueries:[],requests:[],unexpected:[],release:null};
  const token="e30."+Buffer.from(JSON.stringify({id:1,role:"admin",first_name:"Test",last_name:"Admin",exp:4102444800})).toString("base64url")+".fake";
  await ctx.addInitScript(({token,initialView})=>{localStorage.setItem("token",token);localStorage.setItem("token_expiry",String(Date.now()+3600000));localStorage.setItem("hain-admin-active-view",initialView);},{token,initialView});
  await ctx.route("**/*",async route=>{
    const req=route.request(), url=new URL(req.url());
    if(["xhr","fetch"].includes(req.resourceType())) state.requests.push(req.method()+" "+url.pathname);
    if(url.origin===base && !url.pathname.startsWith("/api/")) return route.continue();
    if(!["xhr","fetch"].includes(req.resourceType())) return route.abort("blockedbyclient");
    const headers={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET,POST,PATCH,OPTIONS","content-type":"application/json"};
    const send=(body,status=200)=>route.fulfill({status,headers,body:JSON.stringify(body)});
    if(url.pathname==="/health") return send({status:"ok"});
    if(!url.pathname.includes("/api/")) return route.abort("blockedbyclient");
    if(req.method()==="OPTIONS") return send({});
    if(url.pathname.endsWith("/session-status")) return send({active:true});
    if(url.pathname.endsWith("/stats/users-list")) {
      if(state.listMode==="failure") return send({message:"Unavailable"},500);
      if(state.listMode==="malformed") return send({users:null,total:null,counts:null});
      const listedUser=state.listMode==="unknown-status"?{...state.user,status:"migrating"}:state.user;
      return send({users:[listedUser],total:1,counts:{total:1,active:1,suspended:0,banned:0}});
    }
    if(url.pathname.endsWith("/users/deletion-queue")) return send({users:[],total:0});
    if(url.pathname.endsWith("/users/test-user-1/profile") && req.method()==="GET") {
      if(state.profileMode==="malformed") return send({user:null,posts:null});
      return send({user:{...state.user,first_name:"Synthetic",last_name:"User",last_login_at:null},posts:[]});
    }
    if(url.pathname.endsWith("/users/test-user-1/moderate") && req.method()==="POST") {
      const body=req.postDataJSON();const action=body.action;state.calls.push({action,reason:body.reason,...(body.durationDays==null?{}:{durationDays:body.durationDays})});
      if(typeof body.reason!="string" || body.reason.trim().length<10) return send({message:"Reason required"},400);
      if(action==="suspend" && ![1,3,7,30,90].includes(body.durationDays)) return send({message:"Duration required"},400);
      if(state.mode==="network") return route.abort("failed");
      if(state.mode==="delay") await new Promise(done=>{state.release=done;});
      if(typeof state.mode==="number") return send({message:"Simulated "+state.mode+" error"},state.mode);
      state.user.status=({ban:"banned",suspend:"suspended",unban:"active",unsuspend:"active"})[action];
      return send({user:{user_id:state.user.user_id,status:state.user.status,is_active:state.user.status==="active"}});
    }
    if(url.pathname.endsWith("/reports/report-1") && req.method()==="GET") return send({report:state.report,target:state.report.target,actions:[]});
    if(url.pathname.endsWith("/reports/report-1/resolve") && req.method()==="PATCH") { const body=req.postDataJSON();state.reportCalls.push(body);if(state.mode!=="success")return send({message:"Simulated report error"},typeof state.mode==="number"?state.mode:500);state.report={...state.report,status:body.resolution==="dismissed"?"dismissed":"resolved",resolution:body.resolution,resolution_notes:body.resolution_notes};return send({message:"Report resolved",report:state.report}); }
    if(url.pathname.endsWith("/reports") && req.method()==="GET") { const type=url.searchParams.get("report_type");if(type==="post")state.reportQueries.push({page:url.searchParams.get("page"),limit:url.searchParams.get("limit")});const pending=url.searchParams.get("status")==="pending";const rows=type==="post"&&(!pending||state.report.status==="pending")?[state.report]:[];return send({reports:rows,pagination:{page:Number(url.searchParams.get("page")||1),limit:Number(url.searchParams.get("limit")||20),total:rows.length,totalPages:rows.length?1:0}}); }
    state.unexpected.push(req.method()+" "+url.pathname);return send({message:"Unexpected API request"},500);
  });
  const page=await ctx.newPage();page.setDefaultTimeout(5000);await page.goto(base);try { await page.getByText(initialView==="users"?"@synthetic":"Synthetic post").first().waitFor(); } catch (error) { throw new Error(`Synthetic ${initialView} fixture did not load. Body: ${await page.locator("body").innerText()}; requests: ${JSON.stringify(state.requests)}; unexpected API: ${JSON.stringify(state.unexpected)}`, { cause: error }); }
  return {ctx,page,state};
}
async function close(ctx,state){await ctx.close();assert.deepEqual(state.unexpected,[]);}
const cases=[["Ban","active","ban","banned","Ban User","block"],["Suspend","active","suspend","suspended","Suspend User","temporarily restrict"],["Unban","banned","unban","active","Unban User","restore"],["Unsuspend","suspended","unsuspend","active","Unsuspend User","restore"]];
for(const [label,initial,action,status,title,copy] of cases) test(label+" interaction",async()=>{
  const {ctx,page,state}=await setup(initial);
  try {
    await page.locator("button").filter({hasText:new RegExp("^"+label+"$")}).first().click();
    const dialog=page.getByRole("dialog",{name:title});await dialog.waitFor();
    assert.match(await dialog.innerText(),/synthetic/);assert.match(await dialog.innerText(),new RegExp(action==="suspend"?"selected duration":copy,"i"));
    await dialog.getByLabel("Reason (required)").fill("Synthetic moderation test reason");
    if(action==="suspend") assert.equal(await dialog.getByLabel("Suspension duration (required)").inputValue(),"7");
    state.mode="delay";await dialog.getByRole("button",{name:title}).click();
    await page.getByRole("button",{name:"Processing..."}).waitFor();
    assert.equal(await dialog.getByRole("button",{name:"Processing..."}).isDisabled(),true);
    await page.keyboard.press("Escape");assert.equal(await dialog.isVisible(),true);
    assert.deepEqual(state.calls,[{action,reason:"Synthetic moderation test reason",...(action==="suspend"?{durationDays:7}:{})}]);state.release();await dialog.waitFor({state:"hidden"});
    await page.getByRole("status").filter({hasText:"Account status updated"}).waitFor();
    await page.getByRole("row").filter({hasText:"@synthetic"}).getByText(status,{exact:true}).waitFor();
    assert.deepEqual(state.calls,[{action,reason:"Synthetic moderation test reason",...(action==="suspend"?{durationDays:7}:{})}]);
  } finally {await close(ctx,state);}
});
for(const mode of [400,401,403,500,"network"]) test("failure "+mode+" and retry",async()=>{
  const {ctx,page,state}=await setup();
  try {
    state.mode=mode;await page.locator("button").filter({hasText:/^Ban$/}).first().click();
    const dialog=page.getByRole("dialog",{name:"Ban User"});await dialog.getByLabel("Reason (required)").fill("Synthetic moderation test reason");await dialog.getByRole("button",{name:"Ban User"}).click();
    const alert=dialog.getByRole("alert");await alert.waitFor();assert.equal(await dialog.isVisible(),true);
    assert.equal(await page.getByText("Account status updated",{exact:false}).count(),0);
    state.mode="success";await dialog.getByRole("button",{name:"Ban User"}).click();
    await dialog.waitFor({state:"hidden"});assert.deepEqual(state.calls,[{action:"ban",reason:"Synthetic moderation test reason"},{action:"ban",reason:"Synthetic moderation test reason"}]);
  } finally {await close(ctx,state);}
});
test("failed list refresh after a confirmed moderation action is visible and retryable",async()=>{
  const {ctx,page,state}=await setup();
  try {
    state.listMode="failure";
    await page.locator("button").filter({hasText:/^Ban$/}).first().click();
    const dialog=page.getByRole("dialog",{name:"Ban User"});await dialog.getByLabel("Reason (required)").fill("Synthetic moderation test reason");await dialog.getByRole("button",{name:"Ban User"}).click();
    await page.getByRole("status").filter({hasText:"Account status updated"}).waitFor();
    const alert=page.getByRole("alert").filter({hasText:"Could not refresh users"});await alert.waitFor();
    assert.equal(await page.getByRole("row").filter({hasText:"@synthetic"}).getByText("banned",{exact:true}).count(),1);
    state.listMode="success";await alert.getByRole("button",{name:"Retry"}).click();
    await page.getByRole("alert").filter({hasText:"Could not refresh users"}).waitFor({state:"hidden"});
  } finally {await close(ctx,state);}
});
test("malformed list response shows an error instead of a false empty result",async()=>{
  const {ctx,page,state}=await setup();
  try {
    state.listMode="malformed";
    await page.getByPlaceholder("Search for name or email...").fill("new query");
    await page.getByRole("alert").filter({hasText:"Could not refresh users"}).waitFor();
    assert.equal(await page.getByText("No users match these filters.",{exact:false}).count(),0);
  } finally {await close(ctx,state);}
});
test("unknown account status is explicit and exposes no sanction controls",async()=>{
  const {ctx,page,state}=await setup();
  try {
    state.listMode="unknown-status";
    await page.getByPlaceholder("Search for name or email...").fill("status check");
    const row=page.getByRole("row").filter({hasText:"@synthetic"});
    await row.getByText("unknown",{exact:true}).waitFor();
    await row.getByText("Actions unavailable",{exact:true}).waitFor();
    assert.equal(await row.getByRole("button").count(),0);
  } finally {await close(ctx,state);}
});
test("malformed profile response displays an error instead of crashing the drawer",async()=>{
  const {ctx,page,state}=await setup();
  try {
    state.profileMode="malformed";
    await page.getByRole("row").filter({hasText:"@synthetic"}).click();
    await page.getByText("Could not load profile.").waitFor();
  } finally {await close(ctx,state);}
});
test("keyboard containment and idle Escape",async()=>{
  const {ctx,page,state}=await setup();
  try {
    const trigger=page.locator("button").filter({hasText:/^Ban$/}).first();await trigger.focus();await page.keyboard.press("Enter");
    const dialog=page.getByRole("dialog",{name:"Ban User"});await dialog.waitFor();
    await page.waitForFunction(()=>document.activeElement?.id==="user-moderation-reason");
    await page.keyboard.press("Shift+Tab");assert.equal(await dialog.getByRole("button",{name:"Cancel"}).evaluate(el=>el===document.activeElement),true);
    await page.keyboard.press("Tab");assert.equal(await dialog.getByLabel("Reason (required)").evaluate(el=>el===document.activeElement),true);
    await page.keyboard.press("Escape");await dialog.waitFor({state:"hidden"});assert.equal(await trigger.evaluate(el=>el===document.activeElement),true);
  } finally {await close(ctx,state);}
});
test("focus remains usable after action disappears",async()=>{
  const {ctx,page,state}=await setup();
  try {
    await page.locator("button").filter({hasText:/^Ban$/}).first().click();
    const dialog=page.getByRole("dialog",{name:"Ban User"});await dialog.getByLabel("Reason (required)").fill("Synthetic moderation test reason");await dialog.getByRole("button",{name:"Ban User"}).click();
    await dialog.waitFor({state:"hidden"});await page.locator("button").filter({hasText:/^Unban$/}).first().waitFor();
    assert.equal(await page.evaluate(()=>document.activeElement===document.body),false,"focus lost after success");
  } finally {await close(ctx,state);}
});
test("report dismissal submits a reason and refreshes from the server response",async()=>{
  const {ctx,page,state}=await setup("active","reports");
  try {
    await page.getByText("Synthetic post").waitFor();
    assert.ok(state.reportQueries.some(q=>q.page==="1"&&q.limit==="7"),"report list uses the server pagination contract");
    await page.getByRole("button",{name:"View",exact:true}).click();
    await page.getByText("Synthetic report note").waitFor();
    await page.getByRole("button",{name:"Actions"}).click();
    await page.getByRole("button",{name:"Dismiss",exact:true}).click();
    const dialog=page.getByRole("dialog",{name:"Dismiss Report"});
    await dialog.getByLabel("Resolution reason (required)").fill("Synthetic report dismissal reason");
    state.mode=403;
    await dialog.getByRole("button",{name:"Dismiss",exact:true}).click();
    await dialog.getByRole("alert").waitFor();
    assert.equal(await dialog.isVisible(),true,"failed report resolution remains available for retry");
    assert.equal(state.report.status,"pending","failed report resolution does not update local report state");
    assert.equal(await page.getByText("Dismiss completed",{exact:false}).count(),0,"failure does not show success feedback");
    state.mode="success";
    await dialog.getByRole("button",{name:"Dismiss",exact:true}).click();
    await dialog.waitFor({state:"hidden"});
    await page.getByRole("status").filter({hasText:"Dismiss completed"}).waitFor();
    assert.deepEqual(state.reportCalls,[{resolution:"dismissed",resolution_notes:"Synthetic report dismissal reason"},{resolution:"dismissed",resolution_notes:"Synthetic report dismissal reason"}]);
    assert.equal(state.report.status,"dismissed");
    assert.equal(state.unexpected.length,0);
  } finally { await close(ctx,state); }
});
