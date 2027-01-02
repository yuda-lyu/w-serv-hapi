# 規則帳本:測試

本檔為 `rulebook.md` 之分冊(2026-12-26 起,只搬移),總說明與〈分冊索引〉見該檔.內文之「本檔」「上節」「下表」等為拆分前之說法,所引之條號與節依〈分冊索引〉找到所在之檔.

本檔於 2026-12-30 續拆為 `rulebook_test.md`(本檔)、`rulebook_mutation.md`(只搬移,標題與內容不變);各條所在之檔見 `rulebook.md` 之索引,或以條號 Grep 本資料夾.

## R7 測試 port 集中配發

**規則**:測試 port 一律由 `test/tools/ports.mjs` 之 `portOf` 取得,自 8700 起配發(與 w-conver-hapi 之 8300 段錯開);8080、8199 與 8717 保留(8717 為開發機上常駐之本機服務固定所聽,只聽回送位址之測試執行會撞;2026-12-28),配發時逐號跳過;測試檔內不得出現 port 字面值(含註解).新增測試檔於 alloc 表末登記.

**測試**:`test/unit-ports.test.mjs`.

## R8 測試檔配置

**規則**:測試檔 `test/*.test.mjs` 以 `api-`、`unit-` 前綴分層;共用層與輔助工具置 `test/tools/`(不帶 `.test.`);測試暫存一律 `test/_tmp/<案名>`(gitignore),測完即刪;不得使用 `./tmp`.

**盤點**:`rg -n "['\"\x60]\./tmp" test`(只比對字串常值,應無結果;2026-10-14 前之指令 `rg -n "\./tmp" test` 會命中 `test/tools/api-setup.mjs` 說明 `./tmp` 為 AI 暫存區之註解而誤報).

## 測試總表(由規格衍生)

| 檔案 | 驗證對象 | 規格來源 |
|---|---|---|
| `test/api-diaglog-console.test.mjs` | R16:兩端無 error 監聽者時 console 出口預設只輸出 `'[w-serv-hapi] error'` 與 `{from,errType,errCode?}`(不含錯誤原文、getToken 拋出值、getUserIdByToken 拒絕值〔真實路徑〕、使用端自填之值);`logDetail:true` 輸出遮罩後之細節;`funLog` 只收 `(label, safe, detail)` 不寫 console;有 error 監聽者時不經出口、不呼叫 funLog、交監聽器之值依 R15 規則 4 | JSDoc 之 logDetail、funLog、@returns;R16 |
| `test/api-diaglog-mask.test.mjs` | R15、R16:本套件細節出口(`logDetail:true` 之 console、`funLog` 之 detail)與自發 error 之遮罩接線——伺服端無監聽者時(下層轉送之 Error／{msg,err}、clearDownstream、server.stop、啟動失敗)細節遮罩憑證、細節為同類別副本(原物件不改);交給監聽器之值原樣;前端 getToken 拋出／reject 值遮罩、startSync 之例外不遮罩;共用語料 T07 經 4 條出口、R01 經前端監聽器、K09 與 P01 經 3 條細節出口;語料 wire 案例判定表(含 wsemi 1.9.33 新增之 A11、C14、U22) | JSDoc 之 funLog、@returns;R15、R16 |
| `test/api-ontrace.test.mjs` | `opt.onTrace` 到達 w-serv-broadcast(伺服端 stop 事件、前端 start／request／result／stop 事件、事件凍結)、非函數時忽略、**不到達 w-conver-hapi**(無 retry-wait 等) | JSDoc 之 onTrace;R1 |
| `test/api-exec.test.mjs` | 函數清單、select、kpFunExt 之 userId 首參、同步推送與不推送 | JSDoc 之 tableNamesExec、methodsExec、tableNamesSync、kpFunExt |
| `test/api-authorize.test.mjs` | authorizeExec 擋在 operOrm 之前:放行、拒絕、非嚴格 true、reject 字串、空 userId、kpFunExt 不經授權、getUserIdByToken 拒絕、拋出 `Error` 者前端只得 permission denied | JSDoc 之 authorizeExec、getUserIdByToken |
| `test/api-sync-authorize.test.mjs` | 同步表之 select 被拒:前端發出帶表名與原拒絕值之 error、不呼叫 recvData;權限恢復後可再同步.無權限以授權函數之回應模擬(`denied` 旗標,token 與身分全程不變);不以中途換 token 模擬(輪詢之 clientId 歸屬會先擋下,R13 規則 3) | JSDoc 之 authorizeExec(轉述 w-serv-webdata 1.1.10 檔頭規則 4)、WServHapiClient 之 recvData |
| `test/api-sys-funcs.test.mjs` | R13:`sysFuncsPublic` 之轉傳——未給與 null 時三者皆公開(無 token 前端、舊前端元件〔含 getUserIdByToken 對空 token 拒絕之 perm 型〕可綁定同步收推播);只公開 `[sys:getFuncList]` 時無 token 與無效 token 之 `[sys:getTableTags]`、`[sys:polling]` 被拒(伺服端 error 事件、前端不綁定)、有效 token 正常;其他子集(清單與時間戳、僅輪詢、空陣列且建構後修改原陣列不生效)與不開資料通道;getUserIdByToken reject 一律拒絕;換身分(他人、由有身分變無身分者被拒;由無身分變有身分者下一輪即放行;同一使用者換 token 不受影響)之輪詢結果與重建前端連線;有給而無效 `new` 即同步拋錯 | JSDoc 之 sysFuncsPublic、getUserIdByToken;README〈Upgrade Notes〉 |
| `test/api-diaglog.test.mjs` | R14:`logDetail`、`funLog` 之轉傳——伺服端之啟動提示到達 `funLog`、型別不對者取預設;前端(兩種 useWaitToken)預設只輸出標籤與摘要、`logDetail:true` 還原完整細節、`funLog` 取代 console,皆 token 遮罩 | JSDoc 之 logDetail、funLog |
| `test/api-options.test.mjs` | R2–R6(設定錯誤之訊息全文);前端於取得函數清單後停止、間隔 500ms 再停伺服器,行程於伺服器 stop 後 2 秒內結束(原 L3,為 R12 之 P6×W2 回歸);三種 process 監聽(含 import 前後之子行程);下游清理拋錯、時間戳補寫與補寫失敗(R4、R12) | JSDoc 之 useDbOrm、kpOrm、kpFunExt、apis、port、@returns(stop) |
| `test/api-client-stop.test.mjs` | R12:經本套件前端(retryMain=3)於各在途點停止前端、立即停伺服器,停止後 error 0 則、重試訊息 0 行、getToken 0 次、行程於伺服器 stop 後 500ms 內結束;同步表 select 在途時伺服器 stop 不等該連線;$fapi 在途照常完成 | 兩端之 @returns(停止);R12 |
| `test/api-cors.test.mjs` | 曝露 w-conver-hapi 協定之四個標頭、允許與不允許之來源 | JSDoc 之 corsOrigins、w-conver-hapi 之 serverHapi 契約 |
| `test/api-table-tags.test.mjs` | fpTableTags 落點;已移除之舊名 fnTableTags 給了即同步拋錯而無殘留,undefined、null 視為未給 | JSDoc 之 fpTableTags;R17 |
| `test/unit-optDoc.test.mjs` | R1 之文件涵蓋(伺服端與前端) | R1 |
| `test/unit-client-init.test.mjs` | 前端 getToken、getServerMethods、recvData 之同步拋錯與四個選用回調、logDetail、funLog 之不拋錯(兩種 useWaitToken)、與 w-serv-webdata 前端檢核之行為比對、未給取預設、等待中以 clearBroadcast 或 clearSync 取消、等待逾 200 次仍持續、getToken 拋錯或 reject 一則 error 並停止、首次檢查之 error 送達 new 之後之監聽、promise 未結束不重疊呼叫且停止後其結果不作用;各型別之 token 值(原值、以之完成之 Promise、可等待之物件)何者結束等待,並與 w-serv-webdata 之 `cvToken` 逐值比對;`url` 給了而無效者建構即拋錯;子行程:未給 getToken 同步拋錯無 rejection、等待中停止後行程自行結束 | WServHapiClient 之 JSDoc(url、useWaitToken、getToken、getServerMethods、recvData、各回調、@returns);R10 |
| `test/api-client-wait-token.test.mjs` | useWaitToken=true:取得 token 前伺服器未收到輪詢;取得後於同一物件建立資料同步、取得函數清單並收到同步表資料;等待期間取得之停止函數參照於建立資料同步後仍停止輪詢 | WServHapiClient 之 JSDoc(useWaitToken、@returns);R10 |
| `test/api-error-listener.test.mjs` | error 監聽器同步拋錯時行程不崩潰(子行程):伺服端建構期 error 後照常 ready 與 stop、伺服端啟動失敗時 ready 照常 reject 且 stop 照常 resolve、前端等待期 getToken 拋錯——三端 × 三面向共 9 案:預設(stderr 含 `'[wsemi w-serv-hapi] listener threw'` 與 `errType: 'Error'`、**不含**監聽器拋出之原文)、`logDetail:true`(含遮罩後細節與原文)、`funLog`(通報只交給它、stderr 無標籤亦無原文;`test/tools/child-exit.mjs` 第 5 參數 `detail`／`funlog`、`child-client.mjs` 之 `listener-throw-detail`／`listener-throw-funlog` 模式)(R16 規則 5);未掛 error 監聽時以 `[w-serv-hapi]` 輸出至 stderr(子行程):伺服端之下層監聽器拋錯與自發之啟動失敗、前端自發之 getToken 拋錯——預設只含標籤與安全摘要(`from: 'downstream'`／`'start'`／`'getToken'`)、不含錯誤原文;給 `logDetail:true` 時含遮罩後之原文(R16) | 兩端之 @returns;R10 規則 5、R11、R16 |
| `test/unit-ports.test.mjs` | R7 | R7 |
| `test/api-listen-addr.test.mjs` | `host`:未給與 null 者不交 hapi(即全部介面;以攔截 `listen` 之參數驗證,測試只綁 127.0.0.1)、有給者到達 hapi、無效者同步拋錯而無殘留、非本機位址者 ready reject | JSDoc 之 host;R9 |
| `test/api-path-fixed.test.mjs` | `pathStaticFiles`、`apis` 內 `directory` 與 `file` 之相對路徑、未給之 `pathUploadTemp`:建構後改變工作目錄不影響所取之檔與判定(子行程) | JSDoc 之 pathStaticFiles、apis;R26 |
| `test/api-exposure.test.mjs` | useInert、pathStaticFiles、corsOrigins 之值域:未給與 null 取預設、合法寫法、有給而無效同步拋且無殘留;corsOrigins 各值以各來源之預檢(通訊路由)與實際請求(apis 路由)之 ACAO 驗證,元素不是字串或有空位者拋錯並指出第幾項,內容讀取拋錯者以固定訊息拒絕 | JSDoc 之 useInert、pathStaticFiles、corsOrigins;R9 |
| `test/api-verify-upload.test.mjs` | 本套件與 w-serv-webdata 皆不註冊 upload、download 監聽;未註冊時匿名切片上傳於寫入前被拒並發 error 事件;註冊後可寫入;verifyConn 非函數時建構即同步拋錯;pathUploadTemp 無效時之建構期 error 於 ready 前送達 | JSDoc 之 verifyConn、pathUploadTemp |
| `test/api-gate.test.mjs` | `apis` 之 `gate`:定義錯誤之同步拋錯與全文(C1;含有空位之陣列)、`useInert: false` 時 `directory` 與 `file` 處理函數之取用與把關、使用端自行載入 inert 者不重複載入、`payload.parse: false` 之本體、使用端之物件不改動(C2)、`'login'` 與 `verifyConn` 之各種結果及輸入(L1、L2、L4)、失敗回覆與 error 事件(F1～F4)、`onPreResponse`(F5)、使用端自加之路由與靜態檔不受影響(P1)、權限表(G1～G3) | JSDoc 之 apis、verifyConn;R18、R22 |
| `test/api-miss-body.test.mjs` | 未命中而帶本體者於收取本體之前回覆(M1);不受影響者(M2、M3,含限定 `vhost` 之路由) | JSDoc 類別開頭〈未命中任何路由之請求〉;R19 |
| `test/api-opt-read.test.mjs` | 選項之讀取:無效值取預設與提示(A1、A1b、A2、A2b、A2c、B5、L3)、`opt` 之型別(A3)、每鍵只讀一次(A4、A5)、讀取拋錯(A6)、診斷鍵(`logDetail`、`funLog`、`debug`)晚於本套件自讀之其餘各鍵讀取(兩端)、`useShowLog` 之資訊行;未給 `verifyConn` 之提示與非函數之拒絕(E1、E2);各陣列類選項給有空位者與含 `null` 者皆指出第幾項 | JSDoc 之 opt、各選項;R17、R21 |
| `test/api-opt-forward.test.mjs` | 選項確實到達下層:`checkTimeoutMs`(L3b)、`maxNodes`、`maxConns`、`maxSizeUpload`(W1)、`funLog`、`logDetail`、`debug`(W2、W2b;`debug` 含到達 w-serv-webdata)、`maxClients`(W3),前端之 `getToken`、`tokenType`、`logDetail` 到達 w-conver-hapi,`tokenTimeoutMs` 到達 w-serv-webdata 且其無效值只提示一則(含範圍之兩端),`debug` 與四個同步之回調到達 w-serv-webdata;經 `getInstWConverServer()` 所得實體之 `addTables` 可用 | JSDoc 之同名選項、@returns;README〈Adding tables at run time〉;R14、R20、L17 |
| `test/api-keep-serving.test.mjs` | 服務照常:請求本體之後還有不合語法之內容者(8 條路由 × 驗證通過與不通過)回 400 或該路由既定之拒絕,其後之正常請求正確回覆;`download` 監聽交出之串流於開啟、關閉時失敗(4 條路由 × 3 種失敗,每格 5 次)者服務照常 | JSDoc 類別開頭;README〈Routes in `opt.apis`〉;R24 |
| `test/api-static-upload-temp.test.mjs` | 靜態路由不提供上傳暫存夾:暫存夾在靜態夾之內、經連結到達、等於或包含靜態夾、索引頁為暫存夾、未給者之預設(子行程)、給了而無效者;各案以狀態碼、標頭、本體與不存在者逐項相同為準(GET、HEAD),並附其他靜態檔照常之對照;實際位置、檔案識別、某層狀態取不到,跨磁碟區,判定過程拋錯及沒有 `process.getBuiltinModule` 時之判定 | JSDoc 之 pathUploadTemp、useInert;R25 |
| `test/api-serv-stop.test.mjs` | 停止時上傳背景工作之收尾:切片回應等待中、合併進行中(返回後暫存夾不再改變)、合併逾時限、停止失敗之事件形狀與則數、停止之前之同前綴文字不轉換、啟動未完成、重複停止、`apis` 內進行中之請求 | JSDoc 之 @returns(stop);R4、R12 |
| `test/api-client-token.test.mjs` | 前端為標頭所呼叫之 `getToken` 永不結束時,函數呼叫於 `tokenTimeoutMs` 後失敗並照常重試、每次一則 error,恢復後輪詢與函數呼叫照常;字串、有限數字及以之完成之 Promise(兩種 `useWaitToken`)其標頭與數據所帶者相同;文件所載之網址寫法對四種網址皆連到服務 | JSDoc 之 url、useWaitToken、getToken、tokenTimeoutMs;README〈Address of the service〉;R1、R10、L17 |
