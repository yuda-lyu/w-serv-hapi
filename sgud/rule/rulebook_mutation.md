# 規則帳本:變異驗證紀錄

本檔由 `rulebook_test.md` 於 2026-12-30 續拆(只搬移,標題與內容不變),索引見 `rulebook.md`.內文之「本檔」「上節」「下表」等為拆分前之說法.

## 變異驗證紀錄(2026-10-13)

逐項把 src 改回錯誤寫法,確認對應測試轉紅後還原(腳本以 `spawnSync` 跑 mocha 並設逾時):

| 變異 | 轉紅之測試 |
|---|---|
| 不轉傳 authorizeExec | api-authorize、api-exec(伺服器起不來) |
| 恢復本地 useDbOrm 預設 true | api-options 8 條 |
| w-serv-webdata 設定錯誤改回 error 事件 | api-options 全部同步拋錯案與子行程案(8 條) |
| 啟動失敗時不清 broadcast 計時器 | 子行程「啟動失敗而未呼叫stop…」 |
| ready 不等啟動結果 | 4 條 |
| 重新於建構子註冊 process 監聽 | 「建構成功與stop皆不註冊…」、「stop於啟動完成前…」 |
| 啟動流程不等建構期 error 轉出(拿掉 `await pmFlush`) | 「建構期間下游發出之error(暫存資料夾無法建立)…」等 3 條,連跑 3 次皆轉紅 |
| clearDownstream 不呼叫 clearSync | 「stop應釋放資料同步…」(1.1.10 下同時驗 kpOrm 監聽數與時間戳檔) |
| fpTableTags 無效時改用舊名(1.1.10 前之寫法) | 「fpTableTags有給但無效時建構即同步拋錯, 不改用舊名或預設」 |

w-serv-webdata 1.1.8 起,建構拋錯時之計時器清理改由其自行負責、建構期不再同步 emit error,故原「建構拋錯時不清 broadcast 計時器」「error 轉送改回建構後才掛」兩項變異之程式碼已不存在或不再可由現行測試區分,已自本表移除.

R9 與 L4 相關(2026-10-13,跑 `test/api-exposure.test.mjs` 與 `test/api-verify-upload.test.mjs`,每項後逐位元組還原並回驗):

| 變異 | 轉紅之測試 |
|---|---|
| useInert 有給而無效退回 true | 「有給但非布林值時建構即同步拋錯…」 |
| pathStaticFiles 有給而無效退回 dist | 「有給但非非空字串時不論useInert皆…」 |
| corsOrigins 之 false 不停用 | 「給予false代表停用跨域…」 |
| corsOrigins 之單一字串被忽略 | 空字串、單一字串、字串 `*` 三案 |
| corsOrigins 其他型別不檢核 | 「給予其他型別時建構即同步拋錯…」 |
| corsOrigins 為空時不停用而交 hapi | false、`[]`、`['']`、`''` 四案 |
| null 不視為未給 | useInert 與 pathStaticFiles 之 null 兩案 |
| 本套件自行註冊 upload 監聽 | api-verify-upload 第一案(安裝版 2.1.6 下亦轉紅:監聽數之斷言先於 pending 之判定) |
| corsOrigins 不剔除空字串 | 無:等價變異(見 R9 刻意不套) |

R10 與 R11(2026-10-13,只跑對應之測試檔,每項後逐位元組還原並回驗;錨點須依工作樹之 CRLF 轉換):

| 變異 | 轉紅之測試 |
|---|---|
| 不先檢核四個回調函數(只靠 w-serv-webdata) | unit-client-init「函數型選項…不論useWaitToken」與行為比對案 |
| getServerMethods、recvData 有給而非函數時靜默改用預設 | 同上兩案 |
| 等待設上限 200 次(舊版 waitFun 之預設) | 「等待不設上限…」 |
| clearBroadcast、clearSync 不取消等待 | 兩個「等待中呼叫…即取消等待」、「promise未結束前不再呼叫…」、子行程「等待token期間呼叫clearBroadcast後…」 |
| 等待期間之停止函數於建立資料同步後不轉呼叫下游 | api-client-wait-token「等待期間取得之…參照…」 |
| 前端自發之 error 直接 emit | api-error-listener 前端案 |
| getToken 之 promise 未結束即排下一次(重疊呼叫) | unit-client-init 6 案失敗後 mocha 不結束(HANG,殘留計時器) |
| 停止後 getToken 之 reject 仍發出 error | 「promise未結束前不再呼叫; 停止後…」 |
| 首次檢查於建構子內同步進行 | 「getToken於首次檢查即同步拋錯…」 |
| useWaitToken=true 時不等 token 即建立資料同步 | api-client-wait-token 2 案失敗後 HANG(雙重輪詢殘留) |
| 伺服端自發之 error 直接 emit | api-error-listener 伺服端兩案 |
| 前端轉傳 w-conver-hapi 之選項改回本地預設 | 未做:等價變異(R1 之靜態證明) |

2026-10-14 審計重驗(src 副本+resolve hook,受追蹤檔不動):不呼叫 clearDownstream、clearBroadcast/clearSync 不取消等待、前端自發 error 直接 emit、不等 pmFlush、useInert 退回 true、port 不限 65535 六項,轉紅之測試皆與上列紀錄相符.

R6、R10 規則 5、R11(H-a)、R12(2026-10-14,變異以 `tmp/run02/run-mut2.mjs` 對現行 src 之副本;下層紅證以 resolve hook 換入舊版下層之副本,受追蹤檔與 node_modules 皆不動):

| 變異/對照 | 轉紅之測試 |
|---|---|
| 伺服端 emitError 無監聽者時不改 console.error(修正前) | api-error-listener「伺服器: 未監聽error時…」 |
| 前端 emitError 無監聽者時不改 console.error(修正前) | api-error-listener「前端: 未監聽error時…」 |
| clearDownstream 不攔截下游清理之拋錯 | api-options「下游之清理拋錯時stop仍resolve…」(其後 mocha 因伺服器未停而 HANG) |
| clearDownstream 不呼叫 clearSync | api-options「stop應釋放資料同步…」「stop時尚未落檔之時間戳應寫入檔案…」「時間戳落檔失敗時…」「下游之清理拋錯時…」 |
| w-serv-webdata 換回 1.1.11(e0b26af) | api-client-stop「取得函數清單後立即停止…」「首次輪詢成功時…」「同步表之select在途時…」:各 4 則 error(ECONNRESET 或 socket hang up,後 3 則 ECONNREFUSED);其餘 3 案仍綠 |
| w-serv-broadcast 換回 1.1.8(c298f91) | api-client-stop「伺服器不可達時…」「收到同步表資料後先停伺服器…」:各 3 則 ECONNREFUSED;其餘 4 案仍綠 |
| import 以 w-conver-hapi 2.1.7 建置之舊 dist(`test/tools/child-import.mjs dist/w-serv-hapi-server.umd.js`) | `AFTER … 3,0,0`(uncaughtExceptionMonitor 0→3);src 為 0,0,0 |

R13(2026-10-24,`tmp/hapi-run01/run-mut.mjs` 於 `tmp/hapi-run01/mut` 之 src 與 test 副本逐一施變異,repo 之 src 與 test 不動;`--bail` 於首個失敗即停,對照 M00 不加 --bail;mocha 以 `spawnSync` 不經 shell、設 360 秒逾時;錨點容 CRLF;跑 `api-sys-funcs`、`api-sync-authorize`、`unit-optDoc` 三檔):

| 變異 | 結果 |
|---|---|
| M00 無變異(對照) | 32 綠 |
| M01 拿掉 `sysFuncsPublic` 之轉傳(整包轉傳後覆蓋為 undefined) | 被抓到:api-sys-funcs「只公開[sys:getFuncList]…」(嚴格設定被吞,無 token 者全放行) |
| M02 固定轉傳只公開 getFuncList(忽略使用端所給) | 被抓到:「未給sysFuncsPublic(預設)…」 |
| M03 固定轉傳三者皆公開 | 被抓到:「只公開[sys:getFuncList]…」 |
| M04 非陣列之值靜默改為未給 | 被抓到:「給予字串時new即同步拋錯」 |
| M05 只轉傳陣列第 1 個元素 | 被抓到:「公開[sys:getFuncList]與[sys:getTableTags]…」 |
| M06 null 改為空陣列 | 被抓到:「給予null視為未給」 |
| M07 不轉傳 getUserIdByToken | 被抓到:「未給sysFuncsPublic(預設)…」(有效 token 亦成無身分) |
| M08 JSDoc 缺 `@param opt.sysFuncsPublic` | 被抓到:unit-optDoc |
| M09 前端不將 getToken 交 w-serv-webdata | 被抓到:「同一前端連線中途換成他人身分…於預設下…」 |
| M10 空陣列視為未給(退回預設,fail-open) | 被抓到:「空陣列: 三個系統函數對無token者皆被拒絕…」 |
| M11 getUserIdByToken 拋錯或 reject 時改回空字串(fail-open) | 被抓到:「未給sysFuncsPublic(預設)…驗證失敗(reject)者一律拒絕」 |
| M12 `sysFuncsPublic` 僅於開資料通道時轉傳 | 被抓到:「不開資料通道(useDbOrm未指定)…」 |

修前紅(2026-10-24,`tmp/hapi-run01/pre`:src 與 test 同現行,`node_modules` 內為升級前之 w-serv-webdata 1.1.15 + w-serv-broadcast 1.1.10,其餘相依向上解析):新測試 `api-sys-funcs` 27 案中 **22 紅 5 綠**——5 綠為鎖定相容之案(預設下無 token 前端、舊前端元件、同一使用者換 token、perm 型舊/新前端元件),修前後皆應綠;`api-sync-authorize` 3 案兩邊皆綠;`unit-optDoc` 在 1.1.15 為綠、裝 1.1.16 後轉紅(補 JSDoc 後綠).

R14(2026-10-28,直接對 repo 之 src 逐一施變異後以 Edit 還原,還原後 `git diff -- src` 僅含預期之 JSDoc 與先行檢核;w-serv-webdata 1.1.18):

| 變異 | 結果 |
|---|---|
| 前端拿掉 logDetail、funLog 先行檢核 | 被抓到:unit-client-init「logDetail有給但非布林值、funLog有給但非函數時…」(useWaitToken=true 時 logDetail 3 個、funLog 4 個無效值皆未拋)與下游行為比對案,共 2 紅 |
| 伺服端 `...opt` 後覆蓋 `logDetail`、`funLog` 為 undefined | 被抓到:api-diaglog 伺服端兩案(無效值不拋)共 2 紅,前端案仍綠 |
| 前端 `optWebdata` 覆蓋 `logDetail`、`funLog` 為 undefined | 被抓到:api-diaglog 前端 `logDetail:true`、`funLog` 兩組 × 兩種 useWaitToken 共 4 紅,伺服端案與預設組仍綠 |
| JSDoc 缺 `@param opt.logDetail`、`opt.funLog`(未改碼時之實際狀態) | 被抓到:unit-optDoc 伺服端與前端各 1 紅 |

修前紅(2026-10-28,w-serv-webdata 由 1.1.17 升 1.1.18、src 未改):全套 138 案 **135 綠 3 紅**——`unit-optDoc` 伺服端與前端各 1 紅(缺 `logDetail`、`funLog`)、`unit-client-init`「w-serv-webdata前端於建構時拋錯之選項, useWaitToken=true…」1 紅(`logDetail`、`funLog` 之無效值 `useWaitToken=true` 時未同步拋).修後 147 綠 0 紅(新增 8 + 1 案).

### 2026-10-30(R15:console 出口與自發 error 之遮罩;腳本 `tmp/mig-hapi/mutrun.mjs`,一次取鎖,日誌 `tmp/mig-hapi/mutrun-*.log`)

階段 A 最終碼:`api-diaglog-mask`＋`api-ontrace`＋`unit-optDoc`＋`api-diaglog`＋`unit-ports` 共 **40 綠 0 紅**.

修前紅(src 退回 HEAD、測試為最終版,w-serv-webdata 1.1.20、wsemi 1.9.31 已裝):**13 紅**——`api-diaglog-mask` 11(伺服端 console 出口 5 案〔Error 保型副本、{msg,err} 物件、clearDownstream、server.stop、啟動失敗〕、前端 getToken 拋出與 reject 2 案、startSync 之 console 出口 1 案、語料 T07 經三條出口各 1 案)＋`unit-optDoc` 2(缺 `opt.onTrace`);原樣保留之案(身分不變、交監聽器之值原樣、語料 R01)修前即綠,因行為本無差異.另 HEAD 版 `api-diaglog` 於新依賴下 **4 紅**(logDetail、funLog 兩組 × 兩種 useWaitToken,斷言 `[token]` 而下游已改 `***`).`api-ontrace` 3 案修前即綠(`...opt` 整包轉傳本即到達下游),僅作轉傳之釘住.

| 變異 | 結果 |
|---|---|
| M1 伺服端 console 出口不遮罩 | 被抓到:`api-diaglog-mask` 6 紅(Error 保型、{msg,err}、clearDownstream、server.stop、啟動失敗、語料 T07 伺服端) |
| M2 前端 console 出口不遮罩 | 被抓到:1 紅(startSync 之 console 出口;getToken 之值已於 catch 站點先遮罩,故僅此案抓得到) |
| M3 前端 getToken 之 catch 站點漏包 | 被抓到:2 紅(reject 案、語料 T07 經前端監聽器) |
| M4 誤包:前端 startSync 之 catch 被遮罩 | 被抓到:1 紅(監聽器須收到同一物件) |
| M5 誤包:伺服端交給監聽器之值被遮罩 | 被抓到:1 紅 |
| M6 誤包:前端交給監聽器之值一律遮罩 | 被抓到:1 紅(startSync 案) |
| M7 漏包站點:clearDownstream 之 catch 繞過出口直接 console.error | 被抓到:1 紅 |
| M8 漏包站點:啟動失敗之 catch 繞過出口 | 被抓到:1 紅 |
| M9 漏包站點:stop 內 server.stop 之 catch 繞過出口 | 被抓到:1 紅 |
| M10 伺服端 onTrace 不到達下游 | 被抓到:`api-ontrace` 1 紅 |
| M11 前端 onTrace 不到達下游 | 被抓到:1 紅 |
| M12 誤轉交:前端 onTrace 另轉交 w-conver-hapi | 被抓到:1 紅(負向案) |

12/12 被抓到,0 倖存,0 INCONCLUSIVE;每項變異後還原並以位元組比對備份一致.「逐筆 err 未遮」一類變異:本套件無結果物件之逐筆 err(N/A).

### 2026-10-31(R16:console 出口預設只輸出安全摘要;腳本 `tmp/hapi/mutate.mjs`,一次取鎖,結果 `tmp/hapi/mutation-result.json`,結束已清)

wsemi 1.9.33、w-serv-webdata 1.1.20、w-conver-hapi 2.1.12.

修前紅(src 為 HEAD〔仍為 `maskDiagErr` 之 console 出口〕、新測試 `api-diaglog-console`):**16 案中 14 紅 2 綠**——14 紅涵蓋伺服端預設 7 案(Error、{msg,err}、字串、getUserIdByToken 真實路徑〔整個 Error 含 stack 與使用者識別被印出〕、clear 與 stop、start、建構期暫存)、logDetail 與 funLog 各 1 案、前端預設 3 案、logDetail 與 funLog 各 1 案;2 綠為「有 error 監聽者」案(伺服端、前端),行為本無差異,作釘住之用.`api-diaglog-mask` 與 `api-error-listener` 之舊斷言於修後轉紅(舊版之 console 引數形狀與原文),已依新規格改寫.

變異跑 `api-diaglog-console`＋`api-diaglog-mask`＋`api-error-listener` 三檔(對照:無變異 46 綠 0 紅):

| 變異 | 結果 |
|---|---|
| M01 伺服端 console 出口退回原樣輸出 err(不經 diag) | 被抓到:22 紅 |
| M02 前端 console 出口退回原樣輸出 err | 被抓到:6 紅 |
| M03 伺服端 `getDiag({}, …)` 不讀 opt(logDetail、funLog 失效) | 被抓到:15 紅 |
| M04 前端 `getDiag({}, …)` | 被抓到:8 紅 |
| M05 伺服端恆為 `logDetail:true`(預設即輸出細節) | 被抓到:8 紅 |
| M06 前端恆為 `logDetail:true` | 被抓到:4 紅 |
| M07 伺服端摘要不含 `from` | 被抓到:9 紅 |
| M08 伺服端未宣告 `nested:['err']`({msg,err} 取不到代碼) | 被抓到:1 紅 |
| M09 伺服端有監聽者仍走診斷出口(`if (true)`) | 被抓到:4 紅 |
| M10 前端 getToken 拋出值交監聽器前不遮罩 | 被抓到:3 紅 |
| M11 伺服端下層轉送之來源別誤標為 `start` | 被抓到:7 紅 |
| M12 伺服端建構期暫存之來源別遺失 | 被抓到:1 紅 |
| M13 伺服端摘要夾帶錯誤訊息文字(`safeKeys` 加 `msg`) | 被抓到:9 紅 |
| M14 前端摘要夾帶錯誤訊息文字 | 被抓到:5 紅 |
| M15 前端 getToken 之來源別誤標為 `startSync` | 被抓到:4 紅 |
| M16 伺服端 clearDownstream 之來源別誤標為 `stop` | 被抓到:1 紅 |

16/16 被抓到,0 倖存,0 INCONCLUSIVE;腳本先備份兩個 src,每項後 `copyFileSync` 還原,結束以 sha256 比對備份一致(兩檔皆 true).

### 2026-11-01(R16 規則 5:error 監聽器拋錯之通報受 `logDetail`／`funLog` 控制;hapi234;腳本 `tmp/hapi234/{probe-stderr,mutate-full}.mjs`,一次取鎖,結束已清)

wsemi 1.9.36、w-serv-webdata 1.1.21、w-conver-hapi 2.1.13.變異在複本(`tmp/hapi234/mut`)上進行,repo 之 src 不動;複本每項後還原,結束核對兩檔與現行 src 逐字相同.

修前:HEAD 之原 `api-error-listener`(3 案斷言 stderr 含 `listener-err`)對 HEAD 之 src **7 案中 3 紅**(`[exited, code, includes]` 實得 `[true, 0, false]`,與主控盤查相同形狀);新測試(9 案)對 HEAD 之 src **13 案中 6 紅**(logDetail 3、funLog 3;預設 3 案在 HEAD 即綠,因 HEAD 已帶 `tag`).HEAD 實跑 stderr:三端、三面向(預設／`logDetail:true`／`funLog`)**皆只有** `[wsemi w-serv-hapi] listener threw { errType: 'Error' }`——給了 `logDetail:true` 或 `funLog` 仍不受控,即規則 5 所指之不一致.修後 13 案全綠.

變異跑 `api-error-listener` 單檔(對照 M0:無變異 13 綠,監聽器拋錯案 9 案);「預期紅」依各變異所破壞之面向事先列出,實際紅之標題集合須與之逐項相同:

| 變異 | 預期紅 | 結果 |
|---|---|---|
| M1 伺服端 `optEmit` 只剩 `{ tag }`(=HEAD) | 伺服端 logDetail 2、funLog 2 | 被抓到:4 紅,集合相符 |
| M2 前端 `optEmit` 只剩 `{ tag }`(=HEAD) | 前端 logDetail 1、funLog 1 | 被抓到:2 紅,集合相符 |
| M3 伺服端漏 `funLog` | 伺服端 funLog 2 | 被抓到:2 紅,集合相符 |
| M4 伺服端漏 `logDetail` | 伺服端 logDetail 2 | 被抓到:2 紅,集合相符 |
| M5 伺服端 `logDetail` 恆 true(預設即輸出原文) | 伺服端預設 2 | 被抓到:2 紅,集合相符 |
| M6 前端 `logDetail` 恆 true | 前端預設 1 | 被抓到:1 紅,集合相符 |
| M7 伺服端漏 `tag`(標籤變 `[wsemi evem] …`) | 伺服端 6(三面向 × 兩情境) | 被抓到:6 紅,集合相符 |
| M8 前端漏 `funLog` | 前端 funLog 1 | 被抓到:1 紅,集合相符 |
| M9 前端漏 `logDetail` | 前端 logDetail 1 | 被抓到:1 紅,集合相符 |
| M10 前端漏 `tag` | 前端 3 | 被抓到:3 紅,集合相符 |

10/10 被抓到,0 倖存,0 INCONCLUSIVE.

### 2026-12-28(R17～R24;選項只讀一次、`apis` 之 `gate`、檢查之時限、服務照常;sh1538)

相依:w-conver-hapi 2.1.88、w-serv-webdata 1.1.105、w-serv-gate 1.0.3、wsemi 1.9.128.

**新測試之紅綠**(本套件只轉交而由下層供給者,以下層之舊版驗會紅):

| 測試 | 改回之處 | 紅 |
|---|---|---|
| `api-opt-read`「診斷鍵…於本套件自讀之其餘各鍵之後才讀取」 | 兩端各拿掉 `getOptReader` 之 `keys` | 各 1,皆為此案 |
| `api-keep-serving`(28 案) | 以預載把下層換成較舊之版本(兩個下層各換一次) | 3、6 |
| `unit-optDoc` | 前端 JSDoc 缺 `tokenTimeoutMs` | 1 |

**變異**:兩檔於本版改動之行,由工具逐項套用(刪鍵、引數改 `undefined`、改預設、條件反轉、刪呼叫等),各組只跑涵蓋該範圍之測試檔;未抽樣:

| 組 | 範圍 | 項 | 被抓到 | 存活 |
|---|---|---|---|---|
| 路由、關卡與啟動 | 伺服端 `gateDry` 起至 `refuseMiss` 之掛上 | 130 | 123 | 7(1 項補案,6 項等價) |
| 伺服端選項之讀取 | `rd` 起至 `optEmit` | 96 | 91 | 5(等價) |
| 前端 | 全檔 | 80 | 76 | 4(等價) |

- 補案:`onGateLog` 之 `new Error(reason)` 改為沒有文字而無人抓到.w-serv-gate 對「回傳之串流未送完即關閉」不附例外,由本套件以其原因組成 Error;補 `api-gate`「回傳之串流未送完即關閉或出錯: …」後重跑該項,由此案抓到.
- 等價 8 項為選項未給時之內部值(`null`、`false` 改為 `undefined`):本套件與下層皆把兩者視為未給.
- 等價 5 項為 `gateDry` 所用伺服器之 `cors` 與 `external`:它只跑定義檢查,兩者不影響結果;保留是為與正式之關卡一致.
- 等價 1 項為交給 w-serv-gate 之 `tag`:只組成紀錄函數之第 1 引數,`onGateLog` 不使用它.
- 等價 1 項為交給 w-serv-webdata 伺服端之 `logDetail`:其現行之診斷輸出皆無細節.JSDoc 寫明轉交而保留;該層日後有細節輸出時須補案.

### 2026-12-30(R25;停止、等待期之 token、`tokenTimeoutMs`、陣列類選項之空位;sh1885)

相依:w-conver-hapi 2.1.92、w-serv-webdata 1.1.108、w-serv-gate 1.0.7、wsemi 1.9.132.

**新測試之紅綠**(定稿之測試對改前之 `src`,8 個檔,31 紅、108 綠;其餘新案為對照或既有行為之守門,對改前即綠):

| 測試 | 紅 | 內容 |
|---|---|---|
| `api-static-upload-temp` | 14(共 17 案) | 靜態路由提供上傳暫存夾內之檔 |
| `api-serv-stop` | 3(共 7 案) | 停止時切片回應等滿、合併仍在寫入、沒有逾時之事件 |
| `api-client-token` | 3(共 4 案) | 標頭之 `getToken` 沒有時限、等待期不收有限數字、文件沒有網址寫法 |
| `api-gate` | 3 | `apis` 有空位 2 案、`useInert: false` 時之 `directory` |
| `api-opt-read` | 4 | `tokenTimeoutMs` 之讀取與提示 3 案、陣列類選項之空位 1 案 |
| `unit-client-init` | 2 | 等待期之各型別、thenable 之拒絕 |
| `api-exposure`、`api-opt-forward` | 各 1 | `corsOrigins` 之元素;`tokenTimeoutMs` 之提示恰一則 |

**變異**:改動之行由工具逐項套用,各組只跑涵蓋該範圍之測試檔;未抽樣,逾時 0:

| 組 | 範圍 | 項 | 首輪被抓到 | 首輪存活 |
|---|---|---|---|---|
| 外掛之載入與 `apis` 之副本 | 伺服端 | 26 | 24 | 2(等價) |
| 靜態路由之判定 | 伺服端 | 87 | 85 | 2(等價) |
| 停止與 `corsOrigins` | 伺服端 | 29 | 28 | 1(重跑後被抓到) |
| 前端 | 全檔之改動行 | 34 | 28 | 6(重跑後被抓到) |

- 補案 3 處,皆在 `api-opt-forward`:`tokenTimeoutMs` 範圍之兩端、`debug` 到達 w-serv-webdata、四個同步之回調到達 w-serv-webdata.
- 前端之 `logDetail`、`funLog` 交給 w-serv-webdata 者由 `api-diaglog` 守住;跑前端組時須列入該檔.
- 不呼叫 `stopConver()` 者由 `api-serv-stop` 抓到.此變異使服務留著而占住埠,同組之他檔會先以埠占用轉紅,判讀時須單獨跑該檔,且單案時限須短於 50 秒.
- 等價 2 項為 `register` 之 `once`:`@hapi/inert` 之外掛定義自帶該設定.
- 等價 2 項為 `chkPath` 之名稱引數(只用於訊息,本處只比對空字串)與根網址之 `file` 預設值(hapi 恆給空字串).

### 2026-12-31(R9、R17;`apis` 與 `corsOrigins` 內容讀取拋錯)

相依:w-conver-hapi 2.1.92、w-serv-webdata 1.1.109、w-serv-gate 1.0.7、wsemi 1.9.133.

- 新測試對改前之 `src`:`api-opt-read` 1 案、`api-exposure` 1 案轉紅(前者得 `null`,後者得使用端之原文).
- 改動之行由工具逐項套用(只跑上列兩檔):9 項全數被抓到,逾時 0.另以自訂變異改回舊寫法 2 項(不判定 `apis` 讀不讀得到、原錯誤直接拋出),皆轉紅.

### 2027-01-02(R9、R17、R25、R26;綁定位址、相對路徑定案、未命中者之處置與 `{ check }`)

相依:w-conver-hapi(晚於 2.1.93)與 w-serv-gate(晚於 1.0.8)以解析掛鉤指到其原始碼,w-serv-webdata 1.1.110、wsemi 1.9.138.

- 新測試對改前之 `src` 轉紅 12 案:`api-path-fixed` 4、`api-listen-addr` 3、`api-serv-stop` 2、`api-gate`、`api-exposure`、`api-opt-read` 各 1.改用上游函數而行為不變者(`genExtMiss`、`genIsInUploadTemp`)由既有案改前改後皆綠為證.
- 改動之行由工具逐項套用(8 個測試檔,未抽樣):76 項中首輪抓到 69,逾時 0.
- 其餘 7 項:①`pathStaticFiles` 之 `abs: true` 為漏測,已補案(`api-path-fixed`〈pathUploadTemp為pathStaticFiles之下層而兩者皆為相對路徑…〉)②交給 w-conver-hapi 之 `serverHapi`(2 項)、`logDetail`、`funLog`、`debug` 由 `api-opt-forward` 守住,首輪未列入該檔,加入後 5 項皆被抓到 ③`host` 之預設由 `null` 改為 `undefined` 為等價(hapi 對兩者之處置相同).
- 不交 `serverHapi` 之變異使服務留著而占住埠,同組之他檔會先以埠占用轉紅且不可重現,工具改記存活;此類項目單獨跑 `api-opt-forward` 判讀.
