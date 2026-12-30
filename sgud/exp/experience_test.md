# 累積經驗:測試

本檔為 `experience.md` 之分冊(2026-12-30 起,只搬移),總說明與索引見該檔.內文之「本檔」「上節」「下表」等為拆分前之說法,所引之條號與節依索引找到所在之檔.

## 測試

- **test script 依全域規範不帶 `--exit`**,任何殘留之伺服器、計時器或佔埠之 net 伺服器都會讓 mocha 掛住而非失敗.案例之建構一律放在 `try` 內、清理放 `finally`;「預期拋錯」之輔助函數若建構意外成功,須先停掉伺服器再回報.
- **變異驗證以 `spawnSync` 跑 mocha 時須給 `timeout`**:2026-10-13 一項變異使佔埠伺服器未關閉,mocha 不結束,變異腳本卡住超過 10 分鐘,src 停在變異狀態;逾時應標 HANG 並保留已輸出之摘要.腳本須在 finally 還原,並於結束後核對 src 無變異殘留.
- **「拋錯後無殘留計時器」不能在 mocha 行程內以 `process.getActiveResourcesInfo()` 斷言**(worker 會被重用、mocha 自有計時器),改以子行程(`test/tools/child-exit.mjs`)驗證能在時限內自行結束.
- **unit-ports 守門會掃註解**:測試檔內連註解也不可寫 `8xxx` 之 port 字面值,引用預設值請寫 `reserved.packageDefault`.
- 測試暫存一律 `test/_tmp/<案名>`(已列 gitignore),`./tmp` 是 AI 代理暫存區、隨時可能被清空,測試不可用.
- **以官方 client 上傳時,前後端之 sizeSlice 須一致**,否則 client 以 `sizeSlice mismatch: client[…] and server[…] must be equal` reject(w-conver-hapi 之協定,伺服端 JSDoc 已載);2026-10-13 驗收腳本誤設 client 1024、伺服器取預設 1MB 而誤判.
- **以舊碼重現新測試時,舊碼之缺陷本身會留下殭屍**:舊碼回傳 null 而無法停止之前端,於案例失敗後持續輪詢;mocha 因此不結束,其輪詢更打到之後另一次執行於同一 port 啟動之伺服器,使該次之輪詢計數誤判(2026-10-13:t5 案 3→5 次,以探針確認實作正確後才查到).重現完立即結束該行程.TaskStop 只結束外層 bash,node 孫行程(npx→mocha)仍在,須以 `ps -W` 依啟動時刻找 WINPID 後 `taskkill /F /T`,並回驗(行程清單無殘留、log 不再增長).
- **「停止後行程可立即結束」之測試須隔離所測對象,且要確認真的走到所測之在途點**:webdata 1.1.12 起前端停止即中止自身在途請求,不必再先等 500ms(polled-stop 之間隔保留為「間隔停止」之回歸);各在途點各立一案(`test/api-client-stop.test.mjs`),子行程印情境標記(METHODS、OPEN-ONCE、SELECT-INFLIGHT…)再斷言,否則可能停在「什麼都不在途」之時點而空斷言.2026-10-14 實例:原「先停伺服器、輪詢退避中再停前端」一案停止時在途者其實是取時間戳之請求,換入 broadcast 1.1.8 仍綠;改為收到同步資料後才停伺服器,才真正守住輪詢之中止.
- **伺服端 stop(hapi)只等連線,不等 handler**:連線先被前端中止者 stop 立即 resolve,應用處理續跑並照常寫副作用,行程待其完成;要驗「stop 不等已中止之連線」須把伺服端處理以 deferred 掛住、stop 完成後才放行,否則舊版(不中止)時 stop 會等到 hapi 之 5 秒逾時.
- **工作樹之換行依 git 之 core.autocrlf(本 repo 為 true:工作樹 CRLF、index LF)**:以字串錨點做變異之腳本,錨點之 `\n` 須轉為檔案實際之換行,否則多行錨點全數找不到(2026-10-13 第一次執行 11 項中 9 項 ANCHOR-0).換行差異不進提交(git 依 autocrlf 正規化).
- **Grep 工具搜 node_modules 內容時,path 直接指到套件目錄**:以 path=node_modules 加 glob 過濾時結果不完整(2026-10-13 漏掉 w-conver-hapi 之三支 worker 產物).
- **不以「中途換 token」模擬無權限**(2026-10-24):w-serv-webdata 1.1.16 起輪詢之身分與 clientId 綁定,同一前端連線換成他人或無身分,輪詢先被歸屬擋下、前端收不到表變更之推播(`api-sync-authorize` 因此逾時),測到的是歸屬而非授權.無權限一律由 `authorizeExec` 之回應模擬(`denied` 旗標,token 全程不變);也不為了讓舊測試通過而放寬歸屬.
- **模擬「已發布之舊前端元件」**(輪詢輸入恰為 `{ clientId }`,不帶 `__sysToken__`):本套件前端以 `useWaitToken: true` 延後建立資料同步,故 `startClient` 回傳後立即同步包裝 `cli.execute`(對 `[sys:polling]` 剝除 `__sysToken__`)即先於首次輪詢;`cli.clientId` 不存在,clientId 由包裝後之 execute 取得;再以伺服端被動觀察者(`await wsrv.getInstWConverServer()` 後 `.on('execute', (func, input) => …)`,不結算 pm)確認輸入鍵,否則夾具失效時測試空過.對照組:本版前端之輪詢輸入鍵為 `__sysToken__,clientId`(排序後).
- **「修前紅」用舊版相依之副本**:`npm pack <套件>@<舊版> --pack-destination ./tmp/…/tgz`,解壓(`tar -xzf … --strip-components=1`)到 `./tmp/…/pre/node_modules/<套件>`,連同 src 與 test 複製到 `pre/`;Node 對其餘相依向上解析至 repo 之 node_modules,mocha 以絕對路徑、cwd 設 `pre`(`quiet-run --cwd`)執行,repo 不動.2026-10-24 以 webdata 1.1.15 + broadcast 1.1.10 還原升級前環境.
- **「預期建構拋錯」之案例,建構意外成功時須即時停掉伺服器**:否則占住共用 port,其後同 port 之案例連帶以 EADDRINUSE 失敗,「紅幾條」失真(2026-10-24 修前紅時首次執行 7 條中 1 條為連帶).
- **各案須能獨立執行**(`--grep` 單跑):避免案例 B 靠案例 A 留下之資料或 error 事件;比對 error 事件用「案例開始前之長度」切片,同步表資料就緒用「非空」而非前案留下之具體值.
- **變異驗證之錨點須容 CRLF**:正則寫 `\r?\n`;副本除 `src` 與 `test` 外,`unit-optDoc` 以 cwd 相對路徑讀 `./node_modules/w-serv-webdata/src`,故副本內需有該目錄(其餘相依靠 Node 向上解析,不需目錄連接點);`spawnSync` 不用 shell、設 `timeout`,結束後核對 repo 之 src 無變異殘留(變異只動副本).
- **跨來源之驗證以「預檢(通訊路由)+ 實際請求(apis 路由)」各取 ACAO**:實際請求打 `/api/main` 會因封包格式不符而觸發 w-conver-hapi 之 error 事件,改打 apis 之路由即無雜訊,且與通訊路由共用伺服器層之 cors 設定(`test/api-exposure.test.mjs`).

- **共用語料(`wsemi/src/_diagCases.mjs`)之接線用「判定表」列全**(2026-10-30):`wire:true` 20 案各給「run 或不適用理由」,測試斷言表之鍵等於語料之 wire 全集(語料新增而未判定者轉紅);只重跑 `make(ctx)`→本套件真實出口→`verify` 形狀相容者(T07 字串樣式、R01 身分不變),其餘因需已登錄之秘密、含 detail 側、或屬 getDiag／拷貝出口而不適用,不為湊數改寫語料案.
- **觸發前端 `startSync` 之 catch**:w-serv-webdata 前端建構內 `new AbortController()`(`WServWebdataClient.mjs:284`);建構子回傳後、首次檢查之計時器(0ms)前,同步把 `globalThis.AbortController` 換成會拋錯之類別,`finally` 還原,即可讓該站點發出 error.無此手段該站點(固定詞彙錯誤)無從觸發.
- **`run_in_background` 之 Bash 須明給 `timeout`**:鎖佇列等待可達數十分鐘;原以前景 `timeout:600000` 排鎖,被移背景後 10 分鐘即被終止(全套測試任務因此被殺,2026-10-30),須 `run_in_background:true` 並給 `timeout:7200000`;排鎖與長作業合併成一支腳本一次取鎖(階段 A 全綠才進修前紅與變異,日誌落 `./tmp`),每支腳本內 `spawnSync` 設 `timeout` 與 `--exit`.
- **工作樹 CRLF**:變異腳本之多行錨點轉為檔案實際換行(`includes('\r\n')`),且每個錨點須恰出現 1 次,否則標 INCONCLUSIVE 不執行.

- **診斷輸出「只遮憑證」仍會洩漏使用者識別**(2026-10-31,排程第 158 項):`maskDiagErr` 只遮憑證樣式,`getUserIdByToken` 之拒絕值(如 `lookup failed for user-alice-4821`)、`getToken` 之拋出值不含憑證樣式即原樣印出.判準不是「遮罩有沒有包」,而是「預設輸出能不能含使用端自填之值」——console 出口改預設只輸出標籤加 `{from,errType,errCode?}`(wsemi `getDiag`),細節走 `logDetail`／`funLog`.修前紅之探針要用**不含憑證樣式**之值(含憑證樣式之值在舊碼已被遮,測不出本缺陷).
- **測 `getDiag` 出口之斷言要連 `label` 一起比**:`diag(label, safe, …)` 之 console 引數為 `(label, safe)` 或 `(label, detail)`,不是原本之 `('[w-serv-hapi]', value)`;`capture` 之過濾改 `startsWith('[w-serv-hapi]')`,斷言整個 `lines[0]` 之 deepEqual,以同時守住「無多餘引數」與「摘要之鍵集合」(safeKeys 白名單外之鍵會被 getDiag 丟棄,故「摘要夾帶 msg」之變異須同時加 `safeKeys` 才成立).
- **真實路徑觸發 `getUserIdByToken` 拒絕值走到本套件之 console 出口**:伺服端不掛 error 監聽,用 `WConverhpClient.execute('[sys:getFuncList]', { __sysInputArgs__: [], __sysToken__: 't' })` 呼叫,w-serv-webdata 對拒絕值經 `evEmit(inst,'error',[diag.err(err)])` 發出,本套件之轉送監聽接到;不需 DB.以 `waitFor(() => lines.length >= 1)` 等出口(先回應再發事件).
- **wsemi 升版會讓共用語料之 wire 判定表轉紅**(1.9.31→1.9.33 新增 A11、C14、U22):屬預期之「新增案例須判定」守則,逐案讀 `add(...)` 之 `call`/`make` 判斷是否需已登錄之秘密;不需秘密者(K09、P01)可經細節出口重跑.
- **變異腳本直接對 repo 之 src 施變異時**:先備份至 `./tmp/…/backup`,每項後以 `copyFileSync` 還原,結束以 sha256 回驗逐位元組一致;此期間不得編輯 src 與被跑之測試檔(2026-10-31:以 `quiet-run --lock` 包 nohup 背景行程,排鎖與執行同一支腳本,期間只改文件).

## 服務照常之測試、測試埠與下層升版(2026-12-28)

- **「服務照常」之測試把伺服器放在子行程**(同本檔 `error` 監聽器類之案):每次請求之後另送一次正常請求作判準.父行程先 `disconnect()` 之子行程不發 `close`,收尾改聽 `exit`,只聽 `close` 會等到逾時.
- **新測試先以下層之舊版驗會紅**:本套件只轉交下層之行為,`src` 沒有可還原之修前版;以預載把該下層換成修前之版本跑同一檔,沒有轉紅者即沒有鑑別力(初版即如此,增列條件後才分得出).
- **偶發紅先比對各次執行之環境差異,再談時序**:`api-options` 一案只在某一次全套轉紅,連跑 4 次皆綠.差別是該次加了「只聽回送位址」之預載:其埠與開發機上常駐之本機服務相同,平時測試聽全部介面而兩者並存,改聽回送位址即 `EADDRINUSE`.斷言之訊息原只印比對之差異,看不到子行程之 stderr;凡比對子行程輸出者,訊息一律附整個結果物件.
- **選項之時限管到哪裡以實測為準**:`tokenTimeoutMs` 之名稱像是管全部之 `getToken`,實測只管 w-serv-webdata 自己之呼叫;等待期與下層組標頭之呼叫都不在內(帳本 L17).寫文件前以「第 N 次呼叫起不結束」之函數逐一試.
- **以「改前改後輸出相同」證明變異等價時,先證明情境走完且分得出不同**:初版情境於中段拋錯而結束,兩邊都少了後半,照樣得「不同 0」.須記錄情境是否中斷,並另放幾個已知會被測試抓到之變異作對照,對照項沒有差異者該次結果不算數.
- **`api-keep-serving` 每次約開 760 條新連線**(每格 5 次,各附一次正常請求):單次無妨,連跑時每條會佔一個暫時埠約 2 分鐘,須分批並於前後核對連線數,不可一口氣連跑 20 次.
- **以使用端之測試作改前改後對照時,複本之 `node_modules` 不要以目錄連結接回原處**:測試所起之前端開發伺服器會把建置快取寫進 `node_modules/.cache`,即寫到原處;改以複製,或先把快取資料夾指到複本內.
