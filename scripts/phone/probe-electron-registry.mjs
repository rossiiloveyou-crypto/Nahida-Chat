#!/usr/bin/env node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(import.meta.url)
const output=path.resolve(root,'../DOC/agent--ST桥接重构/task-手机连接/baseline/p1-electron-registry.json')
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'nc-phone-electron-'))
const pnpm=path.join(root,'node_modules/.pnpm')
const esbuild=require(path.join(pnpm,fs.readdirSync(pnpm).find(name=>name.startsWith('esbuild@')),'node_modules/esbuild/lib/main.js'))
try{
 const bundle=path.join(temp,'registry.cjs'),runner=path.join(temp,'runner.cjs'),receipt=path.join(temp,'receipt.json')
 await esbuild.build({entryPoints:[path.join(root,'src/main/features/phone/registry.ts')],outfile:bundle,bundle:true,platform:'node',format:'cjs',external:['electron'],logLevel:'silent'})
 fs.writeFileSync(runner,[
  "const {app,ipcMain}=require('electron'),fs=require('node:fs'),assert=require('node:assert/strict')",
  'app.setPath("userData",'+JSON.stringify(path.join(temp,'userData'))+')',
  'app.whenReady().then(async()=>{try{',
  ' const {installPhoneRegistry,registry,dispatch}=require('+JSON.stringify(bundle)+')',
  ' installPhoneRegistry();const first=ipcMain.handle;installPhoneRegistry();assert.equal(ipcMain.handle,first)',
  ' const listener=(_event,value)=>({value});ipcMain.handle("phone:electron-probe",listener);assert.equal(registry.get("phone:electron-probe"),listener)',
  ' assert.deepEqual(await dispatch("phone:electron-probe",[42]),{value:42});assert.throws(()=>ipcMain.handle("phone:electron-probe",()=>null));assert.equal(registry.size,1)',
  ' ipcMain.removeHandler("phone:electron-probe");assert.equal(registry.size,0)',
  ' fs.writeFileSync('+JSON.stringify(receipt)+',JSON.stringify({status:"PASS",recorded:new Date().toISOString(),electron:process.versions.electron,node:process.versions.node,mutable:true,reentrant:true,sameListener:true,dispatch:true,duplicatePreserves:true,removeSynchronized:true}));app.exit(0)',
  '}catch(error){fs.writeFileSync('+JSON.stringify(receipt)+',JSON.stringify({status:"FAIL",error:String(error.stack)}));app.exit(1)}})',
 ].join('\n'))
 const env={...process.env};delete env.ELECTRON_RUN_AS_NODE
 const child=spawn(require('electron'),[runner],{cwd:root,env,stdio:'ignore'})
 const timer=setTimeout(()=>child.kill(),30_000)
 const exit=await new Promise((done,fail)=>{child.once('error',fail);child.once('close',done)});clearTimeout(timer)
 if(!fs.existsSync(receipt))throw new Error('Electron exited without receipt: '+exit)
 const result=JSON.parse(fs.readFileSync(receipt,'utf8'));fs.writeFileSync(output,JSON.stringify({...result,exit},null,2)+'\n');console.log(JSON.stringify(result));process.exitCode=exit===0&&result.status==='PASS'?0:1
}finally{fs.rmSync(temp,{recursive:true,force:true,maxRetries:5,retryDelay:100})}
