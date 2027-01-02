# 規則帳本:身分驗證與檢查之分工

本檔為 `rulebook.md` 之分冊(2026-12-26 起,只搬移),總說明與〈分冊索引〉見該檔.內文之「本檔」「上節」「下表」等為拆分前之說法,所引之條號與節依〈分冊索引〉找到所在之檔.

## R13 身分驗證責任與系統函數之身分關卡由下游單一擁有,本套件不訂預設(2026-10-24)

**規則**:

1. 本套件不驗證 token,只於各關卡轉交使用方注入之函數:`verifyConn` 交 w-conver-hapi(通訊路由)與 w-serv-gate(`apis` 之 `'login'`),`getUserIdByToken`、`authorizeExec`、`sysFuncsPublic` 交 w-serv-webdata,皆原樣轉傳(R1).未注入時之預設為放行或無身分,使用方不得依賴預設.JSDoc 須載明:伺服端類別開頭、`getUserIdByToken`(「此即驗證身分之步驟,須完整驗證」,不可只解碼或只查 id,與 `verifyConn` 同等完整)、`sysFuncsPublic`、前端 `getToken`;README 載明〈Identity verification〉與〈Upgrade Notes〉.跨套件原則:主控之規格〈使用者身分驗證原則〉.各檢查由哪一層負責見 R20.
2. `sysFuncsPublic`(w-serv-webdata 1.1.16 起):未給(undefined、null)取下游預設——`[sys:getFuncList]`、`[sys:polling]`、`[sys:getTableTags]` 三者皆公開(相容既有前端元件);有給時原樣轉傳,無效由下游同步拋(R2).**本套件不另訂預設、不收緊、不檢核**:收緊之預設會使已發布之前端元件(輪詢不帶 token)即時同步失效,嚴格設定由使用方顯式為之.建議使用方於前端改用帶 token 之元件後顯式設為只公開 `['[sys:getFuncList]']`;未登入須能進登入頁者(例如單一登入系統)須列出確實需要者.
3. 輪詢之身分與 clientId 綁定(下游規則,本套件 JSDoc 與 README 轉述;以 userId 計,同一使用者換另一枚 token 不受影響):以無身分綁定者,其後帶有效身分之輪詢即放行並改綁,其間之廣播照常取得(w-serv-webdata 1.1.103 起;原被拒約 10 秒);同一前端連線(同一 clientId)中途換成他人有效身分,或預設(三者公開)下由有身分變無身分者被拒,error 事件原因 `clientId belongs to another userId`,至舊綁定因該 clientId 逾時離線解除為止(實測約 9 秒;期間之表變更推播不補送);嚴格設定(未公開 `[sys:polling]`)下由有身分變無身分:先被關卡拒絕(`empty userId`),不進歸屬檢查,且之後仍被拒.換身分須重載頁面或重建前端連線.**測試不得以中途換 token 模擬「無權限」**——測到的是歸屬而非授權,無權限一律由 `authorizeExec` 之回應模擬,亦不得以放寬歸屬處理.
4. `getUserIdByToken` 拋錯或 reject 一律拒絕(含列於 `sysFuncsPublic` 者,且先於是否公開之判定):一般呼叫於拋出 `Error` 或逾 `checkTimeoutMs` 者只回應 `permission denied`,以字串等非 `Error` 之值 reject 者回應其值,皆發 error 事件;回傳非字串(`undefined`、`null` 除外)者拒絕;輪詢前端只見固定訊息 `[sys:polling] permission denied`,伺服端 error 事件為 `{ msg:'[sys:polling] verifyPolling error', err: 其值 }`.缺 `__sysToken__` 鍵之輪詢(已發布之舊前端元件)不反查、以無身分處理——故「輪詢每輪反查一次」只適用帶鍵者,JSDoc 與 README 已限定.

**why**:2026-10-24 w-serv-webdata 1.1.16(含 w-serv-broadcast 1.1.11 起之輪詢驗證鉤子 `verifyPolling`、前端 `getToken`)新增系統函數之身分關卡;主控裁定預設相容(自有套件發布只升 patch,下游以 `^` 範圍自動取得框架新版,而已發布之下游前端建置檔仍為舊元件,故框架新增之收緊預設須相容,嚴格設定由使用方於其前端改用新元件之同一版本顯式開啟).本套件原即整包轉傳(R1),選項自動到達下游,只需文件(`unit-optDoc` 轉紅提醒)與行為測試.

**盤點**:`rg -n "sysFuncsPublic" src`(應只見 JSDoc 與註解,無本地預設或檢核之程式碼);`rg -n "rd\.rest\(" src`(兩端各一處整包轉傳).

**站點全集**(系統函數 × token 狀態 × 設定;「放」為放行、「拒」為以固定訊息拒絕並發 error 事件、「值」為以 `getUserIdByToken` 之拒絕值拒絕〔輪詢前端則只見固定訊息,記為「拒」〕;token 狀態依序為無 token、無效 token〔getUserIdByToken 回空字串〕、有效 token、驗證失敗〔getUserIdByToken reject〕;皆於真 HTTP 以 `WConverhpClient.execute` 直打,`test/api-sys-funcs.test.mjs` 以人工列出之預期表斷言,並逐項斷言期間伺服端新增之 error 事件無多無少):

| 設定(八種子集中取五,各函數獨立以是否列於陣列判定) | `[sys:getFuncList]` | `[sys:getTableTags]` | `[sys:polling]` |
|---|---|---|---|
| 未給(及 null) | 放/放/放/值 | 放/放/放/值 | 放/放/放/拒 |
| `['[sys:getFuncList]']` | 放/放/放/值 | 拒/拒/放/值 | 拒/拒/放/拒 |
| `['[sys:getFuncList]','[sys:getTableTags]']` | 放/放/放/值 | 放/放/放/值 | 拒/拒/放/拒 |
| `['[sys:polling]']` | 拒/拒/放/值 | 拒/拒/放/值 | 放/放/放/拒 |
| `[]`(且建構後對原陣列 push 三者,不生效) | 拒/拒/放/值 | 拒/拒/放/值 | 拒/拒/放/拒 |
| `['[sys:getFuncList]']` 且不開資料通道(useDbOrm 未指定;無表操作與同步表,故只驗清單與輪詢) | 放/放/放/值 | — | 拒/拒/放/拒 |

| 前端 × 設定 | 結果 | 測試 |
|---|---|---|
| 無 token(getToken 回空字串)× 未給 | 綁定、同步表資料到達、變更後收推播,無 error | api-sys-funcs「無token之前端(getToken回空字串)可綁定…」 |
| 舊前端元件(輪詢輸入恰為 `{ clientId }`)× 未給 | 同上 | 「舊前端元件…可綁定」(夾具:包裝通訊物件之 execute 剝除 `__sysToken__`,並以伺服端被動觀察者確認輸入鍵) |
| 舊前端元件 × 未給 × getUserIdByToken 對空 token 拒絕(perm 型,fail-closed) | 綁定、同步、收推播;伺服端記錄之反查 token 無空字串(缺鍵之輪詢不反查);新元件亦可,與舊元件並存 | 「getUserIdByToken對空token拒絕…」兩案 |
| 無 token × 嚴格 | 不綁定、無資料、前端見 `[sys:polling] permission denied`、伺服端見 `{ msg:'[sys:polling] permission denied', err:'empty userId' }`;觀察屏障為變更之後又經一輪被拒之輪詢 | 「無token之前端不綁定…」 |
| 舊前端元件 × 嚴格 | 同上(輸入鍵確認為 `clientId`) | 「舊前端元件…被拒絕而不綁定」 |
| 有效 token × 嚴格 | 綁定、同步、收推播,無 error(對照:輪詢輸入鍵為 `__sysToken__,clientId`) | 「有效token之前端可綁定…」 |
| 無 token × 清單與時間戳公開、輪詢私有 | 不綁定(元件須先輪詢成功才取清單與時間戳) | 「公開[sys:getFuncList]與[sys:getTableTags]: 無token之前端…」 |
| 無 token × 輪詢公開、清單私有 | 輪詢成功但取清單被拒,不綁定、無資料 | 「只公開[sys:polling]: 無token之前端…」 |
| 換身分 × 預設 × 他人有效身分 | 同 clientId 之輪詢被拒(原因 `clientId belongs to another userId`)、期間變更不送達;重建前端(新 clientId)正常 | 「…於預設下亦被拒絕…」 |
| 換身分 × 預設 × 由無身分變有身分 | 下一輪即放行並改綁為該身分,變更照常送達,無 error | 「…由無身分變有身分…」 |
| 換身分 × 預設 × 由有身分變無身分 | 同「他人有效身分」:被拒(原因 `clientId belongs to another userId`) | 「…由有身分變無身分…」 |
| 換身分 × 預設 × 同一使用者另一枚 token | 輪詢不受影響、變更照常送達、無 error | 「同一使用者換另一枚token…」 |
| 換身分 × 嚴格 × 他人有效身分 | 同預設(原因 `clientId belongs to another userId`) | 「同一前端連線中途換成他人身分之輪詢被拒絕…」 |
| 換身分 × 嚴格 × 有身分變無身分 | 被關卡拒絕(原因 `empty userId`),不待歸屬解除,不重建為無身分仍被拒 | 「…由有身分變無身分…」 |
| 有給而無效(字串、物件、0、false、含非系統函數名、含 null 之陣列) | `new` 即同步拋 `invalid opt.sysFuncsPublic: must be an array of …` 或 `invalid opt.sysFuncsPublic[i]: must be one of …`(直接以 `assert.throws(() => new WServHapiServer(…))` 觀察同步性),不退回預設 | 六案;null 視為未給取預設 |

| 刻意不套 | 理由(可挑戰) |
|---|---|
| 本套件訂嚴格預設或檢核 `sysFuncsPublic` | 違反 R1 單一擁有;嚴格預設使已發布之前端元件失效(主控 2026-10-24 裁示預設相容).使用端之嚴格設定由各使用端自行為之 |
| 測試等待 10 秒讓歸屬綁定逾時解除 | 慢測且屬下游規則(w-serv-webdata 之 R17);以一次性探針實測(2026-10-24:換身分後第 1 至 5 次輪詢被拒、約 9 秒後恢復放行,其後之變更送達;換身分當時之變更未補送)記於 README 與 JSDoc,不入測試 |
| 非字串 token 或 userId 之轉換(raw 請求經 cstr、前端元件非字串 token 轉空字串、反查回傳非字串者拒絕)、被拒輪詢不建立在線身分與佇列且不刷新存活時間、反查在途時停止與停止後之輪詢 | 下游自身邊界,由 w-serv-webdata(genPollingGate、Exec)與 w-serv-broadcast 單一擁有並測試(R1);本套件測的是「選項與 token 確實到達下游,行為與所給之設定一致」 |
| 八種子集全測 | 各函數獨立以 `includes(func)` 判定(下游 Exec);五種涵蓋未給、單一函數、兩函數、空、僅輪詢,足以分辨「固定某一組」「只取第 1 個」「空陣列視為未給」等轉傳變異(變異驗證) |
| 反查結果快取 | 下游不快取(每輪多一次 getUserIdByToken),成本與撤銷延遲之取捨由使用方決定 |
| `apis` 之 `'public'` 路由與 `kpFunExt` 之身分把關 | 使用方各自為之(JSDoc 已載);`'login'` 路由由本套件經 w-serv-gate 以 `verifyConn` 把關(R18) |

**下游觀察(已解決)**:原記 w-serv-broadcast 於 clientId 逾時離線與 w-serv-webdata 解除歸屬綁定之間有毫秒級之縫隙;w-serv-webdata 1.1.103 起綁定不再依 clientLeave 事件解除,改於他身分來輪詢時以在線清單判定,本套件不需處理.

**測試**:`test/api-sys-funcs.test.mjs`(新,27 案,port 8 個)、`test/api-sync-authorize.test.mjs`(改以授權函數模擬無權限)、`test/unit-optDoc.test.mjs`.

## R18 `opt.apis` 由 w-serv-gate 供給(外部模式),本套件不自寫同類檢查

**規則**:

1. 每條路由須以 `gate` 宣告由誰驗證:`'public'` 為本套件不驗證(處理函數自行驗證者亦寫此值),`'login'` 須通過 `opt.verifyConn`(未給者放行),`{ check: fn }` 由該路由自己之函數驗證而不經 `verifyConn`(原樣交 w-serv-gate,回傳值之語意由其擁有).`{ can }` 不提供.
2. 定義之檢查、驗證先於讀取本體、檢查函數之時限、固定之失敗回覆(401、403、4xx、500)、錯誤之遮罩,皆由 w-serv-gate 供給;本套件**不得自寫第二套**.
3. 採**外部模式**(`attach(server, { external: true })`):自建模式要求全部路由皆經其註冊,使用端經 `getServer()` 自加之路由會使伺服器不能啟動.
4. 建構時先以 `gate.check(apis)` 只檢查而不註冊,使定義錯誤於建構時同步拋出,且早於 w-conver-hapi 建立資料夾;真正之註冊於 `start()` 內、`register(Inert)` 之後.兩次皆由 w-serv-gate 檢查且用同一份建構當下之副本(R17 第 7 點),訊息不改寫,使用端之物件不改動.
5. 交給 `verifyConn` 之輸入與通訊路由相同:五個鍵 `apiType`、`authorization`、`query`、`headers`、`req` 及其次序;沒有查詢字串時 `query` 為 `''`,沒有標頭時 `authorization` 為 `''`;`apiType` 固定為 `'apis'`.
6. w-serv-gate 之紀錄出口 `onGateLog`:`verifyConn` 拋錯、reject、逾時者發 `verifyConn error for apiType[apis]: …`(同 w-conver-hapi 之格式,來源別 `verifyConn`);5xx、送出失敗、`check` 拋錯或逾時者以其遮罩後之錯誤發 error 事件(來源別 `route`);`verifyConn` 正常回傳而不是 `true`、`check` 回傳不合者、4xx、外部模式之警告不發事件亦不輸出(未登入者可任意觸發之拒收不發事件).以 w-serv-gate 公開之 `reasonCode` 判定,不比對 `reason` 之文字:處理函數自己拋出 401 之 Boom 時 `kind` 相同而 `reasonCode` 為 `'thrown'`.
7. `apis` 內有路由以 `handler: { directory }` 或 `handler: { file }` 回應者(`isInertRoute`),不論 `useInert` 皆於註冊前載入 @hapi/inert;`useInert` 只決定是否提供 `pathStaticFiles` 之靜態路由.一律以 `register(Inert, { once: true })` 載入,使用端已自行載入者不重複載入.處理函數內用 `h.file` 者本套件看不出來,`useInert: false` 時由使用端於建構後立即自行載入.
8. 陣列有空位者由 w-serv-gate 以其既有訊息拒絕並指出第幾項(R17 第 7 點).
9. `options.payload.parse` 為 `false` 之路由,w-serv-gate 不檢查壓縮(415),本體原樣交給處理函數;沒有 `content-length` 者仍為 411.

**why**:`apis` 原直接交 hapi,不經 `verifyConn`,驗證與失敗回覆皆由各處理函數自行為之;缺驗證之路由沒有任何訊號.

**盤點**:`rg -n "createServGate\(|gate\.(attach|route|check)\(" src/WServHapiServer.mjs`(4 處,各 1:建立、檢查、掛上、註冊);`rg -n "reasonCode" src/WServHapiServer.mjs`(只在 `onGateLog`);`rg -n "server\.route\(" src`(恰 1 處,靜態檔);`rg -n "server\.register\(" src`(恰 1 處,帶 `once`).

| 刻意不套 | 理由 |
|---|---|
| 靜態檔、六條通訊路由 | 靜態檔公開(R9);通訊路由由 w-conver-hapi 自行以 `verifyConn` 把關 |
| 使用端經 `getServer()` 自加之路由 | 不經檢查與驗證,行為同 hapi(JSDoc 已載) |
| 路由衝突、路徑不合、未知之 handler 種類 | hapi 於啟動時拒絕(R2) |

**測試**:`test/api-gate.test.mjs`(C1、C2、L1、L2、L4、F1～F5、P1、G1～G3;回傳之串流未送完即關閉或出錯者亦發一則 error 事件);`test/api-opt-forward.test.mjs`(L3b).

## R19 未命中任何路由而帶本體之請求,於收取本體之前回覆

**規則**:`start()` 內於 `server.start()` 之前掛 `server.ext('onRequest', genExtMiss(server, { onlyBody: true }))`(w-serv-gate 供給,本套件不自寫):帶本體(有 `transfer-encoding`,或 `content-length` 非 0)而未命中任何路由者(命中 hapi 內建之預檢路由者亦視為未命中),以與 hapi 相同之 404(路徑含無法解碼之跳脫碼者 400)立即回覆,本體未收完者由 hapi 關閉連線.不帶本體者放行,由 hapi 回覆(使用端於 `onPreResponse` 看到者仍為 Boom);請求目標不含路徑者回 400(不帶本體者由 w-conver-hapi 回 400).使用端自己為該路徑註冊之 `OPTIONS` 路由屬命中,帶本體者亦放行.

**why**:hapi 對未命中者先收下並丟棄整個本體才回覆,而此類請求不經 `verifyConn`,亦不受本體大小之限制.w-conver-hapi 之同一作法只用於其自建之伺服器,w-serv-gate 之外部模式不管別人之路由,故由本套件補(R20).掛於 `start()` 內而非建構時:使用端於建構後立即註冊之 `onRequest`(如改寫網址)須先執行.

**盤點**:`rg -n "server\.(route|ext)\(" src`(恰 2 處:靜態檔、`genExtMiss`).

**測試**:`test/api-miss-body.test.mjs`(M1～M3;狀態碼、標頭與本文以同 cors 之純 hapi 伺服器收完本體後所回者為準).

## R20 各檢查由哪一層負責

**規則**:同一件事只有一層做,本套件只補下層不及之處.新增檢查前先查本表.

| 事項 | 負責者 | 本套件做什麼 |
|---|---|---|
| `verifyConn` 之時限與結果判定(通訊路由) | w-conver-hapi | 交 `checkTimeoutMs` |
| 同上(`apis` 之 `'login'`) | w-serv-gate | 交同一個值,輸入組成與通訊路由相同(R18) |
| `getUserIdByToken`、`authorizeExec` 之時限;輪詢之反查時限 | w-serv-webdata、w-serv-broadcast | 交同一個值 |
| 同時在線數 `maxClients` | w-serv-broadcast(經 w-serv-webdata) | 整份轉交 |
| 元素數 `maxNodes`、單檔 `maxSizeUpload`、本體 `sizeMsg` | w-conver-hapi | 原樣轉交,不另訂預設 |
| `apis` 之本體大小與時限、401／403／4xx／500 | w-serv-gate(路由之 `options.payload.maxBytes`) | 無 |
| 權杖長度 | 本體內之 `__sysToken__`:w-serv-webdata;`authorization` 標頭:Node 之標頭總量上限 | 無 |
| 權杖與憑證之遮罩 | 各層遮罩自己之輸出 | 只經 `getDiag`(R15) |
| 錯誤出口 | 通訊路由:w-conver-hapi;`apis`:w-serv-gate;使用端自加之路由:hapi | 前兩者匯成同一個 error 事件 |
| 未命中而帶本體者 | w-serv-gate(`genExtMiss`) | 決定掛上之時點(R19) |
| 同時處理中之請求數 | 通訊路由:w-conver-hapi(其預設 10000);`apis` 與靜態檔:沒有 | `maxConns` 原樣轉交,不另訂預設 |
| 靜態路由不提供上傳暫存夾 | 自建之 `/{file*}`:**本套件**(判定由 w-conver-hapi 之 `genIsInUploadTemp` 供給);使用端於 `apis` 內以 `directory` 自行指定之夾:使用端 | R25 |
| 「有效之 token」之判定 | w-serv-webdata | 等待期以相同規則判定(R10 規則 3) |
| 停止時收尾上傳之背景工作 | w-conver-hapi 之 `stop` | 經該 `stop` 停止(R4、R12) |
| 每次呼叫之參數個數上限(1000) | w-serv-webdata | 無(JSDoc 與 README 轉述) |
| 請求目標不含路徑者 | w-conver-hapi | 無 |
| 沒有設驗證之提示 | `verifyConn`:**本套件**(R21);`getUserIdByToken`:w-serv-webdata | 各一則,不合併 |
| 無效選項之提示 | 讀該鍵者 | 已定值之鍵由本套件,其餘交 `debug` 由下層(R17) |

**盤點**:`rg -n "checkTimeoutMs" src/WServHapiServer.mjs`(程式碼內讀取 1 處,交出 3 處:`optWebdata`、`new WConverhpServer`、`createServGate`).

**測試**:`test/api-opt-forward.test.mjs`(L3b、W1、W2、W2b、W3).

## R21 未給 `verifyConn` 者啟動時提示一則

**規則**:未給(`undefined`、`null`,含鍵名拼錯)時照舊全部放行,並於建構全部成功之後經 `diag` 以 `'warn'` 輸出恰一則:全文 `[w-serv-hapi] no verification is set, anyone who can connect can use this service; set opt.verifyConn to require it`,摘要 `{ fn: 'w-serv-hapi', reason: 'noVerifyConn' }`.有 `funLog` 者只交給它;不受 `useShowLog`、`debug`、`logDetail` 影響;給了函數者(含 `() => true`)與建構拋錯者 0 則.交給 w-conver-hapi 者為 `() => true`,w-serv-gate 之警告由 `onGateLog` 略過,故全程只有這一則.給了而非函數者拋錯(R9).

**why**:預設為放行,鍵名拼錯與刻意公開在外觀上沒有差別.

**盤點**:`rg -n "noVerifyConn" src/WServHapiServer.mjs`(程式碼內恰 1 處).

**測試**:`test/api-opt-read.test.mjs`(E1、E2).

## R22 路由權限表

**規則**:`test/api-gate.test.mjs` 內寫死權限表(方法、路徑、`self`／`public`／`login`),與 `server.table()` 逐條比對,多一條或少一條即失敗(`useInert` 真假各一次);`verifyConn` 恆回 `false` 時,非 `public` 之每一條皆須被拒絕.新增或改變路由者須同時改此表.

| 路由 | 誰驗證 |
|---|---|
| `POST /api/{main,ulctr,slc,dwgfn,dw}`、`GET /api/dwgf` | `self`:w-conver-hapi 以 `verifyConn` 把關 |
| `GET /{file*}`(`useInert: true`) | `public`;不含上傳暫存夾(R25) |
| `opt.apis` 各條 | 依其 `gate` |

**測試**:`test/api-gate.test.mjs`(G1、G2、G3).

## R23 跨套件規格 D1～D6 之現況

規格為主控之〈服務端之檢測原則〉(與〈使用者身分驗證原則〉不同份;後者之分工見 R13).

| 規則 | 本套件之現況 |
|---|---|
| D1 結果恰為 `true` 才通過,並有時限 | 滿足:通訊路由與 `'login'` 同用一個 `checkTimeoutMs`(R20) |
| D2 每條路由宣告由誰驗證 | 滿足:`apis` 之 `gate`(R18) |
| D3 驗證先於讀取本體 | 通訊路由與 `'login'` 滿足;`'public'` 由 hapi 先讀本體,以該路由之 `options.payload.maxBytes` 限制(未設者為 hapi 之預設 1 MB),已載於 README;未命中者見 R19 |
| D4 沒有設驗證時提示 | 滿足(R21) |
| D5 錯誤不把內部文字回給對方,並有出口 | 滿足:固定之失敗回覆與 error 事件(R18) |
| D6 權限表測試 | 滿足(R22) |

**盤點**:本表各條所指之規則;D3 之上限另見 `rg -n "maxBytes" README.md`.

## R24 服務照常

**規則**:

1. 請求本體之後還有不合語法之內容者,回 400(或該路由既定之拒絕),服務照常,其後之正常請求正確回覆.適用於全部路由:通訊路由五條、`apis` 之 `'public'` 與 `'login'`、未命中之路由,各於驗證通過與不通過時.
2. 使用端於 `download` 監聽交出之串流,於開啟或關閉時失敗者,服務照常.適用於 `GET`、`HEAD` `/api/dwgf`,`POST` `/api/dw`、`/api/dwgfn`.
3. 兩者皆由下層供給(通訊路由:w-conver-hapi;`apis`:w-serv-gate),本套件不自寫第二套,只以測試守住.
4. 本套件自建伺服器,沒有交入既有伺服器之選項,故只有一種模式須驗.

**why**:伺服器由本套件建立,路由分由兩個下層註冊,各層自己之測試看不到接在一起之結果.

**盤點**:測試之路由表與 R22 之權限表相同(`rg -n "let routes = " test/api-keep-serving.test.mjs`,恰 2 處:規則 1 與規則 2 各一);新增路由者須同時加入.

**測試**:`test/api-keep-serving.test.mjs`(伺服器由 `test/tools/child-serv.mjs` 起,以其後之正常請求為準).

## R25 自建之靜態路由不提供上傳暫存夾

**規則**:

1. `useInert: true` 之靜態路由(`/{file*}`)不提供 `pathUploadTemp` 本身與其內之任何項目,不論該夾在 `pathStaticFiles` 之內或經連結到達;回應(狀態碼、標頭、本體)與檔案不存在者相同.其他靜態檔不受影響.
2. 以兩者之**實際位置**判定,不比路徑字串:同一項目可有不同寫法.判定函數由 w-conver-hapi 之 `genIsInUploadTemp` 供給(其 R41),本套件**不得自寫第二份**;於建構當下產生一次,使兩夾之相對路徑皆以此時之工作目錄定案(R26).
3. 資料夾之網址(根網址或以 `/` 結尾)由 inert 改送其 `index.html`,故該夾與其 `index.html` 一併判定.
4. 實際位置取不到者(占用等):自該項目往上至靜態夾之各層皆不是連結且位於同一磁碟區者,以路徑與檔案識別判定;途中有連結、另一磁碟區或某層狀態讀不到者無從判定,視為在內.判定過程拋錯者亦視為在內.
5. 未給 `pathUploadTemp`(`undefined`、`null`)者之預設由該函數決定,本套件不寫預設值;給了而無效者上傳停用而沒有暫存夾,恆為不在內.
6. 作法為 inert 之 `directory.path` 函數,命中者回空陣列(沒有資料夾可取),由 inert 自己產生 404;使用端之 `onPreResponse` 看到者亦與檔案不存在者相同.

**why**:暫存夾為內部資料,不是供瀏覽之靜態檔,而靜態夾可以包含它(例如靜態夾設為專案資料夾).

**盤點**:`rg -n "isInUploadTemp|genIsInUploadTemp" src/WServHapiServer.mjs`(匯入 1、建立 1、使用 1);`rg -n -e "isPathInside" -e "fsRealPath" -e "uploadTemp'" src/WServHapiServer.mjs`(程式碼內 0 處);`rg -n "directory: \{" src/WServHapiServer.mjs`(程式碼內恰 1 處,其 `path` 為 `pathStatic`).

| 刻意不套 | 理由(可挑戰) |
|---|---|
| `apis` 內由使用端自行指定之 `directory`、`file` | 提供哪一個資料夾由使用端寫明,並以 `gate` 宣告誰能取用;不改變其行為 |
| 使用端經 `getServer()` 自加之路由 | 不經本套件(R18) |

**測試**:`test/api-static-upload-temp.test.mjs`(各案以回應與不存在者逐項相同為準,並附其他靜態檔照常之對照).

## R26 收路徑之選項:相對路徑以建構當下之工作目錄定案

**規則**:本套件自己使用之路徑,相對者於建構當下定為絕對路徑,其後改變工作目錄不影響提供哪些檔案;先檢查再轉換(`path.resolve('')` 即工作目錄,先轉換即看不出沒有給值).原樣交下層者由下層於其建構當下定案,本套件不另轉換.

**why**:服務執行期間其他程式可能呼叫 `process.chdir`;每次請求才解析者,公開之資料夾會隨之換成另一個.

| 收路徑之處 | 定案者 | 現況 |
|---|---|---|
| `pathStaticFiles` | 本套件 | 已套:`rd.strictPath(…, { nonBlank: true, abs: true })` |
| `apis` 內 `handler: { directory }`、`handler: { file }`、`h.file` 之相對路徑 | 本套件 | 已套:hapi 之 `routes.files.relativeTo` 給建構當下之工作目錄;該路由自己以 `options.files.relativeTo` 另給者從之 |
| `pathUploadTemp` | w-conver-hapi | 由其建構時定案;靜態路由之判定函數同於建構當下產生(R25) |
| `fpTableTags` | w-sync-webdata(經 w-serv-webdata) | 由其建構時定案 |

| 刻意不套 | 理由(可挑戰) |
|---|---|
| 使用端於處理函數內自行讀檔之路徑 | 不經本套件 |
| 使用端經 `getServer()` 自加之路由 | 同一個伺服器,`relativeTo` 一併作用,不另處置 |

**盤點**:`rg -n -e "relativeTo" -e "strictPath" -e "path\.resolve\(" src/WServHapiServer.mjs`(`strictPath` 1 處、`relativeTo: path.resolve('.')` 1 處,無其他 `path.resolve(`);新增收路徑之選項者須列入上表.

**測試**:`test/api-path-fixed.test.mjs`.
