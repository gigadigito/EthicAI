import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
const url='/js/candle-battles/tests/visual.html';

// The engine chain imports its siblings with the build revision query
// (money-flow-visual.js?v=REV -> money-flow.js?v=REV). Tests must load the
// exact same module instance or the receive buffer is not shared with it.
const moneyFlowModuleUrl=async(page)=>{
 const game=await (await page.request.get('/js/dist/candle-battles/game.js')).text();
 const query=game.match(/money-flow-visual\.js(\?v=[0-9a-z]+)?/)?.[1]??'';
 return `/js/dist/candle-battles/money-flow.js${query}`;
};

test('arena logos follow the match, share cached textures and keep a symbol fallback',async({page})=>{
 const requested=[];
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+9N9sAAAAASUVORK5CYII=','base64');
 await page.route('**/futurebol/team-logo/*',route=>{
  const symbol=decodeURIComponent(new URL(route.request().url()).pathname.split('/').pop());
  requested.push(symbol);
  return route.fulfill(symbol==='MISS'?{status:404}:{contentType:'image/png',body:png});
 });
 await page.goto('/js/candle-battles/tests/shell.html');
 await page.addStyleTag({path:'Components/Shared/CandleBattlesHost.razor.css'});
 await page.waitForFunction(()=>window.ready);
 const feed=(matchId,leftSymbol,rightSymbol)=>({matchId,leftSymbol,rightSymbol,left:null,right:null,rounds:[],status:'live',finished:false,expectedRounds:18});
 await page.evaluate(feed=>window.engine.receive(feed,true),feed(1,'ALTUSDT','GTCUSDT'));
 await expect.poll(()=>page.evaluate(()=>window.engine.logos.size)).toBe(2);
 const first=await page.evaluate(()=>{
  const e=window.engine,left=e.logos.get('left'),right=e.logos.get('right');
  return {left:{x:left.x,y:left.y,width:left.displayWidth,height:left.displayHeight,depth:left.depth,key:left.texture.key},right:{x:right.x,y:right.y,width:right.displayWidth,height:right.displayHeight,depth:right.depth,key:right.texture.key},fighterDepth:e.left.root.depth};
 });
 expect(first.left).toMatchObject({x:97,y:237,depth:.6,key:'coin-ALTUSDT'});
 expect(first.right).toMatchObject({x:1183,y:237,depth:.6,key:'coin-GTCUSDT'});
 expect(first.left.width).toBe(first.right.width);
 expect(first.left.height).toBe(first.right.height);
 expect(first.fighterDepth).toBeGreaterThan(first.left.depth);
 await page.waitForLoadState('networkidle');
 const count=requested.length;
 await page.evaluate(feed=>window.engine.receive(feed,false),feed(1,'ALTUSDT','GTCUSDT'));
 expect(requested).toHaveLength(count);
 await page.evaluate(feed=>window.engine.receive(feed,true),feed(2,'ALTUSDT','ALTUSDT'));
 await expect.poll(()=>page.evaluate(()=>window.engine.logos.get('right')?.texture.key)).toBe('coin-ALTUSDT');
 expect(await page.evaluate(()=>window.engine.scene.textures.exists('coin-GTCUSDT'))).toBe(false);
 await page.evaluate(feed=>window.engine.receive(feed,true),feed(3,'MISS','ALTUSDT'));
 await expect.poll(()=>page.evaluate(()=>window.engine.loadingLogos.size)).toBe(0);
 expect(await page.evaluate(()=>({fallback:window.engine.logoFallbacks.get('left')?.text,leftLogo:window.engine.logos.has('left')}))).toEqual({fallback:'MISS',leftLogo:false});
 await page.setViewportSize({width:390,height:844});
 expect(await page.locator('#arena canvas').evaluate(canvas=>canvas.getBoundingClientRect().width)).toBeLessThanOrEqual(390);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
test('dashboard shows server-aligned countdown, confirmed history and mobile layout',async({page},testInfo)=>{
 await page.goto('/js/candle-battles/tests/shell.html');
 await page.addStyleTag({path:'Components/Shared/CandleBattlesHost.razor.css'});
 await page.waitForFunction(()=>window.engine&&window.ready);
 const initial=await page.evaluate(async()=>{
  const {demoRound,PERIOD}=await import('/js/dist/candle-battles/model.js');
  const aligned=Math.floor(Date.now()/PERIOD)*PERIOD;
  const source=demoRound(0);
  const forming=(c)=>({...c,openTime:aligned,closeTime:aligned+PERIOD,updatedAt:aligned+145000,confirmed:false});
  window.fixtureRound={...source,id:`44:5m:${aligned}`,matchId:44,left:{...source.left,openTime:aligned,closeTime:aligned+PERIOD,updatedAt:aligned+PERIOD},right:{...source.right,openTime:aligned,closeTime:aligned+PERIOD,updatedAt:aligned+PERIOD}};
  window.fixtureFeed={matchId:44,leftSymbol:'BTC',rightSymbol:'ETH',left:forming(source.left),right:forming(source.right),rounds:[],status:'live',finished:false,matchStartTime:aligned+60000,expectedRounds:18,serverTime:aligned+145000};
  window.engine.receive(window.fixtureFeed,true);
  return {countdown:document.querySelector('[data-cb="countdown"]').textContent,progress:document.querySelector('[data-cb="progress"]').getAttribute('aria-valuenow'),match:document.querySelector('[data-cb="matchTime"]').textContent};
 });
 expect(initial.countdown).toMatch(/^02:3[45]$/);expect(Number(initial.progress)).toBe(48);expect(initial.match).toContain('01:25');
 await page.screenshot({path:testInfo.outputPath('candle-battles-desktop.png'),fullPage:true});
 const confirmed=await page.evaluate(()=>{
  window.fixtureFeed.serverTime=window.fixtureRound.left.closeTime+1000;
  window.engine.receive(window.fixtureFeed,false);
  const waiting=document.querySelector('[data-cb="countdown"]').textContent;
  window.fixtureFeed.rounds=[window.fixtureRound];window.engine.receive(window.fixtureFeed,false);window.engine.receive(window.fixtureFeed,false);
  window.engine.update(100);
  return {waiting,active:!!window.engine.active,rounds:window.engine.history.length};
 });
 expect(confirmed.waiting).toMatch(/^04:5[89]$/);expect(confirmed.active).toBe(true);expect(confirmed.rounds).toBe(1);
 await page.evaluate(()=>{window.engine.command('replay');window.engine.command('pause');});
 const held=await page.evaluate(()=>{const before=window.engine.replayElapsed;window.engine.update(1000);return window.engine.replayElapsed===before;});
 expect(held).toBe(true);
 await page.setViewportSize({width:390,height:844});
 await page.screenshot({path:testInfo.outputPath('candle-battles-mobile.png'),fullPage:true});
 const overflow=await page.evaluate(()=>({width:window.innerWidth,scroll:document.documentElement.scrollWidth,items:[...document.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().right>window.innerWidth+1).slice(0,8).map(e=>({tag:e.tagName,cls:e.className,right:e.getBoundingClientRect().right}))}));
 expect(overflow.scroll,JSON.stringify(overflow)).toBeLessThanOrEqual(overflow.width);
});
test('comic bubbles follow fighters, pause with playback, survive combat and clear on restart',async({page})=>{
 await page.goto(url+'?kind=game');await page.waitForFunction(()=>window.engine&&window.ready);
 const first=await page.evaluate(()=>{const e=window.engine;e.command('restart');e.update(100);e.update(100);e.update(100);e.update(100);return {text:e.bubble.textContent,visible:!e.bubble.hidden,left:parseFloat(e.bubble.style.left)};});
 expect(first.visible).toBe(true);expect(first.text.length).toBeGreaterThan(0);
 const clearance=await page.evaluate(()=>{const e=window.engine,canvas=e.game.canvas.getBoundingClientRect(),speaker=e.currentLine.side==='left'?e.left:e.right;
  const bubble=e.bubble.getBoundingClientRect(),foot=canvas.top+(speaker.root.y+speaker.root.list[2].y)*canvas.height/480;
  return foot-bubble.bottom;});
 expect(clearance).toBeGreaterThan(100);
 const held=await page.evaluate(firstText=>{const e=window.engine;e.command('pause');e.update(5000);return e.bubble.textContent===firstText&& !e.bubble.hidden;},first.text);
 expect(held).toBe(true);
 await page.evaluate(()=>{const e=window.engine;e.left.root.x+=45;e.right.root.x+=45;e.positionBubble();});
 expect(await page.evaluate(()=>parseFloat(window.engine.bubble.style.left))).toBeGreaterThan(first.left);
 await page.evaluate(()=>window.engine.command('pause'));
 await page.evaluate(async()=>{const e=window.engine;const {demoRound}=await import('/js/dist/candle-battles/model.js');e.begin(demoRound(0));});
 expect(await page.evaluate(()=>window.engine.bubble.hidden)).toBe(false);
 expect(await page.evaluate(()=>window.engine.bubble.textContent)).toBe(first.text);
 await page.evaluate(()=>window.engine.command('restart'));
 expect(await page.evaluate(()=>window.engine.bubble.hidden)).toBe(true);
 await page.setViewportSize({width:390,height:844});
 await page.waitForTimeout(100);
 const mobile=await page.evaluate(()=>{const e=window.engine;e.update(100);e.update(100);e.update(100);e.update(100);const b=e.bubble.getBoundingClientRect(),h=e.host.getBoundingClientRect();return {visible:!e.bubble.hidden,left:b.left,right:b.right,hostLeft:h.left,hostRight:h.right};});
 expect(mobile.visible).toBe(true);expect(mobile.left).toBeGreaterThanOrEqual(mobile.hostLeft);expect(mobile.right).toBeLessThanOrEqual(mobile.hostRight);
});
test('small, medium, large, doji and extreme wicks preserve accessory sizes for both teams',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await page.waitForFunction(()=>window.ready);
 const before=await page.evaluate(()=>window.fighters.map(x=>({face:x.fighter.faceSize,g:x.fighter.geometry,color:x.fighter.outlineColor})));
 expect(new Set(before.map(x=>JSON.stringify(x.face))).size).toBe(1);
 expect(before[3].g.height).toBe(0);expect(before[8].g.height).toBe(0);
 expect(before[0].color).toBe(0x54ff72);expect(before[5].color).toBe(0xff354f);
 await expect(page).toHaveScreenshot('v2-modular-candles.png');
 await page.evaluate(()=>window.reverse());
 const after=await page.evaluate(()=>window.fighters.map(x=>({face:x.fighter.faceSize,color:x.fighter.outlineColor})));
 expect(after.map(x=>x.face)).toEqual(before.map(x=>x.face));expect(after[0].color).toBe(0xff354f);expect(after[5].color).toBe(0x54ff72);
 await expect(page).toHaveScreenshot('v2-direction-reversal.png');expect(errors).toEqual([]);
});
test('arcade plays rounds, replays, resizes, pauses and releases the canvas',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(url+'?kind=game');await page.waitForFunction(()=>window.engine&&document.querySelector('#arena').dataset.ready==='true');
 await page.evaluate(()=>{window.engine.command('restart');window.engine.command('pause');window.engine.showDemoForming(0);window.engine.updateClocks();});
 await expect(page).toHaveScreenshot('v2-arcade-arena.png');
 await page.evaluate(()=>window.engine.command('start'));
 await expect.poll(()=>page.evaluate(()=>window.engine.snapshot().tiles.length),{timeout:12000}).toBeGreaterThan(0);
 await page.evaluate(()=>window.engine.command('pause'));const snapshot=await page.evaluate(()=>window.engine.snapshot());
 await page.setViewportSize({width:390,height:844});await expect(page.locator('canvas')).toBeVisible();
 expect(await page.locator('canvas').evaluate(c=>c.getBoundingClientRect().width)).toBeLessThanOrEqual(390);
 await page.evaluate(()=>{window.engine.command('replay');window.engine.command('speed',10);window.engine.replayElapsed=300000-200;});
 await expect.poll(()=>page.evaluate(()=>window.engine.snapshot().tiles.length),{timeout:7000}).toBeGreaterThanOrEqual(snapshot.tiles.length);
 await page.evaluate(()=>window.engine.dispose());await expect(page.locator('canvas')).toHaveCount(0);expect(errors).toEqual([]);
});

test('live Money Flow renders bounded positive and negative effects, then clears them for replay',async({page},testInfo)=>{
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(url+'?kind=live');await page.waitForFunction(()=>window.engine&&window.ready);
 const flowUrl=await moneyFlowModuleUrl(page);
  const visual=await page.evaluate(async(flowUrl)=>{
   const engine=window.engine;
   const open=Math.floor(Date.now()/300000)*300000,event=new Date(open+1000).toISOString();
   engine.receive({matchId:88,leftSymbol:'BTCUSDT',rightSymbol:'ETHUSDT',left:null,right:null,rounds:[],status:'live',finished:false,matchStartTime:open,serverTime:open+5000},true);
   const flow=await import(flowUrl);
   const batch=(symbol,sequence,firstPrice,lastPrice,isPartial=false)=>({matchId:88,symbol,sequence,windowStartUtc:new Date(open).toISOString(),windowEndUtc:event,eventTimeUtc:event,receivedAtUtc:event,publishedAtUtc:event,tradeCount:24,totalBaseQuantity:'1',takerBuyBaseQuantity:'1',takerSellBaseQuantity:'0',takerBuyQuote:'120',takerSellQuote:'20',netQuote:'100',firstPrice,lastPrice,highPrice:lastPrice,lowPrice:firstPrice,isPartial});
  flow.receiveMoneyFlowBatch(batch('BTCUSDT',1,'100','100.4'));
  flow.receiveMoneyFlowBatch(batch('ETHUSDT',1,'100','99.6',true));
  for(let index=0;index<10;index++) engine.update(50);
  return engine.inspect().moneyFlow;
 },flowUrl);
 expect(visual.active).toBe(true);expect(visual.renderMode).toBe('sprites');expect(visual.collectors.enabled).toBe(false);expect(visual.bags).toBeGreaterThan(0);expect(visual.signs).toBeGreaterThan(0);
 expect(visual.counters).toEqual({left:{buy:120,sell:20,partial:false},right:{buy:120,sell:20,partial:true}});
 expect(await page.evaluate(()=>{
  const panels=window.engine.flowPanels;
  return {left:{buy:panels.get('left').buyLabel.text,sell:panels.get('left').sellLabel.text},right:{buy:panels.get('right').buyLabel.text,sell:panels.get('right').sellLabel.text}};
 })).toEqual({left:{buy:'↑ BUY PRESSURE',sell:'↓ SELL PRESSURE'},right:{buy:'↑ BUY PRESSURE',sell:'↓ SELL PRESSURE'}});
 const panelTypography=await page.evaluate(()=>{
  const panel=window.engine.flowPanels.get('left');
  return {labelSize:parseFloat(String(panel.buyLabel.style.fontSize)),valueSize:parseFloat(String(panel.buyValue.style.fontSize)),stroke:Number(panel.buyLabel.style.strokeThickness)};
 });
 expect(panelTypography.labelSize).toBeGreaterThanOrEqual(13);
 expect(panelTypography.valueSize).toBeGreaterThan(panelTypography.labelSize);
 expect(panelTypography.stroke).toBeGreaterThanOrEqual(1);
 expect(visual.left.displayedCandle).toBeGreaterThan(.5);expect(visual.right.displayedCandle).toBeGreaterThan(.5);
 expect(visual.bags).toBeLessThanOrEqual(12);expect(visual.signs).toBeLessThanOrEqual(12);
 await page.screenshot({path:testInfo.outputPath('money-flow-live.png'),fullPage:true});
 const replay=await page.evaluate(()=>{window.engine.command('replay');window.engine.update(16);return window.engine.inspect().moneyFlow;});
 expect(replay.active).toBe(false);expect(replay.bags).toBe(0);expect(replay.signs).toBe(0);
 expect(replay.counters).toEqual(visual.counters);
 expect(errors).toEqual([]);
});

test('sprite collectors reserve each bag once, animate both polarities and clear safely on replay',async({page},testInfo)=>{
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(url+'?kind=live&collectors=1&quality=high');
 await page.waitForFunction(()=>window.engine&&window.ready);
 const flowUrl=await moneyFlowModuleUrl(page);
  const observed=await page.evaluate(async(flowUrl)=>{
   const engine=window.engine;
   const open=Math.floor(Date.now()/300000)*300000,event=new Date(open+1000).toISOString();
   engine.receive({matchId:91,leftSymbol:'BTCUSDT',rightSymbol:'ETHUSDT',left:null,right:null,rounds:[],status:'live',finished:false,matchStartTime:open,serverTime:open+5000},true);
   const flow=await import(flowUrl);
   const batch=(symbol,sequence,firstPrice,lastPrice)=>({matchId:91,symbol,sequence,windowStartUtc:new Date(open).toISOString(),windowEndUtc:event,eventTimeUtc:event,receivedAtUtc:event,publishedAtUtc:event,tradeCount:40,totalBaseQuantity:'2',takerBuyBaseQuantity:'1',takerSellBaseQuantity:'1',takerBuyQuote:'200',takerSellQuote:'100',netQuote:'100',firstPrice,lastPrice,highPrice:String(Math.max(+firstPrice,+lastPrice)),lowPrice:String(Math.min(+firstPrice,+lastPrice)),isPartial:false});
  for(let sequence=1;sequence<=12;sequence++){
   flow.receiveMoneyFlowBatch(batch('BTCUSDT',sequence,'100',String(100+sequence*.55)));
   flow.receiveMoneyFlowBatch(batch('ETHUSDT',sequence,'100',String(100-sequence*.55)));
  }
  const seen={positive:false,negative:false,reserved:false,collecting:false,carried:false,masked:false,portal:false,angelTop:false,completedPositive:false,completedNegative:false,movedFollow:false,frames:new Set(),maxLeft:0,maxRight:0,ownershipValid:true};
  let prior=new Map(),pendingMove=null;
  for(let tick=0;tick<85;tick++){
   engine.update(75);
   const moneyFlow=engine.inspect().moneyFlow,cycles=moneyFlow.collectors.cycles,bags=moneyFlow.bagStates;
   const current=new Map(cycles.map(c=>[c.id,c.polarity]));
   for(const [id,polarity] of prior)if(!current.has(id))seen[polarity==='positive'?'completedPositive':'completedNegative']=true;
   prior=current;
   if(pendingMove){const moved=cycles.find(c=>c.id===pendingMove.id);seen.movedFollow ||= !!moved&&moved.x>pendingMove.before+5;pendingMove=null;}
   seen.maxLeft=Math.max(seen.maxLeft,cycles.filter(c=>c.side==='left').length);
   seen.maxRight=Math.max(seen.maxRight,cycles.filter(c=>c.side==='right').length);
   const cycleBagIds=cycles.map(c=>c.bagId),owners=bags.filter(b=>b.ownerId).map(b=>b.ownerId);
   if(new Set(cycleBagIds).size!==cycleBagIds.length||new Set(owners).size!==owners.length) seen.ownershipValid=false;
   for(const cycle of cycles){
    seen[cycle.polarity]=true;seen.masked ||= cycle.masked;seen.portal ||= cycle.portalVisible;seen.angelTop ||= cycle.polarity==='positive'&&cycle.y<40;
    if(cycle.frame) seen.frames.add(cycle.frame);
    const owned=bags.find(b=>b.id===cycle.bagId);
    if(!owned||owned.ownerId!==cycle.id) seen.ownershipValid=false;
    if(!seen.movedFollow&&!pendingMove&&cycle.side==='left'&&cycle.state==='angel-approach'){pendingMove={id:cycle.id,before:cycle.x};engine.left.root.x+=90;}
   }
   for(const bag of bags){if(bag.state==='RESERVED')seen.reserved=true;if(bag.state==='COLLECTING')seen.collecting=true;if(bag.state==='CARRIED')seen.carried=true;}
  }
  return {...seen,frames:[...seen.frames],snapshot:engine.inspect().moneyFlow};
 },flowUrl);

 expect(observed.snapshot.renderMode).toBe('sprites');
 expect(observed.snapshot.collectors.quality).toBe('high');
 expect(observed.positive).toBe(true);expect(observed.negative).toBe(true);
 expect(observed.reserved).toBe(true);expect(observed.collecting).toBe(true);expect(observed.carried).toBe(true);
 expect(observed.portal).toBe(true);expect(observed.masked).toBe(true);
 expect(observed.angelTop).toBe(true);expect(observed.completedPositive).toBe(true);expect(observed.completedNegative).toBe(true);
 expect(observed.movedFollow).toBe(true);
 expect(observed.ownershipValid).toBe(true);
 expect(observed.maxLeft).toBeLessThanOrEqual(2);expect(observed.maxRight).toBeLessThanOrEqual(2);
 expect(observed.frames.some(frame=>frame.startsWith('angel-'))).toBe(true);
 expect(observed.frames.some(frame=>frame.startsWith('demon-'))).toBe(true);
 await page.screenshot({path:testInfo.outputPath('money-flow-sprite-collectors.png'),fullPage:true});
 await page.setViewportSize({width:390,height:844});
 await page.evaluate(()=>window.engine.game.scale.refresh());
 await expect.poll(()=>page.locator('#arena canvas').evaluate(canvas=>canvas.getBoundingClientRect().width)).toBeLessThanOrEqual(390);
 await page.screenshot({path:testInfo.outputPath('money-flow-sprite-collectors-mobile.png'),fullPage:true});
 const replay=await page.evaluate(()=>{window.engine.command('replay');window.engine.update(16);return window.engine.inspect().moneyFlow;});
 expect(replay.collectors.active).toBe(0);expect(replay.bags).toBe(0);expect(replay.signs).toBe(0);
 expect(errors).toEqual([]);
});

test('positive bag wings capture open, closed and exact angel handoff states',async({page},testInfo)=>{
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(url+'?kind=live&collectors=1&quality=low');
 await page.waitForFunction(()=>window.engine&&window.ready);
 const flowUrl=await moneyFlowModuleUrl(page);
 const setup=await page.evaluate(async(flowUrl)=>{
  const engine=window.engine;
  const open=Math.floor(Date.now()/300000)*300000,event=new Date(open+1000).toISOString();
  engine.receive({matchId:98,leftSymbol:'BTCUSDT',rightSymbol:'ETHUSDT',left:null,right:null,rounds:[],status:'live',finished:false,matchStartTime:open,serverTime:open+5000},true);
  const flow=await import(flowUrl);
  flow.receiveMoneyFlowBatch({matchId:98,symbol:'BTCUSDT',sequence:1,windowStartUtc:new Date(open).toISOString(),windowEndUtc:event,eventTimeUtc:event,receivedAtUtc:event,publishedAtUtc:event,tradeCount:24,totalBaseQuantity:'1',takerBuyBaseQuantity:'1',takerSellBaseQuantity:'0',takerBuyQuote:'120',takerSellQuote:'0',netQuote:'120',firstPrice:'100',lastPrice:'100.4',highPrice:'100.4',lowPrice:'100',isPartial:false});
  return true;
 },flowUrl);
 expect(setup).toBe(true);

 const openState=await page.evaluate(()=>{
  const engine=window.engine;
  for(let tick=0;tick<80;tick++){
   engine.update(40);
   const bag=engine.inspect().moneyFlow.bagStates.find(item=>item.polarity==='positive'&&item.wingsVisible);
   if(bag&&bag.wingsFrame==='positive-bag-wings-1')return bag;
  }
  return null;
 });
 expect(openState,'positive bag exposes open wings while waiting').not.toBeNull();
 expect(openState.state).toBe('AVAILABLE');
 await page.screenshot({path:testInfo.outputPath('money-flow-wings-open.png'),fullPage:true});

 const closedState=await page.evaluate(()=>{
  const engine=window.engine;
  for(let tick=0;tick<80;tick++){
   engine.update(40);
   const bag=engine.inspect().moneyFlow.bagStates.find(item=>item.polarity==='positive'&&item.wingsVisible);
   if(bag&&bag.wingsFrame==='positive-bag-wings-2')return bag;
  }
  return null;
 });
 expect(closedState,'positive bag exposes closed wings while waiting').not.toBeNull();
 expect(closedState.state).toBe('AVAILABLE');
 await page.screenshot({path:testInfo.outputPath('money-flow-wings-closed.png'),fullPage:true});

 const handoff=await page.evaluate(()=>{
  const engine=window.engine;
  for(let tick=0;tick<220;tick++){
   engine.update(40);
   const state=engine.inspect().moneyFlow;
   const carried=state.bagStates.find(item=>item.polarity==='positive'&&item.state==='CARRIED');
   if(carried)return carried;
  }
  return null;
 });
 expect(handoff,'positive bag reaches the angel handoff').not.toBeNull();
 expect(handoff.wingsVisible,'loose wings disappear at GRAB/CARRIED').toBe(false);
 await page.screenshot({path:testInfo.outputPath('money-flow-wings-handoff.png'),fullPage:true});
 expect(errors).toEqual([]);
});

test('collector feature gates preserve procedural, demo and social-capture fallbacks',async({page})=>{
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/games/candle-battles/assets/money-flow-collectors.*',route=>route.fulfill({status:404,body:''}));
 await page.route('**/games/candle-battles/assets/money-flow-effects.*',route=>route.fulfill({status:404,body:''}));
 await page.goto(url+'?kind=live&collectors=1');await page.waitForFunction(()=>window.engine&&window.ready);
 const flowUrl=await moneyFlowModuleUrl(page);
  const fallback=await page.evaluate(async(flowUrl)=>{
   const engine=window.engine;
   const open=Math.floor(Date.now()/300000)*300000,event=new Date(open+1000).toISOString();
   engine.receive({matchId:92,leftSymbol:'BTCUSDT',rightSymbol:'ETHUSDT',left:null,right:null,rounds:[],status:'live',finished:false,matchStartTime:open,serverTime:open+5000},true);
   const flow=await import(flowUrl);
   flow.receiveMoneyFlowBatch({matchId:92,symbol:'BTCUSDT',sequence:1,windowStartUtc:new Date(open).toISOString(),windowEndUtc:event,eventTimeUtc:event,receivedAtUtc:event,publishedAtUtc:event,tradeCount:30,totalBaseQuantity:'3',takerBuyBaseQuantity:'2',takerSellBaseQuantity:'1',takerBuyQuote:'220',takerSellQuote:'100',netQuote:'120',firstPrice:'100',lastPrice:'101',highPrice:'101',lowPrice:'100',isPartial:false});
  for(let index=0;index<12;index++)engine.update(50);
  return engine.inspect().moneyFlow;
 },flowUrl);
 expect(fallback.renderMode).toBe('procedural');expect(fallback.collectors.enabled).toBe(false);expect(fallback.bags).toBeGreaterThan(0);
 await page.evaluate(()=>window.engine.dispose());expect(await page.locator('canvas').count()).toBe(0);
 await page.unroute('**/games/candle-battles/assets/money-flow-collectors.*');await page.unroute('**/games/candle-battles/assets/money-flow-effects.*');
 await page.goto(url+'?kind=game&collectors=1');await page.waitForFunction(()=>window.engine&&window.ready);
 expect(await page.evaluate(()=>window.engine.inspect().moneyFlow)).toBeNull();
 await page.goto(url+'?kind=live&collectors=1&social=1');await page.waitForFunction(()=>window.engine&&window.ready);
 expect(await page.evaluate(()=>window.engine.inspect().moneyFlow)).toBeNull();
 expect(errors).toEqual([]);
});

test('money flow mock scenarios stay per-symbol, bounded and isolated across replay and match switches',async({page},testInfo)=>{
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(url+'?kind=live');await page.waitForFunction(()=>window.engine&&window.ready);
 const flowUrl=await moneyFlowModuleUrl(page);
  const rising=await page.evaluate(async(flowUrl)=>{
   const engine=window.engine;
   const {demoRound}=await import('/js/dist/candle-battles/model.js');
   const open=Math.floor(Date.now()/300000)*300000,event=new Date(open+1000).toISOString();
    const sourceRound=demoRound(0);
    const round={...sourceRound,left:{...sourceRound.left,openTime:open,closeTime:open+300000,updatedAt:open+300000},right:{...sourceRound.right,openTime:open,closeTime:open+300000,updatedAt:open+300000},id:`88:5m:${open}`};
   window.__flowOpen=open;
   // Real OHLC candles feed the original overhead indicator while Money Flow
   // runs its own effects: the screenshot must show both without duplication.
   engine.receive({matchId:88,leftSymbol:'BTCUSDT',rightSymbol:'ETHUSDT',left:round.left,right:round.right,rounds:[round],status:'live',finished:false,matchStartTime:open,serverTime:open+5000},true);
   const flow=await import(flowUrl);
   window.__flow=flow;
   window.__batch=(matchId,symbol,sequence,firstPrice,lastPrice,isPartial=false)=>({matchId,symbol,sequence,windowStartUtc:new Date(window.__flowOpen).toISOString(),windowEndUtc:event,eventTimeUtc:event,receivedAtUtc:event,publishedAtUtc:event,tradeCount:24,totalBaseQuantity:'1',takerBuyBaseQuantity:'1',takerSellBaseQuantity:'0',takerBuyQuote:'120',takerSellQuote:'20',netQuote:'100',firstPrice,lastPrice,highPrice:lastPrice,lowPrice:firstPrice,isPartial});
  // 1. sustained rise on the left symbol only
  let price=100;
  for(let sequence=1;sequence<=8;sequence++){ price=Number((price*1.004).toFixed(4)); flow.receiveMoneyFlowBatch(window.__batch(88,'BTCUSDT',sequence,'100',String(price))); engine.update(120); }
  return engine.inspect().moneyFlow;
 },flowUrl);
 expect(rising.left.positiveEnergy).toBeGreaterThan(0);expect(rising.left.displayedCandle).toBeGreaterThan(.5);
 expect(rising.bags).toBeGreaterThan(0);expect(rising.signs).toBeGreaterThan(0);
 await page.screenshot({path:testInfo.outputPath('money-flow-positive.png'),fullPage:true});

 const falling=await page.evaluate(async()=>{
  const engine=window.engine;
  // 2. sustained fall on the right symbol only (identical sequence numbers)
  let price=100;
  for(let sequence=1;sequence<=8;sequence++){ price=Number((price*.996).toFixed(4)); window.__flow.receiveMoneyFlowBatch(window.__batch(88,'ETHUSDT',sequence,'100',String(price))); engine.update(120); }
  return engine.inspect().moneyFlow;
 });
 expect(falling.right.negativeEnergy).toBeGreaterThan(0);expect(falling.right.displayedCandle).toBeGreaterThan(.5);
 expect(falling.left.displayedCandle).toBeGreaterThan(.5);
 expect(falling.bags).toBeLessThanOrEqual(12);expect(falling.signs).toBeLessThanOrEqual(12);
 await page.screenshot({path:testInfo.outputPath('money-flow-negative.png'),fullPage:true});

 const steady=await page.evaluate(async()=>{
  const engine=window.engine,out={};
  // 3. rapid alternation on the left symbol keeps objects bounded
  let price=100;
  for(let sequence=9;sequence<=24;sequence++){ price=Number((price*(sequence%2?1.006:.994)).toFixed(4)); window.__flow.receiveMoneyFlowBatch(window.__batch(88,'BTCUSDT',sequence,'100',String(price))); engine.update(90); }
  out.alternating=engine.inspect().moneyFlow;
  // 4. stable price emits nothing new and decays
  for(let sequence=25;sequence<=31;sequence++){ window.__flow.receiveMoneyFlowBatch(window.__batch(88,'BTCUSDT',sequence,String(price),String(price))); engine.update(120); }
  for(let index=0;index<25;index++) engine.update(120);
  out.stable=engine.inspect().moneyFlow;
  // 5. reconnect replays are dropped as duplicates
  const before=out.stable.bags+out.stable.signs;
  for(let sequence=1;sequence<=8;sequence++){ window.__flow.receiveMoneyFlowBatch(window.__batch(88,'BTCUSDT',sequence,'100','100.4')); }
  engine.update(120);
  out.reconnect=engine.inspect().moneyFlow;
  out.reconnectBefore=before;
  // 6. partial batch after a gap is accepted with reduced strength
  window.__flow.receiveMoneyFlowBatch(window.__batch(88,'BTCUSDT',40,'100','101'));
  engine.update(120);
  out.gap=engine.inspect().moneyFlow;
  return out;
 });
 expect(steady.alternating.bags).toBeLessThanOrEqual(12);
 expect(Math.abs(steady.alternating.left.accumulator)).toBeLessThanOrEqual(1);
 expect(steady.stable.left.positiveEnergy+steady.stable.left.negativeEnergy)
  .toBeLessThan(steady.alternating.left.positiveEnergy+steady.alternating.left.negativeEnergy);
 expect(steady.gap.buffer.gaps).toBeGreaterThanOrEqual(1);
 expect(steady.gap.bags+steady.gap.signs).toBeLessThanOrEqual(12);

 // 7. replay isolates and clears the presentation
 const replay=await page.evaluate(()=>{window.engine.command('replay');window.engine.update(16);return window.engine.inspect().moneyFlow;});
 expect(replay.active).toBe(false);expect(replay.bags).toBe(0);expect(replay.signs).toBe(0);

 // 8. switching matches resets the visual state for the new pair
  const switched=await page.evaluate(async()=>{
   const engine=window.engine;
   const {demoRound}=await import('/js/dist/candle-battles/model.js');
   const round=demoRound(1),open=window.__flowOpen;
   engine.command('start');
   engine.receive({matchId:89,leftSymbol:'BTCUSDT',rightSymbol:'ETHUSDT',left:round.left,right:round.right,rounds:[round],status:'live',finished:false,matchStartTime:open,serverTime:open+5000},true);
  window.__flow.receiveMoneyFlowBatch(window.__batch(89,'BTCUSDT',1,'100','100.4'));
  engine.update(50);
  return engine.inspect().moneyFlow;
 });
 expect(switched.matchId).toBe(89);
 expect(switched.left.accumulator).toBeLessThanOrEqual(1);

 // 9. finishing the match disables the flow entirely
 const finished=await page.evaluate(async()=>{
  const engine=window.engine;
  engine.receive({matchId:89,leftSymbol:'BTCUSDT',rightSymbol:'ETHUSDT',left:null,right:null,rounds:[],status:'finished',finished:true},true);
  engine.update(50);
  return engine.inspect().moneyFlow;
 });
 expect(finished.active).toBe(false);expect(finished.bags).toBe(0);
 expect(errors).toEqual([]);
});

test('money flow bag sprites drive real atlas frames across the expanded region',async({page},testInfo)=>{
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(url+'?kind=live&collectors=1');await page.waitForFunction(()=>window.engine&&window.ready);
 const flowUrl=await moneyFlowModuleUrl(page);
 await page.evaluate(async({flowUrl})=>{
  const engine=window.engine;
  const open=Math.floor(Date.now()/300000)*300000,event=new Date(open+1000).toISOString();
   engine.receive({matchId:93,leftSymbol:'BTCUSDT',rightSymbol:'ETHUSDT',left:null,right:null,rounds:[],status:'live',finished:false,matchStartTime:open,serverTime:open+5000},true);
  window.__flow=await import(flowUrl);
  window.__seq=0;
  window.__drive=(direction)=>{
   const flow=window.__flow;
   const batch=(symbol,sequence,firstPrice,lastPrice)=>({matchId:93,symbol,sequence,windowStartUtc:new Date(open).toISOString(),windowEndUtc:event,eventTimeUtc:event,receivedAtUtc:event,publishedAtUtc:event,tradeCount:28,totalBaseQuantity:'1',takerBuyBaseQuantity:'1',takerSellBaseQuantity:'0',takerBuyQuote:'120',takerSellQuote:'20',netQuote:'100',firstPrice,lastPrice,highPrice:lastPrice,lowPrice:firstPrice,isPartial:false});
   const sequence=++window.__seq;
   const leftMove=direction==='inverted'?-1:1;
   flow.receiveMoneyFlowBatch(batch('BTCUSDT',sequence,'100',String(100+leftMove*.55)));
   flow.receiveMoneyFlowBatch(batch('ETHUSDT',sequence,'100',String(100-leftMove*.55)));
   const seen={falling:false,landing:false,resting:false,frames:new Set(),signFrames:new Set(),spread:{left:[Infinity,-Infinity],right:[Infinity,-Infinity]},outOfBounds:false,burnDuringAvailable:false};
   for(let tick=0;tick<10;tick++){
    engine.update(55);
    const state=engine.inspect().moneyFlow;
    for(const bag of state.bagStates){
     seen.frames.add(bag.frame);
     if(/^bag-fall-/.test(bag.frame))seen.falling=true;
     if(/^bag-squash-/.test(bag.frame))seen.landing=true;
     if(bag.frame==='bag-fall-1')seen.resting=true;
     if(bag.state==='AVAILABLE'&&/^bag-burn-/.test(bag.frame))seen.burnDuringAvailable=true;
     if(bag.state!=='CARRIED'){
      const spread=seen.spread[bag.side];
      spread[0]=Math.min(spread[0],bag.x);spread[1]=Math.max(spread[1],bag.x);
      const inRegion=(bag.x>=170&&bag.x<=570)||(bag.x>=710&&bag.x<=1110);
      if(!inRegion||bag.y<235||bag.y>475)seen.outOfBounds=true;
     }
    }
    for(const sign of state.signStates)seen.signFrames.add(`${sign.polarity}:${sign.frame}`);
   }
   return {falling:seen.falling,landing:seen.landing,resting:seen.resting,outOfBounds:seen.outOfBounds,
    burnDuringAvailable:seen.burnDuringAvailable,spread:seen.spread,
    frames:[...seen.frames],signFrames:[...seen.signFrames]};
  };
 },{flowUrl});
 const merged={falling:false,landing:false,resting:false,outOfBounds:false,burnDuringAvailable:false,frames:new Set(),signFrames:new Set(),spread:{left:[Infinity,-Infinity],right:[Infinity,-Infinity]}};
 for(let round=0;round<6;round++){
  const seen=await page.evaluate(direction=>window.__drive(direction),round%2?'inverted':'normal');
  merged.falling||=seen.falling;merged.landing||=seen.landing;merged.resting||=seen.resting;
  merged.outOfBounds||=seen.outOfBounds;merged.burnDuringAvailable||=seen.burnDuringAvailable;
  for(const frame of seen.frames)merged.frames.add(frame);
  for(const frame of seen.signFrames)merged.signFrames.add(frame);
  for(const side of ['left','right']){
   merged.spread[side][0]=Math.min(merged.spread[side][0],seen.spread[side][0]);
   merged.spread[side][1]=Math.max(merged.spread[side][1],seen.spread[side][1]);
  }
  if(round===1)await page.screenshot({path:testInfo.outputPath('money-flow-bag-positive-falling.png'),fullPage:true});
  if(round===4)await page.screenshot({path:testInfo.outputPath('money-flow-bag-negative-resting.png'),fullPage:true});
 }
 const snapshot=await page.evaluate(()=>window.engine.inspect().moneyFlow);
 expect(snapshot.renderMode).toBe('sprites');
 expect(merged.falling,'fall bags use bag-fall frames').toBe(true);
 expect(merged.landing,'landing bags use bag-squash frames').toBe(true);
 expect(merged.resting,'resting bags hold the plain bag-fall-1 frame').toBe(true);
 expect(merged.frames.has('procedural')).toBe(false);
  expect([...merged.signFrames].some(frame=>frame.startsWith('positive:')&&/\sUSDT$/.test(frame)),'positive labels use the quote currency').toBe(true);
  expect([...merged.signFrames].some(frame=>frame.startsWith('negative:')&&/\sUSDT$/.test(frame)),'negative labels use the quote currency').toBe(true);
 expect(merged.spread.left[1]-merged.spread.left[0],'left side bags spread across the region').toBeGreaterThan(150);
 expect(merged.spread.right[1]-merged.spread.right[0],'right side bags spread across the region').toBeGreaterThan(150);
 expect(merged.outOfBounds,'every visible bag stays in its safe half').toBe(false);
 expect(merged.burnDuringAvailable,'available bags never burn').toBe(false);
 await page.screenshot({path:testInfo.outputPath('money-flow-arena-desktop.png'),fullPage:true});
 await page.setViewportSize({width:390,height:844});
 await page.evaluate(()=>window.engine.game.scale.refresh());
 await expect.poll(()=>page.locator('#arena canvas').evaluate(canvas=>canvas.getBoundingClientRect().width)).toBeLessThanOrEqual(390);
 await page.screenshot({path:testInfo.outputPath('money-flow-arena-mobile.png'),fullPage:true});
 const replay=await page.evaluate(()=>{window.engine.command('replay');window.engine.update(16);return window.engine.inspect().moneyFlow;});
 expect(replay.bags).toBe(0);expect(replay.signs).toBe(0);expect(replay.terminalFx).toBe(0);
 expect(errors).toEqual([]);
});

test('negative bags stay available after landing and burn only at the end',async({page},testInfo)=>{
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(url+'?kind=live&collectors=1&quality=high');await page.waitForFunction(()=>window.engine&&window.ready);
 const flowUrl=await moneyFlowModuleUrl(page);
 const run=await page.evaluate(async({flowUrl})=>{
  const engine=window.engine;
  const open=Math.floor(Date.now()/300000)*300000,event=new Date(open+1000).toISOString();
   engine.receive({matchId:94,leftSymbol:'BTCUSDT',rightSymbol:'ETHUSDT',left:null,right:null,rounds:[],status:'live',finished:false,matchStartTime:open,serverTime:open+5000},true);
  const flow=await import(flowUrl);
  const batch=(symbol,sequence,firstPrice,lastPrice)=>({matchId:94,symbol,sequence,windowStartUtc:new Date(open).toISOString(),windowEndUtc:event,eventTimeUtc:event,receivedAtUtc:event,publishedAtUtc:event,tradeCount:30,totalBaseQuantity:'1',takerBuyBaseQuantity:'1',takerSellBaseQuantity:'0',takerBuyQuote:'110',takerSellQuote:'30',netQuote:'80',firstPrice,lastPrice,highPrice:firstPrice,lowPrice:lastPrice,isPartial:false});
  const seen={availableRest:false,carried:false,portal:false,maxTerminalFx:0,prematureBurn:false,completedNegative:false};
  let prior=new Map();
  for(let tick=1;tick<=170;tick++){
   flow.receiveMoneyFlowBatch(batch('BTCUSDT',tick,'100',String(100-tick*.4)));
   flow.receiveMoneyFlowBatch(batch('ETHUSDT',tick,'100',String(100-tick*.4)));
   engine.update(60);
   const state=engine.inspect().moneyFlow,cycles=state.collectors.cycles;
   const current=new Map(cycles.map(c=>[c.id,c.polarity]));
   for(const [id,polarity] of prior)if(!current.has(id)&&polarity==='negative')seen.completedNegative=true;
   prior=current;
   for(const cycle of cycles){if(cycle.polarity==='negative'&&cycle.portalVisible)seen.portal=true;}
   seen.maxTerminalFx=Math.max(seen.maxTerminalFx,state.terminalFx);
   for(const bag of state.bagStates){
    if(bag.state==='AVAILABLE'&&bag.frame==='bag-fall-1'&&bag.polarity==='negative')seen.availableRest=true;
    if(bag.state==='CARRIED')seen.carried=true;
    if(/^bag-burn-/.test(bag.frame))seen.prematureBurn=true;
   }
  }
  return seen;
 },{flowUrl});
 expect(run.availableRest,'negative bags rest as plain bags after landing').toBe(true);
 expect(run.carried,'a demon picks the bag up').toBe(true);
 expect(run.portal,'the infernal portal opens').toBe(true);
 expect(run.completedNegative,'the demon handoff completes').toBe(true);
 expect(run.maxTerminalFx,'the burn sequence plays at the ending').toBeGreaterThanOrEqual(1);
 expect(run.prematureBurn,'bag-burn never runs while a bag is live').toBe(false);
 await page.screenshot({path:testInfo.outputPath('money-flow-demon-portal.png'),fullPage:true});
 const replay=await page.evaluate(()=>{window.engine.command('replay');window.engine.update(16);return window.engine.inspect().moneyFlow;});
 expect(replay.bags).toBe(0);expect(replay.terminalFx).toBe(0);
 expect(errors).toEqual([]);
});

test('financial labels have one bag owner, follow collection and clear with the bag',async({page})=>{
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(url+'?kind=live&collectors=1&quality=high&diagnostics=1');await page.waitForFunction(()=>window.engine&&window.ready);
 const flowUrl=await moneyFlowModuleUrl(page);
 const result=await page.evaluate(async({flowUrl})=>{
  const engine=window.engine;
  const open=Math.floor(Date.now()/300000)*300000,event=new Date(open+1000).toISOString();
  engine.receive({matchId:98,leftSymbol:'BTCUSDT',rightSymbol:'ETHUSDT',left:null,right:null,rounds:[],status:'live',finished:false,matchStartTime:open,serverTime:open+5000},true);
  const flow=await import(flowUrl);
  const batch=(symbol,sequence)=>({matchId:98,symbol,sequence,windowStartUtc:new Date(open).toISOString(),windowEndUtc:event,eventTimeUtc:event,receivedAtUtc:event,publishedAtUtc:event,tradeCount:32,totalBaseQuantity:'1',takerBuyBaseQuantity:'1',takerSellBaseQuantity:'1',takerBuyQuote:'120',takerSellQuote:'80',netQuote:'40',firstPrice:'100',lastPrice:'100.2',highPrice:'100.3',lowPrice:'99.9',isPartial:false});
  let orphan=false,duplicate=false,sawCarried=false,sawDemonHidden=false,maxCarryGap=0,maxSignPool=0,minRenderedGap=Infinity,maxRenderedGap=-Infinity;
  for(let tick=1;tick<=230;tick++){
   flow.receiveMoneyFlowBatch(batch('BTCUSDT',tick));flow.receiveMoneyFlowBatch(batch('ETHUSDT',tick));engine.update(60);
   const state=engine.inspect().moneyFlow,bags=new Map(state.bagStates.map(bag=>[bag.id,bag])),labelsByBag=new Map();
   maxSignPool=Math.max(maxSignPool,state.signPoolSize);
   for(const label of state.signStates){
    if(!bags.has(label.bagId))orphan=true;
    labelsByBag.set(label.bagId,(labelsByBag.get(label.bagId)??0)+1);
    if(label.visible&&label.geometry){minRenderedGap=Math.min(minRenderedGap,label.geometry.gapPx);maxRenderedGap=Math.max(maxRenderedGap,label.geometry.gapPx);}
   }
   for(const bag of state.bagStates)if(labelsByBag.get(bag.id)!==1)duplicate=true;
   for(const cycle of state.collectors.cycles){
    const bag=bags.get(cycle.bagId),label=state.signStates.find(item=>item.bagId===cycle.bagId);
    if(!bag||bag.state!=='CARRIED'||!label)continue;
    sawCarried=true;maxCarryGap=Math.max(maxCarryGap,Math.hypot(bag.x-cycle.x,bag.y-cycle.y));
    if(cycle.polarity==='negative'&&(cycle.state==='demon-descend'||cycle.state==='demon-disappear')&&!label.visible)sawDemonHidden=true;
   }
  }
  engine.command('replay');engine.update(16);
  const replay=engine.inspect().moneyFlow;
  return {orphan,duplicate,sawCarried,sawDemonHidden,maxCarryGap,maxSignPool,minRenderedGap,maxRenderedGap,replayBags:replay.bags,replayLabels:replay.signs};
 },{flowUrl});
 expect(result.orphan,'labels never outlive their bag').toBe(false);
 expect(result.duplicate,'each active bag owns exactly one label').toBe(false);
 expect(result.sawCarried,'a label was observed during collection').toBe(true);
 expect(result.sawDemonHidden,'demon descent clips the carried label').toBe(true);
 expect(result.maxCarryGap,'the label binding uses the collector-updated bag position').toBeLessThanOrEqual(1);
 expect(result.minRenderedGap,'rendered labels never overlap their bag').toBeGreaterThanOrEqual(3.9);
 expect(result.maxRenderedGap,'rendered labels stay immediately beside their bag').toBeLessThanOrEqual(4.1);
 expect(result.maxSignPool,'label objects stay within the bag pool bound').toBeLessThanOrEqual(12);
 expect(result.replayBags).toBe(0);expect(result.replayLabels).toBe(0);expect(errors).toEqual([]);
});

test('angels and demons reach lateral bags inside the safe arena',async({page},testInfo)=>{
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(url+'?kind=live&collectors=1&quality=high');await page.waitForFunction(()=>window.engine&&window.ready);
 const flowUrl=await moneyFlowModuleUrl(page);
 const run=await page.evaluate(async({flowUrl})=>{
  const engine=window.engine;
  const open=Math.floor(Date.now()/300000)*300000,event=new Date(open+1000).toISOString();
   engine.receive({matchId:95,leftSymbol:'BTCUSDT',rightSymbol:'ETHUSDT',left:null,right:null,rounds:[],status:'live',finished:false,matchStartTime:open,serverTime:open+5000},true);
  const flow=await import(flowUrl);
  const batch=(symbol,sequence,firstPrice,lastPrice)=>({matchId:95,symbol,sequence,windowStartUtc:new Date(open).toISOString(),windowEndUtc:event,eventTimeUtc:event,receivedAtUtc:event,publishedAtUtc:event,tradeCount:32,totalBaseQuantity:'1',takerBuyBaseQuantity:'1',takerSellBaseQuantity:'0',takerBuyQuote:'120',takerSellQuote:'20',netQuote:'100',firstPrice,lastPrice,highPrice:lastPrice,lowPrice:firstPrice,isPartial:false});
  const seen={maxGrabGap:0,grabSamples:0,outOfBounds:false,portalSpread:{left:[Infinity,-Infinity],right:[Infinity,-Infinity]},cycleSpread:{left:[Infinity,-Infinity],right:[Infinity,-Infinity]},portalOut:false,angelTop:false,demonBottom:false};
  for(let tick=1;tick<=170;tick++){
   const leftMove=tick%2?1:-1;
   flow.receiveMoneyFlowBatch(batch('BTCUSDT',tick,'100',String(100+leftMove*.55)));
   flow.receiveMoneyFlowBatch(batch('ETHUSDT',tick,'100',String(100-leftMove*.55)));
   engine.update(60);
   const state=engine.inspect().moneyFlow,cycles=state.collectors.cycles,bags=state.bagStates;
   for(const cycle of cycles){
    const spread=seen.cycleSpread[cycle.side];
    spread[0]=Math.min(spread[0],cycle.x);spread[1]=Math.max(spread[1],cycle.x);
    if(cycle.x<78||cycle.x>1202||cycle.y<-95||(!cycle.masked&&cycle.y>478)){
     seen.outOfBounds=true;
     if(!seen.outSample)seen.outSample={state:cycle.state,side:cycle.side,x:+cycle.x.toFixed(1),y:+cycle.y.toFixed(1),masked:cycle.masked};
    }
    if(cycle.polarity==='positive'&&cycle.y<40)seen.angelTop=true;
    if(cycle.state==='demon-emerge'||cycle.state==='demon-idle'){
     const portal=seen.portalSpread[cycle.side];
     portal[0]=Math.min(portal[0],cycle.x);portal[1]=Math.max(portal[1],cycle.x);
     if((cycle.side==='left'&&(cycle.x<178||cycle.x>562))||(cycle.side==='right'&&(cycle.x<718||cycle.x>1102)))seen.portalOut=true;
    }
    if(cycle.state==='angel-grab'||cycle.state==='demon-grab'||cycle.state==='demon-tug'){
     const owned=bags.find(b=>b.id===cycle.bagId);
     if(owned){seen.grabSamples++;seen.maxGrabGap=Math.max(seen.maxGrabGap,Math.abs(cycle.x-owned.x));}
    }
   }
  }
  return {...seen,cycleSpread:seen.cycleSpread,portalSpread:seen.portalSpread};
 },{flowUrl});
 expect(run.grabSamples,'collectors reached bags during capture').toBeGreaterThan(0);
 expect(run.maxGrabGap,'the collector sprite sits on the bag it captures').toBeLessThan(60);
 expect(run.cycleSpread.left[1]-run.cycleSpread.left[0],'left collectors move laterally').toBeGreaterThan(80);
 expect(run.cycleSpread.right[1]-run.cycleSpread.right[0],'right collectors move laterally').toBeGreaterThan(80);
 expect(run.portalOut,'portals stay inside the safe floor region').toBe(false);
  expect(run.outOfBounds,`collectors stay inside their arena half: ${JSON.stringify(run.outSample)}`).toBe(false);
 expect(run.angelTop,'angels ascend past the top of the arena').toBe(true);
 await page.screenshot({path:testInfo.outputPath('money-flow-collectors-lateral.png'),fullPage:true});
 expect(errors).toEqual([]);
});

test('reduced motion freezes effect frames and quality presets bound collectors',async({page})=>{
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(url+'?kind=live&collectors=1&reduced=1');await page.waitForFunction(()=>window.engine&&window.ready);
 const flowUrl=await moneyFlowModuleUrl(page);
 const reduced=await page.evaluate(async({flowUrl})=>{
  const engine=window.engine;
  const open=Math.floor(Date.now()/300000)*300000,event=new Date(open+1000).toISOString();
   engine.receive({matchId:96,leftSymbol:'BTCUSDT',rightSymbol:'ETHUSDT',left:null,right:null,rounds:[],status:'live',finished:false,matchStartTime:open,serverTime:open+5000},true);
  const flow=await import(flowUrl);
  const batch=(symbol,sequence,lastPrice)=>({matchId:96,symbol,sequence,windowStartUtc:new Date(open).toISOString(),windowEndUtc:event,eventTimeUtc:event,receivedAtUtc:event,publishedAtUtc:event,tradeCount:24,totalBaseQuantity:'1',takerBuyBaseQuantity:'1',takerSellBaseQuantity:'0',takerBuyQuote:'120',takerSellQuote:'20',netQuote:'100',firstPrice:'100',lastPrice,highPrice:lastPrice,lowPrice:'100',isPartial:false});
   const bagFrames=[];const signFrames=[];
  for(let tick=1;tick<=40;tick++){
   flow.receiveMoneyFlowBatch(batch('BTCUSDT',tick,String(100+tick*.4)));
   engine.update(60);
   const state=engine.inspect().moneyFlow;
    for(const bag of state.bagStates)if(bag.visualPhase==='flying')bagFrames.push(bag.frame);
    for(const sign of state.signStates)signFrames.push(sign.frame);
  }
   return {reducedMotion:engine.inspect().moneyFlow.reducedMotion,bagFrames,signFrames};
 },{flowUrl});
 expect(reduced.reducedMotion).toBe(true);
  expect(reduced.bagFrames.length).toBeGreaterThan(0);
  expect(reduced.signFrames.length).toBeGreaterThan(0);
  expect(new Set(reduced.bagFrames).size,'reduced motion holds first bag frames').toBeLessThanOrEqual(2);
 await page.goto(url+'?kind=live&collectors=1&quality=low');await page.waitForFunction(()=>window.engine&&window.ready);
 const low=await page.evaluate(async({flowUrl})=>{
  const engine=window.engine;
  const open=Math.floor(Date.now()/300000)*300000,event=new Date(open+1000).toISOString();
   engine.receive({matchId:97,leftSymbol:'BTCUSDT',rightSymbol:'ETHUSDT',left:null,right:null,rounds:[],status:'live',finished:false,matchStartTime:open,serverTime:open+5000},true);
  const flow=await import(flowUrl);
  const batch=(symbol,sequence,lastPrice)=>({matchId:97,symbol,sequence,windowStartUtc:new Date(open).toISOString(),windowEndUtc:event,eventTimeUtc:event,receivedAtUtc:event,publishedAtUtc:event,tradeCount:24,totalBaseQuantity:'1',takerBuyBaseQuantity:'1',takerSellBaseQuantity:'0',takerBuyQuote:'120',takerSellQuote:'20',netQuote:'100',firstPrice:'100',lastPrice,highPrice:lastPrice,lowPrice:'100',isPartial:false});
  let maxLeft=0,maxRight=0;
  for(let tick=1;tick<=120;tick++){
   flow.receiveMoneyFlowBatch(batch('BTCUSDT',tick,String(100+tick*.4)));
   flow.receiveMoneyFlowBatch(batch('ETHUSDT',tick,String(100-tick*.4)));
   engine.update(60);
   const cycles=engine.inspect().moneyFlow.collectors.cycles;
   maxLeft=Math.max(maxLeft,cycles.filter(c=>c.side==='left').length);
   maxRight=Math.max(maxRight,cycles.filter(c=>c.side==='right').length);
  }
  return {quality:engine.inspect().moneyFlow.collectors.quality,maxLeft,maxRight,renderMode:engine.inspect().moneyFlow.renderMode};
 },{flowUrl});
 expect(low.quality).toBe('low');
 expect(low.maxLeft).toBeLessThanOrEqual(1);expect(low.maxRight).toBeLessThanOrEqual(1);
 expect(low.renderMode).toBe('sprites');
 expect(errors).toEqual([]);
});

test('decorative bounce and pulse cannot resize OHLC or fixed-size accessories; reversal passes through doji',async({page})=>{
 await page.goto(url);await page.waitForFunction(()=>window.ready);
 const result=await page.evaluate(()=>{
 const item=window.fighters[1],f=item.fighter,before=f.geometry,size=f.faceSize;
 f.setReducedMotion(false);f.update(13000,0);const decorated=f.geometry;
 const reversed={...item.c,close:200-item.c.close,low:95,updatedAt:item.c.updatedAt+100};
 f.setCandle(reversed,item.range);f.update(0,120);const halfway=f.geometry;f.update(0,120);
 return {before,decorated,size,afterSize:f.faceSize,halfway,after:f.geometry,scaleY:f.root.scaleY,close:f.financialSnapshot.close};
 });
 expect(result.decorated).toEqual(result.before);expect(result.size).toEqual(result.afterSize);expect(result.scaleY).toBe(1);
 expect(result.halfway.height).toBe(0);expect(result.close).toBe(97);expect(result.after.height).toBeCloseTo(result.before.height,8);
});

test('fighters stay below candles and action frames contain one team character',async({page})=>{
 await page.goto(url);await page.waitForFunction(()=>window.ready);
 const positions=await page.evaluate(()=>{
  const actions=['run','punch','break'];
  return [0,1,2,5,6,7].map((index)=>{
   const fighter=window.fighters[index].fighter;
   const sprite=fighter.root.list[2],action=actions[index%5];
   fighter.setPose(action==='run'?'APPROACHING':action==='punch'?'ATTACKING':'DESTROYING',false);
   sprite.setFrame(`fighter-${fighter.side}-neutral-${action}-${action==='break'?1:action==='punch'?3:2}`);
   fighter.update(0,0);
   return {candleBottom:fighter.geometry.lowY,spriteFoot:sprite.y,frame:sprite.frame.name};
  });
 });
 expect(positions.every(x=>x.candleBottom<x.spriteFoot-40)).toBe(true);
 expect(positions.every(x=>x.frame.includes('-neutral-'))).toBe(true);
 await expect(page).toHaveScreenshot('v2-isolated-fighters.png');
});
test('LIVE reconciles immutable history and heartbeat never creates points',async({page})=>{
 await page.goto(url+'?kind=live');await page.waitForFunction(()=>window.engine);
 await page.evaluate(async()=>{
 const {demoRound}=await import('/js/dist/candle-battles/model.js');
 window.fixtureRound=i=>{const r=demoRound(i);return {...r,matchId:77,id:'77:5m:'+r.left.openTime,winner:i%2?'right':'left'};};
 window.feed={matchId:77,leftSymbol:'BTC',rightSymbol:'ETH',left:{...window.fixtureRound(3).left,confirmed:false},right:{...window.fixtureRound(3).right,confirmed:false},rounds:[0,1,2].map(window.fixtureRound),status:'live',finished:false,
  matchStartTime:window.fixtureRound(0).left.openTime,expectedRounds:18,serverTime:window.fixtureRound(3).left.closeTime};
 window.engine.receive(window.feed,true);window.engine.receive(window.feed,false);
 });
 expect(await page.evaluate(()=>({mode:window.engine.mode,catchUp:window.engine.catchUpReplay,speed:window.engine.speed,completed:window.engine.completedRounds})))
  .toEqual({mode:'live',catchUp:false,speed:1,completed:3});
 await page.evaluate(()=>{for(let i=0;i<200&&window.engine.mode!=='live';i++)window.engine.update(100);});
 expect(await page.evaluate(()=>window.engine.mode)).toBe('live');
 expect((await page.evaluate(()=>window.engine.snapshot())).score).toEqual({left:2,right:1});
 await page.evaluate(()=>{window.feed.left={...window.feed.left,updatedAt:window.feed.left.updatedAt+1};window.engine.receive(window.feed,false);});
 expect((await page.evaluate(()=>window.engine.snapshot())).tiles).toHaveLength(3);
 await page.evaluate(()=>{window.feed.rounds.push(window.fixtureRound(3));window.engine.receive(window.feed,false);window.engine.receive(window.feed,true);});
 expect((await page.evaluate(()=>window.engine.snapshot())).score).toEqual({left:2,right:2});
 expect((await page.evaluate(()=>window.engine.snapshot())).tiles).toHaveLength(4);
 await page.evaluate(()=>{window.engine.command('replay');window.engine.command('speed',10);window.engine.replayElapsed=4*300000-200;window.feed.rounds.push(window.fixtureRound(4));window.engine.receive(window.feed,false);});
 await expect.poll(()=>page.evaluate(()=>window.engine.snapshot().tiles.length),{timeout:8000}).toBe(4);
 await page.evaluate(()=>window.engine.command('live'));
 expect((await page.evaluate(()=>window.engine.snapshot())).tiles).toHaveLength(5);
 expect(await page.evaluate(()=>window.engine.tileImages.every(t=>t.displayWidth===30&&t.displayHeight===30))).toBe(true);
 await page.evaluate(()=>{window.engine.command('pause');window.engine.left.root.setPosition(330,260);window.engine.right.root.setPosition(950,260);window.engine.updateClocks();});
 await expect(page).toHaveScreenshot('v2-persisted-history-arena.png');
});

test('ongoing partial history autoplays a tied score without a final celebration',async({page})=>{
 await page.goto(url+'?kind=live');await page.waitForFunction(()=>window.engine);
 const partial=await page.evaluate(async()=>{
  const {demoRound}=await import('/js/dist/candle-battles/model.js');
  const rounds=Array.from({length:14},(_,i)=>{const source=demoRound(i);const winner=i%2===0?'left':'right';return {...source,matchId:90,id:`90:5m:${source.left.openTime}`,winner};});
  window.engine.receive({matchId:90,leftSymbol:'AVAUSDT',rightSymbol:'PUMPUSDT',left:null,right:null,rounds,status:'live',finished:false,
   matchStartTime:rounds[0].left.openTime,expectedRounds:18,serverTime:rounds.at(-1).left.closeTime+1000},true);
  for(let i=0;i<500&&window.engine.mode!=='live';i++)window.engine.update(100);
  return {mode:window.engine.mode,terminal:window.engine.terminal,score:window.engine.snapshot().score,
   finished:document.querySelector('#arena').dataset.finished,leftFinal:window.engine.left.finalVisualState,
   rightFinal:window.engine.right.finalVisualState,canvas:document.querySelectorAll('#arena canvas').length};
 });
 expect(partial).toEqual({mode:'live',terminal:false,score:{left:7,right:7},finished:undefined,leftFinal:'none',rightFinal:'none',canvas:1});
});

test('historical match adopts eighteen confirmed rounds and freezes, while replay gates each candle close',async({page})=>{
 test.setTimeout(30000);
 await page.goto(url+'?kind=live');await page.waitForFunction(()=>window.engine);
 const adopted=await page.evaluate(async()=>{
  const {demoRound,MATCH_DURATION}=await import('/js/dist/candle-battles/model.js');
  const rounds=Array.from({length:18},(_,i)=>({...demoRound(i),matchId:91,id:`91:5m:${demoRound(i).left.openTime}`}));
  window.expectedScore={left:rounds.filter(r=>r.winner==='left').length,right:rounds.filter(r=>r.winner==='right').length};
  window.engine.receive({matchId:91,leftSymbol:'BTC',rightSymbol:'ETH',left:null,right:null,rounds,status:'finished',finished:true,
   matchStartTime:rounds[0].left.openTime,matchEndTime:rounds[0].left.openTime+MATCH_DURATION,expectedRounds:18},true);
  const state={mode:window.engine.mode,terminal:window.engine.terminal,score:window.engine.snapshot().score,
   tiles:window.engine.snapshot().tiles.length,status:window.engine.hud.get('status').text,
   leftFinal:window.engine.left.finalVisualState,rightFinal:window.engine.right.finalVisualState,
   matchClock:window.engine.hud.get('matchTime').text};
  window.engine.command('pause');const paused=window.engine.replayElapsed;window.engine.update(1000);
  const held=window.engine.replayElapsed===paused;
  window.engine.command('pause');
  return {...state,held};
 });
 expect(adopted.mode).toBe('live');expect(adopted.terminal).toBe(true);expect(adopted.held).toBe(true);
 expect(adopted.score).toEqual(await page.evaluate(()=>window.expectedScore));
 expect(adopted.tiles).toBe(adopted.score.left+adopted.score.right);
 expect(adopted.status).toContain('MATCH FINISHED');
 expect(adopted.matchClock).toContain('90:00');
 const decisive=await page.evaluate(()=>window.expectedScore.left!==window.expectedScore.right);
 if(decisive){expect(adopted.leftFinal==='winner'||adopted.rightFinal==='winner').toBe(true);
  expect(adopted.leftFinal==='loser'||adopted.rightFinal==='loser').toBe(true);}
 const manual=await page.evaluate(()=>{
  window.engine.command('replay');window.engine.command('speed',2);window.engine.update(100);
  const beforeClose=!!window.engine.active;
  window.engine.replayElapsed=5*60*1000-300;window.engine.update(100);const almostClosed=!!window.engine.active;
  window.engine.update(100);const atClose=!!window.engine.active;
  return {terminal:window.engine.terminal,beforeClose,almostClosed,atClose,score:window.engine.snapshot().score};
 });
 expect(manual).toEqual({terminal:false,beforeClose:false,almostClosed:false,atClose:true,score:{left:0,right:0}});
});


test('LIVE restarts the five-minute clock without awarding a point while confirmation is missing',async({page})=>{
 await page.goto(url+'?kind=live');await page.waitForFunction(()=>window.engine);
 const state=await page.evaluate(()=>{
  const now=Math.floor(Date.now()/300000)*300000+1000,start=now-300000;
  const feed={matchId:92,leftSymbol:'BTC',rightSymbol:'ETH',left:null,right:null,rounds:[],status:'waiting-confirmation',finished:false,
   matchStartTime:start,expectedRounds:18,serverTime:now};
  window.engine.receive(feed,true);window.engine.receive(feed,false);
  return {mode:window.engine.mode,score:window.engine.snapshot().score,next:window.engine.hud.get('nextBattle').text};
 });
 expect(state.mode).toBe('live');expect(state.score).toEqual({left:0,right:0});expect(state.next).toMatch(/04:5[89]/);
});

test('LIVE enters neutral close-pending state and starts the collision hit on late confirmation',async({page})=>{
 await page.goto(url+'?kind=live');await page.waitForFunction(()=>window.engine&&window.ready);
 const state=await page.evaluate(async()=>{
  const engine=window.engine,{demoRound}=await import('/js/dist/candle-battles/model.js');
  const open=Date.UTC(2026,0,1),close=open+300000,matchId=191;
  const feed={matchId,leftSymbol:'BTC',rightSymbol:'ETH',left:null,right:null,rounds:[],status:'waiting-confirmation',finished:false,
   matchStartTime:open,expectedRounds:18,serverTime:close};
  engine.receive(feed,true);engine.update(0);
  const pending={phase:engine.inspect().phase,score:engine.snapshot().score,presentation:engine.host.dataset.candleResolution,countdown:engine.hud.get('nextBattle').text};
  const source=demoRound(0),round={...source,matchId,id:`${matchId}:5m:${open}`};
  engine.receive({...feed,serverTime:close+500,rounds:[round],status:'live'},false);engine.update(16);
  const triggered={phase:engine.inspect().phase,active:engine.inspect().activeRoundId,score:engine.snapshot().score,countdown:engine.hud.get('nextBattle').text};
  engine.receive({...feed,serverTime:close+2000,rounds:[round],status:'live'},false);engine.update(16);
  return {pending,triggered,duplicate:{active:engine.inspect().activeRoundId,score:engine.snapshot().score},expectedActive:round.id};
 });
 expect(state.pending.phase).toBe('WAITING_MARKET');expect(state.pending.score).toEqual({left:0,right:0});expect(state.pending.presentation).toBe('pending');expect(state.pending.countdown).toMatch(/00:00/);
 expect(state.triggered.phase).toBe('COLLISION');expect(state.triggered.active).toBe(state.expectedActive);expect(state.triggered.score).toEqual({left:0,right:0});
 expect(state.duplicate).toEqual({active:state.expectedActive,score:{left:0,right:0}});
});

test('LIVE starts the decisive collision on the first eligible frame for every confirmation delay',async({page})=>{
 await page.goto(url+'?kind=live');await page.waitForFunction(()=>window.engine&&window.ready);
 const observations=await page.evaluate(async()=>{
  const engine=window.engine,{demoRound}=await import('/js/dist/candle-battles/model.js');
  const source=demoRound(0),open=source.left.openTime,close=open+300000;
  const delays=[0,500,2000,5000,10000];
  return delays.map((delay,index)=>{
   const matchId=300+index,round={...source,matchId,id:`${matchId}:5m:${open}`};
   const base={matchId,leftSymbol:'BTC',rightSymbol:'ETH',left:null,right:null,rounds:[],status:'waiting-confirmation',finished:false,
    matchStartTime:open,expectedRounds:18,serverTime:close};
   engine.receive(base,true);engine.update(0);
   const started=performance.now();
   engine.receive({...base,serverTime:close+delay,rounds:[round],status:'live'},false);engine.update(16);
   return {delay,elapsedMs:performance.now()-started,phase:engine.inspect().phase,active:engine.inspect().activeRoundId,
    score:engine.snapshot().score,leftPose:engine.left.posePhase,leftAnimation:engine.left.poseAction};
  });
 });
 for(const observation of observations){
  expect(observation.phase).toBe('COLLISION');
  expect(observation.active).toContain(':5m:');
  expect(observation.score).toEqual({left:0,right:0});
  expect(observation.leftPose).toBe('COLLISION');
  expect(observation.leftAnimation).toBe('punch');
  expect(observation.elapsedMs).toBeLessThan(100);
 }
});

test('LIVE keeps 00:00 through a ten-second pending result and resumes the current financial candle after the finale',async({page})=>{
 const freezeEvents=[];
 page.on('console',message=>{const text=message.text();if(text.includes('[CANDLE-FREEZE]'))freezeEvents.push({capturedAt:new Date().toISOString(),text});});
 await page.goto('/js/candle-battles/tests/shell.html?autoplay=0');await page.waitForFunction(()=>window.engine&&window.ready);
 const state=await page.evaluate(async()=>{
  const engine=window.engine,{demoRound}=await import('/js/dist/candle-battles/model.js');
  const source=demoRound(0),open=source.left.openTime,close=open+300000,matchId=410;
  const base={matchId,leftSymbol:'BTC',rightSymbol:'ETH',left:null,right:null,rounds:[],status:'waiting-confirmation',finished:false,
   matchStartTime:open,expectedRounds:18,serverTime:close};
  engine.receive(base,true);engine.update(0);
  const pending=engine.snapshot();
  engine.receive({...base,serverTime:close+10000},false);engine.update(16);
  const delayedPending={...engine.snapshot(),countdown:engine.hud.get('nextBattle').text,active:engine.active?.id??null};
  const round={...source,matchId,id:`${matchId}:5m:${open}`};
  engine.receive({...base,serverTime:close+10000,rounds:[round],status:'live'},false);engine.update(16);
  const finale={...engine.snapshot(),countdown:engine.hud.get('nextBattle').text,active:engine.active?.id??null,
   renderedCountdown:document.querySelector('[data-cb="countdown"]')?.textContent??'',renderedState:document.querySelector('[data-cb="candleState"]')?.textContent??'',
   leftFrame:engine.left?.frameName??'',rightFrame:engine.right?.frameName??''};
  for(let i=0;i<70&&engine.snapshot().finaleStatus!=='none';i++) engine.update(100);
  const resumed={...engine.snapshot(),countdown:engine.hud.get('nextBattle').text,active:engine.active?.id??null};
  return {pending,delayedPending,finale,resumed};
 });
 expect(state.pending.finaleStatus).toBe('pending');
 expect(state.pending.displayRemainingMs).toBe(0);
 expect(state.delayedPending.finaleStatus).toBe('pending');
 expect(state.delayedPending.countdown).toMatch(/00:00/);
 expect(state.delayedPending.active).toBeNull();
 expect(state.finale.finaleStatus).toBe('finale');
 expect(state.finale.countdown).toMatch(/00:00/);
 expect(state.finale.renderedCountdown).toMatch(/00:00/);
 expect(state.finale.renderedState).not.toBe('Candle forming');
 expect(state.finale.active).toContain(':5m:');
 expect(state.finale.leftFrame).toMatch(/punch|finisher-/);
 expect(state.finale.rightFrame).toMatch(/punch|finisher-/);
 expect(state.resumed.finaleStatus).toBe('none');
 expect(state.resumed.active).toBeNull();
 expect(state.resumed.displayRemainingMs).toBeGreaterThan(0);
 expect(state.resumed.displayRemainingMs).toBeLessThan(300000);
 expect(state.resumed.score.left+state.resumed.score.right).toBe(1);
 const timeline=['VERSION=diagnostic-v1','ROUND_CLOSED','RESULT_CONFIRMED','FINALE_STARTED','COLLISION_STARTED','ATTACK_FIRST_FRAME','FINALE_COMPLETED','RESUMING','RESUMED'];
 const diagnosticText=freezeEvents.map(event=>event.text).join('\n');
 for(const marker of timeline) expect(diagnosticText,`missing freeze diagnostic ${marker}`).toContain(marker);
 console.log(`[CANDLE-FREEZE-TEST] ${JSON.stringify(freezeEvents)}`);
});

test('mock LIVE follows three consecutive official UTC round transitions without stale animations',async({page})=>{
 test.setTimeout(60000);
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(url+'?kind=live');await page.waitForFunction(()=>window.engine&&window.ready);
 const flowUrl=await moneyFlowModuleUrl(page);
 await page.evaluate(async(flowUrl)=>{
  const engine=window.engine;
  const {demoRound}=await import('/js/dist/candle-battles/model.js');
  const flow=await import(flowUrl);
  const matchId=501,PERIOD=300000;
  const rounds=[0,1,2,3].map(i=>{const r=demoRound(i);return {...r,matchId,id:`${matchId}:5m:${r.left.openTime}`,winner:i%2?'right':'left'};});
  window.__flow=flow;window.__rounds=rounds;window.__period=PERIOD;
  window.__feed={matchId,leftSymbol:'BTCUSDT',rightSymbol:'ETHUSDT',left:null,right:null,rounds:[],status:'live',finished:false,
   matchStartTime:rounds[0].left.openTime,expectedRounds:18,serverTime:rounds[0].left.openTime+145000};
  window.__send=(serverTime,delivered)=>{window.__feed.serverTime=serverTime;window.__feed.rounds=delivered;engine.receive(window.__feed,false);};
  window.__batch=(symbol,sequence,eventMs)=>({matchId,symbol,sequence,windowStartUtc:new Date(eventMs).toISOString(),
   windowEndUtc:new Date(eventMs+1000).toISOString(),eventTimeUtc:new Date(eventMs).toISOString(),
   receivedAtUtc:new Date(eventMs).toISOString(),publishedAtUtc:new Date(eventMs).toISOString(),
   tradeCount:24,totalBaseQuantity:'1',takerBuyBaseQuantity:'1',takerSellBaseQuantity:'0',takerBuyQuote:'120',takerSellQuote:'20',
   netQuote:'100',firstPrice:'100',lastPrice:'100.4',highPrice:'100.4',lowPrice:'100',isPartial:false});
  window.__expectedScore=count=>rounds.slice(0,count).reduce((score,r)=>{score[r.winner]++;return score;},{left:0,right:0});
  engine.receive(window.__feed,true);
 },flowUrl);
 for(let i=0;i<3;i++){
  const openTime=Date.UTC(2026,0,1)+i*300000,roundId=`501:5m:${openTime}`;
  const mid=await page.evaluate((i)=>{
   const engine=window.engine,rounds=window.__rounds;
   // The confirmed round is delivered before its candle closes: it must never
   // start early, and its taker flow must count inside the official window.
   window.__send(rounds[i].left.openTime+145000,rounds.slice(0,i+1));
   window.__flow.receiveMoneyFlowBatch(window.__batch('BTCUSDT',100+i*2,rounds[i].left.openTime+60000));
   window.__flow.receiveMoneyFlowBatch(window.__batch('ETHUSDT',101+i*2,rounds[i].left.openTime+60000));
   engine.update(100);
   const panels=engine.flowPanels;
   return {next:engine.hud.get('nextBattle').text,active:engine.active?.id??null,completed:engine.completedRounds,
    score:engine.snapshot().score,counters:engine.inspect().moneyFlow.counters,roundId:engine.inspect().moneyFlow.roundId,
    values:{leftBuy:panels.get('left').buyValue.text,leftSell:panels.get('left').sellValue.text,
     rightBuy:panels.get('right').buyValue.text,rightSell:panels.get('right').sellValue.text},
    labels:[panels.get('left').buyLabel.text,panels.get('left').sellLabel.text]};
  },i);
  expect(mid.next).toMatch(/02:3[2345]/);
  expect(mid.active).toBeNull();
  expect(mid.completed).toBe(i);
  expect(mid.score).toEqual(await page.evaluate(count=>window.__expectedScore(count),i));
  expect(mid.roundId).toBe(roundId);
   expect(mid.counters).toMatchObject({left:{buy:120,sell:20},right:{buy:120,sell:20}});
   expect(mid.values.leftBuy).toMatch(/^~?120 USDT$/);expect(mid.values.leftSell).toMatch(/^~?20 USDT$/);
   expect(mid.values.rightBuy).toMatch(/^~?120 USDT$/);expect(mid.values.rightSell).toMatch(/^~?20 USDT$/);
  expect(mid.labels).toEqual(['↑ BUY PRESSURE','↓ SELL PRESSURE']);

  const closed=await page.evaluate((i)=>{
   const engine=window.engine,rounds=window.__rounds;
   window.__send(rounds[i].left.closeTime+2000,rounds.slice(0,i+1));
   engine.update(100);
   return {active:engine.active?.id??null,phase:engine.inspect().phase,completed:engine.completedRounds,
    score:engine.snapshot().score,counters:engine.inspect().moneyFlow.counters,next:engine.hud.get('nextBattle').text,
    tile:engine.tile??null,dropTarget:engine.dropTarget??null};
  },i);
  // A confirmed close still passes through the presentation-only finale
  // freeze; the next candle is not displayed until the collision settles.
  expect(closed.next).toMatch(/00:00/);
  expect(closed.active).toBe(roundId);
   expect(closed.phase).toBe('COLLISION');
  expect(closed.completed).toBe(i);
  expect(closed.score).toEqual(await page.evaluate(count=>window.__expectedScore(count),i));
   // The finale freeze keeps the current official Money Flow window visible;
   // it is reset only when the next live window resumes.
    expect(closed.counters).toEqual({left:{buy:120,sell:20,partial:i>0},right:{buy:120,sell:20,partial:i>0}});
  expect({tile:closed.tile,dropTarget:closed.dropTarget}).toEqual({tile:null,dropTarget:null});

  await expect.poll(async()=>page.evaluate(()=>({completed:window.engine.completedRounds,active:!!window.engine.active,
   tiles:window.engine.snapshot().tiles.length})),{timeout:15000})
   .toEqual({completed:i+1,active:false,tiles:i+1});
  expect(await page.evaluate(()=>window.engine.snapshot().score)).toEqual(await page.evaluate(count=>window.__expectedScore(count),i+1));
 }
  await page.evaluate(()=>{
  const engine=window.engine,rounds=window.__rounds;
  // The fourth resolution reaches the client only once its successor UTC
  // candle has been open for a while: it is history, not a live finisher.
  window.__send(rounds[3].left.openTime+2*window.__period+10000,rounds.slice(0,4));
  engine.update(100);
  });
  await expect.poll(()=>page.evaluate(()=>window.engine.completedRounds),{timeout:3000}).toBe(4);
  const stale=await page.evaluate(()=>{
    const engine=window.engine;
    return {active:engine.active?.id??null,completed:engine.completedRounds,phase:engine.inspect().phase,
   score:engine.snapshot().score,tile:engine.tile??null,dropTarget:engine.dropTarget??null,status:engine.hud.get('status').text};
 });
 expect(stale.active).toBeNull();
 expect(stale.completed).toBe(4);
 expect(stale.phase).toBe('WAITING_MARKET');
 expect(stale.score).toEqual({left:2,right:2});
 expect(stale.status).toContain('FORMING');
 expect({tile:stale.tile,dropTarget:stale.dropTarget}).toEqual({tile:null,dropTarget:null});
 expect(errors).toEqual([]);
});

test('a server-finished partial market window displays its confirmed final score and resets the finale for replay',async({page})=>{
  await page.goto('/js/candle-battles/tests/shell.html');await page.waitForFunction(()=>window.engine&&window.ready);
 const final=await page.evaluate(async()=>{
  const {demoRound,PERIOD}=await import('/js/dist/candle-battles/model.js');
  const {watchReadiness}=await import('/js/candleBattleSocial.mjs');
  await watchReadiness('candle-battle-social-card',true,true);
  const rounds=Array.from({length:17},(_,i)=>({...demoRound(i),matchId:93,id:`93:5m:${demoRound(i).left.openTime}`}));
  window.engine.receive({matchId:93,leftSymbol:'AVAXUSDT',rightSymbol:'OPUSDT',left:null,right:null,rounds,status:'finished',finished:true,
   matchStartTime:rounds[0].left.openTime,matchEndTime:rounds[0].left.openTime+18*PERIOD,expectedRounds:18},true);
  window.engine.command('speed',10);
  for(let i=0;i<500&&!window.engine.terminal;i++) window.engine.update(100);
  window.engine.finaleElapsed=0;window.engine.currentLine=window.engine.finale?.[0];
  return {terminal:window.engine.terminal,result:window.engine.hud.get('result').text,status:window.engine.hud.get('status').text,
   round:window.engine.hud.get('round').text,score:window.engine.snapshot().score,leftName:window.engine.hud.get('leftName').text,
   rightName:window.engine.hud.get('rightName').text,leftFinal:window.engine.left.finalVisualState,rightFinal:window.engine.right.finalVisualState,
   bubbleVisible:!window.engine.bubble.hidden,finalLine:window.engine.currentLine,
   canvas:document.querySelectorAll('#arena canvas').length,fighters:[window.engine.left.root.visible,window.engine.right.root.visible]};
 });
 expect(final.terminal).toBe(true);expect(final.result).toContain('FINAL SCORE');expect(final.result).not.toContain('INCOMPLETE');
 expect(final.round).toContain('17 / 17');expect(final.score).toEqual({left:9,right:7});
 expect(final.status).toContain('AVAX WINS');expect(final.status).not.toContain('USDT');
 expect(final.leftName).toBe('AVAX');expect(final.rightName).toBe('OP');
 expect(final.leftFinal).toBe('winner');expect(final.rightFinal).toBe('loser');
 expect(final.bubbleVisible).toBe(true);expect(final.finalLine.text.length).toBeGreaterThan(0);
 expect(final.canvas).toBe(1);expect(final.fighters).toEqual([true,true]);
 await expect.poll(()=>page.evaluate(()=>document.querySelector('#candle-battle-social-card').dataset.socialReady)).toBe('true');
 expect(await page.evaluate(()=>document.querySelector('#candle-battle-social-card').dataset.replayReady)).toBe('true');
  const dialogue=await page.evaluate(()=>{const e=window.engine;e.finaleElapsed=0;e.currentLine=e.finale?.[0];
   e.command('pause');const line=e.currentLine;e.update(1000);const held=e.currentLine===line;
   e.finaleElapsed=e.finalHolds[0]+420;e.command('pause');for(let i=0;i<3;i++)e.update(100);return {held,reply:e.currentLine};});
 expect(dialogue.held).toBe(true);expect(dialogue.reply.side).not.toBe(final.finalLine.side);
 const replay=await page.evaluate(()=>{const e=window.engine;e.command('replay');
  const fighter=(side)=>{const f=e[side],sprite=f.root.list[2];return {state:f.finalVisualState,animation:sprite.anims.currentAnim?.key,alpha:sprite.alpha,rotation:sprite.rotation,x:f.root.x};};
  return {left:fighter('left'),right:fighter('right')};});
 expect(replay.left).toEqual({state:'none',animation:'candle-left-neutral-idle',alpha:1,rotation:0,x:330});
 expect(replay.right).toEqual({state:'none',animation:'candle-right-neutral-idle',alpha:1,rotation:0,x:950});
});

test('renderer initialization reports the exact sprite asset that failed',async({page})=>{
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/games/candle-battles/assets/modular-v3.png*',route=>route.abort());
 await page.goto('/js/candle-battles/tests/shell.html');
 await expect.poll(()=>errors.find(message=>message.includes('Candle Battles asset failed to load'))??'',{timeout:8000})
  .toContain('modular');
 expect(errors.join('\n')).toContain('/games/candle-battles/assets/modular-v3.png');
 expect(await page.locator('#arena canvas').count()).toBe(0);
});

test('native controls unlock supplied audio, change volume and enter fullscreen',async({page})=>{
 const failures=[];page.on('pageerror',e=>failures.push(e.message));
 await page.goto(url+'?kind=game');await page.waitForFunction(()=>window.engine);
 await page.evaluate(()=>{
   const controls=document.createElement('div');controls.style.cssText='position:fixed;top:0;left:0;z-index:10';
   controls.innerHTML='<button data-cb-action="mute">Sound</button><button data-cb-action="fullscreen">Fullscreen</button><input aria-label="Volume" data-cb-action="volume" type="range" min="0" max="1" step="0.1">';
   document.querySelector('#arena').append(controls);
 });
 await page.getByRole('button',{name:'Sound',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>window.engine.audio.music?.readyState??0)).toBeGreaterThanOrEqual(2);
 expect(await page.evaluate(()=>window.engine.audio.muted)).toBe(false);
 await page.getByRole('slider',{name:'Volume'}).fill('0.3');
 expect(await page.evaluate(()=>window.engine.audio.master)).toBe(0.3);
 await page.getByRole('button',{name:'Fullscreen',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>!!document.fullscreenElement)).toBe(true);
 await page.getByRole('button',{name:'Fullscreen',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>!!document.fullscreenElement)).toBe(false);
  await page.evaluate(()=>window.engine.dispose());expect(failures).toEqual([]);
});

const captureCard = '#candle-battle-social-capture';
const pngSize = buffer => ({ width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) });

async function openCapture(page) {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+9N9sAAAAASUVORK5CYII=','base64');
  await page.route('**/futurebol/team-logo/*', route => route.fulfill({ contentType: 'image/png', body: png }));
  await page.goto('/js/candle-battles/tests/capture-social.html');
  await page.addStyleTag({ path: 'Components/Shared/CandleBattlesHost.razor.css' });
  await page.waitForFunction(() => window.ready);
  await page.setViewportSize({ width: 1280, height: 900 });
}

async function renderFinishedCapture(page, { matchId, left, right, leftSymbol = 'BTCUSDT', rightSymbol = 'ETHUSDT' }) {
  await openCapture(page);
  await page.evaluate(async scenario => {
    const { demoRound, MATCH_DURATION } = await import('/js/dist/candle-battles/model.js');
    const winners = [
      ...Array(scenario.left).fill('left'),
      ...Array(scenario.right).fill('right'),
      ...Array(Math.max(0, 18 - scenario.left - scenario.right)).fill('draw')
    ];
    const rounds = winners.map((winner, i) => {
      const source = demoRound(i);
      return { ...source, matchId: scenario.matchId, id: `${scenario.matchId}:5m:${source.left.openTime}`, winner };
    });
    window.setCapture({ matchId: scenario.matchId, leftSymbol: scenario.leftSymbol, rightSymbol: scenario.rightSymbol,
      scoreA: scenario.left, scoreB: scenario.right, confrontations: 18, expected: 18, finished: true, winners });
    window.engine.receive({ matchId: scenario.matchId, leftSymbol: scenario.leftSymbol, rightSymbol: scenario.rightSymbol,
      left: null, right: null, rounds, scoreLeft: scenario.left, scoreRight: scenario.right, status: 'finished', finished: true,
      matchStartTime: rounds[0].left.openTime, matchEndTime: rounds[0].left.openTime + MATCH_DURATION, expectedRounds: 18 }, true);
    await window.watchCapture();
  }, { matchId, left, right, leftSymbol, rightSymbol });
  await expect.poll(() => page.evaluate(card => document.querySelector(card).dataset.socialReady, captureCard), { timeout: 30000 }).toBe('true');
}

async function captureState(page) {
  return page.evaluate(card => {
    const root = document.querySelector(card);
    const box = element => {
      const r = element.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    const rootRect = box(root);
    const arenaRect = box(document.querySelector('.cbs-capture__arena'));
    const scoreRect = box(document.querySelector('.cbs-capture__score'));
    const canvasRect = box(document.querySelector('#arena'));
    const engine = window.engine;
    const view = engine.scene.cameras.main.worldView;
    const toScreen = (x, y) => ({
      x: canvasRect.left + (x - view.x) / view.width * canvasRect.width,
      y: canvasRect.top + (y - view.y) / view.height * canvasRect.height });
    const fighter = side => {
      const f = engine[side];
      const sprite = f.root.list[2];
      const geom = f.geometry;
      const feetY = f.root.y + sprite.y;
      const faceY = f.root.y + sprite.y - 165;
      const candleTopY = geom ? f.root.y - 60 + geom.highY : faceY;
      const topY = Math.min(candleTopY, faceY - 30);
      const halfWidth = 80;
      const toScreenY = y => canvasRect.top + (y - view.y) / view.height * canvasRect.height;
      const toScreenX = x => canvasRect.left + (x - view.x) / view.width * canvasRect.width;
      return {
        worldInside: topY >= view.top && feetY <= view.bottom
          && f.root.x - halfWidth >= view.left && f.root.x + halfWidth <= view.right,
        heightRatio: (feetY - topY) / view.height,
        screen: { left: toScreenX(f.root.x - halfWidth), top: toScreenY(topY), right: toScreenX(f.root.x + halfWidth), bottom: toScreenY(feetY) }
      };
    };
    const bubble = side => {
      const element = document.querySelector(`[data-cb-capture-bubble="${side}"]`);
      return { text: element.textContent.trim(), rect: box(element) };
    };
    const overlap = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const leftBubble = bubble('left'), rightBubble = bubble('right');
    const leftFighter = fighter('left'), rightFighter = fighter('right');
    const logos = { count: engine.logos.size, textures: [...engine.logos.values()].map(image => image.texture.key) };
    const tiles = [...document.querySelectorAll('[data-cb-capture-rounds] i')].map(element => element.className);
    const replay = { catchUp: engine.catchUpReplay, elapsed: engine.replayElapsed, index: engine.replayIndex };
    const overflow = [...root.querySelectorAll('*')]
      .map(element => ({ element, rect: element.getBoundingClientRect() }))
      .filter(({ element, rect }) => rect.width > 0 && !element.hidden && (rect.left < rootRect.left - 1 || rect.right > rootRect.right + 1 || rect.top < rootRect.top - 1 || rect.bottom > rootRect.bottom + 1))
      .slice(0, 6).map(({ element }) => element.className || element.tagName);
    return {
      socialReady: root.dataset.socialReady, captureFrame: root.dataset.captureFrame,
      replayReady: root.dataset.replayReady, matchStatus: root.dataset.matchStatus,
      arenaFrame: document.querySelector('#arena').dataset.captureFrame,
      poster: { width: rootRect.width, height: rootRect.height },
      regions: { header: box(document.querySelector('.cbs-capture__header')).height, stage: box(document.querySelector('.cbs-capture__stage')).height, footer: box(document.querySelector('.cbs-capture__footer')).height },
      canvasInsideArena: canvasRect.left >= arenaRect.left - 1 && canvasRect.right <= arenaRect.right + 1
        && canvasRect.top >= arenaRect.top - 1 && canvasRect.bottom <= arenaRect.bottom + 1,
      operationalDom: document.querySelectorAll('.candle-battles__toolbar, .candle-battles__audio, .candle-battles__dashboard, .candle-battles__bottom, .candle-battles__final, .candle-battles__footer, .candle-battles__arena-status, .candle-battles__force').length,
      visibleControls: [...document.querySelectorAll('button, select, input')].filter(element => !element.hidden && element.offsetParent !== null).length,
      scoreText: document.querySelector('.cbs-capture__points').textContent.replace(/\s+/g, ' ').trim(),
      stateLine: document.querySelector('.cbs-capture__state-line').textContent.trim(),
      fighters: { left: leftFighter, right: rightFighter },
      bubbles: {
        left: leftBubble, right: rightBubble,
        separate: !overlap(leftBubble.rect, rightBubble.rect),
        clearScore: leftBubble.rect.bottom <= scoreRect.top + 1 && rightBubble.rect.bottom <= scoreRect.top + 1,
        clearFighters: !overlap(leftBubble.rect, leftFighter.screen) && !overlap(rightBubble.rect, rightFighter.screen)
          && !overlap(leftBubble.rect, rightFighter.screen) && !overlap(rightBubble.rect, leftFighter.screen)
      },
      logos,
      tiles: {
        total: tiles.length,
        left: tiles.filter(name => name === 'is-left').length,
        right: tiles.filter(name => name === 'is-right').length,
        draw: tiles.filter(name => name === 'is-draw').length,
        pending: tiles.filter(name => name === 'is-pending').length
      },
      replay,
      overflow
    };
  }, captureCard);
}

function assertPoster(state, tiles) {
  expect(state.poster).toEqual({ width: 1200, height: 675 });
  expect(state.regions.header).toBeCloseTo(80, 0);
  expect(state.regions.stage).toBeCloseTo(515, 0);
  expect(state.regions.footer).toBeCloseTo(80, 0);
  expect(state.operationalDom).toBe(0);
  expect(state.visibleControls).toBe(0);
  expect(state.canvasInsideArena).toBe(true);
  expect(state.fighters.left.worldInside).toBe(true);
  expect(state.fighters.right.worldInside).toBe(true);
  expect(state.fighters.left.heightRatio).toBeGreaterThan(0.28);
  expect(state.fighters.right.heightRatio).toBeGreaterThan(0.28);
  for (const bubble of [state.bubbles.left, state.bubbles.right]) {
    expect(bubble.text.length).toBeGreaterThan(0);
    expect(bubble.rect.width).toBeGreaterThan(0);
    expect(bubble.rect.height).toBeGreaterThan(0);
  }
  expect(state.bubbles.separate).toBe(true);
  expect(state.bubbles.clearScore).toBe(true);
  expect(state.bubbles.clearFighters).toBe(true);
  expect(state.logos.count).toBe(2);
  expect(state.logos.textures.every(key => key.startsWith('coin-'))).toBe(true);
  expect(state.tiles).toMatchObject(tiles);
  expect(state.replay).toEqual({ catchUp: false, elapsed: 0, index: 0 });
  expect(state.overflow).toEqual([]);
  expect(state.captureFrame).toBe('frozen');
  expect(state.arenaFrame).toBe('frozen');
}

test('compact social capture is a fixed 1200x675 poster without any game controls', async ({ page }, testInfo) => {
  test.setTimeout(60000);
  await openCapture(page);
  await page.evaluate(async () => {
    const { demoRound, PERIOD } = await import('/js/dist/candle-battles/model.js');
    const rounds = Array.from({ length: 14 }, (_, i) => {
      const source = demoRound(i);
      return { ...source, matchId: 90, id: `90:5m:${source.left.openTime}`, winner: i % 2 === 0 ? 'left' : 'right' };
    });
    const forming = candle => ({ ...candle, openTime: rounds.at(-1).left.openTime + PERIOD, closeTime: rounds.at(-1).left.openTime + 2 * PERIOD, updatedAt: rounds.at(-1).left.closeTime + 1000, confirmed: false });
    window.setCapture({ matchId: 90, leftSymbol: 'AVAUSDT', rightSymbol: 'PUMPUSDT', scoreA: 7, scoreB: 7, confrontations: 14, expected: 18, finished: false, winners: rounds.map(round => round.winner) });
    window.engine.receive({ matchId: 90, leftSymbol: 'AVAUSDT', rightSymbol: 'PUMPUSDT', left: forming(rounds.at(-1).left), right: forming(rounds.at(-1).right),
      rounds, status: 'live', finished: false, matchStartTime: rounds[0].left.openTime, expectedRounds: 18, serverTime: rounds.at(-1).left.closeTime + 1000 }, true);
    await window.watchCapture();
  });
  await expect.poll(() => page.evaluate(card => document.querySelector(card).dataset.socialReady, captureCard), { timeout: 30000 }).toBe('true');
  const state = await captureState(page);
  assertPoster(state, { total: 18, left: 7, right: 7, draw: 0, pending: 4 });
  expect(state.matchStatus).toBe('in_progress');
  expect(state.replayReady).toBe('true');
  expect(state.scoreText).toContain('7');
  expect(state.stateLine).toMatch(/Round 14 of 18/i);
  expect(await page.evaluate(() => ({ left: window.engine.left.finalVisualState, right: window.engine.right.finalVisualState, score: window.engine.snapshot().score })))
    .toEqual({ left: 'none', right: 'none', score: { left: 7, right: 7 } });
  const shot = await page.locator(captureCard).screenshot({ path: testInfo.outputPath('candle-battle-social-capture-ongoing.png') });
  expect(pngSize(shot)).toEqual({ width: 1200, height: 675 });
});

test('compact social capture freezes the victory frame of a finished match', async ({ page }, testInfo) => {
  test.setTimeout(60000);
  await openCapture(page);
  await page.evaluate(async () => {
    const { demoRound, MATCH_DURATION } = await import('/js/dist/candle-battles/model.js');
    const rounds = Array.from({ length: 18 }, (_, i) => ({ ...demoRound(i), matchId: 91, id: `91:5m:${demoRound(i).left.openTime}` }));
    window.expectedTiles = {
      left: rounds.filter(round => round.winner === 'left').length,
      right: rounds.filter(round => round.winner === 'right').length,
      draw: rounds.filter(round => round.winner === 'draw').length
    };
    window.setCapture({ matchId: 91, leftSymbol: 'RUNEUSDT', rightSymbol: 'STRKUSDT',
      scoreA: rounds.filter(r => r.winner === 'left').length, scoreB: rounds.filter(r => r.winner === 'right').length,
      confrontations: 18, expected: 18, finished: true, winners: rounds.map(round => round.winner) });
    window.engine.receive({ matchId: 91, leftSymbol: 'RUNEUSDT', rightSymbol: 'STRKUSDT', left: null, right: null, rounds, status: 'finished', finished: true,
      matchStartTime: rounds[0].left.openTime, matchEndTime: rounds[0].left.openTime + MATCH_DURATION, expectedRounds: 18 }, true);
    await window.watchCapture();
  });
  await expect.poll(() => page.evaluate(card => document.querySelector(card).dataset.socialReady, captureCard), { timeout: 30000 }).toBe('true');
  const state = await captureState(page);
  const expectedTiles = await page.evaluate(() => window.expectedTiles);
  assertPoster(state, { total: 18, ...expectedTiles, pending: 0 });
  expect(state.matchStatus).toBe('finished');
  expect(state.replayReady).toBe('true');
  expect(state.stateLine).toMatch(/Final result/i);
  const finale = await page.evaluate(() => ({ left: window.engine.left.finalVisualState, right: window.engine.right.finalVisualState,
    leftBubble: document.querySelector('[data-cb-capture-bubble="left"]').className,
    rightBubble: document.querySelector('[data-cb-capture-bubble="right"]').className,
    winnerTag: document.querySelector('[data-cb-capture="tagA"]').hidden === false || document.querySelector('[data-cb-capture="tagB"]').hidden === false }));
  expect(finale.left === 'winner' || finale.right === 'winner').toBe(true);
  expect(finale.left === 'loser' || finale.right === 'loser').toBe(true);
  expect(finale.winnerTag).toBe(true);
  expect(`${finale.leftBubble} ${finale.rightBubble}`).toContain('candle-battles__bubble--shout');
  expect(`${finale.leftBubble} ${finale.rightBubble}`).toContain('candle-battles__bubble--thought');
  const shot = await page.locator(captureCard).screenshot({ path: testInfo.outputPath('candle-battle-social-capture-finished.png') });
  expect(pngSize(shot)).toEqual({ width: 1200, height: 675 });
});

test('compact social capture exports 1200x675 on mobile viewports too', async ({ page }, testInfo) => {
  test.setTimeout(60000);
  await openCapture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(async () => {
    const { demoRound, PERIOD } = await import('/js/dist/candle-battles/model.js');
    const rounds = Array.from({ length: 6 }, (_, i) => {
      const source = demoRound(i);
      return { ...source, matchId: 92, id: `92:5m:${source.left.openTime}`, winner: i % 2 === 0 ? 'left' : 'right' };
    });
    const forming = candle => ({ ...candle, openTime: rounds.at(-1).left.openTime + PERIOD, closeTime: rounds.at(-1).left.openTime + 2 * PERIOD, updatedAt: rounds.at(-1).left.closeTime + 1000, confirmed: false });
    window.setCapture({ matchId: 92, leftSymbol: 'RUNEUSDT', rightSymbol: 'STRKUSDT', scoreA: 3, scoreB: 3, confrontations: 6, expected: 18, finished: false, winners: rounds.map(round => round.winner) });
    window.engine.receive({ matchId: 92, leftSymbol: 'RUNEUSDT', rightSymbol: 'STRKUSDT', left: forming(rounds.at(-1).left), right: forming(rounds.at(-1).right),
      rounds, status: 'live', finished: false, matchStartTime: rounds[0].left.openTime, expectedRounds: 18, serverTime: rounds.at(-1).left.closeTime + 1000 }, true);
    await window.watchCapture();
  });
  await expect.poll(() => page.evaluate(card => document.querySelector(card).dataset.socialReady, captureCard), { timeout: 30000 }).toBe('true');
  const state = await captureState(page);
  assertPoster(state, { total: 18, left: 3, right: 3, draw: 0, pending: 12 });
  const shot = await page.locator(captureCard).screenshot({ path: testInfo.outputPath('candle-battle-social-capture-mobile.png') });
  expect(pngSize(shot)).toEqual({ width: 1200, height: 675 });
});

const devFeed = async (page, matchId, { finished = true, rounds = 18 } = {}) => page.evaluate(async ({ matchId, finished, rounds }) => {
  const { demoRound, PERIOD, MATCH_DURATION } = await import('/js/dist/candle-battles/model.js');
  const list = Array.from({ length: rounds }, (_, i) => ({ ...demoRound(i), matchId, id: `${matchId}:5m:${demoRound(i).left.openTime}` }));
  const start = list[0].left.openTime;
  window.fixtureRounds = list;
  window.engine.receive({
    matchId, leftSymbol: 'BTC', rightSymbol: 'ETH', left: null, right: null, rounds: list,
    status: finished ? 'finished' : 'live', finished,
    matchStartTime: start, matchEndTime: finished ? start + MATCH_DURATION : null, expectedRounds: 18
  }, true);
  return { start, period: PERIOD, ids: list.map(r => r.id) };
}, { matchId, finished, rounds });

test('dev timeline seek/step/end rebuild state cleanly and finish the match', async ({ page }) => {
  test.setTimeout(60000);
  await page.goto('/js/candle-battles/tests/shell.html?autoplay=0');
  await page.addStyleTag({ path: 'Components/Shared/CandleBattlesHost.razor.css' });
  await page.waitForFunction(() => window.engine && window.ready);
  const info = await devFeed(page, 51);
  const timeline = await page.evaluate(({ period, ids }) => {
    const e = window.engine;
    e.command('seek', 5);
    const sought = e.inspect();
    e.update(100);
    const seeked = { ...sought, battle: e.active?.id ?? null };
    e.command('step', 1);
    e.update(100);
    const next = { battle: e.active?.id ?? null, completed: e.inspect().completedRounds };
    e.command('step', -1);
    e.update(100);
    const back = { battle: e.active?.id ?? null, completed: e.inspect().completedRounds };
    e.command('seek', 0);
    const clean = e.inspect();
    e.command('end');
    const ended = e.inspect();
    return { seeked, next, back, clean, ended, score: e.snapshot().score, expect: { sixth: ids[5], seventh: ids[6], period } };
  }, info);
  expect(timeline.seeked.mode).toBe('replay');
  expect(timeline.seeked.completedRounds).toBe(5);
  expect(timeline.seeked.replayElapsed).toBe(6 * timeline.expect.period);
  expect(timeline.seeked.left.geometry).toBeNull();
  expect(timeline.seeked.battle).toBe(timeline.expect.sixth);
  expect(timeline.next.battle).toBe(timeline.expect.seventh);
  expect(timeline.next.completed).toBe(6);
  expect(timeline.back.battle).toBe(timeline.expect.sixth);
  expect(timeline.back.completed).toBe(5);
  expect(timeline.clean.completedRounds).toBe(0);
  expect(timeline.clean.left.geometry).toBeNull();
  expect(timeline.clean.focusRound).toBe(0);
  expect(timeline.ended.finished).toBe(true);
  expect(timeline.ended.terminal).toBe(true);
  expect(timeline.ended.completedRounds).toBe(18);
  expect(timeline.ended.left.finalState === 'winner' || timeline.ended.left.finalState === 'loser' || timeline.ended.left.finalState === 'draw').toBe(true);
});

test('dev freeze holds sprite frames for inspection and resume continues playback', async ({ page }) => {
  test.setTimeout(60000);
  await page.goto('/js/candle-battles/tests/shell.html?autoplay=0');
  await page.addStyleTag({ path: 'Components/Shared/CandleBattlesHost.razor.css' });
  await page.waitForFunction(() => window.engine && window.ready);
  await devFeed(page, 52);
  const state = await page.evaluate(() => {
    const e = window.engine;
    e.command('replayRound', 3);
    e.update(100);
    const playing = e.inspect();
    e.command('freeze');
    const frozen = e.inspect();
    e.command('resume');
    const resumed = e.inspect();
    return { playing, frozen, resumed };
  });
  expect(state.playing.paused).toBe(false);
  expect(state.playing.activeRoundId).not.toBeNull();
  expect(state.frozen.paused).toBe(true);
  expect(state.frozen.left.frozen).toBe(true);
  expect(state.frozen.right.frozen).toBe(true);
  expect(state.frozen.left.frame).toMatch(/^fighter-left-neutral-/);
  expect(state.frozen.right.frame).toMatch(/^fighter-right-neutral-/);
  expect(state.resumed.paused).toBe(false);
  expect(state.resumed.left.frozen).toBe(false);
});

test('dev replayRound repeats the same confrontation without changing the score', async ({ page }) => {
  test.setTimeout(60000);
  await page.goto('/js/candle-battles/tests/shell.html?autoplay=0');
  await page.addStyleTag({ path: 'Components/Shared/CandleBattlesHost.razor.css' });
  await page.waitForFunction(() => window.engine && window.ready);
  await devFeed(page, 53);
  const runs = await page.evaluate(async () => {
    const e = window.engine;
    const play = () => {
      e.command('replayRound', 3);
      e.update(100);
      const first = { battle: e.active?.id ?? null, winner: e.active?.winner ?? null, score: e.snapshot().score };
      for (let i = 0; i < 50; i++) e.update(100);
      const after = { battle: e.active?.id ?? null, score: e.snapshot().score, completed: e.inspect().completedRounds };
      return { first, after };
    };
    return [play(), play()];
  });
  expect(runs[0].first.battle).toBe(runs[1].first.battle);
  expect(runs[0].first.winner).toBe(runs[1].first.winner);
  expect(runs[0].after.completed).toBe(4);
  expect(runs[1].after.completed).toBe(4);
  expect(runs[0].after.score).toEqual(runs[1].after.score);
});

test('captureTarget pins the compact capture to a chosen round and phase', async ({ page }, testInfo) => {
  test.setTimeout(60000);
  await page.goto('/js/candle-battles/tests/capture-social.html?captureRound=5&capturePhase=COLLISION');
  await page.waitForFunction(() => window.engine && window.ready);
  await page.evaluate(async () => {
    const { demoRound, MATCH_DURATION } = await import('/js/dist/candle-battles/model.js');
    const rounds = Array.from({ length: 18 }, (_, i) => ({ ...demoRound(i), matchId: 93, id: `93:5m:${demoRound(i).left.openTime}` }));
    window.expectedScore = {
      left: rounds.slice(0, 5).filter(r => r.winner === 'left').length,
      right: rounds.slice(0, 5).filter(r => r.winner === 'right').length
    };
    window.setCapture({ matchId: 93, leftSymbol: 'BTCUSDT', rightSymbol: 'ETHUSDT',
      scoreA: window.expectedScore.left, scoreB: window.expectedScore.right,
      confrontations: 5, expected: 18, finished: false, winners: rounds.map(r => r.winner) });
    window.engine.receive({ matchId: 93, leftSymbol: 'BTCUSDT', rightSymbol: 'ETHUSDT', left: null, right: null,
      rounds, status: 'finished', finished: true,
      matchStartTime: rounds[0].left.openTime, matchEndTime: rounds[0].left.openTime + MATCH_DURATION, expectedRounds: 18 }, true);
    await window.watchCapture();
  });
  await expect.poll(() => page.evaluate(() => document.getElementById('candle-battle-social-capture').dataset.captureFrame), { timeout: 30000 }).toBe('frozen');
  const state = await page.evaluate(() => ({
    left: { phase: window.engine.left.posePhase, animation: window.engine.left.poseAction, frame: window.engine.left.frameName, final: window.engine.left.finalVisualState },
    right: { phase: window.engine.right.posePhase, animation: window.engine.right.poseAction },
    score: window.engine.snapshot().score,
    expected: window.expectedScore
  }));
  expect(state.left.phase).toBe('COLLISION');
  expect(state.left.animation).toBe('punch');
  expect(state.left.frame).toMatch(/^fighter-left-neutral-punch-/);
  expect(state.right.phase).toBe('COLLISION');
  expect(state.left.final).toBe('none');
  expect(state.score).toEqual(state.expected);
  const shot = await page.locator('#candle-battle-social-capture').screenshot({ path: testInfo.outputPath('candle-battle-social-capture-collision.png') });
  expect(pngSize(shot)).toEqual({ width: 1200, height: 675 });
});

test('mock local logos load without touching the team-logo route', async ({ page }) => {
  const requested = [];
  await page.route('**/futurebol/team-logo/*', route => { requested.push(route.request().url()); return route.fulfill({ status: 500 }); });
  await page.goto('/js/candle-battles/tests/shell.html?autoplay=0&localLogos=1');
  await page.addStyleTag({ path: 'Components/Shared/CandleBattlesHost.razor.css' });
  await page.waitForFunction(() => window.engine && window.ready);
  await page.evaluate(async () => {
    const { demoRound, PERIOD } = await import('/js/dist/candle-battles/model.js');
    const source = demoRound(0);
    const aligned = source.left.openTime;
    window.engine.receive({
      matchId: 54, leftSymbol: 'BTCUSDT', rightSymbol: 'ETHUSDT', left: null, right: null,
      rounds: [{ ...source, matchId: 54, id: `54:5m:${source.left.openTime}` }],
      status: 'live', finished: false,
      matchStartTime: aligned, expectedRounds: 18
    }, true);
  });
  await expect.poll(() => page.evaluate(() => window.engine.loadingLogos.size)).toBe(0);
  expect(requested).toHaveLength(0);
  expect(await page.evaluate(() => window.engine.logos.get('left')?.texture.key ?? null)).not.toBeNull();
});

test('closing cinematic fallback walks all phases when the optional atlas is unavailable', async ({ page }) => {
  test.setTimeout(60000);
  await page.route('**/candle-finishers-v2.*', route => route.fulfill({ status: 404, body: '' }));
  await page.goto('/js/candle-battles/tests/shell.html?autoplay=0');
  await page.addStyleTag({ path: 'Components/Shared/CandleBattlesHost.razor.css' });
  await page.waitForFunction(() => window.engine && window.ready);
  await devFeed(page, 55);
  const run = await page.evaluate(() => {
    const e = window.engine;
    e.command('end');
    const seen = [e.finaleSequence.phase];
    const score = e.snapshot().score;
    for (let i = 0; i < 120 && !e.finaleSequence.settled; i++) {
      e.update(100);
      if (e.finaleSequence.phase !== seen[seen.length - 1]) seen.push(e.finaleSequence.phase);
    }
    const winnerSide = score.left === score.right ? null : score.left > score.right ? 'left' : 'right';
    const sample = () => {
      const sprite = e[winnerSide ?? 'left'].root.list[2];
      return { y: sprite.y, rotation: sprite.rotation, frame: e[winnerSide ?? 'left'].frameName, drawn: sprite.frame.name };
    };
    e.update(100);
    const first = sample();
    e.update(100);
    const second = sample();
    return {
      seen,
      phase: e.finaleSequence.phase,
      settled: e.finaleSequence.settled,
      running: e.finaleSequence.running,
      dataset: e.host.dataset.finaleState,
      winnerSide,
      leftFinal: e.left.finalVisualState,
      rightFinal: e.right.finalVisualState,
      leftFrame: e.left.frameName,
      rightFrame: e.right.frameName,
      leftDrawn: e.left.root.list[2].frame.name,
      rightDrawn: e.right.root.list[2].frame.name,
      animated: first.y !== second.y || first.rotation !== second.rotation,
      score
    };
  });
  expect(run.seen).toEqual(['MATCH_FINISHED', 'FINISHER_CHARGE', 'FINISHER_ATTACK', 'KNOCKOUT', 'VICTORY_CELEBRATION', 'SOCIAL_FINAL_POSE']);
  expect(run.phase).toBe('SOCIAL_FINAL_POSE');
  expect(run.dataset).toBe('SOCIAL_FINAL_POSE');
  expect(run.settled).toBe(true);
  expect(run.running).toBe(true);
  expect(run.score.left !== run.score.right).toBe(true);
  expect(run.winnerSide === 'left' ? run.leftFinal : run.rightFinal).toBe('winner');
  expect(run.winnerSide === 'left' ? run.rightFinal : run.leftFinal).toBe('loser');
  // Fallback frames come from modular.png only: no candle-finishers asset exists.
  expect(run.winnerSide === 'left' ? run.leftFrame : run.rightFrame).toMatch(/^fighter-(left|right)-neutral-recover-2$/);
  expect(run.winnerSide === 'left' ? run.rightFrame : run.leftFrame).toMatch(/^fighter-(left|right)-neutral-break-1$/);
  expect(run.winnerSide === 'left' ? run.leftDrawn : run.rightDrawn).toBe(run.winnerSide === 'left' ? run.leftFrame : run.rightFrame);
  expect(run.winnerSide === 'left' ? run.rightDrawn : run.leftDrawn).toBe(run.winnerSide === 'left' ? run.rightFrame : run.leftFrame);
  // The winner keeps celebrating and the loser keeps an animated defeat.
  expect(run.animated).toBe(true);
});

test('real finisher atlas drives both sides, damage overlays and deterministic social frames', async ({ page }) => {
  test.setTimeout(60000);
  await renderFinishedCapture(page, { matchId: 95, left: 12, right: 2 });
  const finale = await page.evaluate(() => {
    const e = window.engine;
    const fighter = side => {
      const renderer = e[side];
      const sprite = renderer.root.list[2];
      return {
        state: renderer.finalVisualState,
        frame: renderer.frameName,
        drawn: sprite.frame.name,
        texture: sprite.texture.key,
        overlays: renderer.overlayKinds,
        scale: Math.abs(sprite.scaleX),
        rotation: sprite.rotation
      };
    };
    return {
      left: fighter('left'), right: fighter('right'), score: e.snapshot().score,
      phase: e.host.dataset.finaleState, intensity: Number(e.host.dataset.finaleIntensity),
      capture: e.host.dataset.captureFrame
    };
  });
  expect(finale.score).toEqual({ left: 12, right: 2 });
  expect(finale.phase).toBe('SOCIAL_FINAL_POSE');
  expect(finale.capture).toBe('frozen');
  expect(finale.left).toMatchObject({
    state: 'winner', frame: 'finisher-left-victory-loop-2', drawn: 'finisher-left-victory-loop-2',
    texture: 'candle-finishers', overlays: [], rotation: 0
  });
  expect(finale.right).toMatchObject({
    state: 'loser', frame: 'finisher-right-defeated-idle-2', drawn: 'finisher-right-defeated-idle-2',
    texture: 'candle-finishers', overlays: ['bruise', 'star', 'bandage'], rotation: 0
  });
  expect(finale.left.scale).toBeCloseTo(finale.right.scale, 5);
  expect(finale.intensity).toBeGreaterThan(1.4);
});

test('finale validation captures cover either winner and narrow or wide scores', async ({ page }, testInfo) => {
  test.setTimeout(120000);
  const scenarios = [
    { matchId: 96, left: 12, right: 2, name: 'btc-12-eth-2' },
    { matchId: 97, left: 6, right: 10, name: 'eth-winner-10-6' },
    { matchId: 98, left: 9, right: 8, name: 'narrow-9-8' },
    { matchId: 99, left: 17, right: 1, name: 'wide-17-1' }
  ];
  for (const scenario of scenarios) {
    await renderFinishedCapture(page, scenario);
    const result = await page.evaluate(() => ({
      score: window.engine.snapshot().score,
      left: window.engine.left.finalVisualState,
      right: window.engine.right.finalVisualState,
      leftFrame: window.engine.left.frameName,
      rightFrame: window.engine.right.frameName
    }));
    expect(result.score).toEqual({ left: scenario.left, right: scenario.right });
    expect([result.left, result.right].sort()).toEqual(['loser', 'winner']);
    expect(`${result.leftFrame} ${result.rightFrame}`).toContain('victory-loop-2');
    expect(`${result.leftFrame} ${result.rightFrame}`).toContain('defeated-idle-2');
    const shot = await page.locator(captureCard).screenshot({ path: testInfo.outputPath(`${scenario.name}.png`) });
    expect(pngSize(shot)).toEqual({ width: 1200, height: 675 });
  }
});

test('social capture never announces a frozen frame before the final pose is composed', async ({ page }) => {
  test.setTimeout(60000);
  await openCapture(page);
  await page.evaluate(async () => {
    const { demoRound, MATCH_DURATION } = await import('/js/dist/candle-battles/model.js');
    const rounds = Array.from({ length: 18 }, (_, i) => ({ ...demoRound(i), matchId: 94, id: `94:5m:${demoRound(i).left.openTime}` }));
    window.finaleSamples = [];
    window.sampler = setInterval(() => {
      window.finaleSamples.push({
        capture: document.querySelector('#arena').dataset.captureFrame ?? 'pending',
        finale: window.engine.host.dataset.finaleState ?? 'none'
      });
    }, 10);
    window.setCapture({ matchId: 94, leftSymbol: 'BTCUSDT', rightSymbol: 'ETHUSDT',
      scoreA: rounds.filter(r => r.winner === 'left').length, scoreB: rounds.filter(r => r.winner === 'right').length,
      confrontations: 18, expected: 18, finished: true, winners: rounds.map(round => round.winner) });
    window.engine.receive({ matchId: 94, leftSymbol: 'BTCUSDT', rightSymbol: 'ETHUSDT', left: null, right: null, rounds,
      status: 'finished', finished: true, matchStartTime: rounds[0].left.openTime,
      matchEndTime: rounds[0].left.openTime + MATCH_DURATION, expectedRounds: 18 }, true);
    await window.watchCapture();
  });
  await expect.poll(() => page.evaluate(card => document.querySelector(card).dataset.socialReady, captureCard), { timeout: 30000 }).toBe('true');
  const state = await page.evaluate(() => {
    clearInterval(window.sampler);
    return {
      samples: window.finaleSamples,
      capture: document.querySelector('#arena').dataset.captureFrame,
      finale: window.engine.host.dataset.finaleState,
      settled: window.engine.finaleSequence.settled,
      leftFinal: window.engine.left.finalVisualState,
      rightFinal: window.engine.right.finalVisualState,
      score: window.engine.snapshot().score
    };
  });
  // Every frozen frame was announced with the definitive composition in place.
  const frozen = state.samples.filter(sample => sample.capture === 'frozen');
  expect(frozen.length).toBeGreaterThan(0);
  expect(frozen.every(sample => sample.finale === 'SOCIAL_FINAL_POSE')).toBe(true);
  expect(state.capture).toBe('frozen');
  expect(state.finale).toBe('SOCIAL_FINAL_POSE');
  expect(state.settled).toBe(true);
  expect(state.leftFinal === 'winner' || state.rightFinal === 'winner').toBe(true);
  expect(state.leftFinal === 'loser' || state.rightFinal === 'loser').toBe(true);
  expect(state.score.left + state.score.right).toBeGreaterThan(0);
});
test('host module revision and optional sprite atlases resolve on the served runtime',async({page,baseURL})=>{
 const host=await readFile(new URL('../../../../Components/Shared/CandleBattlesHost.razor',import.meta.url),'utf8');
 const [,development,production]=host.match(/HostEnvironment\.IsDevelopment\(\) \? "([0-9a-z]+)" : "([0-9a-z]+)"/)??[];
 expect(development).toBeTruthy();
 expect(production).toBeTruthy();
 for(const entry of ['game','money-flow']){
  expect(host).toContain(`/js/dist/candle-battles/${entry}.{revision}.js`);
  for(const revision of [development,production]){
   expect((await page.request.get(`/js/dist/candle-battles/${entry}.${revision}.js`)).ok()).toBe(true);
  }
 }
 const modulePath=`/js/dist/candle-battles/game.${production}.js`;
 const response=await page.request.get(baseURL+modulePath);
 expect(response.ok(),'host bundle must be served').toBe(true);
 const bundle=await response.text();
 expect(bundle).toContain('candle-finishers');
 // Static atlases have a separate release cycle from the ESM graph.
 const candidate=await (await page.request.get(`/js/dist/candle-battles/game.${development}.js`)).text();
 for(const atlas of ['modular','candle-finishers','money-flow-collectors','money-flow-effects']){
  const remastered=atlas==='modular'||atlas==='candle-finishers';
  for(const suffix of ['png','json']){
   expect(bundle).toContain(`${atlas}.${suffix}?v=20261106b`);
   const file=remastered ? `${atlas}-v${atlas==="modular"?3:2}.${suffix}` : `${atlas}.${suffix}?v=20261106b`;
   expect(candidate).toContain('/games/candle-battles/assets/'+file);
   expect((await page.request.get('/games/candle-battles/assets/'+file)).ok()).toBe(true);
  }
 }
 const specifiers=[...bundle.matchAll(/from\s+['"](\.\/[^'"]+)['"]/g)].map(match=>match[1]);
 expect(specifiers.length,'bundle must import its runtime siblings').toBeGreaterThan(0);
 for(const specifier of specifiers){
  const resolved=await page.request.get(new URL(specifier,baseURL+modulePath).toString());
  expect(resolved.ok(),`import ${specifier} must resolve`).toBe(true);
 }
 for(const asset of ['candle-finishers.png','candle-finishers.json','money-flow-collectors.png','money-flow-collectors.json','money-flow-effects.png','money-flow-effects.json']){
  const res=await page.request.get(`${baseURL}/games/candle-battles/assets/${asset}`);
  expect(res.ok(),`${asset} must ship in wwwroot`).toBe(true);
 }
  const atlas=await (await page.request.get(`${baseURL}/games/candle-battles/assets/candle-finishers.json`)).json();
  const frames=Array.isArray(atlas.frames)?atlas.frames.map(frame=>frame.filename):Object.keys(atlas.frames??{});
  expect(frames).toContain('finisher-left-charge-1');
  expect(frames).toContain('finisher-right-knockout-1');
  const collectorAtlas=await (await page.request.get(`${baseURL}/games/candle-battles/assets/money-flow-collectors.json`)).json();
  const collectorFrames=Array.isArray(collectorAtlas.frames)?collectorAtlas.frames.map(frame=>frame.filename):Object.keys(collectorAtlas.frames??{});
  expect(collectorFrames).toContain('angel-empty-right-1');
  expect(collectorFrames).toContain('demon-run-left-6');
  expect(collectorFrames).toContain('demon-tug-1');
});
test('round result beats celebrate and stun with the finisher atlas without claiming the match result',async({page})=>{
 await page.goto('/js/candle-battles/tests/shell.html?autoplay=0');
 await page.addStyleTag({path:'Components/Shared/CandleBattlesHost.razor.css'});
 await page.waitForFunction(()=>window.engine&&window.ready);
 const run=await page.evaluate(()=>{
  const e=window.engine;
  e.left.setPose('VICTORY',true,false); e.right.setPose('VICTORY',false,false);
  const victory={
   left:e.left.finisherAnimation,right:e.right.finisherAnimation,
   leftTexture:e.left.root.list[2].texture.key,rightTexture:e.right.root.list[2].texture.key,
   leftFinal:e.left.finalVisualState,rightFinal:e.right.finalVisualState};
  e.left.setPose('FORMING_CANDLE',true,false); e.right.setPose('FORMING_CANDLE',true,false);
  const held={left:e.left.finisherAnimation,right:e.right.finisherAnimation,
   leftPose:e.left.posePhase,attacking:e.right.posePhase};
  e.left.setPose('DESTROYING',false,true);
  const drawHit=e.left.finisherAnimation;
  e.left.setPose('SPAWNING',true,false);
  return {victory,held,drawHit,cleared:e.left.finisherAnimation,leftAction:e.left.poseAction,
   leftFinalAfter:e.left.finalVisualState};
 });
 expect(run.victory).toEqual({left:'victory-loop',right:'dizzy',leftTexture:'candle-finishers',rightTexture:'candle-finishers',leftFinal:'none',rightFinal:'none'});
 expect(run.held).toEqual({left:'victory-loop',right:'dizzy',leftPose:'FORMING_CANDLE',attacking:'FORMING_CANDLE'});
 expect(run.drawHit).toBe('hurt-stagger');
 expect(run.cleared).toBeUndefined();
 expect(run.leftAction).toBe('idle');
 expect(run.leftFinalAfter).toBe('none');
});
test('round result beats keep modular.png fallback frames when the atlas is unavailable',async({page})=>{
 await page.route('**/candle-finishers-v2.*',route=>route.fulfill({status:404,body:''}));
 await page.goto('/js/candle-battles/tests/shell.html?autoplay=0');
 await page.addStyleTag({path:'Components/Shared/CandleBattlesHost.razor.css'});
 await page.waitForFunction(()=>window.engine&&window.ready);
 const run=await page.evaluate(()=>{
  const e=window.engine;
  e.left.setPose('VICTORY',true,false); e.right.setPose('VICTORY',false,false);
  return {leftFinisher:e.left.finisherAnimation,rightFinisher:e.right.finisherAnimation,
   leftFrame:e.left.frameName,rightFrame:e.right.frameName,
   leftTexture:e.left.root.list[2].texture.key,rightTexture:e.right.root.list[2].texture.key,
   leftFinal:e.left.finalVisualState};
 });
 expect(run.leftFinisher).toBeUndefined();
 expect(run.rightFinisher).toBeUndefined();
 expect(run.leftFrame).toBe('fighter-left-neutral-recover-2');
 expect(run.rightFrame).toBe('fighter-right-neutral-break-1');
 expect(run.leftTexture).toBe('modular');
 expect(run.rightTexture).toBe('modular');
 expect(run.leftFinal).toBe('none');
});

test('each new confrontation restores the fighter baseline after a finisher pose',async({page})=>{
 await page.goto('/js/candle-battles/tests/shell.html?autoplay=0');
 await page.addStyleTag({path:'Components/Shared/CandleBattlesHost.razor.css'});
 await page.waitForFunction(()=>window.engine&&window.ready);
 const runs=await page.evaluate(async()=>{
  const {demoRound,resolveFinalePose}=await import('/js/dist/candle-battles/model.js');
  const e=window.engine,f=e.left,sprite=f.root.list[2],runs=[];
  // The shell framing owns the presentation scale; measure the steady-state
  // baseline after one normal tick so every confrontation returns to it.
  f.update(500,16);
  const baselineScale=sprite.scaleX;
  for(let index=0;index<10;index++){
   f.applyFinalePose(resolveFinalePose('KNOCKOUT','loser',true));
   f.attachOverlay('bruise');
   f.update(1000+index*100,16);
   const round=demoRound(index);
   f.setCandle(round.left,Math.max(round.left.high,round.right.high)-Math.min(round.left.low,round.right.low),true);
   f.setPose('SPAWNING',true,false);
   f.update(2000+index*100,16);
   runs.push({texture:sprite.texture.key,frame:f.frameName,finisher:f.finisherAnimation,
    final:f.finalVisualState,overlays:f.overlayKinds,x:sprite.x,y:sprite.y,
    rotation:sprite.rotation,originX:sprite.originX,originY:sprite.originY,
    scaleX:sprite.scaleX,scaleY:sprite.scaleY,alpha:sprite.alpha});
  }
  return {baselineScale,runs};
 });
 expect(runs.runs).toHaveLength(10);
 for(const run of runs.runs){
  expect(run).toMatchObject({texture:'modular',finisher:undefined,final:'none',overlays:[],x:0,y:185,rotation:0,originX:.5,originY:1,alpha:1});
  expect(run.frame).toMatch(/^fighter-left-neutral-idle-1$/);
  expect(run.scaleX).toBeCloseTo(runs.baselineScale,6);
  expect(run.scaleY).toBeCloseTo(runs.baselineScale,6);
 }
});

test('fighters get back on their feet after the round-result reaction',async({page})=>{
 await page.goto('/js/candle-battles/tests/shell.html?autoplay=0');
 await page.addStyleTag({path:'Components/Shared/CandleBattlesHost.razor.css'});
 await page.waitForFunction(()=>window.engine&&window.ready);
 const run=await page.evaluate(async()=>{
  const e=window.engine;
  const {ROUND_RESULT_RETURN_MS,resolveFinalePose}=await import('/js/dist/candle-battles/model.js');
  e.left.setPose('VICTORY',false,false); e.right.setPose('VICTORY',true,false);
  e.left.update(1000,16); e.right.update(1000,16);
  const reaction={left:e.left.finisherAnimation,right:e.right.finisherAnimation};
  e.left.setPose('FORMING_CANDLE',true,false); e.right.setPose('FORMING_CANDLE',true,false);
  e.left.update(1100,16); e.right.update(1100,16);
  const tail={left:e.left.finisherAnimation,right:e.right.finisherAnimation};
  e.left.update(1000+ROUND_RESULT_RETURN_MS+60,16); e.right.update(1000+ROUND_RESULT_RETURN_MS+60,16);
  const stoodUp={left:e.left.finisherAnimation,right:e.right.finisherAnimation,
   leftAction:e.left.poseAction,rightAction:e.right.poseAction,
   leftFinal:e.left.finalVisualState,rightFinal:e.right.finalVisualState};
  e.left.applyFinalePose(resolveFinalePose('SOCIAL_FINAL_POSE','loser',true));
  e.left.update(60000,16);
  const finale={state:e.left.finalVisualState,finisher:e.left.finisherAnimation};
  return {reaction,tail,stoodUp,finale,ms:ROUND_RESULT_RETURN_MS};
 });
 expect(run.ms).toBeGreaterThan(0);
 expect(run.reaction).toEqual({left:'dizzy',right:'victory-loop'});
 expect(run.tail).toEqual({left:'dizzy',right:'victory-loop'});
 expect(run.stoodUp.left).toBeUndefined();
 expect(run.stoodUp.right).toBeUndefined();
 expect(run.stoodUp.leftAction).toBe('idle');
 expect(run.stoodUp.rightAction).toBe('idle');
 expect(run.stoodUp.leftFinal).toBe('none');
 expect(run.finale).toEqual({state:'loser',finisher:'defeated-idle'});
});

test('combat beats drive real sprite frames and verifiable movement',async({page})=>{
 await page.goto(url);await page.waitForFunction(()=>window.ready);
 const result=await page.evaluate(async()=>{
  const {combatPlan}=await import('/js/dist/candle-battles/combat-animations.js');
  const item=window.fighters[0],f=item.fighter,sprite=f.root.list[2];
  f.setReducedMotion(false);
  const sequenced=['combat_jab','combat_heavy_punch','combat_combo','combat_guard','combat_block','combat_counter','combat_recover','ready_stance','nervous_idle','comeback'];
  const held=['combat_idle','combat_dodge','combat_hit_light','combat_hit_heavy','combat_pushback','taunt','surprised','confident_idle','exhausted_idle'];
  const out={sequenced:{},held:{}};
  for(const state of [...sequenced,...held]){
   f.setCombatPlan(combatPlan(state),0);
   const frames=new Set(),xs=new Set(),ys=new Set(),rots=new Set(),scales=new Set();
   for(let t=0;t<40;t++){f.update(t*40,40);frames.add(f.frameName);xs.add(+sprite.x.toFixed(3));ys.add(+sprite.y.toFixed(3));rots.add(+sprite.rotation.toFixed(4));scales.add(+sprite.scaleX.toFixed(4));}
   const moved=xs.size+ys.size+rots.size+scales.size;
   (sequenced.includes(state)?out.sequenced:out.held)[state]={frames:[...frames],moved,state:f.combatState,frame:f.frameName};
  }
  f.setCombatPlan(null,0);
  return out;
 });
 for(const [state,info] of Object.entries(result.sequenced)){
  expect(info.state,`${state} reports itself`).toBe(state);
  expect(info.frames.length,`${state} must swap distinct sprite frames, saw ${info.frames}`).toBeGreaterThan(1);
  expect(info.moved,`${state} must move the sprite`).toBeGreaterThan(0);
  expect(info.frames.every(name=>name.startsWith('fighter-left-neutral-')),`${state} frames stay on one team character`).toBe(true);
 }
 for(const [state,info] of Object.entries(result.held)){
  expect(info.state,`${state} reports itself`).toBe(state);
  expect(info.moved,`${state} must move the sprite`).toBeGreaterThan(0);
 }
});

test('walking keeps the real run montage and blink replacement fully covers open eyes',async({page})=>{
 await page.goto('/js/candle-battles/tests/shell.html?autoplay=0');
 await page.addStyleTag({path:'Components/Shared/CandleBattlesHost.razor.css'});
 await page.waitForFunction(()=>window.engine&&window.ready);
 const result=await page.evaluate(()=>{
  const f=window.engine.left,sprite=f.root.list[2];
  f.setReducedMotion(false);f.setPose('FORMING_CANDLE',true,false);
  f.setLocomotion('walk-forward',true);f.setPreparation(0,0);f.update(0,16);
  const anim=sprite.anims.currentAnim;
  const blink=f.blinkLayer;
  return {action:f.poseAction,frame:f.frameName,runFrames:anim?.frames?.length??0,
   blinking:f.blinking,maskCommands:blink.commandBuffer?.length??0,
   maskAlpha:blink.alpha,maskScaleX:blink.scaleX};
 });
 expect(result.action).toBe('run');
 expect(result.frame).toMatch(/^fighter-left-neutral-run-1$/);
 expect(result.runFrames).toBe(8);
 expect(result.blinking).toBe(true);
 expect(result.maskCommands).toBeGreaterThan(0);
 expect(result.maskAlpha).toBe(1);
 expect(result.maskScaleX).toBeGreaterThan(0);
});

test('combat beat frames follow the simulation clock at every replay speed',async({page})=>{
 await page.goto(url);await page.waitForFunction(()=>window.ready);
 const result=await page.evaluate(async()=>{
  const {combatPlan}=await import('/js/dist/candle-battles/combat-animations.js');
  const item=window.fighters[2],f=item.fighter;
  f.setReducedMotion(false);f.setCombatPlan(combatPlan('combat_combo'),0);
  const run=(speed,wallStep,count)=>{const seen=[];for(let i=0;i<count;i++){f.update(i*wallStep*speed,wallStep*speed);seen.push(f.frameName);}return seen;};
  const baseline=run(1,40,30);
  const speeds={};for(const [speed,wallStep] of [[2,20],[5,8],[10,4]]) speeds[speed]=run(speed,wallStep,30);
  f.setCombatPlan(null,0);
  return {baseline,speeds};
 });
 for(const [speed,frames] of Object.entries(result.speeds)){
  expect(frames,`frames diverge at ${speed}x`).toEqual(result.baseline);
 }
 expect(new Set(result.baseline).size).toBeGreaterThan(1);
});

test('combat beats stay inside the arena on desktop and mobile',async({page},testInfo)=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url+'?kind=game');
 await page.waitForFunction(()=>window.engine&&document.querySelector('#arena').dataset.ready==='true');
 await page.evaluate(()=>{window.engine.command('restart');window.engine.command('start');});
 await expect.poll(()=>page.evaluate(()=>window.engine.snapshot().tiles.length),{timeout:12000}).toBeGreaterThan(0);
 const bounds=await page.evaluate(()=>{
  const canvas=document.querySelector('canvas').getBoundingClientRect();
  const host=document.querySelector('#arena');
  const sample=()=>['left','right'].map(side=>{
   const f=side==='left'?window.engine.left:window.engine.right,sprite=f.root.list[2];
   return {side,state:f.combatState,dataset:host.dataset['combat'+(side==='left'?'Left':'Right')],
    x:f.root.x+sprite.x,y:f.root.y+sprite.y,width:sprite.displayWidth};
  });
  return {canvas:{w:canvas.width,h:canvas.height},samples:sample(),event:host.dataset.combatEvent};
 });
 const states=new Set(bounds.samples.map(s=>s.dataset));
 expect([...states].every(s=>typeof s==='string'),'each fighter reports its beat').toBe(true);
 for(const s of bounds.samples){
  expect(s.x-s.width/2,'left edge of the sprite stays in the arena').toBeGreaterThanOrEqual(-4);
  expect(s.x+s.width/2,'right edge of the sprite stays in the arena').toBeLessThanOrEqual(bounds.canvas.w+4);
  expect(s.y).toBeGreaterThan(-40);
 }
 await page.screenshot({path:testInfo.outputPath('candle-battles-combat-desktop.png')});
 await page.setViewportSize({width:390,height:844});
 await expect(page.locator('canvas')).toBeVisible();
 const mobile=await page.evaluate(()=>{
  const host=document.querySelector('#arena');
  return ['left','right'].map(side=>{
   const f=side==='left'?window.engine.left:window.engine.right;
   return {state:f.combatState,frame:f.frameName,dataset:host.dataset['combat'+(side==='left'?'Left':'Right')]};
  });
 });
 // A finished match may already be in the closing cinematic, so both the
 // modular fighters and the optional finisher sequences are valid here.
 for(const s of mobile){
  expect(typeof s.dataset).toBe('string');
  expect(s.frame).toMatch(/^(fighter-(left|right)-neutral-|finisher-(left|right)-)/);
 }
 await page.screenshot({path:testInfo.outputPath('candle-battles-combat-mobile.png')});
 expect(errors).toEqual([]);
});
