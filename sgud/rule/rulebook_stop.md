# 規則帳本:資源釋放與停止

本檔由 `rulebook_boot.md` 於 2026-12-30 續拆(只搬移,標題與內容不變),索引見 `rulebook.md`.內文之「本檔」「上節」「下表」等為拆分前之說法.

## R4 失敗與停止時釋放本套件所建立之資源

**規則**(停止之完整語意與順序見 R12):非同步啟動失敗時、`stop()` 時,皆以 `clearDownstream()` 釋放下游於同一事件物件上所建立之資源:`clearBroadcast`(w-serv-broadcast 之輪詢計時器)、`clearSync`(w-serv-webdata 1.1.10 起之同名包裝:先移除其掛於 kpOrm 之 change 監聽,再呼叫 w-sync-webdata 之 clearSync 取消待推播並將未落檔之時間戳寫入);兩者以 isfun 防護、可重複呼叫,清理失敗以 error 事件轉出且不中斷其餘清理.`stop()` 先等啟動結束(成功或失敗),再 `clearDownstream()`、已啟動者呼叫 w-conver-hapi 之 `stop`(`stopConver`),恆 resolve.停止 hapi 伺服器一律經該 `stop`,不直接呼叫 `server.stop()`:切片回應之等待與合併為連線以外之背景工作,由該 `stop` 收尾(R12 規則 3).其失敗之 error 事件於第 2 引數附遮罩後之原錯誤,下層之其他 error 事件沒有第 2 引數;自本套件之 `stop` 起(其完成後亦同)改發該錯誤並標來源別 `stop`,恰一則,事件之形狀不因失敗發生於哪一層而異,原錯誤之 `code` 與自訂屬性保留.以有無第 2 引數判定,不比對訊息之文字.w-serv-webdata 建構拋錯時之清理由其自行負責,本套件不重複處理.此規則即 w-serv-webdata 1.1.10 檔頭規則 9「停止服務時呼叫clearBroadcast與clearSync」.

**命名與呼叫路徑**:`clearSync` 一律經 w-serv-webdata 所建構之同一事件物件呼叫(2026-10-13 與 w-sync-webdata 主責 agent 確認).下游之釋放函數不可命名為 `stop`——w-conver-hapi 已在同一物件上掛 `stop`,各層皆擴充同一物件,同名即互相覆蓋.本套件於建構 w-conver-hapi 後立即留下其 `stop`(`let stopConver = instWConverServer.stop`),不於停止時才自物件取.

**盤點**:`rg -n "clearDownstream|clearBroadcast|clearSync|stopConver" src/WServHapiServer.mjs`;`rg -n "server\.stop\(" src`(應為 0).

**測試**:`test/api-options.test.mjs` 之兩個子行程案例(建構拋錯被 catch 後、啟動失敗未呼叫 stop,行程皆須於時限內自行結束)、「stop於啟動完成前呼叫時…」、「埠被占用時…stop仍可收尾」、「stop應釋放資料同步: 移除掛於kpOrm之change監聽, 之後資料表變更不再寫入時間戳檔」、「同步設定錯誤拋錯後不應殘留對kpOrm之change監聽與時間戳檔」、「下游之清理拋錯時stop仍resolve…」(清理之 try/catch)、「stop時尚未落檔之時間戳應寫入檔案…」、「時間戳落檔失敗時stop發出error事件且仍resolve」;`test/api-serv-stop.test.mjs`(停止失敗之事件與其代碼、停止之前或途中不帶第 2 引數之同前綴文字不轉換).

## R12 停止之範圍與順序(2026-10-14)

**規則**:

1. **前端**:停止須呼叫 clearBroadcast 與 clearSync 兩者.兩者皆呼叫後,本套件與下層自身之請求(w-serv-broadcast 之輪詢;w-serv-webdata 之取得函數清單、時間戳與同步表資料)不再送出,停止時在途者一併中止:不再重試、不再發出其各次嘗試失敗之 error、不再為其呼叫 getToken、不再撐住 Node 行程;伺服器已開始之處理照常完成而其結果忽略.中止由下層各自擁有(w-conver-hapi 2.1.8 之 per-call `opt.signal`、w-serv-broadcast 1.1.9 之輪詢中止、w-serv-webdata 1.1.12 之 acSelf),本套件不另中止、不另包裝(R1 單一擁有);相依版本為其條件(package.json 已要求).
2. **只呼叫其一**:只呼叫 clearSync 時輪詢照常、行程不結束;只呼叫 clearBroadcast 時 w-sync-webdata 照常,停止時在途之同步表請求被中止而由其發一則 `{msg:'can not get table data: <表>', err:'stopped by clearBroadcast or clearSync', tableName, timeTag}`.
3. **伺服端 stop**:依序 clearBroadcast、clearSync(w-serv-webdata 伺服端規則 9),再 w-conver-hapi 之 `stop`(R4):同時停止 hapi(不帶參數;閒置之連線立即 end,作用中者最多 5 秒後 destroy)與收尾上傳之背景工作(等待 `delayForSlice` 之切片回應立即送出,不啟動新合併,等候進行中之合併),兩者共用同一 5 秒之時限;合併逾時者發一則 error 事件即完成,合併不中斷.不等也不中止應用處理(operOrm、kpFunExt、`apis` 之處理函數):連線已斷者 stop 即完成,處理續行並照常寫入副作用,行程待其完成.clearSync 補寫尚未落檔之時間戳,失敗發 error.stop 為終態:其後 ready 仍回原結果,勿以 getServer 所得實體重新 start(下游已釋放,只剩半個服務),再呼叫 stop 回傳同一 promise 而不再停;勿自行呼叫 getServer 所得 hapi 之 stop 或 getInstWConverServer 所得實體之 stop(並發時 hapi 於 stopping 階段拒絕,本套件 stop 發一則 `Cannot stop server while in stopping phase` 並提早 resolve).
4. **順序**:宜先停止前端再停止伺服器;先停伺服器時,前端停止前之輪詢失敗皆發 error.

**why**:2026-10-14 審計(建議書第 3 點):先停前端後立即停伺服器(retryMain=3),w-serv-webdata 1.1.11 下停止後仍有 4 則 error、6 行重試訊息、getToken 3 次、行程約 6 秒才結束(1.1.10 為 5 則);1.1.12 為 0/0/0、0–2ms;本套件之 `funcNamesOf`(api-options)即此情境,使 `npm test` 夾 12 行重試訊息.伺服端之語意由獨立複審實測更正(原以為「等在途請求最多 5 秒」,實為只等連線).

**盤點**:`rg -n "clearBroadcast|clearSync" src`(前端包裝 `src/WServHapiClient.mjs` 一處迴圈、伺服端 `clearDownstream` 一處迴圈);`rg -n "await stopConver\(" src`(恰 1 處,於 stop 內).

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
| 伺服端 stop 之 hapi timeout | 不開放參數(2026-10-14 裁示 F3 (a));收尾合併之時限同此,為 w-conver-hapi 之固定值 |
| stop 後補發之 clientLeave、clientChange | w-serv-broadcast 以 1ms 計時器補發,可能晚於 stop 之 resolve;本套件不等待(依賴下層內部延遲,裁示 G-b,見 L10) |
| 前端單一停止函數 | 不提供(裁示 D-b) |

**測試**:`test/api-client-stop.test.mjs`(子行程:停止後 error 0 則、重試訊息 0 行、getToken 0 次、伺服器 stop 後 500ms 內結束;$fapi 在途照常 resolve);`test/api-options.test.mjs`(下游清理拋錯、補寫、補寫失敗);`test/api-serv-stop.test.mjs`(切片回應等待中、合併進行中、合併逾時限、停止失敗、啟動未完成、重複停止、`apis` 內進行中之請求);`test/tools/child-exit.mjs` 之 stop-* 模式.
