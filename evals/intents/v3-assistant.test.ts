import {beforeAll,afterAll,expect,test} from "vitest";
import {randomUUID} from "node:crypto";
import {assistantV3} from "../../lib/server/v3/assistant";
import {createWorkspace,getWorkspace,closeDatabase} from "../../lib/server/store";
import {demoCommand,type Workspace} from "../../lib/contracts";
let data:Workspace;
beforeAll(async()=>{const id=randomUUID();await createWorkspace(id,true);data=await getWorkspace(id);});
afterAll(closeDatabase);
test.each([
  ["Sharma ji ka statement dikhao","statements"],
  ["शर्मा का खाता","statements"],
  ["ಸ್ಟಾಕ್","stock"],
  ["Show unmatched payments","reconciliation"],
  ["What is available to ship?","stock"],
  ["Prepare a quote for Sharma","orders"],
] as const)("route %s to a review", (input,page)=>{
  expect(assistantV3(input,"en-IN",data)?.handoff?.page).toBe(page);
});
test("unrelated or stale context cannot change a quote",()=>{
  expect(assistantV3(demoCommand,"en-IN",data)).toBeNull();
  expect(assistantV3("Change the quantity to 250","en-IN",data,"stale")?.handoff).toBeUndefined();
  expect(assistantV3("Sharma and Gupta Enterprises quote","en-IN",data)?.handoff).toBeUndefined();
  expect(assistantV3("Show stock","en-IN",{...data,v3:{...data.v3!,stock:false}})?.handoff).toBeUndefined();
});
