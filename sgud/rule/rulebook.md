# 規則帳本

本檔為套件設計與開發階段之規則帳本,為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.

盤點指令皆於 repo 根執行.全部測試:`npm test`;單檔:`npx mocha --no-parallel test/<檔名> --timeout 180000`.

## 分冊索引

2026-12-26 起依類型分冊(只搬移,條號、節號、標題與內容不變).他處所引之「rulebook.md 之某條」依下表找到所在之檔.新增規則時編號續用、寫入所屬分冊,並更新本表.

| 檔 | 內容 | 條號或節 |
|---|---|---|
| `rulebook.md`(本檔) | 總說明、分冊索引、已知限制(L 編號)、破壞性變更紀錄 | 〈已知限制〉、〈破壞性變更紀錄〉 |
| `rulebook_boot.md` | 選項之擁有與讀取、設定錯誤、建構期 error、資源釋放、port、曝露選項、前端回傳物件、停止 | R1～R6、R9、R10、R12、R17〔2026-12-30 續拆:本檔現留 R1～R3、R5、R6、R9、R10、R17;其餘見下列各列〕 |
| `rulebook_stop.md` | 失敗與停止時之資源釋放、停止之範圍與順序 | R4、R12 |
| `rulebook_auth.md` | 身分關卡之擁有、`opt.apis`、未命中路由之本體、各層檢查、提示、權限表、D1～D6、服務照常、靜態路由不提供上傳暫存夾、相對路徑於建構當下定案 | R13、R18～R26 |
| `rulebook_diag.md` | 自發 error、診斷選項、遮罩、console 出口 | R11、R14～R16 |
| `rulebook_test.md` | 測試 port 與檔案配置、測試總表、變異驗證紀錄 | R7、R8、〈測試總表〉、〈變異驗證紀錄〉〔2026-12-30 續拆:本檔現留 R7、R8、〈測試總表〉;其餘見下列各列〕 |
| `rulebook_mutation.md` | 各輪變異驗證之範圍、結果與等價項 | 〈變異驗證紀錄〉 |

## 已知限制

- **L2(設計事實)**:同步表之 select 須對所有連線者放行;被拒之前端取不到該表資料(既有資料維持不變),每次重抓皆發出 error.依 w-serv-webdata 1.1.10 檔頭規則 4,本套件 JSDoc 之 authorizeExec 已註明,`test/api-sync-authorize.test.mjs` 驗證.(1.1.8 時為「該表被清空且無 error」,1.1.10 改為現行為.)
- **已解除**:L1(同步層設定錯誤拋錯後殘留 kpOrm 監聽與時間戳檔)與 L5(`stop()` 後 kpOrm 監聽仍在)於 w-serv-webdata 1.1.10 修正(設定檢核先於建構、clearSync 包裝移除監聽),原 pending 測試已改為正式測試.
- **已解除(2026-10-13)**:L3(w-serv-broadcast 1.1.6 之伺服端在線偵測於 stop 後最長約 10 秒才清除)於 w-serv-broadcast 1.1.7 修正(clearBroadcast 一併 `ea.clear()`),實測 stop 後 1ms 結束,`test/api-options.test.mjs` 新增回歸案.L4(w-conver-hapi 2.1.6 之上傳管線不檢查 upload 監聽、verifyConn 非函數放行)於 w-conver-hapi 2.1.7 修正,`test/api-verify-upload.test.mjs` 之 pending 判定已移除.L6(前端 useWaitToken=true 時回傳 null)由本套件修正,見 R10.
- **已解除(2026-10-14)**:L7(w-conver-hapi 2.1.7 之 worker 產物 import 即註冊 3 個 `uncaughtExceptionMonitor`)於 w-conver-hapi 2.1.8 解除:其 src 與以其暫存建置之本套件 dist 皆 0 個(import → ready → 切片上傳 → stop 全程);受追蹤之舊 dist 仍 3 個,由發布流程重建,R6 之子行程測試守住 src.L8(前端停止不中止進行中之流程)於 w-serv-broadcast 1.1.9(中止在途之輪詢)與 w-serv-webdata 1.1.12(中止自身在途之請求)解除;使用端之 $fapi 與直接呼叫者依設計不中止(R12 刻意不套).歸因實測:先停前端後立即停伺服器(retryMain=3)停止後之 error,webdata 1.1.10 為 5 則、1.1.11 為 4 則、1.1.12 為 0 則;broadcast 1.1.8 → 1.1.9 改善「輪詢在途或重試退避中停止」(3 則 → 0 則).
- **L9(設計事實,2026-10-14 裁示 E1)**:w-serv-webdata 之設定錯誤(含 genTag 於建構時拋錯或回傳不合者)於本套件建構子同步拋出時,pathUploadTemp 資料夾已由先建構之 w-conver-hapi 建立而殘留(空資料夾);kpOrm 監聽、時間戳檔無殘留,行程照常結束.`opt` 本身、自用選項、`apis` 之定義與 hapi 之設定錯誤檢核早於 w-conver-hapi 之建構,無殘留(R9、R17、R18).不在本套件回收:須知 w-conver-hapi 之預設路徑,違反 R1 單一擁有;w-serv-webdata 之 `parseOpt` 未匯出.
- **L10(設計事實,裁示 G-b)**:伺服端 stop 之 promise resolve 後,仍可能收到 w-serv-broadcast 對已進入之前端補發之 clientLeave 與 clientChange(其以 1ms 計時器派發),本套件之 clientChange 監聽(useShowLog)因此於 stop 後才印「now clients: 0」.2026-10-14 實測 5/5.
- **L11(設計事實,裁示 F-b)**:執行環境無 AbortController 時(w-serv-broadcast 1.1.9、w-serv-webdata 1.1.12 之建構檢核),useWaitToken=false 建構即同步拋 `AbortController is not available`,true 則取得 token 後發一則同訊息之 error 且不建立資料同步.實際支援之環境(Chrome 66、Firefox 57、Safari 11.1、Node 14.17 以上)皆具備.
- **L12(設計事實)**:前端停止後先前取得之 $fapi 仍可呼叫;建立資料同步後 token 失效(登出)不回到等待,輪詢與請求持續失敗並發 error,請停止後另建新實體;回傳物件上下層所掛之其他函數(如 w-sync-webdata 之 pollingTableTags,於本系統恆失敗)非本套件契約;同一行程多實例須給不同之 fpTableTags 與 pathUploadTemp.皆載於 JSDoc.

- **L13(設計事實,下游規則,2026-10-24)**:輪詢之身分與 clientId 綁定——同一前端連線(同一 clientId)中途改以他人身分(含預設下由有身分變無身分)輪詢被拒(error 事件 `clientId belongs to another userId`;嚴格設定下由有身分變無身分則為 `empty userId`,見 R13 規則 3;由無身分變有身分者下一輪即放行,w-serv-webdata 1.1.103 起),被拒之輪詢不刷新在線身分,至舊綁定因該 clientId 逾時離線(w-serv-broadcast 在線逾時約 10 秒)解除;期間之表變更推播不補送.實測(w-serv-webdata 1.1.16 + w-serv-broadcast 1.1.12,只公開 `[sys:getFuncList]`,換身分後):第 1 至 5 次輪詢被拒(0.5、2.5、4.5、6.5、8.5 秒),其後放行,20 秒時之變更送達;換身分當時(1.5 秒)之變更 30 秒內未送達.換身分須重載頁面或重建前端連線,載於 JSDoc(sysFuncsPublic、前端 getToken)與 README.
- **L14(設計事實)**:`sysFuncsPublic` 預設三者皆公開(相容),故未顯式設定之部署,無身分者仍可取得函數名稱清單、同步表時間戳並取走自己 clientId 之廣播;嚴格設定由使用方於前端改用帶 token 之元件後顯式為之(JSDoc、README、R13).本套件不訂預設(R1).
- **L15(已解除,2026-10-30;原待裁示,2026-10-28)**:主控以排程第 161 項裁示改經 wsemi 共用模組:2 處無監聽者之 `console.error` 現經 `maskDiagErr` 遮罩憑證樣式(R15,站點全集與處置見該節);仍存之限制:本套件不持有秘密,不認識之裸字串密碼與 token 不在保證內,錯誤原文與資料值仍可能出現(宜掛 error 監聽);w-conver-hapi 之同型出口(`verifyConn error for apiType[…]`、`listener of event[…] error`)另案.下文為解除前之盤點:`logDetail`、`funLog` 只涵蓋 w-serv-webdata 自身之診斷輸出;本套件自身之 console 輸出站全集 6 處(`rg -n "console\.(log|error)\(" src/*.mjs`),其中 2 處於無 error 監聽者時以 `console.error('[w-serv-hapi]', err)` **原樣輸出 error 事件值**,不經 `logDetail`、`funLog`:`src/WServHapiServer.mjs:337`(伺服端:hapi 之 Error〔啟動失敗、路由衝突,無個資〕,及下層轉送者——w-conver-hapi 之訊息字串〔如 `verifyConn error for apiType[…]: <使用端錯誤訊息>`、`listener of event[…] error: …`〕、w-serv-broadcast 與 w-sync-webdata 之 `{msg, err}`〔可能含 `getUserIdByToken` 之原拒絕值〕)與 `src/WServHapiClient.mjs:319`(前端:`getToken` 之拋出值,可能夾帶 token;下層 `{msg, err}`)——內容視使用端函數之錯誤訊息而定,可能含 token、使用者 id、錯誤原文,且**本套件不遮罩**.其餘 4 處不含個資:`WServHapiServer.mjs:387`(連線數)、`:475`(伺服器 uri)、`WServHapiClient.mjs:366`、`:391`(固定文字 `waiting token...`、`get token`;`useShowLog` 控制).JSDoc 已載明此範圍與「宜掛 error 監聽」.是否改經 `logDetail`／`funLog` 出口(預設只輸出摘要)由主控裁示;下游 README 亦明訂此類輸出不在其涵蓋(使用端應對回傳之事件物件掛 error 監聽,且監聽器不可拋錯).**2026-10-31(排程第 158 項,R16)**:其中「不遮使用者識別與使用端自填之值」之殘餘風險改以預設只輸出安全摘要處理——console 出口預設只輸出 `'[w-serv-hapi] error'` 與 `{from,errType,errCode?}`,`logDetail`／`funLog` 取遮罩後之細節(上述兩站與 4 處 `useShowLog` 資訊行之處置全表見 R16).
- **L16(已解除,2026-12-28)**:`verifyConn` 回傳非 Promise 之 thenable 時,原兩處結果不同(通訊路由一律拒絕,`apis` 之 `'login'` 等其結果);w-conver-hapi 2.1.88 起通訊路由亦等其結果,兩處相同.
- **L17(設計事實,2026-12-30 改寫)**:檢查函數之時限只對回傳 Promise 者有效,同步執行中之函數無法中斷.前端 `getToken` 之時限為 `tokenTimeoutMs`,由本套件讀取後交 w-serv-webdata(數據與輪詢)與 w-conver-hapi(`authorization` 標頭),兩處之呼叫皆受限;唯一沒有時限者為 `useWaitToken: true` 之等待期(該次之 Promise 不結束即不再呼叫,不建立資料同步亦無錯誤),此為「不設等待上限」之一部分,可用 clearBroadcast 或 clearSync 取消.JSDoc 與 README 已載.
- **L18(已解除,2026-12-30)**:`getToken` 回傳可等待而非 Promise 之物件(thenable)時,原本套件之等待期等其結果而 w-serv-webdata 不等候、視為沒有 token;w-serv-webdata 1.1.109 起亦等其結果,標頭、數據與輪詢三處相同(`api-client-token` 之〈可回傳之型別〉守住).
- **L19(已解除,2027-01-02)**:停止失敗之 error 事件原只有訊息文字;w-conver-hapi 2.1.93 起於該事件附原錯誤,現保留其 `code` 與自訂屬性(值中之憑證樣式已遮罩;R4).給 `funLog` 者另收到 w-conver-hapi 自己之診斷一則.

## 破壞性變更紀錄

**晚於 1.1.97(相對路徑於建構當下定案、`host`、`{ check }`、停止失敗之錯誤;R4、R9、R18、R19、R25、R26;不留舊版相容)**

- 依賴:w-serv-gate 晚於 1.0.8、w-conver-hapi 晚於 2.1.93、wsemi `^1.9.138`.
- `pathStaticFiles` 與 `apis` 內 `directory`、`file`、`h.file` 之相對路徑由每次請求才解析改為於建構當下定案;`pathStaticFiles` 為純空白、某一段為純空白或含 NUL 者改為拋錯.
- 停止失敗之 error 事件保留原錯誤之 `code` 與自訂屬性;合併逾時限者亦同此形狀.
- `gate` 有誤之訊息增列 `{ check: a function }`.
- 新選項 `host`(未給照舊聽全部介面)、`gate: { check: fn }`.
- 下層帶入者:`maxNodes` 亦作用於上傳之控制類請求;通訊路由同時處理中之請求達 `maxConns`(預設 10000)者回 503,前端照常重試.

**晚於 1.1.96(選項讀取拋錯;R9、R17)**

- `opt.apis` 本身讀取拋錯者由取 `[]` 改為拋 `invalid opt.apis: must be a readable value`(同其內之鍵);給了而非陣列者不變.
- `opt.corsOrigins` 之元素或長度讀取拋錯者改以 `invalid opt.corsOrigins: must be a readable array` 拒絕,不含使用端之原文.

**晚於 1.1.95(`getToken` 回傳之 thenable;R12、L18)**

- 依賴:w-serv-webdata `^1.1.109`.
- `getToken` 回傳非 Promise 之 thenable 者,放入數據與輪詢時亦等其結果,先前於該兩處視為沒有 token.

**晚於 1.1.94(sh1885:靜態路由不提供上傳暫存夾、停止時收尾上傳、token 之型別與時限;R4、R9、R10、R12、R18、R25;不留舊版相容)**

- 依賴:w-conver-hapi `^2.1.92`、w-serv-webdata `^1.1.108`、w-serv-gate `^1.0.7`、wsemi `^1.9.132`.
- 靜態路由不提供 `pathUploadTemp` 本身與其內之項目,回應與檔案不存在者相同.
- 伺服端 `stop` 等候進行中之合併(與連線共用約 5 秒),逾時者發一則 error 事件;停止失敗之事件一律為 `Error`.
- 前端 `tokenTimeoutMs` 亦作用於 `authorization` 標頭之 `getToken`;無效值之提示改由本套件發出(標籤 `[w-serv-hapi WServHapiClient]`).
- 前端 `useWaitToken: true` 時有限數字視為有效之 token(原只認非空字串),與下層一致.
- `corsOrigins` 之元素不是字串(含空位)者拋 `invalid opt.corsOrigins[<i>]: must be a string`(原空位被略過,其他由 hapi 拋出 JavaScript 自身之 TypeError);`apis` 有空位者以既有訊息拒絕並指出第幾項.
- `useInert: false` 時,`apis` 內之 `directory`、`file` 處理函數可用(原啟動失敗).
- 下層帶入者(每次呼叫至多 1000 個參數、`url` 給了而無效者於建構時拋錯、thenable 之 token 不等候等)與使用端各須改之處見 README〈Breaking changes〉.

**晚於 1.1.92(排程第 1499 項:選項只讀一次、`apis` 之 `gate`、檢查之時限;R17～R23;不留舊版相容)**

- 依賴:w-serv-webdata `^1.1.105`、w-conver-hapi `^2.1.88`、w-serv-gate `^1.0.3`(新增)、wsemi `^1.9.128`.
- **`apis` 每條須有 `gate`**,沒有者建構即拋;失敗回覆由 hapi 之形狀改為 `{ err, code }`,5xx 之 Boom 除 503 外一律為 500,新增 403(Host)、以串流收本體者之 411、415;處理函數拋錯改發 error 事件.
- **`opt` 須為一般物件**;錯誤訊息改為 `invalid opt.<鍵>: must be …`;`fnTableTags` 移除;`port` 不再接受其他進位之字串.
- **`verifyConn` 有給而非函數**由「w-conver-hapi 於通訊路由一律拒絕並發 error 事件」改為建構即同步拋錯;未給者啟動時提示一則;三個檢查函數有時限(`checkTimeoutMs`).
- **`logDetail`、`funLog`、`genTag`、四個選用回調給錯者**由建構拋錯改為取預設(`debug` 時提示);`logDetail`、`funLog` 另作用於 w-conver-hapi.
- 未命中路由而帶本體者於收取本體之前回覆並關閉連線.
- 新選項:`checkTimeoutMs`、`maxClients`、`maxNodes`、`maxSizeUpload`、`debug`;前端 `tokenTimeoutMs`、`debug`.
- 下層帶入者(在線數與 clientId、token 長度之上限、`Error` 對外改為固定訊息、由無身分變有身分之輪詢改為放行等)與使用端各須改之處見 README〈Breaking changes〉.

**2026-10-31(排程第 158 項:console 出口預設只輸出安全摘要,R16;不留舊版相容)**

- 依賴:wsemi 下限升為 `^1.9.33`(本套件新增直接引用 `wsemi/src/getDiag.mjs`,不再直接引用 `maskDiagErr`).
- **本套件**:兩端無 error 監聽者時之 console 輸出由 `console.error('[w-serv-hapi]', maskDiagErr(err))` 改為 `console.error('[w-serv-hapi] error', { from, errType, errCode? })`——**預設不再含錯誤訊息文字與值**(原只遮憑證,不遮使用者識別與使用端自填之值,如 `getUserIdByToken` 之拒絕值、`getToken` 之拋出值).第一個引數由 `'[w-serv-hapi]'` 變為 `'[w-serv-hapi] error'`(子字串比對 `[w-serv-hapi]` 仍成立).`logDetail:true` 輸出遮罩後之細節(第二引數為細節),`funLog(label, safe, detail)` 只收診斷輸出而不寫 console(`logDetail`、`funLog` 原只轉傳 w-serv-webdata,現亦作用於本套件自身出口).有 error 監聽者時行為不變(不經出口、不呼叫 funLog);交給監聽器之值不變.
- 受影響之下游(依賴 w-serv-hapi 之使用端):升版後日誌之 `[w-serv-hapi]` 行不再含錯誤原文;其日誌過濾或測試若比對該行之訊息文字須改為掛 error 監聽或給 `logDetail:true`／`funLog`(盤點時未見比對之者,依賴升版後由主控連動檢視).
- 測試:新增 `test/api-diaglog-console.test.mjs`(port 2 個);`api-diaglog-mask` 之 console 出口案改給 `logDetail:true` 並補 funLog 路徑、K09、P01 與 WIRE 表(A11、C14、U22);`api-error-listener` 之子行程案改為預設只含摘要並新增 `logDetail` 兩案.文件:兩端 JSDoc(logDetail、funLog、@returns、useWaitToken)、README〈Diagnostic output〉〈Breaking changes〉.

**2026-10-30(因應 wsemi 1.9.31 共用診斷模組、w-serv-webdata 1.1.19–1.1.20、w-conver-hapi 2.1.12;不留舊版相容)**

- 依賴:w-serv-webdata 下限升為 `^1.1.20`、w-conver-hapi `^2.1.12`、wsemi `^1.9.31`(devDependencies:w-orm-lowdb `^1.0.40`).
- **遮罩字樣 `[token]` → `***`**(下游 w-serv-webdata 1.1.20;`funLog` 之 detail、`logDetail` 之輸出);遮罩範圍擴及網址帳密、`password`／`Authorization`／`Bearer` 等憑證,長度不足 4 字元之 token 不遮.
- **對外錯誤值遮罩(下游)**:w-serv-webdata 之 error 事件、前端請求之 reject 值、回給遠端之 `{ state:'error', msg }` 含憑證或近期 token 者改為遮罩後之副本,不含者原樣.經本套件到達使用端.
- **本套件**:無 error 監聽者時之 `console.error('[w-serv-hapi]', …)` 輸出改經 `maskDiagErr`(原樣輸出);前端 `useWaitToken=true` 時 `getToken` 之拋出／reject 值含憑證樣式者,error 事件收到遮罩後之副本(同類別,原物件不改;不含者同一物件)(R15).
- 新選項 `onTrace` 經整包轉傳到達 w-serv-webdata(再到 w-serv-broadcast),不轉交 w-conver-hapi.
- 測試:新增 `test/api-diaglog-mask.test.mjs`(port 2 個)、`test/api-ontrace.test.mjs`(port 1 個);`api-diaglog` 之遮罩字樣斷言改 `***`.文件:兩端 JSDoc 改 `***` 字樣、補 `opt.onTrace`;README 新增〈Diagnostic output〉〈Breaking changes〉.
- 受影響之下游(依賴 w-serv-hapi `^1.1.10` 之使用端):升版後其日誌之 `[w-serv-hapi]` 行不再含原始憑證樣式;其測試若比對 `[token]` 字樣或 error 事件原文須檢視(盤點時未見).

**2026-10-28(因應 w-serv-webdata 1.1.18;預設相容,對外行為不變)**

- 依賴:w-serv-webdata 下限升為 `^1.1.18`(傳遞依賴 w-serv-broadcast 1.1.13、w-sync-webdata 1.1.9).
- 新選項 `logDetail`、`funLog` 經整包轉傳到達下游(R1、R14):未給時行為與升級前相同(本套件無新增輸出);有給而無效時建構即同步拋錯(`invalid opt.logDetail`、`invalid opt.funLog`),前端於 `useWaitToken=true` 時亦同步拋出(本套件先行檢核).**升級後下游預設的前端診斷輸出(回調函數於停止後才拋錯)改為只輸出摘要,不再含錯誤本身**——需要原輸出者設 `logDetail: true`.
- 測試:新增 `test/api-diaglog.test.mjs`(port 2 個)、`unit-client-init` 新增 1 案.文件:兩端 JSDoc 新增 `logDetail`、`funLog`.

**2026-10-24(因應 w-serv-webdata 1.1.16 與 w-serv-broadcast 1.1.11–1.1.12;預設相容,行為不變)**

- 依賴:w-serv-webdata 下限升為 `^1.1.16`;傳遞依賴 w-serv-broadcast 於 package-lock 由 1.1.11 更新為 1.1.12(離線時先清佇列;新安裝者本即取得 1.1.12).
- 新選項 `sysFuncsPublic` 經整包轉傳到達下游(R1、R13):**未給時三個系統函數皆公開,與升級前行為相同**;有給而無效時建構即同步拋錯(`invalid opt.sysFuncsPublic`、`invalid opt.sysFuncsPublic[i]`).
- 輪詢帶 token 並經 `getUserIdByToken` 反查、與 clientId 綁定(下游):使用本版前端之部署,於未登入(`getUserIdByToken` 回空字串)且未公開 `[sys:polling]` 時輪詢被拒;同一前端連線中途換成他人身分被拒(L13).此二者在預設(三者公開)下:無 token 者放行,但換成**他人有效身分**或由無身分變有身分仍被拒(歸屬在預設下亦作用,匿名亦被綁定;由無身分變有身分者於晚於 1.1.92 之版本改為放行);同一使用者換另一枚 token 不受影響.
- 測試:`test/api-sync-authorize.test.mjs` 之無權限模擬由中途換 token 改為授權函數之回應;新增 `test/api-sys-funcs.test.mjs`(port 4 個).
- 文件:JSDoc(伺服端類別開頭、getUserIdByToken、sysFuncsPublic;前端 getToken)與 README〈Identity verification〉〈Upgrade Notes〉.

**2026-10-13(因應 w-serv-webdata 1.1.7)**

- `useDbOrm` 未給時由開啟改為關閉:前端呼叫表操作得 `invalid func[tabX.select]`(當時之訊息;現行為固定訊息 `can not find function`,不含函數名);非布林值一律視為關閉(原本非布林視為開啟).
- `useDbOrm` 為 true 時 `authorizeExec` 必填(預設拒絕,回傳嚴格等於 true 才放行).
- 設定錯誤由 error 事件(伺服器不啟動、行程存活)改為建構時同步拋出.
- apis 與通訊路由衝突:由「w-conver-hapi 路由靜默掛不上、伺服器照常啟動」改為「不啟動、ready reject、發 error」.
- port 非法值一律取 8080(原本 -1 於建構拋錯、70000 至啟動才失敗).
- 新增 `ready()`、`stop()`;`getServer()`、`getInstWConverServer()` 立即回傳,不保證已啟動.
- 移除 process 層 `unhandledRejection`/`uncaughtException` 監聽:行程之未捕捉例外改依 Node 預設處置(印出並終止);原本被本套件攔下,只印 log 並發 error 事件,行程繼續存活.
- pathUploadTemp 改由 w-conver-hapi 建立(本套件不再自建);corsOrigins 不再轉傳 w-conver-hapi(皆無行為差異).

**2026-10-13(因應 w-serv-webdata 1.1.8,皆為下游規則,本套件原樣繼承)**

- 未指定 useDbOrm(非布林值)卻給了 operOrm、tableNamesExec、methodsExec、authorizeExec、kpOrm 或 tableNamesSync 時,建構即同步拋錯(原本靜默不生效).
- useDbOrm=true 時 kpOrm 非物件由「發 error 事件、伺服器照常啟動但不同步」改為建構即同步拋錯;methodsExec 有給但非陣列時拋錯(原本靜默改用預設).
- kpFunExt 命名限制擴大:頂層名不得為表名、不得以 `[sys:` 開頭、路徑各段不得為 `__proto__`/`constructor`/`prototype`.
- 缺 tableNamesExec 之錯誤訊息改為 `invalid opt.tableNamesExec when useDbOrm=true`.

**2026-10-13(因應 w-serv-webdata 1.1.10 與 w-sync-webdata 1.1.7)**

- 下游新增之設定檢核(皆於建構任何元件之前同步拋錯):各表名與方法名須為非空字串;tableNamesSync 有給須為陣列,且每個同步表須有表操作 select;getUserIdByToken、genTag 有給須為函數,genTag 須回傳非空字串;fpTableTags 有給須為非空字串;kpFunExt 須為純物件且值須為函數;函數名不得為空或含空段,不同函數名不得解析為同一路徑或互為前綴.
- 本套件之 fpTableTags 舊名相容改為只在未給新名時才改用 fnTableTags;原本新名無效即改用舊名或預設,會吞掉下游之檢核.
- 同步表之 select 被拒時,前端由「該表被清空、無 error」改為「不呼叫 recvData、既有資料不變、發出帶表名之 error,之後重抓」.
- `stop()` 呼叫之 clearSync 改為 w-serv-webdata 之同名包裝,一併移除掛於 kpOrm 之 change 監聽.
- 前端之 getRefreshState 等回調函數有給但非函數時,以 error 事件通知且不建立資料同步(原本靜默不呼叫).

**2026-10-13(曝露與存取控制選項之值域,R9)**

- useInert 有給但非布林值(如 `'false'`、`0`、`1`)由「視為 true 而公開靜態檔」改為建構即同步拋 `invalid opt.useInert`.
- pathStaticFiles 有給但非非空字串由「改用 `'dist'`」改為建構即同步拋 `invalid opt.pathStaticFiles`,不論 useInert.
- corsOrigins:`false`、`''`、`[]`、`['']` 由「允許 http://localhost」改為停用跨域;單一字串(含 `'*'`)由「忽略而允許 http://localhost」改為視為只含該網域之陣列;`[null]` 由「允許 http://localhost」改為由 hapi 拋錯(同 `[123]`);含空字串之陣列先剔除空字串(`['*', '']` 由 hapi 拋錯改為允許全部);其他型別(true、數值、物件、函數)由「允許 http://localhost」改為建構即同步拋 `invalid opt.corsOrigins`.
- JSDoc 之 verifyConn 改依 w-conver-hapi 修正後之行為(切片上傳須於 getInstWConverServer 所得實體註冊 upload 監聽;有給而非函數時一律拒絕並發 error 事件);實際生效待升級 w-conver-hapi(L4).

**2026-10-13(前端之建構與停止 R10、自發 error 之派發 R11;因應 w-conver-hapi 2.1.7、w-serv-broadcast 1.1.7、w-package-tools 1.1.17)**

- 前端 useWaitToken=true:由「回傳 null(無法監聽、無法停止),約 20 秒未取得 token 即使行程崩潰」改為回傳事件物件、不設等待上限,等待期間可以 clearBroadcast 或 clearSync 取消;getToken 拋錯或 reject 由「行程崩潰」改為發一則 error 事件並停止等待;首次呼叫 getToken 由建構子內改為建構子回傳後.
- 前端設定錯誤改為建構時同步拋出(不論 useWaitToken):getToken、getServerMethods、recvData 有給而非函數(原靜默改用預設);四個回調函數有給而非函數(原為 error 事件且不建立資料同步);useWaitToken=true 而未給 getToken(原回傳 null 後崩潰).
- 前端轉傳 w-conver-hapi 之選項改為原樣轉傳(最終值零差異);轉傳 w-serv-webdata 之選項由逐項列舉改為整包轉傳.
- 伺服端與前端:error 監聽器之同步拋錯不再使行程崩潰,改以 console.error 輸出;伺服端 stop 於此情形仍 resolve.
- 依賴:w-conver-hapi ^2.1.7(upload 監聽檢查、verifyConn 非函數一律拒絕自此生效)、wsemi ^1.9.14;devDependency w-package-tools ^1.1.17.w-serv-broadcast 1.1.7(經 w-serv-webdata)之 error 事件內容改為 `{ msg, err }`(輪詢失敗為 `{ msg: '[sys:polling] error', err }`).

**2026-10-14(停止之範圍 R12、無監聽者之 error R10/R11;因應 w-conver-hapi 2.1.8–2.1.9、w-serv-broadcast 1.1.9、w-serv-webdata 1.1.12)**

- 未監聽 error 時改以 console.error 輸出(前綴 `[w-serv-hapi]`):伺服端之 error 一律經本套件轉送,含下層者(原靜默——本套件之轉送監聽使 w-serv-broadcast、w-sync-webdata 原本之 console.error 失效);前端為本套件自發者(原靜默),同一物件上下層之 error 依其自身之政策.
- 前端停止(兩者皆呼叫)後,本套件與下層自身之在途請求一併中止:不再重試、不再發其 error、不再呼叫 getToken、不撐住行程(原:webdata 1.1.11 下仍重試並逐次發 error,retryMain=3 時約 6 秒);只呼叫 clearBroadcast 而同步表請求在途時,改由 w-sync-webdata 發一則帶表名之 error(原 0 則).行為由下層提供,本套件程式未改.
- 依賴:w-conver-hapi ^2.1.9(per-call `opt.signal`;結局不以外來值之形狀判定;下載須帶 Content-Disposition,本套件伺服端已曝露)、w-serv-webdata ^1.1.12(要求 w-serv-broadcast ^1.1.9;前端之建構另要求 AbortController,見 L11).
- JSDoc 補述停止之範圍與順序(R12)、伺服端 stop 只等連線不等應用處理與 worker、stop 為終態、error 之形狀與無監聽者之處置、useShowLog 只控制本套件自身之輸出;範例與 README 末尾補停止之寫法.
