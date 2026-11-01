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
async function setup(status="active") {
  const ctx=await browser.newContext({serviceWorkers:"block"});
  const state={user:{user_id:"test-user-1",display_name:"synthetic",email:"user@example.test",status,subscription_tier:"free",created_at:"2025-01-01",profile_image_url:null},mode:"success",calls:[],unexpected:[],release:null};
  const token="e30."+Buffer.from(JSON.stringify({id:1,role:"admin",first_name:"Test",last_name:"Admin",exp:4102444800})).toString("base64url")+".fake";
  await ctx.addInitScript(({token})=>{localStorage.setItem("token",token);localStorage.setItem("token_expiry",String(Date.now()+3600000));localStorage.setItem("hain-admin-active-view","users");},{token});
  await ctx.route("**/*",async route=>{
    const req=route.request(), url=new URL(req.url());
    if(url.origin===base && !url.pathname.startsWith("/api/")) return route.continue();
    if(!["xhr","fetch"].includes(req.resourceType()) || !url.pathname.includes("/api/")) return route.abort("blockedbyclient");
    const headers={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET,POST,OPTIONS","content-type":"application/json"};
    const send=(body,status=200)=>route.fulfill({status,headers,body:JSON.stringify(body)});
    if(req.method()==="OPTIONS") return send({});
    if(url.pathname.endsWith("/session-status")) return send({active:true});
    if(url.pathname.endsWith("/stats/users-list")) return send({users:[state.user],total:1,counts:{total:1,active:1,suspended:0,banned:0}});
    if(url.pathname.endsWith("/users/deletion-queue")) return send({users:[],total:0});
    if(url.pathname.endsWith("/users/test-user-1/moderate") && req.method()==="POST") {
      const action=req.postDataJSON().action;state.calls.push(action);
      if(state.mode==="network") return route.abort("failed");
      if(state.mode==="delay") await new Promise(done=>{state.release=done;});
      if(typeof state.mode==="number") return send({message:"Simulated "+state.mode+" error"},state.mode);
      state.user.status=({ban:"banned",suspend:"suspended",unban:"active",unsuspend:"active"})[action];
      return send({user:{user_id:state.user.user_id,status:state.user.status,is_active:state.user.status==="active"}});
    }
    if(url.pathname.endsWith("/reports")) return send({reports:[]});
    state.unexpected.push(req.method()+" "+url.pathname);return send({message:"Unexpected API request"},500);
  });
  const page=await ctx.newPage();page.setDefaultTimeout(5000);await page.goto(base);await page.getByText("@synthetic").first().waitFor();
  return {ctx,page,state};
}
async function close(ctx,state){await ctx.close();assert.deepEqual(state.unexpected,[]);}
const cases=[["Ban","active","ban","banned","Ban User","block"],["Suspend","active","suspend","suspended","Suspend User","temporarily restrict"],["Unban","banned","unban","active","Unban User","restore"],["Unsuspend","suspended","unsuspend","active","Unsuspend User","restore"]];
for(const [label,initial,action,status,title,copy] of cases) test(label+" interaction",async()=>{
  const {ctx,page,state}=await setup(initial);
  try {
    await page.locator("button").filter({hasText:new RegExp("^"+label+"$")}).first().click();
    const dialog=page.getByRole("dialog",{name:title});await dialog.waitFor();
    assert.match(await dialog.innerText(),/synthetic/);assert.match(await dialog.innerText(),new RegExp(copy,"i"));
    state.mode="delay";await dialog.getByRole("button",{name:title}).click();
    await page.getByRole("button",{name:"Processing..."}).waitFor();
    assert.equal(await dialog.getByRole("button",{name:"Processing..."}).isDisabled(),true);
    await page.keyboard.press("Escape");assert.equal(await dialog.isVisible(),true);
    assert.deepEqual(state.calls,[action]);state.release();await dialog.waitFor({state:"hidden"});
    await page.getByRole("status").filter({hasText:"Account status updated"}).waitFor();
    await page.getByRole("row").filter({hasText:"@synthetic"}).getByText(status,{exact:true}).waitFor();
    assert.deepEqual(state.calls,[action]);
  } finally {await close(ctx,state);}
});
for(const mode of [400,401,403,500,"network"]) test("failure "+mode+" and retry",async()=>{
  const {ctx,page,state}=await setup();
  try {
    state.mode=mode;await page.locator("button").filter({hasText:/^Ban$/}).first().click();
    const dialog=page.getByRole("dialog",{name:"Ban User"});await dialog.getByRole("button",{name:"Ban User"}).click();
    const alert=dialog.getByRole("alert");await alert.waitFor();assert.equal(await dialog.isVisible(),true);
    assert.equal(await page.getByText("Account status updated",{exact:false}).count(),0);
    state.mode="success";await dialog.getByRole("button",{name:"Ban User"}).click();
    await dialog.waitFor({state:"hidden"});assert.deepEqual(state.calls,["ban","ban"]);
  } finally {await close(ctx,state);}
});
test("keyboard containment and idle Escape",async()=>{
  const {ctx,page,state}=await setup();
  try {
    const trigger=page.locator("button").filter({hasText:/^Ban$/}).first();await trigger.focus();await page.keyboard.press("Enter");
    const dialog=page.getByRole("dialog",{name:"Ban User"});await dialog.waitFor();
    await page.waitForFunction(()=>document.activeElement?.textContent==="Cancel");
    await page.keyboard.press("Shift+Tab");assert.equal(await dialog.getByRole("button",{name:"Ban User"}).evaluate(el=>el===document.activeElement),true);
    await page.keyboard.press("Tab");assert.equal(await dialog.getByRole("button",{name:"Cancel"}).evaluate(el=>el===document.activeElement),true);
    await page.keyboard.press("Escape");await dialog.waitFor({state:"hidden"});assert.equal(await trigger.evaluate(el=>el===document.activeElement),true);
  } finally {await close(ctx,state);}
});
test("focus remains usable after action disappears",async()=>{
  const {ctx,page,state}=await setup();
  try {
    await page.locator("button").filter({hasText:/^Ban$/}).first().click();
    const dialog=page.getByRole("dialog",{name:"Ban User"});await dialog.getByRole("button",{name:"Ban User"}).click();
    await dialog.waitFor({state:"hidden"});await page.locator("button").filter({hasText:/^Unban$/}).first().waitFor();
    assert.equal(await page.evaluate(()=>document.activeElement===document.body),false,"focus lost after success");
  } finally {await close(ctx,state);}
});
