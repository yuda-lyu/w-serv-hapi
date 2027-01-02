# 規則帳本:診斷輸出與事件

本檔為 `rulebook.md` 之分冊(2026-12-26 起,只搬移),總說明與〈分冊索引〉見該檔.內文之「本檔」「上節」「下表」等為拆分前之說法,所引之條號與節依〈分冊索引〉找到所在之檔.

## R11 本套件自發之 error 一律經 wsemi 之 evEmit 派發

**規則**:伺服端之 emitError(含建構期暫存者之轉出;伺服端之 error 一律經此,含轉送之下層 error)與前端之 emitError,於派發當下外層事件物件無 error 監聽者時改經 wsemi 之 `getDiag` 出口輸出(預設只輸出固定標籤與安全摘要,`logDetail`／`funLog` 取細節,見 R16;2026-10-31 前為 `console.error('[w-serv-hapi]', maskDiagErr(err))`),否則以 `evEmit(ev, 'error', [err], optEmit)` 派發(`optEmit = { tag: 'w-serv-hapi', logDetail, funLog }`,兩值與 `diag` 同為建構時已讀一次者〔R17〕,見 R16 規則 5);使用端 error 監聽器之同步拋錯由 evEmit 攔截並經 wsemi 之 `getDiag` 輸出通報(預設 `console.error('[wsemi w-serv-hapi] listener threw', { errType })`,不含拋出值;`logDetail:true` 輸出遮罩後細節;`funLog` 只交給它),不影響 ready 與 stop 之結果.

**why**:①伺服端之派發點位於計時器(pmFlush)、啟動失敗之 catch、stop 之內,直接 `ev.emit` 時監聽器之拋錯在計時器即成 uncaughtException、在 catch 即成未處理之 rejection(2026-10-13 子行程實測:修正前兩情境皆以 exit 1 結束),在 stop 內則使其 promise reject 而違反「恆 resolve」.②無監聽者時(2026-10-14 審計 F14,裁示 H-a):本套件常駐之轉送監聽(`instWConverServer.on('error', emitError)`)使下層判定「有人在聽」——wsemi `evEmit` 對下層監聽器之拋錯改 emit error 而不印、w-serv-broadcast 與 w-sync-webdata 之 error 不再走其「無監聽者即 console.error」——再於外層 eventemitter3 無人聽時丟棄,下層本會印出之錯誤經本套件後靜默.改為無監聽者即 console.error,與 w-serv-broadcast、w-sync-webdata 之「失敗不可無聲」一致.原「與下游各層之派發政策一致」只對派發安全(evEmit)成立,對無監聽者之處置不成立(w-conver-hapi、w-serv-webdata 為靜默),已更正.

**盤點**:`rg -n "\.emit\('error'" src`(應無結果);`rg -n "evEmit\(|listenerCount\('error'\)" src`(伺服端、前端各 1 處 evEmit 與 1 處 listenerCount).

**測試**:`test/api-error-listener.test.mjs`(監聽器拋錯不崩潰:建構期 error、啟動失敗、前端 getToken 三端 × 預設／`logDetail:true`／`funLog` 三面向共 9 案〔2026-11-01 前為預設三案,斷言 stderr 含監聽器拋出之原文,wsemi 1.9.34 起 evEmit 預設只輸出安全摘要而轉紅〕;未掛 error 監聽時,伺服端之下層監聽器拋錯、伺服端自發之啟動失敗、前端自發之 getToken 拋錯皆以 `[w-serv-hapi]` 前綴出現於 stderr 之子行程案).

## R14 診斷輸出選項(logDetail、funLog)由本套件讀取一次,交給本套件自身之出口與各下層

**規則**:

1. `opt.logDetail`(布林,預設 false:診斷輸出只含固定標籤與不含資料值、使用者 id、token、錯誤原文之摘要;true 還原完整細節)、`opt.funLog(label, safe, detail)`(給予時診斷輸出只交給它而不寫 console)由本套件以 `rd` 各讀一次,同一個值交給自身之 `getDiag` 與 `evEmit`、w-serv-webdata、w-conver-hapi(兩端;w-serv-gate 之紀錄另由 `onGateLog` 轉為 error 事件,R18).憑證與 token 一律遮罩為 `***`(wsemi 之共用模組,見 R15).
2. 給了而型別不對者視為未給、取預設,不拋錯;`opt.debug` 為 true 時由本套件提示一則(R17),下層收到已定之值故不重複提示.
3. JSDoc 兩端各列 `@param opt.logDetail`、`@param opt.funLog`,載明預設不含個資,並載明其涵蓋本套件、w-serv-webdata 與 w-conver-hapi 之診斷輸出、不涵蓋其他下層(w-serv-broadcast、w-sync-webdata)自身之輸出.

**why**:同一對選項原只交 w-serv-webdata,使用端給了 `funLog` 仍在 stderr 見到 w-conver-hapi 之 `verifyConn error for apiType[…]` 與前端重試之訊息;`logDetail`、`funLog` 為輔助除錯之鍵,給錯而使整個服務不能啟動不成比例,故改取預設並於 `debug` 提示.

**盤點**:`rg -n "logDetail|funLog" src/*.mjs`(程式碼內不得再有 `get(opt, …)` 之讀取,R17);`rg -n "\bdiag\(|getDiag\(\{" src/*.mjs`(出口全集見 R16).

| 站點 | 歸類 | 判準 |
|---|---|---|
| 伺服端 `optWebdata`、`new WConverhpServer({ …, logDetail, funLog, debug })` | 交下層 | 已套 |
| 前端 `optWebdata`、`new WConverhpClient({ …, logDetail, funLog })` | 交下層 | 已套 |
| 兩端 `getDiag({ logDetail, funLog }, …)` 與 `optEmit` | 本套件自身之出口 | 已套(R11、R16) |
| w-serv-gate 之 `funLog` | 不交使用端之值 | 刻意不套:交 `onGateLog`,屬伺服器端之問題者轉為 error 事件(R18),其餘不輸出 |

**測試**:`test/api-diaglog.test.mjs`——伺服端啟動提示到達 funLog、型別不對者取預設;`test/api-opt-forward.test.mjs`(W2、W2b:w-conver-hapi 兩端之診斷輸出依此二選項);`test/api-opt-read.test.mjs`(無效值之實際輸出為預設);前端以 `recvData` 於前端停止後才拋錯觸發下游診斷輸出,三組(預設:只含標籤與摘要、不含錯誤原文與 token;`logDetail:true`:還原完整細節、token 遮罩;`funLog`:只交 funLog、不寫 console、detail 含原文且 token 遮罩)× `useWaitToken` 兩種;`test/unit-optDoc.test.mjs`.

## R15 診斷輸出與遮罩由 wsemi 單一擁有,本套件之 console 出口與自發 error 經 `maskDiagErr`(2026-10-30)

> **2026-10-31 更正(排程第 158 項,見 R16)**:console 出口改為預設只輸出安全摘要,並由 wsemi 之 `getDiag` 之出口 `diag` 輸出(`logDetail`／`funLog` 取細節;遮罩由 `diag` 內之 maskDiagCopy 與 `diag.err` 提供),故下列規則 1(「無 `getDiag` 實例、無 `diag` 站點」)與規則 3(「console 出口一律 `maskDiagErr`」)及站點表之 console 出口列、行號**由 R16 取代**;規則 2(無靜態秘密)、4(交監聽器之值)、5、6 不變(規則 4 之前端 `getToken` 遮罩由 `maskDiagErr` 改為等價之 `diag.err`).下文保留原貌供對照.

**依據**:主控 dspec〈診斷輸出與遮罩〉(D1～D5、Q1～Q4、P1～P9;排程第 161 項)與 wsemi 規則帳本 `sgud/rule/rulebook_diag.md` R-DIAG-01(wsemi 1.9.31 起之共用模組:`getDiag`、`getDiagSecrets`、`maskDiagText`、`maskDiagCopy`、`maskDiagErr`、`maskDiagUrl`、`getDiagBriefErr`、`genDiagFunLog`).**本節只記本套件之宣告與處置,遮罩規則本身以 wsemi 為準,不在此重述.**

**規則**:

1. 本套件是**轉傳端**(設計 §1;非 14 份自製實作之一):無 `getDiag` 實例、無 `diag(label, safe, detail)` 站點、不宣告 `secrets`／`safeKeys`／`patterns`／`codes`／`types`／`nested`,也**不另寫任何遮罩**(無 `src/getDiag.mjs` 類檔案,亦不新增);`logDetail`、`funLog`、`onTrace` 整包轉傳 w-serv-webdata(R1、R14).`bare`／`method`／`isErr` 類舊參數、結果物件之逐筆 `err`:本套件皆無(N/A).
2. 本套件**不持有靜態秘密**:token 為 `getToken` 之動態回傳值,由 w-serv-webdata 之 token 簿記住;故遮罩**不給秘密清單**,只套 wsemi 之通用憑證樣式(網址帳密、`password=`、`token=`、`Authorization`、`Bearer`),不含者原樣(身分不變).**不以近期取得之 token 作前端遮罩秘密**(曾擬 `tokenSeen`,棄用):前端 `getToken` 拋錯時恆無已取得之 token,唯一會作用之 `startSync` 之 catch 只見 w-serv-webdata 建構時之固定詞彙錯誤(`AbortController is not available` 等),套用秘密比對有「挖空後反推短 token」之風險(dspec D3:固定詞彙之 reject 不包).
3. **console 出口一律 `maskDiagErr(err)`**:伺服端 `emitError`(無 error 監聽者時)與前端 `emitError`(無 error 監聽者時)各 1 處;所有 `emitError` 之呼叫(下層轉送、clearDownstream 之 catch、啟動失敗、stop 內 server.stop 之 catch;前端之 getToken 與 startSync)皆經此出口,不得另有繞過它直接 `console.error` 之站點.
4. **交給使用端 error 監聽器之值**:伺服端**原樣**(轉送端不改下游之值;例外:`apis` 路由之錯誤為 w-serv-gate 遮罩後之複本,仍為 `Error` 而非使用端拋出之同一物件,R18;下游自負其遮罩——w-serv-webdata 1.1.20 已對自身所發之 error 經 `diag.err`;w-conver-hapi 之同型出口由其自身遮罩).前端僅 **`getToken` 之拋出值與 reject 值**於 catch 站點(`checkToken`)先 `maskDiagErr`(使用端回調之外來值;`useWaitToken=false` 時由 w-serv-webdata 遮罩其拋錯,兩模式須一致);`startSync` 之例外(w-serv-webdata 建構時之固定詞彙錯誤)不遮罩.
5. 固定詞彙之同步拋錯(`invalid opt.X: must be …`、`invalid opt.getToken: must be given when opt.useWaitToken is true`)不經遮罩;`ready()` 之 reject 為 hapi 啟動錯誤之原值(R2:以原錯誤 reject),不經遮罩.
6. 發現 wsemi 函數之缺陷依全域設定 §5.2 通報(`建議wsemi修正.md`),**不在本套件繞道**.

**why**:2026-10-28 L15(待裁示):本套件 2 處無監聽者之 `console.error` 原樣輸出 error 事件值,可能含下層轉送之使用端錯誤原文、`getToken` 之拋出值,不經任何遮罩(設計 §2.5 補表、§6.10 X20).2026-10-30 起改經 `maskDiagErr`(L15 解除).

**站點全集**(盤點 `rg -n "console\.(log|error)\(|emitError\(|evEmit\(|throw new Error|\.on\('error'" src/*.mjs`;無空白格):

| 檔:行 | 站點 | 值之來源 | 處置 | 守住之測試 |
|---|---|---|---|---|
| `WServHapiServer.mjs:341` | console.error 出口(emitError,無監聽者) | 下層轉送、hapi 與本套件自發 | **包 `maskDiagErr`** | api-diaglog-mask:伺服端 console 出口 6 案、語料 T07／R01 |
| `WServHapiServer.mjs:344` | evEmit 交監聽器 | 同上 | 不包(轉送端不改下游之值) | api-diaglog-mask:伺服端交給監聽器之值 1 案 |
| `WServHapiServer.mjs:386` | 轉送監聽 `instWConverServer.on('error', emitError)` | w-conver-hapi、w-serv-webdata(已遮)、w-serv-broadcast、w-sync-webdata 之 error | 不包,經 :341 出口 | 同上(`inst.emit('error', …)`) |
| `WServHapiServer.mjs:434` | 建構期暫存之轉出 | 建構期下層 error | 不包,經 :341 出口 | api-error-listener(R3) |
| `WServHapiServer.mjs:406` | clearDownstream 之 catch | w-serv-webdata 之 clearSync 等拋錯 | 不包,經 :341 出口 | api-diaglog-mask:clearDownstream 案 |
| `WServHapiServer.mjs:487` | 啟動失敗 `pmStart.catch` | hapi／inert／路由衝突／listen 之錯誤 | 不包,經 :341 出口 | api-diaglog-mask:啟動失敗案(路由衝突訊息含 `password=`) |
| `WServHapiServer.mjs:511` | stop 內 `server.stop` 之 catch | hapi 停止之錯誤 | 不包,經 :341 出口 | api-diaglog-mask:server.stop 案 |
| `WServHapiServer.mjs:493` | `ready()` 之 reject | pmStart 之原錯誤 | 不包(R2:以原錯誤 reject;無秘密來源) | api-diaglog-mask:啟動失敗案(reject 仍含原文) |
| `WServHapiServer.mjs:278` | `throw new Error('invalid opt.X')` | 固定詞彙 | 不包 | api-options、api-exposure、api-diaglog |
| `WServHapiServer.mjs:391` | console.log `now clients: N` | 固定格式＋客戶端數(w-serv-broadcast)、port | 不包(無外來字串) | — |
| `WServHapiServer.mjs:479` | console.log `Server running at: <uri>` | hapi `server.info.uri`(協定、主機、port;無帳密) | 不包 | — |
| `WServHapiClient.mjs:324` | console.error 出口(emitError,無監聽者) | `getToken` 之拋出值(已先遮罩)、startSync 之例外 | **包 `maskDiagErr`** | api-diaglog-mask:前端 console 出口、語料 T07／R01 |
| `WServHapiClient.mjs:327` | evEmit 交監聽器 | 同上 | 不包(值於 catch 站點處理,見 :384) | api-diaglog-mask:前端交給監聽器之值 |
| `WServHapiClient.mjs:384` | `checkToken` 之 catch(`getToken` 拋出／reject) | 使用端回調之外來值 | **包 `maskDiagErr`** | api-diaglog-mask:前端 getToken 3 案、語料 T07／R01 |
| `WServHapiClient.mjs:402` | `startSync` 之 catch | w-serv-webdata 建構時之固定詞彙錯誤 | 不包(固定詞彙不包);console 出口仍遮罩 | api-diaglog-mask:startSync 案 |
| `WServHapiClient.mjs:265`、`:274`、`:298` | 同步 `throw new Error('invalid opt.…')` | 固定詞彙 | 不包 | unit-client-init、api-diaglog |
| `WServHapiClient.mjs:371`、`:396` | console.log `waiting token...`、`get token` | 固定文字(不含 token 值) | 不包 | — |

**共用語料之適用子集**(`import cases from 'wsemi/src/_diagCases.mjs'`,wire:true 共 20 案):經本套件三條出口(伺服端 console、前端 console、前端交監聽器之值)重跑者 **T07**(未登錄之 Bearer／`token=`／`"password":`／`authorization:` 樣式)、**R01**(不含憑證之錯誤回傳同一物件);其餘 18 案不適用,理由逐案載於測試檔 `WIRE` 表(T01／R02／R04／R07 需已登錄之秘密、R11／R12 含 detail 側、K01／K09／V02／E01／E07／P01／S07 為細節拷貝、C01 為摘要、O01／O15／A01／A07 為 getDiag／genDiagFunLog);語料新增 wire 案例而 `WIRE` 表未判定者,`api-diaglog-mask` 轉紅.

**測試**:`test/api-diaglog-mask.test.mjs`(站點案＋語料接線案,port 2 個)、`test/api-ontrace.test.mjs`(onTrace 轉傳,port 1 個);既有 `api-diaglog`(下游遮罩字樣改 `***`)、`api-error-listener`、`unit-client-init`、`unit-optDoc` 保留為接線測試.

## R16 console 出口預設只輸出安全摘要,`logDetail`／`funLog` 取細節(2026-10-31,排程第 158 項)

**依據**:主控 dspec〈診斷輸出與遮罩〉D1(單一實作)、D2(預設不輸出資料值;`opt.logDetail` 還原細節、`opt.funLog(label, safe, detail)` 由使用端收完整細節);wsemi 1.9.33 之 `getDiag` 一致介面(`diag(label, safe, getDetail, level)`、`diag.brief`、`diag.err`).**遮罩與摘要規則以 wsemi 為準,本節只記本套件之宣告與站點.**

**規則**:

1. 兩端 `emitError` 於派發當下外層事件物件無 error 監聽者時,經 `let diag = getDiag({ logDetail, funLog }, { safeKeys: ['from'], nested: ['err'] })`(兩值為已讀一次者;伺服端之 `safeKeys` 另含 `fn`、`reason`,供 R21 之提示) 以 `diag('[w-serv-hapi] error', { from, ...diag.brief(err) }, () => err, 'error')` 輸出:**預設** `console.error(label, { from, errType, errCode? })`,不含錯誤訊息文字、`getToken` 之拋出值、`getUserIdByToken` 之拒絕值、使用者識別與任何使用端自填之值;`opt.logDetail===true` → `console.error(label, detail)`(detail 為經 wsemi `maskDiagCopy` 遮罩憑證樣式之拷貝);`opt.funLog` 為函數 → 只交 `funLog(label, safe, detail)`,不寫 console(其拋錯與回傳 promise 之 reject 由 getDiag 吞下).有 error 監聽者 → 照常 `evEmit`,**不寫 console、不呼叫 funLog**,交給監聽器之值依 R15 規則 4(伺服端原樣;前端 `getToken` 之拋出值經 `diag.err` 遮罩).
2. `from` 為固定詞彙(`safeKeys` 白名單,值皆程式內字面值):伺服端 `downstream`(`instWConverServer.on('error')` 轉送之下層 error)、`route`(`apis` 路由屬伺服器端之錯誤,R18)、`verifyConn`(`apis` 路由之 `verifyConn` 拋錯、reject 或逾時)、`clear`(clearDownstream 之 catch)、`start`(啟動失敗)、`stop`(stop 內 server.stop 之 catch);前端 `getToken`、`startSync`.建構期暫存之 error 保留其來源別(暫存項為 `{ err, from }`).`errType`、`errCode` 由 `diag.brief` 產生:`errCode` 只取 wsemi 白名單(SYS、NODE 代碼集合)內者,`nested: ['err']` 使 w-serv-broadcast、w-sync-webdata 之 `{ msg, err }` 取其 `err` 之代碼;字串與其他非物件值只有類別(`string` 等).
3. 本套件仍**不另寫遮罩、不持有靜態秘密、不給秘密清單**(R15 規則 2 不變):遮罩只套 wsemi 之通用憑證樣式;不認識之裸字串密碼與 token、不含憑證樣式之錯誤原文與使用端自填之值**不在 `logDetail` 輸出之遮罩保證內**(故預設不輸出).
4. `useShowLog` 之 4 處 `console.log`(伺服端 `now clients: N`、`Server running at: <uri>`;前端 `waiting token...`、`get token`)**刻意不套**:內容為固定詞彙加 port、hapi 之 `server.info.uri`、客戶端人數,無外來值,屬 `useShowLog`(預設 true)既有開關之資訊行而非 error 診斷,仍由 `useShowLog` 控制,`funLog` 不涵蓋(JSDoc、README 已載).
5. **使用端 error 監聽器同步拋錯之通報(2026-11-01,hapi234)亦屬本套件之診斷輸出,同受 `logDetail`／`funLog` 控制**:兩端 `evEmit(…, 'error', [err], optEmit)` 之 `optEmit = { tag: 'w-serv-hapi', logDetail, funLog }`(建構時已讀一次之值,與 `diag` 同源),由 wsemi 之 `evEmit` 經 `getDiag(optEmit)` 輸出:**預設** `console.error('[wsemi w-serv-hapi] listener threw', { errType })`(不含拋出值);`logDetail===true` → `console.error(label, { event, err })`(`err` 為監聽器之拋出值,經 getDiag 遮罩憑證樣式);`funLog` 為函數 → 只交 `funLog(label, safe, detail)`,不寫 console.label 由 wsemi 以 `tag` 組成(`[wsemi <tag>] listener threw`),故 `tag` 不可省.**why**:HEAD(1.1.13)只傳 `{ tag }`,`evEmit` 不知使用端之選項,通報恆走 console、不受 `logDetail`／`funLog` 控制——與 JSDoc「本套件自身之診斷輸出依此二選項」不一致(給 `funLog` 者仍在 stderr 見到通報);且 wsemi 1.9.34(f7cd1d4d3)起 `evEmit` 預設只輸出安全摘要,原斷言「stderr 含監聽器拋出之原文」三案因而轉紅(行程不崩潰、離開碼 0 仍成立).**盤點**:`rg -n "evEmit\(" src/*.mjs`(兩端各 1 處,第 4 參數必為 `optEmit`,不得為字面物件);`rg -n "optEmit =" src/*.mjs`(兩端各 1 處,三鍵齊全).

**why**:2026-10-31 排程第 158 項:R15 之 console 出口雖經 `maskDiagErr`,但 `maskDiagErr` 只遮憑證,不遮使用者識別與使用端自填之值;error 事件內容可含 `getUserIdByToken` 之拒絕值(實測:真實路徑經 w-serv-webdata 以 error 事件送出,本套件轉送後無監聽者時整個 Error 含 stack 與使用者識別被印出,見 `api-diaglog-console` 修前紅)、`getToken` 之拋出值.比照 wsemi `getDiag` 之一致介面:預設只輸出安全摘要(D2),細節由使用端以 `logDetail`／`funLog` 明示取得.

**盤點**:`rg -n "console\.(log|error|warn|info|debug)\(" src/*.mjs`(去掉 JSDoc 示例後全集 4 處,皆為 `useShowLog` 之資訊行);`rg -n "\bdiag\(|emitError\(|getDiag\(\{" src/*.mjs`(`diag(` 伺服端 2 處〔error 出口、R21 之提示〕、前端 1 處,不得另有繞過它直接寫 console 之站點).

**站點全表**(行號依晚於 1.1.92 之 src;其後以盤點指令為準):

| 檔:行 | 站點 | 值之來源 | 處置 | 守住之測試 |
|---|---|---|---|---|
| `WServHapiServer.mjs:374` | `diag(...)` 出口(emitError,無監聽者;唯一之 error 診斷出口) | 下層轉送、clearDownstream、啟動失敗、server.stop、建構期暫存之轉出 | **改**:預設只輸出標籤與 `{from,errType,errCode?}`;logDetail 輸出遮罩細節;funLog 取代 console | api-diaglog-console 伺服端 10 案(預設 7 案:Error、{msg,err}、字串、getUserIdByToken 真實路徑、clear 與 stop、start〔EADDRINUSE〕、建構期暫存;logDetail、funLog、有監聽者各 1 案);api-diaglog-mask(logDetail 細節之遮罩);api-error-listener(子行程 stderr:預設與 logDetail 兩種) |
| `WServHapiServer.mjs:377` | `evEmit(ev, 'error', [err], optEmit)` 交監聽器 | 同上;監聽器同步拋錯時之通報(wsemi 輸出) | 交監聽器之值不改(轉送端不改下游之值;有監聽者不經 diag);**通報改**(2026-11-01,規則 5):帶 `optEmit`〔`tag`、`logDetail`、`funLog`〕 | api-diaglog-console:有監聽者案;api-diaglog-mask:交給監聽器之值;api-error-listener:伺服端 6 案(建構期、啟動失敗 × 預設／logDetail／funLog) |
| `WServHapiServer.mjs:457-459` | 轉送監聽 `instWConverServer.on('error', …emitError(err, 'downstream'))` | w-conver-hapi、w-serv-webdata、w-serv-broadcast、w-sync-webdata 之 error | **改**:帶來源別 `downstream` | api-diaglog-console(from 斷言) |
| `WServHapiServer.mjs:431`、`:434` | `onGateLog` → `emitError(…, 'verifyConn')`、`emitError(…, 'route')` | w-serv-gate 之紀錄出口(`detail` 為其遮罩後之複本) | 帶來源別(R18) | api-gate |
| 轉送監聽內 `emitError(errStop, 'stop')` | w-conver-hapi 停止失敗之原錯誤(已遮罩) | 帶來源別(R4) | api-serv-stop;api-diaglog-console:clear 與 stop 案 |
| `WServHapiServer.mjs:479` | clearDownstream 之 catch → `emitError(err, 'clear')` | 下游清理之拋錯 | 改(來源別) | api-diaglog-console:clear 與 stop 案 |
| `WServHapiServer.mjs:493` | `diag(…, undefined, 'warn')` 未給 verifyConn 之提示 | 固定文字 | R21 | api-opt-read、api-gate |
| `WServHapiServer.mjs:509` | 建構期暫存之轉出 `emitError(v.err, v.from)` | 建構期下層 error | 改(保留來源別) | api-diaglog-console:建構期暫存案;api-error-listener(R3) |
| `WServHapiServer.mjs:577` | 啟動失敗 `emitError(err, 'start')` | hapi／inert／路由衝突／listen 之錯誤 | 改(來源別) | api-diaglog-console:start 案(EADDRINUSE 代碼);api-error-listener(路由衝突之子行程) |
| `WServHapiServer.mjs:601` | stop 內 server.stop 之 catch → `emitError(err, 'stop')` | hapi 停止之錯誤 | 改(來源別) | api-diaglog-console:clear 與 stop 案 |
| `WServHapiServer.mjs:464` | console.log `Server[port:N]: now clients: M` | w-serv-broadcast 之人數、port | **刻意不套**(R16 規則 4) | — |
| `WServHapiServer.mjs:569` | console.log `Server running at: <uri>` | hapi `server.info.uri`(協定、主機、port;無帳密) | **刻意不套** | — |
| `WServHapiClient.mjs:319` | `diag(...)` 出口(emitError,無監聽者) | `getToken` 之拋出值(已先 `diag.err`)、startSync 之例外 | **改**(同伺服端) | api-diaglog-console 前端 6 案(預設 3 案:同步拋出含代碼、reject 字串、startSync;logDetail、funLog、有監聽者各 1 案);api-diaglog-mask;api-error-listener(子行程) |
| `WServHapiClient.mjs:322` | `evEmit(instWConverClient, 'error', [err], optEmit)` 交監聽器 | 同上;監聽器同步拋錯時之通報 | 交監聽器之值不改;**通報改**(規則 5):帶 `optEmit` | api-diaglog-console:有監聽者案;api-diaglog-mask;api-error-listener:前端 3 案(預設／logDetail／funLog) |
| `WServHapiClient.mjs:379` | checkToken 之 catch → `emitError(diag.err(err), 'getToken')` | 使用端回調之外來值 | 改:`maskDiagErr` → 等價之 `diag.err`,帶來源別 | api-diaglog-console、api-diaglog-mask(前端 getToken 3 案、語料 T07／R01) |
| `WServHapiClient.mjs:397` | startSync 之 catch → `emitError(err, 'startSync')` | w-serv-webdata 建構時之固定詞彙錯誤 | 改(來源別);不遮罩(固定詞彙) | api-diaglog-console:startSync 案;api-diaglog-mask:startSync 案 |
| `WServHapiClient.mjs:366`、`:391` | console.log `waiting token...`、`get token` | 固定文字 | **刻意不套**(R16 規則 4) | — |
| 兩端 `rd.strict`、`assertOpt` 與 `WServHapiClient.mjs:274` 之同步拋錯 | `invalid opt.…: must be …` | 固定詞彙 | 不改(非 console) | api-options、api-exposure、api-opt-read、unit-client-init |
| src 兩檔 JSDoc `@example` 內之 `console.log` | 註解中之使用範例 | — | 非站點,不改 | — |
| `README.md`、`docs/`(jsdoc 產物)、`scl.mjs`(17)、`srv.mjs`(10)、`web.html`(21) 內之 `console.*` | 範例與示範腳本(隨包發布,但非套件之執行碼) | — | 非站點,不改 | — |
| `test/tools/child-exit.mjs`(29)、`child-client.mjs`(8)、`child-import.mjs`(2) 內之 `console.log` | 子行程之標記輸出(測試工具) | — | 非套件程式,不改 | — |

**共用語料之適用子集**(`wsemi/src/_diagCases.mjs`,wsemi 1.9.116 起 wire:true 共 24 案;1.9.33 新增之 A11、C14、U22 為 `genDiagFunLog`、`getDiagBriefErr`、`getDiagSecrets` 之案,判不適用;1.9.116 新增之 R28〔錯誤持有共用之連線資源:agent、socket、http2 Session、undici 分派器,副本內為 `[Object]`,不需秘密清單即生效,故不含憑證者亦為副本〕判適用,經下列 4 條出口重跑,與語料之差異:本套件不宣告秘密清單,語料之密碼改為 `password=…` 通用樣式形,期望訊息為 `failed password=***`):經本套件之出口重跑者 **T07**(未登錄之憑證樣式)經伺服端 console(logDetail)、伺服端 funLog 之 detail、前端 console(logDetail)、前端交給監聽器之值 4 條出口;**R01**(不含憑證之錯誤回傳同一物件)經前端交給監聽器之值;**K09**(憑證鍵名之值整體 `***`)、**P01**(存取器屬性不執行)經三條細節出口(伺服端 console、伺服端 funLog、前端 console);其餘判定與理由載於 `api-diaglog-mask` 之 `WIRE` 表,語料新增 wire 案例而 `WIRE` 表未判定者轉紅.

**測試**:`test/api-diaglog-console.test.mjs`(新,16 案,port 2 個)——預設輸出、logDetail、funLog、有監聽者四面向 × 兩端;`test/api-diaglog-mask.test.mjs`(改:console 出口案給 `logDetail:true`,新增 funLog 之 detail 路徑、K09、P01 與 WIRE 表之 A11、C14、U22 判定)、`test/api-error-listener.test.mjs`(改:子行程 stderr 預設只含標籤與摘要、不含原文;新增 `logDetail` 兩案,`test/tools/child-exit.mjs` 第 6 參數 `detail`、`child-client.mjs` 之 `no-listener-detail` 模式)。
