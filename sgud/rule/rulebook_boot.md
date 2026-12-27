# 規則帳本:選項、建構、啟動與停止

本檔為 `rulebook.md` 之分冊(2026-12-26 起,只搬移),總說明與〈分冊索引〉見該檔.內文之「本檔」「上節」「下表」等為拆分前之說法,所引之條號與節依〈分冊索引〉找到所在之檔.

## R1 轉傳選項不另訂預設與檢核,由下游單一擁有

**規則**:只負責轉傳給下游之選項,本套件不另訂預設值、不另做檢核,原樣交給下游;只有本套件自己使用之選項才在本套件內定預設與檢核.例外三個:`verifyConn`(R9)、`genTag`、`onTrace`(R17)由本套件讀取並檢核後以已定之值交下游.

**why**:2026-10-13 之事故——本套件對只轉傳之 `useDbOrm` 另訂預設 true,w-serv-webdata 1.1.7 改預設為 false 並新增必填 `authorizeExec` 後即分歧,所有使用端無法啟動;又因轉傳以物件逐項列舉,下游新增之 `authorizeExec` 被靜默丟棄.

**盤點**:`rg -n "\brd(\.strict|\.int|\.rest)?\(" src`(伺服端 14 處、前端 10 處),逐一歸類;`rg -n "^let KEYS" src`(各端之 `KEYS` 為本套件讀取者,`KEYS_CONVER` 為其中原樣轉交 w-conver-hapi 者).

| 選項 | 歸類 | 判準 |
|---|---|---|
| port、corsOrigins、useInert、pathStaticFiles、apis、checkTimeoutMs、useShowLog、logDetail、funLog、debug | 本套件自用 | 已套:本地預設與檢核;給了而無效之處置見 R17 之表 |
| fpTableTags | 轉傳 w-serv-webdata | 已套:在 `rd.rest` 之內整包轉交;舊名 `fnTableTags` 已移除,給了即拋 `invalid opt.fnTableTags: removed, use opt.fpTableTags`(讀取器之 `removed`) |
| apiName、pathUploadTemp、tokenType、sizeSlice、sizeMsg、maxNodes、maxSizeUpload、delayForSlice(`KEYS_CONVER`) | 轉傳 w-conver-hapi | 已套:以 `rd.strict(k, undefined, () => true, …)` 各讀一次後原樣轉交,不檢查內容;只有讀取拋錯者拒絕(不可當成未給,否則 `maxSizeUpload` 會變成不限).`pathUploadTemp`、`maxSizeUpload` 給了而無效者由 w-conver-hapi 發一則 error 事件並拒絕上傳 |
| verifyConn、genTag、onTrace | 本套件讀取後交下游 | 例外:`verifyConn` 為存取控制(R9),且同一函數須交給通訊路由與 `apis` 兩處(R18);`genTag`、`onTrace` 給錯者須由本套件取預設並提示(R17).`genTag` 回傳值不合者仍由 w-serv-webdata 處置 |
| w-serv-webdata 之其餘選項(含日後新增者) | 轉傳 w-serv-webdata | 已套:`rd.rest([...KEYS, 'debug'])` 整包轉交,另以已定之值補上 `debug`、`logDetail`、`funLog`、`genTag`、`onTrace`、`checkTimeoutMs`;預設與檢核由下游單一擁有(`sysFuncsPublic` 見 R13、`maxClients`) |
| corsOrigins → w-conver-hapi | 不轉傳 | 刻意:w-conver-hapi 只於自建伺服器時使用,serverHapi 模式下為死傳 |
| `src/WServHapiClient.mjs` 之 url、apiName、tokenType、sizeSlice、timeout、retryMain、retryUpload、retryDownload(`KEYS_CONVER`) | 轉傳 w-conver-hapi 前端 | 已套:同伺服端之 `KEYS_CONVER` |
| `src/WServHapiClient.mjs` 之 w-serv-webdata 前端選項 | 轉傳 w-serv-webdata 前端 | 已套:`rd.rest` 整包轉交,另補已定之 `debug`、`logDetail`、`funLog`、`getToken`、`getServerMethods`、`recvData`、四個選用回調與 `onTrace`.`getServerMethods`、`recvData` 於下游為必填,由本套件提供預設;`getToken` 本套件等待 token 時自用 |
| 前端 getToken、getServerMethods、recvData 之檢核 | 由 w-serv-webdata 擁有,本套件先行以同規則檢核 | 刻意:`useWaitToken: true` 時 w-serv-webdata 延後至取得 token 才建構,不先檢核則設定錯誤晚於建構才出現(R10).訊息須逐字相同,由 `test/unit-client-init.test.mjs` 之行為比對守住(下游前端於建構時拋錯之每個選項與無效值,本套件兩種 `useWaitToken` 皆須同步拋出同一訊息,下游新增選項自動納入) |

**測試**:`test/unit-optDoc.test.mjs`(本套件伺服端與前端之 JSDoc 須列出 w-serv-webdata 對應端之全部選項,下游新增選項即轉紅;2026-10-24 w-serv-webdata 1.1.16 新增 `sysFuncsPublic` 時即轉紅,補 JSDoc 後轉綠);`test/api-options.test.mjs`(未給 useDbOrm、非布林 useDbOrm);`test/unit-client-init.test.mjs`(前端函數檢核之行為比對);`test/api-opt-forward.test.mjs`(轉交 w-conver-hapi 與 w-serv-webdata 之新選項確實生效);`test/api-sys-funcs.test.mjs`(`sysFuncsPublic` 之轉傳,見 R13);`test/api-diaglog.test.mjs`(`logDetail`、`funLog` 之轉傳,見 R14).

## R2 設定錯誤於建構時同步拋出;環境與啟動錯誤經 error 事件與 ready() reject

**規則**:可同步判定之設定錯誤(下游之必填缺漏、hapi 之非法伺服器選項)於 `new WServHapiServer()` 時同步拋出,訊息原樣沿用下游(不改寫,以免形成第二個來源);環境與啟動錯誤(埠被占用、apis 路由衝突)走 error 事件並使 `ready()` 以原錯誤 reject.

**作法**:`new Hapi.Server`、`new WConverhpServer`(serverHapi 模式為全同步建構)、`new WServWebdataServer` 與 `apis` 之先行檢查(R18)皆在建構子同步段;非同步段只有 register Inert、掛靜態路由與 apis、`server.start()`.

**盤點**:下游拋錯點全集 `rg -n "throw new Error" node_modules/w-serv-webdata/src/WServWebdataServer.mjs node_modules/w-serv-webdata/src/WServWebdataServerExec.mjs node_modules/w-serv-webdata/src/WServWebdataServerSync.mjs`.

| 錯誤(以 w-serv-webdata 1.1.12 為準,其伺服端之設定檢核與 1.1.10 相同,1.1.11 另增傳入之事件物件須具 emit、on、off(本套件傳 w-conver-hapi 實體,恆符合);下游於建構其任何元件之前檢核,下游本身無殘留;惟本套件已先建構之 w-conver-hapi 已建立 pathUploadTemp 資料夾,故 w-serv-webdata 之設定錯誤與其建構期執行期異常拋錯時該資料夾殘留,見 L9) | 通道 | 判準 |
|---|---|---|
| useDbOrm=true 缺 operOrm/tableNamesExec/authorizeExec/kpOrm、authorizeExec 非函數、kpOrm 非物件、methodsExec 有給但非陣列 | 同步拋 | 已套 |
| 未指定 useDbOrm 卻給了 operOrm、tableNamesExec、methodsExec、authorizeExec、kpOrm 或 tableNamesSync | 同步拋 | 已套 |
| tableNamesExec、methodsExec、tableNamesSync 之元素非非空字串;tableNamesSync 有給但非陣列 | 同步拋 | 已套 |
| getUserIdByToken 有給但非函數;fpTableTags 有給但非非空字串;genTag 於建構時拋錯或回傳非字串、空字串(給了而非函數者取預設,見 R17);已移除之 fnTableTags 有給 | 同步拋 | 已套 |
| sysFuncsPublic 有給但非陣列(`invalid opt.sysFuncsPublic: must be an array of …`)或元素非三個系統函數名之一(`invalid opt.sysFuncsPublic[i]: must be one of …`);null 視為未給 | 同步拋 | 已套(`test/api-sys-funcs.test.mjs`) |
| kpFunExt 非純物件或值非函數;頂層名為表名、以 `[sys:` 開頭、路徑為空或含空段或含 `__proto__`/`constructor`/`prototype`、不同函數名解析為同一路徑或互為前綴 | 同步拋 | 已套 |
| tableNamesSync 含 kpOrm 所無之表、kpOrm 值不可監聽、同步表無表操作 select | 同步拋 | 已套 |
| apis 與通訊路由衝突、路徑不以 `/` 起首、未知之 handler 種類 | error 事件 + ready reject + 不啟動 | 已套 |
| apis 之元素缺 `gate`、`gate` 為其他值,或用到不可用之設定 | 同步拋(w-serv-gate 之原訊息,`defs[<i>]` 即 `opt.apis[<i>]`),檢查早於 w-conver-hapi 之建構,無殘留 | 已套(R18) |
| 埠被占用 | error 事件 + ready reject | 已套 |
| port 非法 | 取預設 8080(R5) | 已套 |
| corsOrigins、useInert、pathStaticFiles、verifyConn 有給而無效(R9);`opt` 不是一般物件;轉交 w-conver-hapi 之鍵讀取拋錯(R17) | 同步拋 `invalid opt.<名>: must be …`、`invalid opt: must be a readable object`;檢核早於 Hapi 與 w-conver-hapi 之建構,拋錯時無殘留 | 已套 |
| corsOrigins 為 hapi 不接受之陣列(`[123]`、`[null]`、`['*', x]`) | 同步拋(hapi 原訊息),無殘留 | 已套 |
| pathUploadTemp、maxSizeUpload 有給而無效(轉傳,R1) | w-conver-hapi 建構期 error 事件(經 R3 於 ready 前送達),切片上傳一律拒絕 | 已繼承 |

**測試**:`test/api-options.test.mjs`.

## R3 建構期間之 error 延後至建構子回傳後轉出

**規則**:error 轉送監聽須在 w-serv-webdata 建構之前掛在 w-conver-hapi 實體上;建構期間收到者先暫存,建構子回傳後以計時器依序轉出;啟動流程須先等轉出完成,使 `ready()` 之結果必晚於建構期之 error.

**why**:evem 為 eventemitter3,無監聽之 error 直接遺失;使用端只能在 `new` 回傳後才掛監聽.w-serv-webdata 1.1.7 於建構期同步 emit kpOrm 錯誤,1.1.8 已改為拋錯;目前建構期之 error 來自 w-conver-hapi 之延後派發(例如暫存資料夾無法建立),本規則確保其於 `ready()` 結果之前送達.

**盤點**:`rg -n "emitError|constructing|pmFlush" src/WServHapiServer.mjs`.

**測試**:`test/api-options.test.mjs`「建構期間下游發出之error(暫存資料夾無法建立)應於ready完成前送達new之後立即掛上之監聽」.

## R4 失敗與停止時釋放本套件所建立之資源

**規則**(停止之完整語意與順序見 R12):非同步啟動失敗時、`stop()` 時,皆以 `clearDownstream()` 釋放下游於同一事件物件上所建立之資源:`clearBroadcast`(w-serv-broadcast 之輪詢計時器)、`clearSync`(w-serv-webdata 1.1.10 起之同名包裝:先移除其掛於 kpOrm 之 change 監聽,再呼叫 w-sync-webdata 之 clearSync 取消待推播並將未落檔之時間戳寫入);兩者以 isfun 防護、可重複呼叫,清理失敗以 error 事件轉出且不中斷其餘清理.`stop()` 先等啟動結束(成功或失敗),再 `clearDownstream()`、已啟動者 `server.stop()`,恆 resolve.w-serv-webdata 建構拋錯時之清理由其自行負責,本套件不重複處理.此規則即 w-serv-webdata 1.1.10 檔頭規則 9「停止服務時呼叫clearBroadcast與clearSync」.

**命名與呼叫路徑**:`clearSync` 一律經 w-serv-webdata 所建構之同一事件物件呼叫(2026-10-13 與 w-sync-webdata 主責 agent 確認).下游之釋放函數不可命名為 `stop`——w-conver-hapi 已在同一物件上掛 `stop`(`WConverhpServer.mjs:2226`),各層皆擴充同一物件,同名即互相覆蓋.

**盤點**:`rg -n "clearDownstream|clearBroadcast|clearSync|server\.stop" src/WServHapiServer.mjs`.

**測試**:`test/api-options.test.mjs` 之兩個子行程案例(建構拋錯被 catch 後、啟動失敗未呼叫 stop,行程皆須於時限內自行結束)、「stop於啟動完成前呼叫時…」、「埠被占用時…stop仍可收尾」、「stop應釋放資料同步: 移除掛於kpOrm之change監聽, 之後資料表變更不再寫入時間戳檔」、「同步設定錯誤拋錯後不應殘留對kpOrm之change監聽與時間戳檔」、「下游之清理拋錯時stop仍resolve…」(清理之 try/catch)、「stop時尚未落檔之時間戳應寫入檔案…」、「時間戳落檔失敗時stop發出error事件且仍resolve」.

## R5 port 之檢核比照 w-conver-hapi

**規則**:`rd.int('port', 8080, { use: 'port' })`——1 至 65535 之整數,十進位之數字字串亦可並轉為數字;其餘(含 `'0x10'` 等其他進位之字串)取 8080,`opt.debug` 時提示.

**盤點**:`rg -n "rd\.int\('port'" src`(恰 1 處).

**測試**:`test/api-options.test.mjs`「port超出範圍時取預設值」.

## R6 不註冊 process 之 unhandledRejection、uncaughtException 與 uncaughtExceptionMonitor 監聽

**規則**:函式庫不得於宿主程序註冊此三種監聽(含 import 時、建構時、執行期與 stop 後),全域錯誤政策由使用端自行決定.dist 內嵌下層(w-conver-hapi、w-serv-webdata),故 dist 之監聽數取決於建置當時之下層:w-conver-hapi 2.1.7 之三支 worker 產物 import 即註冊 3 個 `uncaughtExceptionMonitor`(原 L7),2.1.8 起為 0;dist 由發布流程以當下之相依重建,發布後以 `probe-listeners` 同法(import → ready → 切片上傳 → stop 各數一次)複驗.

**依據**:家族既有結論——w-package-tools `src/rollupWorkerCore.mjs:850-854` 之註解:註冊後宿主整個程序之未捕捉錯誤都會被改成只印 log 不終止,等於函式庫劫持所有下游 app 之全域錯誤語意.本套件原於每次建構各註冊一組(建構失敗亦累增),且前一實例之監聽會吞掉後一實例建構時之同步拋錯(2026-10-13 實測:移除後,先建實例服務中時,後建實例之設定錯誤使行程立即以 exit 1 結束).

**盤點**:`rg -n "process\.(on|once|addListener|prependListener)\(" src`(應無結果);發布前另對建置產物 `rg -c "outer:uncaughtExceptionMonitor|process\.(on|once)\(" dist`(應為 0).

**測試**:`test/api-options.test.mjs`「建構失敗時不增加process之全域監聽」、「建構成功與stop皆不註冊process之全域監聽」(兩案皆數三種監聽);「import本套件伺服端與前端前後, process之三種全域監聽數不變(子行程)」(`test/tools/child-import.mjs`;分辨力:同工具 import 以 w-conver-hapi 2.1.7 建置之舊 dist 得 0→3).

## R9 曝露與存取控制之自用選項有給而無效時建構即同步拋錯,不得退回預設

**規則**:決定「哪些檔案不經授權即公開」(useInert、pathStaticFiles)、「哪些來源可跨來源讀取回應」(corsOrigins)與「誰能使用」(verifyConn)之選項,未給(undefined、null)取預設;有給而無效時於建構時以 `rd.strict` 同步拋 `invalid opt.<名>: must be …`(R2 之通道),不得退回預設.檢核位於 Hapi 與 w-conver-hapi 建構之前(w-conver-hapi 建構時即建立 pathUploadTemp),拋錯時不留任何資源.corsOrigins 之值語意比照 w-conver-hapi(其帳本 R26):`false`、`''`、`[]`、`['']` 代表停用跨域(`routes.cors` 為 false,不回應 CORS 標頭);非空字串 s 視為 `[s]`(`'*'` 即允許全部);陣列剔除空字串後交 hapi,hapi 不接受者由其同步拋錯(原訊息).

**why**:原本三者有給而無效即靜默改用預設,而 useInert 與 pathStaticFiles 之預設即公開資料夾——`useInert: 'false'`(環境變數之字串)、`0` 仍公開;`pathStaticFiles: ''`、`123` 即改公開 `dist`;corsOrigins 給 `false`、`[]`、`''`、`'http://a.example'`、`'*'`、`{}` 一律被換成 `['http://localhost']`,`[null]` 因 isearr 單元素陷阱被吞成預設、`[123]` 卻由 hapi 拋錯(同類值分屬兩通道).皆無任何訊號(2026-10-13 修正前實測).對標:expressjs/cors 與 @fastify/cors 之 `origin: false` 為停用、字串為單一來源;serve-static 與 @fastify/static 之 root 無效即設定時拋;hapi 之設定以 Joi 驗證,不合法即拋.

| 選項 | 未給 | 合法 | 有給而無效 |
|---|---|---|---|
| useInert | true | 布林 | 拋 `invalid opt.useInert: must be a boolean` |
| pathStaticFiles | `'dist'` | 非空字串 | 拋 `invalid opt.pathStaticFiles: must be a non-empty string`(不論 useInert,同 fpTableTags 之寫法) |
| corsOrigins | `['http://localhost']` | `false`/`''`/`[]`/`['']` 停用;字串 → `[s]`;陣列剔除 `''` 後交 hapi | 其他型別(true、數值、物件、函數)拋 `invalid opt.corsOrigins: must be false, a string or an array`;hapi 不接受之陣列由 hapi 拋 |
| verifyConn | 放行,並提示一則(R21) | 函數(`isCallbackFun`,不含 `async function*`) | 拋 `invalid opt.verifyConn: must be a function` |

**盤點**:`rg -n "rd\.strict\('" src/WServHapiServer.mjs`(恰 4 處:corsOrigins、useInert、pathStaticFiles、verifyConn);其行號須小於 `rg -n "new Hapi\.Server|new WConverhpServer" src/WServHapiServer.mjs` 之程式碼列.

| 刻意不套 | 理由(可挑戰) |
|---|---|
| port | R5:無效取 8080(比照 w-conver-hapi) |
| apis、useShowLog | 給了而型別不對者所取之預設即安全側(不加路由／印 log),`opt.debug` 時提示(R17).apis 之元素則一律由 w-serv-gate 檢查而同步拋錯(R18) |
| 包裝物件(`new Boolean(false)`、`new String('')`) | 家族共用之判定式(wsemi isbol 即 lodash isBoolean、isestr)接受之:前者為真值而仍公開,後者使資料夾成為 `'/'`.由程式碼推得,未實測;非實際用法,w-conver-hapi 同判定式,不另訂 |
| corsOrigins 剔除空字串 | 變異驗證之等價變異:hapi 對 `['']` 本即無人相符,規格上觀察不到差別(只差預檢狀態碼 404 與 200,規格未定);保留以與 w-conver-hapi 之實作與內部狀態一致 |

**測試**:`test/api-exposure.test.mjs`.

## R10 前端:回傳物件於回傳前即存在,設定錯誤同步拋出,等待 token 無上限且可取消

**規則**:

1. getToken、getServerMethods、recvData 未給(undefined、null)取預設,有給而非函數(含 `async function*`)時建構即同步拋 `invalid opt.<名>: must be a function`(改用預設會使身分或資料無聲遺失);useWaitToken=true 而未給 getToken 時同步拋 `invalid opt.getToken: must be given when opt.useWaitToken is true`.兩種 useWaitToken 皆同一通道.四個選用回調(getRefreshState、getRefreshTable、getBeforeUpdateTableTags、getAfterUpdateTableTags)與 onTrace 給錯者視為未給(R17).
2. 回傳 w-conver-hapi 前端之事件物件(其建構不連線、不起計時器),於回傳前即建立;useWaitToken=false 時於建構子內同步建立資料同步(w-serv-webdata 於同一物件上擴充),true 時延後至取得 token.
3. 等待 token:每 100ms 呼叫 getToken,回傳非空字串(可為 promise)即建立資料同步;不設次數上限;前一次之 promise 未結束前不再呼叫;首次檢查於建構子回傳後.getToken 拋錯或 reject 時發一則 error 事件(內容為其拋出值)並停止等待.
4. clearBroadcast、clearSync 於回傳前即掛上:等待期間呼叫任一者即取消等待(清除計時器,其後 getToken 之結果不再作用、不發 error);建立資料同步後物件上之同名函數為 w-serv-webdata 所提供,等待期間取得之參照轉呼叫之.名稱沿用下游(R4).建立資料同步後之停止範圍見 R12.
5. 本套件自發之 error(等待期間 getToken 之拋錯、建立資料同步之非預期例外)於回傳物件無 error 監聽者時改以 console.error 輸出(前綴 `[w-serv-hapi]`),有監聽者時經 evEmit 派發(R11).同一物件上下層各自之 error 依其自身之政策:w-serv-broadcast、w-sync-webdata 無監聽者時 console.error,w-conver-hapi、w-serv-webdata 無監聽者時不輸出(本套件不攔截下層之派發).

**why**:2026-10-13 w-serv-broadcast 主責 agent 提報(建議w-serv-hapi修正.md)與 L6:useWaitToken=true 或建構中出錯時回傳 null,失敗處理對 null emit 後再拋 → 未處理之 rejection → Node 行程 exit 1.盤查同類另得三項:wsemi 之 waitFun 預設 attemptNum 200(timeInterval 100 即約 20 秒)後 reject,同樣走到對 null emit;等待途中 getToken 拋錯於 waitFun 之 setInterval async 回呼內成未處理之 rejection;等待期間無任何停止手段.對標:socket.io-client(`autoConnect:false` 延後連線、`disconnect()` 任何時刻可呼叫、重連次數預設 Infinity)、graphql-ws(`lazy`、`dispose()`).

**盤點**:`rg -n "rd\.strict\('|startSync|checkToken|tWait|kpClear|cleared" src/WServHapiClient.mjs`(`rd.strict('` 恰 3 處:getToken、getServerMethods、recvData).

| 刻意不套 | 理由(可挑戰) |
|---|---|
| useWaitToken、useShowLog 非布林 | 取預設(不等待、印 log),同伺服端 useShowLog 與 w-serv-webdata 之 useDbOrm「非布林值視為未指定」 |
| 建立資料同步後之停止 | 由下游之 clearBroadcast、clearSync 負責(單一擁有);其中止範圍與刻意不中止者見 R12 |
| 環境無 AbortController 之通道 | w-serv-broadcast 1.1.9、w-serv-webdata 1.1.12 於建構時拋 `AbortController is not available`:useWaitToken=false 同步拋出,true 則取得 token 後經 emitError 發一則 error 且不建立資料同步(通道與規則 1 不同).實際支援之環境皆具備,不另於本套件前置檢核(2026-10-14 裁示 F-b,見 L11) |
| 前端單一停止函數 | 不提供(2026-10-14 裁示 D-b):兩者皆須呼叫,JSDoc 與範例強調 |

原「刻意不套:本套件自發 error 於無監聽者時,eventemitter3 直接遺失,與同一物件上下游各層之 error 一致」於 2026-10-14 撤銷:該前提不成立(w-serv-broadcast、w-sync-webdata 無監聽者時印 console.error),改為規則 5(裁示 H-a).

**測試**:`test/unit-client-init.test.mjs`、`test/api-client-wait-token.test.mjs`、`test/api-error-listener.test.mjs`(前端案).

## R12 停止之範圍與順序(2026-10-14)

**規則**:

1. **前端**:停止須呼叫 clearBroadcast 與 clearSync 兩者.兩者皆呼叫後,本套件與下層自身之請求(w-serv-broadcast 之輪詢;w-serv-webdata 之取得函數清單、時間戳與同步表資料)不再送出,停止時在途者一併中止:不再重試、不再發出其各次嘗試失敗之 error、不再為其呼叫 getToken、不再撐住 Node 行程;伺服器已開始之處理照常完成而其結果忽略.中止由下層各自擁有(w-conver-hapi 2.1.8 之 per-call `opt.signal`、w-serv-broadcast 1.1.9 之輪詢中止、w-serv-webdata 1.1.12 之 acSelf),本套件不另中止、不另包裝(R1 單一擁有);相依版本為其條件(package.json 已要求).
2. **只呼叫其一**:只呼叫 clearSync 時輪詢照常、行程不結束;只呼叫 clearBroadcast 時 w-sync-webdata 照常,停止時在途之同步表請求被中止而由其發一則 `{msg:'can not get table data: <表>', err:'stopped by clearBroadcast or clearSync', tableName, timeTag}`.
3. **伺服端 stop**:依序 clearBroadcast、clearSync(w-serv-webdata 伺服端規則 9),再 `server.stop()`(不帶參數).hapi 只等**連線**(閒置者立即 end,作用中者最多 5 秒後 destroy),不等也不中止應用處理(operOrm、kpFunExt)與上傳之合併 worker:連線已斷者 stop 即完成,處理續行並照常寫入副作用,行程待其完成.clearSync 補寫尚未落檔之時間戳,失敗發 error.stop 為終態:其後 ready 仍回原結果,勿以 getServer 所得實體重新 start(下游已釋放,只剩半個服務),再呼叫 stop 回傳同一 promise 而不再停;勿自行呼叫 getServer 所得 hapi 之 stop 或 getInstWConverServer 所得實體之 stop(並發時 hapi 於 stopping 階段拒絕,本套件 stop 發一則 `Cannot stop server while in stopping phase` 並提早 resolve).
4. **順序**:宜先停止前端再停止伺服器;先停伺服器時,前端停止前之輪詢失敗皆發 error.

**why**:2026-10-14 審計(建議書第 3 點):先停前端後立即停伺服器(retryMain=3),w-serv-webdata 1.1.11 下停止後仍有 4 則 error、6 行重試訊息、getToken 3 次、行程約 6 秒才結束(1.1.10 為 5 則);1.1.12 為 0/0/0、0–2ms;本套件之 `funcNamesOf`(api-options)即此情境,使 `npm test` 夾 12 行重試訊息.伺服端之語意由獨立複審實測更正(原以為「等在途請求最多 5 秒」,實為只等連線).

**盤點**:`rg -n "clearBroadcast|clearSync" src`(前端包裝 `src/WServHapiClient.mjs` 一處迴圈、伺服端 `clearDownstream` 一處迴圈);`rg -n "server\.stop\(" src`(恰 1 處,於 stop 內).

**站點全集**(前端停止時之在途點 × 結果;1.1.12+1.1.9):

| 在途點 | 停止後 error/重試訊息/getToken | 行程 | 測試 |
|---|---|---|---|
| 等待 token(計時器、getToken 之 promise) | 0/0/0 | 立即 | unit-client-init |
| 輪詢在途或其重試退避中(伺服器不可達、或已先停) | 0/0/0 | 立即 | api-client-stop「伺服器不可達…」「先停伺服器…」 |
| 首次輪詢成功時(取得函數清單在途) | 0/0/0 | 立即 | api-client-stop「首次輪詢成功時停止…」 |
| 取得函數清單後(取時間戳在途) | 0/0/0 | 立即 | api-client-stop「取得函數清單後立即停止…」 |
| 同步表 select 在途(伺服端處理中) | 0/0/0;伺服器 stop 不等該連線 | 待伺服端處理完成 | api-client-stop「同步表之select在途時停止…」 |
| 使用端 $fapi 在途 | 依設計不中止(見刻意不套) | 依其重試 | api-client-stop「$fapi在途時停止…」 |

| 刻意不套 | 理由(可挑戰) |
|---|---|
| 使用端經 getServerMethods 所取得函數($fapi)之呼叫 | w-serv-webdata 檔頭明載不受停止影響;停止後先前取得之函數仍可呼叫;連同中止須改變其語意(2026-10-14 裁示不立項 A2) |
| 直接呼叫回傳物件之 execute、upload、download | w-conver-hapi 之 per-call `opt.signal` 由使用端自帶;upload 合併輪詢於兩端停止後無上界(w-conver-hapi 設計「持續至應用端接受為止」),JSDoc 載明須帶 signal |
| 伺服端 stop 之 hapi timeout | 不開放參數(2026-10-14 裁示 F3 (a)) |
| stop 後補發之 clientLeave、clientChange | w-serv-broadcast 以 1ms 計時器補發,可能晚於 stop 之 resolve;本套件不等待(依賴下層內部延遲,裁示 G-b,見 L10) |
| 前端單一停止函數 | 不提供(裁示 D-b) |

**測試**:`test/api-client-stop.test.mjs`(子行程:停止後 error 0 則、重試訊息 0 行、getToken 0 次、伺服器 stop 後 500ms 內結束;$fapi 在途照常 resolve);`test/api-options.test.mjs`(下游清理拋錯、補寫、補寫失敗);`test/tools/child-exit.mjs` 之 stop-* 模式.

## R17 選項每鍵只於建構時讀一次,一律經 wsemi 之 `getOptReader`

**規則**:

1. 兩端各以一個讀取器 `rd = getOptReader(<標籤>, opt, { keys: KEYS, … }).assertOpt()` 讀取;不得再以 `get(opt, …)` 或展開(`{ ...opt }`)取值.轉交下層者亦由此讀取後交出已定之值,故每鍵(含轉交者、`debug` 與未知之鍵)恰讀一次.
2. `opt` 給了而不是一般物件(類別實例、陣列、字串、函數等)者拋 `invalid opt: must be a readable object`;`undefined`、`null` 視為未給.
3. `rd.rest(…)` 之結果**不可展開**:讀取拋錯之鍵在其上為會拋錯之存取器,展開即於本套件拋出,與下層讀到時才拒絕之通道不同.一律 `Object.assign(rd.rest(…), {…})`.
4. 轉交 w-conver-hapi 之鍵(`KEYS_CONVER`)用 `rd.strict(k, undefined, () => true, 'a readable value')`,不用 `rd.read`:後者把讀取拋錯者當成未給,`maxSizeUpload` 會因此變成不限.
5. 必填與安全相關之鍵給錯即以固定訊息拋錯(不含傳入之值);其餘之鍵給了而型別不對或讀取拋錯者取預設,`opt.debug` 恰為 `true` 時由讀取器提示,同一標籤之同一鍵每行程一次.
6. 交給下層者為已定之值,同一個無效選項只有本套件這一則提示;轉交而未檢查之鍵由讀該鍵之下層提示(`debug` 一併交下).
7. `apis` 之元素亦屬「只讀一次」:建構時以 `snapApis` 取一般物件與陣列之副本(函數、類別實例、`options.bind` 保留原參照),檢查與註冊皆用此副本;其後增減元素、改寫 `gate`、`handler`、`options` 不影響.讀取拋錯者拋 `invalid opt.apis: must be a readable value`.守門:`test/api-opt-read.test.mjs` 之 `opt.apis` 兩案.

| 端 | 給了而無效即拋錯(`rd.strict`) | 給了而無效取預設並於 `debug` 時提示(`rd`、`rd.int`) |
|---|---|---|
| 伺服端 | `corsOrigins`、`useInert`、`pathStaticFiles`、`verifyConn`;已移除之 `fnTableTags`(`removed`) | `port`、`apis`、`checkTimeoutMs`、`genTag`、`onTrace`、`useShowLog`、`logDetail`、`funLog` |
| 前端 | `getToken`、`getServerMethods`、`recvData`;`useWaitToken: true` 而未給 `getToken`(跨鍵檢查) | `useWaitToken`、四個選用回調、`onTrace`、`useShowLog`、`logDetail`、`funLog` |

**why**:原以 `get(opt, …)` 與 `{ ...opt }` 各處分別讀取,同一鍵由本套件與下層各讀一次,存取器前後回不同值時檢查者與使用者不是同一個值;輔助除錯之鍵(`logDetail`、`funLog`、`onTrace`)與選用回調給錯即使整個服務不能啟動,不成比例.

**盤點**:`rg -n "\.\.\.opt\b|get\(opt," src`(為 0);`rg -n "getOptReader\(" src`(兩端各 1 處);`rg -n "rd\.rest\(" src`(兩端各 1 處,皆在 `Object.assign(` 內).

**刻意不套**:`funLog` 以 `isfun` 判定而非 `isCallbackFun`(下層之 `getDiag` 同);未知之鍵不提示(不宣告 `known`:其餘之鍵屬下層).

**測試**:`test/api-opt-read.test.mjs`(A1～A6、B5、L3)、`test/api-table-tags.test.mjs`(B6)、`test/unit-client-init.test.mjs`(B1、B2)、`test/api-exposure.test.mjs`(B3)、`test/api-options.test.mjs`(B4).
