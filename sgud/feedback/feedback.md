# 回饋(提案紀錄)

本檔只增不改:任務中發現之自有套件、全域技能、全域設定之調整與抽提提案;處置結果另記一列並寫明承接哪一列.內容以 `#N` 起首,他處引用寫「回饋 #N」.

| 日期 | 類別 | 對象 | 內容 | 依據 |
|---|---|---|---|---|
| 2026-12-25 | 自有套件 | w-serv-gate | #1 紀錄之 `reason` 為給人讀之文字,使用端要分辨「檢查函數拋錯」「逾時」與「處理函數自己拋出 401」時只能比對該文字,文字一改即靜默失效.建議紀錄另給穩定之代碼(例如 `code: 'verifyThrew'`、`'verifyTimeout'`),`reason` 照舊 | `src/WServHapiServer.mjs` 之 `onGateLog`;規則 R18 |
| 2026-12-25 | 自有套件 | w-serv-gate | #2 建構時先檢查路由定義而不註冊,現須另建一台 `route` 為空函數之伺服器再 `attach` 與 `route`.建議提供只檢查之方法(例如 `gate.check(routes, server)`),供「定義須早於資源建立時檢查、註冊須晚於外掛載入」之使用端 | `src/WServHapiServer.mjs` 之 `gateDry`;規則 R18 |
| 2026-12-25 | 自有套件 | w-conver-hapi、w-serv-gate | #3 檢查函數回傳非 Promise 之 thenable 時,前者一律拒絕、後者等其結果;同一個 `verifyConn` 用於兩者而結果不同.建議統一處置並寫入兩者之文件 | 規則帳本 L16 |
| 2026-12-28 | 處置 | w-conver-hapi | #4 承接 #3:已處理,w-conver-hapi 2.1.88 起通訊路由亦等 thenable 之結果,兩者相同 | 規則帳本 L16;w-conver-hapi 2.1.88 之〈Breaking changes〉 |
| 2026-12-28 | 自有套件 | w-conver-hapi | #5 前端為組成 `authorization` 標頭而呼叫 `getToken` 之處沒有時限:該次之 Promise 不結束時,請求不送出、不報錯,上層之輪詢隨之停住而沒有任何通知.w-serv-webdata 之 `tokenTimeoutMs` 只管它自己之呼叫.建議該處亦有時限,逾時以錯誤拒絕(選項名與 w-serv-webdata 一致者佳) | 規則帳本 L17;以 `tokenTimeoutMs: 300`、第 2 次呼叫起不結束之 `getToken` 實測:共呼叫 2 次、0 則錯誤、不再輪詢 |
| 2026-12-28 | 全域技能 | role-coder-for-test | #6 §5〈埠〉可補一句:開發機上常駐之本機服務所聽之埠(例如本機事件中樞之 8717)列為保留,測試不得配發;平時伺服器聽全部介面者撞不到,改以只聽回送位址之設定執行才會 `EADDRINUSE`,看起來像偶發紅 | `test/tools/ports.mjs` 之 `reserved.localService` |
| 2026-12-29 | 自有套件 | w-serv-hapi(本套件) | #7 靜態檔之路由宜比照 w-conver-hapi 規則帳本 R41:`pathUploadTemp` 本身與其內任何項目不經靜態路由提供,回應同檔案不存在者,以兩者之實際位置判定.本套件自行註冊該路由,不經 w-conver-hapi 之處置,故須於本套件處理 | `src/WServHapiServer.mjs` 之 `start` 內 `path: '/{file*}'`;w-conver-hapi `sgud/rule/rulebook_access.md` R41、`test/api-staticUploadTemp.test.mjs` |
| 2026-12-29 | 自有套件 | w-serv-hapi(本套件) | #8 `stop` 直接呼叫 `server.stop()` 而不經 w-conver-hapi 之 `stop`,故 w-conver-hapi 晚於 2.1.89 起之停止處置(等待中之切片回應立即送出、不啟動新合併、等候進行中之合併)於本套件不生效.宜於停止時改經該 `stop`,或由 w-conver-hapi 另提供只收尾背景工作之函數後呼叫之 | `src/WServHapiServer.mjs` 之 `stop`;w-conver-hapi `sgud/rule/rulebook_lifecycle.md` R42 |
| 2026-12-29 | 自有套件 | w-conver-hapi | #9 承接 #5:w-conver-hapi 晚於 2.1.89 起前端提供 `tokenTimeoutMs`(預設 10000),`getToken` 逾時者該次請求以 `getToken timeout` 失敗並照常重試;本套件須把該選項轉傳.另其前端 `url` 給了而無效者改為建構時拋錯(原改連預設位址),本套件原樣轉傳,文件宜註明 | w-conver-hapi README〈Breaking changes〉;`src/WServHapiClient.mjs` |
| 2026-12-30 | 處置 | w-serv-hapi(本套件) | #10 承接 #7、#8、#9:皆已處理.靜態路由不提供上傳暫存夾(R25);`stop` 改經 w-conver-hapi 之 `stop`(R4、R12);前端 `tokenTimeoutMs` 由本套件讀後一併交 w-conver-hapi,`url` 之說明已補(R1、L17) | `test/api-static-upload-temp.test.mjs`、`test/api-serv-stop.test.mjs`、`test/api-client-token.test.mjs` |
| 2026-12-30 | 自有套件 | w-serv-webdata | #11 前端取 token 之兩處以「是否為 Promise」決定要不要等候,故 `getToken` 回傳非 Promise 之 thenable 時不等候而視為沒有 token;本套件之等待期則一律 `await` 而等得到,兩者結果不同(與已處理之 #3 同形).建議改為一律 `await` 其回傳值,或於文件寫明只收 Promise | w-serv-webdata 1.1.108 `src/WServWebdataClient.mjs` 之取 token 處、`src/genPollToken.mjs`;規則帳本 L18.**處置(2026-12-30)**:採用,w-serv-broadcast 1.1.96 與 w-serv-webdata 1.1.109 起一律等其結果,L18 解除 |
| 2026-12-30 | 自有套件 | w-conver-hapi | #12 `stop` 失敗時只以固定前綴加訊息文字發出 error 事件,原錯誤之類別、`code` 與自訂屬性取不到;包裝此套件而事件內容約定為 `Error` 者須比對前綴再自行還原,前綴一改即失效.建議事件改交原錯誤(或附於 `cause`),或讓 `stop` 之回傳值可得知失敗 | `src/WServHapiServer.mjs` 之 `PRE_STOP_ERROR`;規則帳本 L19.**處置(2026-12-30)**:採用,由主控排入 w-conver-hapi;完成後本套件改收原錯誤並刪去前綴比對 |
| 2026-12-30 | 自有套件 | w-conver-hapi | #13 「某項目是否為上傳暫存夾本身或位於其內」之判定為其自建靜態路由之內部函數,未匯出;自行註冊靜態路由者(本套件)須另寫一份,兩份須同步維護.建議匯出該判定函數,並由其統一未給 `pathUploadTemp` 時之預設 | `src/WServHapiServer.mjs` 之 `genIsInUploadTemp`;規則帳本 R25、w-conver-hapi R41.**處置(2026-12-30)**:採用,由主控排入 w-conver-hapi;完成後本套件改用其匯出之函數 |
| 2026-12-30 | 處置 | w-serv-gate | #14 承接 #1、#2:w-serv-gate 晚於 1.0.5 起已提供紀錄之 `reasonCode` 與只檢查不註冊之 `gate.check`.本套件尚未改用(仍比對 `reason` 之文字,並以不註冊之伺服器先檢查一次),行為正確;改用可列為後續 | w-serv-gate README〈Breaking changes〉;`src/WServHapiServer.mjs` 之 `onGateLog`、`gateDry` |
| 2026-12-30 | 自有套件 | w-conver-hapi | #15 自建伺服器之靜態路由判定上傳暫存夾時,呼叫 `isPathInside` 未交 `path`(與 `fs`),於沒有 `process.getBuiltinModule` 之執行環境(Node 20.16、22.3 以前)即拋錯而視為在內,全部靜態檔回 404.其帳本 R35 規則 2 已訂「一律交 `opt.path`」,該處漏套.本套件之同一判定已交 `path` 與 `fs`(R25 第 7 點).wsemi 1.9.132 宣告 `node >=24`,故只影響未依該宣告之執行環境,優先度低 | w-conver-hapi 2.1.92 `src/WConverhpServer.mjs` 之靜態路由判定;暫時拿掉 `process.getBuiltinModule` 實測:`/index.html` 由 200 變 404.**處置(2026-12-30)**:採用,與 #13 同輪 |
| 2026-12-30 | 全域設定 | 全域 `CLAUDE.md` §8.2 | #16 可補一句:Git Bash 未設 `LANG` 時 `grep -P` 一律以離開碼 2 失敗(`supports only unibyte and UTF-8 locales`),接管線計數者得 0 而看似「沒有」;盤點改用 Grep 工具或 `grep -E` | 本機實跑:`echo a` 接 `grep -P "a"` 得離開碼 2.**處置(2026-12-30)**:採用,寫入全域技能 role-handler-for-command-windows |
| 2027-01-02 | 自有套件 | w-serv-hapi(本套件) | #17 w-conver-hapi 新增之 `maxConns`(通訊路由同時處理中之請求數上限,預設 10000)未列入本套件轉交之選項,使用端給了亦不生效.建議加入 `KEYS_CONVER` 並補 JSDoc 與到達下層之測試;改變公開介面,待主控裁定 | `src/WServHapiServer.mjs` 之 `KEYS_CONVER`;規則帳本 R1、R20 |
| 2027-01-02 | 處置 | w-conver-hapi、w-serv-hapi(本套件) | #18 承接 #12:w-conver-hapi 2.1.93 起於停止失敗之 error 事件附原錯誤;本套件改發該錯誤並刪去前綴比對,L19 解除 | 規則帳本 R4;`test/api-serv-stop.test.mjs` |
| 2027-01-02 | 處置 | w-conver-hapi、w-serv-hapi(本套件) | #19 承接 #13:本套件改用 w-conver-hapi 匯出之 `genIsInUploadTemp` 並刪去自寫者 | 規則帳本 R25;`test/api-static-upload-temp.test.mjs` |
| 2027-01-02 | 處置 | w-serv-hapi(本套件) | #20 承接 #14:已改用 w-serv-gate 之 `reasonCode` 與 `gate.check` | 規則帳本 R18;`test/api-gate.test.mjs` |
| 2027-01-02 | 處置 | w-conver-hapi | #21 承接 #15:判定函數已由 w-conver-hapi 統一供給,本套件不再自行呼叫 `isPathInside` | 同 #19 |
| 2027-01-02 | 處置 | w-serv-hapi(本套件) | #22 承接 #17:`maxConns` 已列入轉交(`KEYS_CONVER`),JSDoc、README 與規則帳本同步 | `test/api-opt-forward.test.mjs`、`test/api-opt-read.test.mjs` |
